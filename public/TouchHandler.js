/**
 * TouchHandler
 * Handles all touch interactions on the trackpad area.
 * Detects taps, movement, scrolling, two-finger right-click, horizontal scrolling, and pinch zoom.
 * Emits events: move, scroll (vertical), hscroll (horizontal), zoom, click (left/right)
 */

class TouchHandler {
    constructor({ sensitivityMultiplier, scrollEnabled, reverseScroll, horizontalScrollEnabled, pinchZoomEnabled, onMove, onScroll, onHScroll, onZoom, onClick, onSelectStart, onSelectEnd }) {
        this.sensitivityMultiplier = sensitivityMultiplier;
        this.scrollEnabled = scrollEnabled;
        this.reverseScroll = reverseScroll;
        this.horizontalScrollEnabled = horizontalScrollEnabled;
        this.pinchZoomEnabled = pinchZoomEnabled;
        this.onMove = onMove;
        this.onScroll = onScroll;
        this.onHScroll = onHScroll;
        this.onZoom = onZoom;
        this.onClick = onClick;
        this.onSelectStart = onSelectStart;
        this.onSelectEnd = onSelectEnd;

        this.lastTouchX = 0;
        this.lastTouchY = 0;
        this.touchStartTime = 0;
        this.isTap = false;
        this.isScrolling = false;
        this.isHorizontalScrolling = false;
        this.isPinching = false;
        // Axis lock: 'v' | 'h' | null — committed on first significant move,
        // held for the whole gesture so the two axes never scroll together.
        this._scrollAxis = null;
        this.lastTouchCount = 0;
        this.initialPinchDistance = 0;
        this.lastPinchDistance = 0;
        this._zoomAccum = 0;

        this._holdTimer = null;
        this._holdCandidate = false;
        this._holdStartX = 0;
        this._holdStartY = 0;
        this.isHoldSelecting = false;

        this.handleTouchStart = this.handleTouchStart.bind(this);
        this.handleTouchMove = this.handleTouchMove.bind(this);
        this.handleTouchEnd = this.handleTouchEnd.bind(this);
        this.handleTouchCancel = this.handleTouchCancel.bind(this);
    }

    cancelHoldSelect() {
        if (this._holdTimer) {
            clearTimeout(this._holdTimer);
            this._holdTimer = null;
        }
        this._holdCandidate = false;
        if (this.isHoldSelecting) {
            this.isHoldSelecting = false;
            if (this.onSelectEnd) this.onSelectEnd();
        }
    }

    _resetGestureState() {
        this.isTap = false;
        this.isScrolling = false;
        this.isHorizontalScrolling = false;
        this.isPinching = false;
        this._scrollAxis = null;
        this.lastTouchCount = 0;
        this._zoomAccum = 0;
    }

    _startHoldTimer() {
        this._holdTimer = setTimeout(() => {
            this._holdTimer = null;
            if (!this._holdCandidate || this.isHoldSelecting || this.lastTouchCount !== 1) return;
            this._holdCandidate = false;
            this.isHoldSelecting = true;
            if (this.onSelectStart) this.onSelectStart();
        }, CONFIG.TOUCH.HOLD_SELECT_MS);
    }

    updateSettings({ scrollEnabled, reverseScroll, sensitivityMultiplier, horizontalScrollEnabled, pinchZoomEnabled }) {
        this.scrollEnabled = scrollEnabled;
        this.reverseScroll = reverseScroll;
        this.sensitivityMultiplier = sensitivityMultiplier;
        this.horizontalScrollEnabled = horizontalScrollEnabled;
        this.pinchZoomEnabled = pinchZoomEnabled;
    }

    attach(trackpadElement) {
        if (!trackpadElement) return;
        trackpadElement.addEventListener('touchstart', this.handleTouchStart, { passive: false });
        trackpadElement.addEventListener('touchmove', this.handleTouchMove, { passive: false });
        trackpadElement.addEventListener('touchend', this.handleTouchEnd, { passive: false });
        trackpadElement.addEventListener('touchcancel', this.handleTouchCancel, { passive: false });
        // Long-press must never open a context/selection menu on the pad —
        // it swallows the touchmove stream and the cursor feels stuck.
        this._preventContextMenu = (e) => e.preventDefault();
        trackpadElement.addEventListener('contextmenu', this._preventContextMenu);
    }

    detach(trackpadElement) {
        if (!trackpadElement) return;
        trackpadElement.removeEventListener('touchstart', this.handleTouchStart);
        trackpadElement.removeEventListener('touchmove', this.handleTouchMove);
        trackpadElement.removeEventListener('touchend', this.handleTouchEnd);
        trackpadElement.removeEventListener('touchcancel', this.handleTouchCancel);
        if (this._preventContextMenu) {
            trackpadElement.removeEventListener('contextmenu', this._preventContextMenu);
            this._preventContextMenu = null;
        }
    }

    static isInteractiveTarget(target) {
        return (
            target.closest('button') ||
            target.closest('textarea') ||
            target.closest('#settings-panel')
        );
    }

    _getPinchDistance(touch1, touch2) {
        const dx = touch2.clientX - touch1.clientX;
        const dy = touch2.clientY - touch1.clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }

    handleTouchStart(e) {
        if (!e.target.closest('#trackpad') || TouchHandler.isInteractiveTarget(e.target)) {
            return;
        }

        this.lastTouchCount = e.touches.length;

        if (e.touches.length === 1) {
            this.cancelHoldSelect();
            this.lastTouchX = e.touches[0].clientX;
            this.lastTouchY = e.touches[0].clientY;
            this._holdStartX = this.lastTouchX;
            this._holdStartY = this.lastTouchY;
            this.touchStartTime = Date.now();
            this.isTap = true;
            this.isScrolling = false;
            this.isHorizontalScrolling = false;
            this.isPinching = false;
            this._scrollAxis = null;
            this._zoomAccum = 0;
            this._holdCandidate = true;
            this._startHoldTimer();

        } else if (e.touches.length === 2) {
            this.cancelHoldSelect();
            this.lastTouchX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
            this.lastTouchY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
            this.touchStartTime = Date.now();
            this.isTap = true;
            this.isScrolling = false;
            this.isHorizontalScrolling = false;
            this._scrollAxis = null;
            this._zoomAccum = 0;

            if (this.pinchZoomEnabled) {
                this.initialPinchDistance = this._getPinchDistance(e.touches[0], e.touches[1]);
                this.lastPinchDistance = this.initialPinchDistance;
                this.isPinching = true;
            } else {
                this.isPinching = false;
            }
        } else {
            this.cancelHoldSelect();
            this._resetGestureState();
        }
    }

    handleTouchMove(e) {
        if (!e.target.closest('#trackpad') || TouchHandler.isInteractiveTarget(e.target)) {
            return;
        }

        e.preventDefault();

        if (e.touches.length === 1 && !this.isScrolling && !this.isHorizontalScrolling) {
            // Single finger movement: cursor movement, or text selection while held.
            const dx = e.touches[0].clientX - this.lastTouchX;
            const dy = e.touches[0].clientY - this.lastTouchY;
            this.lastTouchX = e.touches[0].clientX;
            this.lastTouchY = e.touches[0].clientY;

            if (Math.abs(dx) > CONFIG.TOUCH.MOVE_MIN || Math.abs(dy) > CONFIG.TOUCH.MOVE_MIN) {
                if (Math.abs(dx) > CONFIG.TOUCH.TAP_MAX_DISTANCE || Math.abs(dy) > CONFIG.TOUCH.TAP_MAX_DISTANCE) {
                    this.isTap = false;
                }

                if (this._holdCandidate && !this.isHoldSelecting) {
                    const travel = Math.hypot(
                        this.lastTouchX - this._holdStartX,
                        this.lastTouchY - this._holdStartY
                    );
                    if (travel > CONFIG.TOUCH.HOLD_SELECT_MOVE_TOLERANCE) {
                        // Ordinary drag: cursor movement wins over the hold timer.
                        if (this._holdTimer) clearTimeout(this._holdTimer);
                        this._holdTimer = null;
                        this._holdCandidate = false;
                    }
                }

                if (this.isHoldSelecting) {
                    // Move the OS cursor while the left button is down; Windows
                    // turns that into a text selection. No extra protocol message.
                    if (this.onMove) this.onMove(dx, dy);
                    return;
                }

                const speed = CONFIG.SENSITIVITY[this.sensitivityMultiplier] || CONFIG.SENSITIVITY.normal;
                if (this.onMove) {
                    // Send subpixel deltas as-is: MouseController keeps a
                    // fractional accumulator and fires when it reaches a
                    // whole pixel. Rounding here would zero out slow
                    // movement (precision mode: 1.3px * 0.875 → 0 every event).
                    this.onMove(dx * speed, dy * speed);
                }
            }
            return;
        }

        if (e.touches.length !== 2 &&
            !(e.touches.length === 1 && (this.isScrolling || this.isHorizontalScrolling))) {
            return;
        }

        // Two-finger scrolling (+ pinch), or one finger continuing after two-finger scroll started.
        const currentX = e.touches.length === 2
            ? (e.touches[0].clientX + e.touches[1].clientX) / 2
            : e.touches[0].clientX;
        const currentY = e.touches.length === 2
            ? (e.touches[0].clientY + e.touches[1].clientY) / 2
            : e.touches[0].clientY;

        const dy = currentY - this.lastTouchY;
        const dx = currentX - this.lastTouchX;
        let pinchingNow = false;

        // Pinch zoom. Runs before pan so a spread doesn't also drag the page
        // when the midpoint shifts slightly.
        if (e.touches.length === 2 && this.pinchZoomEnabled && this.isPinching) {
            const currentPinchDistance = this._getPinchDistance(e.touches[0], e.touches[1]);
            const distanceDelta = currentPinchDistance - this.lastPinchDistance;
            if (Math.abs(distanceDelta) > CONFIG.TOUCH.PINCH_MIN) {
                pinchingNow = true;
                // Requested mapping is fixed: fingers apart = zoom out (negative
                // wheel), fingers together = zoom in. Reverse scroll does not flip it.
                const zoomDelta = -distanceDelta * CONFIG.TOUCH.ZOOM_SENSITIVITY;
                this._zoomAccum += zoomDelta;
                const steps = Math.trunc(this._zoomAccum);
                if (steps !== 0) {
                    this._zoomAccum -= steps;
                    if (this.onZoom) this.onZoom(steps);
                }
                this.lastPinchDistance = currentPinchDistance;
            }
        }

        if (!pinchingNow && this.scrollEnabled) {
            // Axis lock: commit to the dominant direction on the first
            // significant move; the other axis stays off for this gesture.
            if (!this._scrollAxis) {
                const vIntent = Math.abs(dy) > CONFIG.TOUCH.SCROLL_MIN;
                const hIntent = this.horizontalScrollEnabled &&
                                Math.abs(dx) > CONFIG.TOUCH.SCROLL_MIN;
                if (vIntent || hIntent) {
                    this._scrollAxis =
                        (hIntent && Math.abs(dx) > Math.abs(dy)) ? 'h' : 'v';
                }
            }

            if (this._scrollAxis === 'v' &&
                Math.abs(dy) > CONFIG.TOUCH.SCROLL_MIN && this.onScroll) {
                this.isScrolling = true;
                // Default (reverse off) = traditional wheel: drag down sends a
                // negative WHEEL delta → page scrolls down. Reverse on =
                // natural: content follows the fingers.
                const scrollDy = this.reverseScroll ? Math.round(dy) : -Math.round(dy);
                this.onScroll(scrollDy);
            }

            if (this._scrollAxis === 'h' && this.horizontalScrollEnabled &&
                Math.abs(dx) > CONFIG.TOUCH.SCROLL_MIN && this.onHScroll) {
                this.isHorizontalScrolling = true;
                // Default (reverse off) = traditional: drag right sends a positive
                // HWHEEL delta → viewport scrolls right. Reverse on = natural:
                // content follows the fingers.
                const scrollDx = this.reverseScroll ? -Math.round(dx) : Math.round(dx);
                this.onHScroll(scrollDx);
            }
        }

        this.lastTouchX = currentX;
        this.lastTouchY = currentY;
    }

    handleTouchEnd(e) {
        const wasSelecting = this.isHoldSelecting;
        this.cancelHoldSelect();

        // Two-finger tap -> right click
        if (this.lastTouchCount === 2 && this.isTap && !wasSelecting &&
            (Date.now() - this.touchStartTime) < CONFIG.TOUCH.TAP_MAX_DURATION) {
            if (this.onClick) this.onClick('right');
            this._resetGestureState();
            return;
        }

        // Single-finger tap -> left click
        if (this.isTap && !wasSelecting &&
            (Date.now() - this.touchStartTime) < CONFIG.TOUCH.TAP_MAX_DURATION) {
            if (this.onClick) this.onClick('left');
        }

        this._resetGestureState();
    }

    handleTouchCancel(e) {
        e.preventDefault();
        this.cancelHoldSelect();
        this._resetGestureState();
    }
}

TouchHandler.BUILD = 'v42';

if (typeof window !== 'undefined') {
    window.TouchHandler = TouchHandler;
}
