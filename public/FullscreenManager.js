class FullscreenManager {
    constructor(elements) {
        this.elements = elements;
        this._bindEvents();
    }

    _bindEvents() {
        if (this.elements.fullscreenBtn) {
            this.elements.fullscreenBtn.addEventListener('click', () => {
                this.toggleFullscreen();
            });
        }
    }

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                console.error(`Error attempting to enable fullscreen: ${err.message}`);
            });
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            }
        }
    }
}

// Expose to global scope
if (typeof window !== 'undefined') {
    window.FullscreenManager = FullscreenManager;
}