/**
 * TouchHandler
 * Handles all touch interactions on the trackpad area.
 * Detects taps, movement, scrolling, two-finger right-click, horizontal scrolling, and pinch zoom.
 * Emits events: move, scroll (vertical), hscroll (horizontal), zoom, click (left/right)
 */

class TouchHandler {
    constructor({ sensitivityMultiplier, scrollEnabled, reverseScroll, horizontalScrollEnabled, pinchZoomEnabled, onMove, onScroll, onHScroll, onZoom, onClick }) {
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

        this.handleTouchStart = this.handleTouchStart.bind(this);
        this.handleTouchMove = this.handleTouchMove.bind(this);
        this.handleTouchEnd = this.handleTouchEnd.bind(this);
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
            this.lastTouchX = e.touches[0].clientX;
            this.lastTouchY = e.touches[0].clientY;
            this.touchStartTime = Date.now();
            this.isTap = true;
            this.isScrolling = false;
            this.isHorizontalScrolling = false;
            this.isPinching = false;
            this._scrollAxis = null;

        } else if (e.touches.length === 2 && this.scrollEnabled) {
            this.lastTouchX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
            this.lastTouchY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
            this.touchStartTime = Date.now();
            this.isTap = true;
            this.isScrolling = false;
            this.isHorizontalScrolling = false;
            this._scrollAxis = null;

            if (this.pinchZoomEnabled) {
                this.initialPinchDistance = this._getPinchDistance(e.touches[0], e.touches[1]);
                this.lastPinchDistance = this.initialPinchDistance;
                this.isPinching = true;
            }
        }
    }

    handleTouchMove(e) {
        if (!e.target.closest('#trackpad') || TouchHandler.isInteractiveTarget(e.target)) {
            return;
        }

        e.preventDefault();

        if (e.touches.length === 1 && !this.isScrolling && !this.isHorizontalScrolling) {
            // Single finger movement: cursor movement
            const dx = e.touches[0].clientX - this.lastTouchX;
            const dy = e.touches[0].clientY - this.lastTouchY;
            this.lastTouchX = e.touches[0].clientX;
            this.lastTouchY = e.touches[0].clientY;

            if (Math.abs(dx) > CONFIG.TOUCH.MOVE_MIN || Math.abs(dy) > CONFIG.TOUCH.MOVE_MIN) {
                if (Math.abs(dx) > CONFIG.TOUCH.TAP_MAX_DISTANCE || Math.abs(dy) > CONFIG.TOUCH.TAP_MAX_DISTANCE) {
                    this.isTap = false;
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

        } else if ((e.touches.length === 2 && this.scrollEnabled) || (e.touches.length === 1 && (this.isScrolling || this.isHorizontalScrolling))) {
            // Two-finger scrolling (+ pinch), or one finger continuing after two-finger scroll started
            // DO NOT clear isTap here — the original code relied on duration-only check at touchEnd
            const currentX = e.touches.length === 2
                ? (e.touches[0].clientX + e.touches[1].clientX) / 2
                : e.touches[0].clientX;
            const currentY = e.touches.length === 2
                ? (e.touches[0].clientY + e.touches[1].clientY) / 2
                : e.touches[0].clientY;

            const dy = currentY - this.lastTouchY;
            const dx = currentX - this.lastTouchX;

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

            // Pinch zoom (respects reverseScroll)
            if (e.touches.length === 2 && this.pinchZoomEnabled && this.isPinching) {
                const currentPinchDistance = this._getPinchDistance(e.touches[0], e.touches[1]);
                const distanceDelta = currentPinchDistance - this.lastPinchDistance;
                const scrollDelta = this.reverseScroll ? -distanceDelta : distanceDelta;

                if (Math.abs(scrollDelta) > CONFIG.TOUCH.PINCH_MIN) {
                    const zoomDelta = scrollDelta * CONFIG.TOUCH.ZOOM_SENSITIVITY;
                    if (this.onZoom) {
                        this.onZoom(zoomDelta);
                    }
                    this.lastPinchDistance = currentPinchDistance;
                }
            }

            this.lastTouchX = currentX;
            this.lastTouchY = currentY;
        }
    }

    handleTouchEnd(e) {
        // Two-finger tap -> right click
        // Original logic: only check lastTouchCount + isTap + duration
        if (this.lastTouchCount === 2 && this.isTap && (Date.now() - this.touchStartTime) < CONFIG.TOUCH.TAP_MAX_DURATION) {
            if (this.onClick) this.onClick('right');
            this.isTap = false;
            this.isScrolling = false;
            this.isHorizontalScrolling = false;
            this.isPinching = false;
            this._scrollAxis = null;
            this.lastTouchCount = 0;
            return;
        }

        // Single-finger tap -> left click
        if (this.isTap && (Date.now() - this.touchStartTime) < CONFIG.TOUCH.TAP_MAX_DURATION) {
            if (this.onClick) this.onClick('left');
        }

        this.isTap = false;
        this.isScrolling = false;
        this.isHorizontalScrolling = false;
        this.isPinching = false;
        this._scrollAxis = null;
        this.lastTouchCount = 0;
    }
}

TouchHandler.BUILD = 'v40';

if (typeof window !== 'undefined') {
    window.TouchHandler = TouchHandler;
}
