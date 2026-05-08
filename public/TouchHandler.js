/**
 * TouchHandler
 * Handles all touch interactions on the trackpad area.
 * Detects taps, movement, scrolling, and two-finger right-click.
 * Emits events: move, scroll, click (left/right)
 */

class TouchHandler {
  /**
   * @param {Object} options
   * @param {number} options.sensitivityMultiplier - Multiplier for movement speed
   * @param {boolean} options.scrollEnabled - Whether scrolling is enabled
   * @param {boolean} options.reverseScroll - Reverse scroll direction
   * @param {Function} options.onMove - Callback(dx, dy)
   * @param {Function} options.onScroll - Callback(dy)
   * @param {Function} options.onClick - Callback(button: 'left'|'right')
   */
  constructor({ sensitivityMultiplier, scrollEnabled, reverseScroll, onMove, onScroll, onClick }) {
    this.sensitivityMultiplier = sensitivityMultiplier;
    this.scrollEnabled = scrollEnabled;
    this.reverseScroll = reverseScroll;
    this.onMove = onMove;
    this.onScroll = onScroll;
    this.onClick = onClick;

    // Touch state
    this.lastTouchX = 0;
    this.lastTouchY = 0;
    this.touchStartTime = 0;
    this.isTap = false;
    this.isScrolling = false;
    this.lastTouchCount = 0;

    // Bind methods
    this.handleTouchStart = this.handleTouchStart.bind(this);
    this.handleTouchMove = this.handleTouchMove.bind(this);
    this.handleTouchEnd = this.handleTouchEnd.bind(this);
  }

  /**
   * Update settings at runtime
   */
  updateSettings({ scrollEnabled, reverseScroll, sensitivityMultiplier }) {
    this.scrollEnabled = scrollEnabled;
    this.reverseScroll = reverseScroll;
    this.sensitivityMultiplier = sensitivityMultiplier;
  }

  /**
   * Attach event listeners to a DOM element
   */
  attach(trackpadElement) {
    if (!trackpadElement) return;
    trackpadElement.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    trackpadElement.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    trackpadElement.addEventListener('touchend', this.handleTouchEnd, { passive: false });
  }

  /**
   * Detach event listeners from a DOM element
   */
  detach(trackpadElement) {
    if (!trackpadElement) return;
    trackpadElement.removeEventListener('touchstart', this.handleTouchStart);
    trackpadElement.removeEventListener('touchmove', this.handleTouchMove);
    trackpadElement.removeEventListener('touchend', this.handleTouchEnd);
  }

  /**
   * Helper: check if touch target is interactive
   */
  static isInteractiveTarget(target) {
    return (
      target.closest('button') ||
      target.closest('textarea') ||
      target.closest('#settings-panel')
    );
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
    } else if (e.touches.length === 2 && this.scrollEnabled) {
      this.lastTouchY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      this.touchStartTime = Date.now();
      this.isTap = true;
      this.isScrolling = false;
    }
  }

  handleTouchMove(e) {
    if (!e.target.closest('#trackpad') || TouchHandler.isInteractiveTarget(e.target)) {
      return;
    }

    e.preventDefault();

    if (e.touches.length === 1 && !this.isScrolling) {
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
          this.onMove(
            Math.round(dx * speed),
            Math.round(dy * speed)
          );
        }
      }
    } else if ((e.touches.length === 2 && this.scrollEnabled) || (e.touches.length === 1 && this.isScrolling)) {
      const currentY = e.touches.length === 2
        ? (e.touches[0].clientY + e.touches[1].clientY) / 2
        : e.touches[0].clientY;
      const dy = currentY - this.lastTouchY;
      this.lastTouchY = currentY;

      if (Math.abs(dy) > CONFIG.TOUCH.SCROLL_MIN && this.onScroll) {
        const scrollDy = this.reverseScroll ? -Math.round(dy) : Math.round(dy);
        this.onScroll(scrollDy);
      }
    }
  }

  handleTouchEnd(e) {
    if (this.lastTouchCount === 2 && this.isTap && (Date.now() - this.touchStartTime) < CONFIG.TOUCH.TAP_MAX_DURATION) {
      if (this.onClick) this.onClick('right');
      this.isTap = false;
      this.isScrolling = false;
      this.lastTouchCount = 0;
      return;
    }

    if (this.isTap && (Date.now() - this.touchStartTime) < CONFIG.TOUCH.TAP_MAX_DURATION) {
      if (this.onClick) this.onClick('left');
    }

    this.isTap = false;
    this.isScrolling = false;
    this.lastTouchCount = 0;
  }
}

// Expose for use in other modules
if (typeof window !== 'undefined') {
  window.TouchHandler = TouchHandler;
}
