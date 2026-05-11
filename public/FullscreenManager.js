class FullscreenManager {
    constructor(elements) {
        this.elements = elements;
        this._bindEvents();
    }

    _bindEvents() {
        if (this.elements.fullscreenBtn) {
            this.elements.fullscreenBtn.addEventListener('click', () => {
                console.log('[APP]', 'Fullscreen button clicked');
                this.toggleFullscreen();
            });
        }
    }

    toggleFullscreen() {
        const docEl = document.documentElement;
        const requestFs = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.mozRequestFullScreen || docEl.msRequestFullscreen;
        const exitFs = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
        const fsElement = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;

        if (!fsElement) {
            if (requestFs) {
                requestFs.call(docEl).catch(err => {
                    console.error('[APP]', `Fullscreen error: ${err.message}`);
                });
            } else {
                console.error('[APP]', 'Fullscreen API not supported in this browser/context');
                alert('Fullscreen is not supported in this browser or requires a secure context (HTTPS/Localhost).');
            }
        } else {
            if (exitFs) {
                exitFs.call(document);
            }
        }
    }
}

// Expose to global scope
if (typeof window !== 'undefined') {
    window.FullscreenManager = FullscreenManager;
}