class TrackpadApp {
    constructor() {
        this.touchHandler = null;
        this.wsClient = null;
        this.voiceHandler = null;
        this.ui = null;
        this.quoteRefreshInterval = null;
        this._remoteLog = null;
    }

    start() {
        console.log(CONFIG.LOG.APP_PREFIX, 'STARTING');

        this.ui = new UIManager({
            onCopy: () => this._handleCopy(),
            onClear: () => this._handleClear(),
            onSettingsToggle: () => {},
            onSettingChange: (key, value) => this._handleSettingChange(key, value),
        });

        this.wsClient = new WebSocketClient(`ws://${window.location.host}`, {
            onOpen: () => {
                this.ui.setConnectionStatus(true);
                this._remoteLog = (...args) => this.wsClient.remoteLog(...args);
                this._remoteLog('[APP]', 'WebSocket connected — remote logging active');
            },
            onClose: () => {
                this.ui.setConnectionStatus(false);
                this._remoteLog = null;
            },
            onError: (e) => console.error(CONFIG.LOG.WS_PREFIX, 'Error:', e),
            onMessage: (msg) => this._handleServerMessage(msg),
        });

        const settings = this.ui.getSettings();
        this.touchHandler = new TouchHandler({
            sensitivityMultiplier: settings.sensitivity,
            scrollEnabled: settings.isScrollEnabled,
            reverseScroll: settings.isReverseScroll,
            onMove: (dx, dy) => this.wsClient.send({ type: 'move', dx, dy }),
            onScroll: (dy) => this.wsClient.send({ type: 'scroll', dy }),
            onClick: (button) => this.wsClient.send({ type: 'click', button }),
        });

        this.touchHandler.attach(this.ui.elements.trackpad);

        this.voiceHandler = new VoiceHandler({
            isSpanish: settings.isSpanish,
            onResult: (text) => {
                console.log('[APP]', 'onResult fired:', JSON.stringify(text));
                this._log('[APP]', 'onResult:', text);
                this.ui.setDictationText(text);
            },
            onInterimResult: (text) => {
                this.ui.setInterimText(text);
            },
            onStart: () => {
                this._log('[VOICE]', 'onStart callback');
                this.ui.setListeningStatus(true);
            },
            onEnd: () => {
                this._log('[VOICE]', 'onEnd callback');
                this.ui.setListeningStatus(false);
            },
            onError: (err) => {
                this._log('[VOICE]', 'onError callback:', err);
                console.error(CONFIG.LOG.VOICE_PREFIX, 'Error:', err);
            },
            onListeningChange: (listening) => {
                this.ui.setListeningStatus(listening);
            },
            onVolumeUpdate: (vol) => {
                this.ui.setAudioVolume(vol);
            },
        });

        const initOk = this.voiceHandler.init();
        this._log('[VOICE]', 'init() returned:', initOk);

        if (this.ui.elements.pttBtn) {
            this.ui.elements.pttBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this._log('[VOICE]', 'Mic button clicked — isListening:', this.voiceHandler.isListening);
                this.voiceHandler.toggle();
            });
        }

        this._startQuoteRefresh();
        this.wsClient.connect();

        const origLog = console.log.bind(console);
        const origErr = console.error.bind(console);
        const self = this;
        console.log = function(...args) {
            origLog(...args);
            const msg = args.join(' ');
            if (msg.indexOf('[VOICE]') !== -1 || msg.indexOf('[APP]') !== -1) {
                self._log(...args);
            }
        };
        console.error = function(...args) {
            origErr(...args);
            const msg = args.join(' ');
            if (msg.indexOf('[VOICE]') !== -1 || msg.indexOf('[APP]') !== -1) {
                self._log('ERR', ...args);
            }
        };

        console.log(CONFIG.LOG.APP_PREFIX, 'READY');
    }

    _log(...args) {
        if (this._remoteLog) {
            try { this._remoteLog(...args); } catch (_) {}
        }
    }

    _handleCopy() {
        const text = this.ui.getDictationText().trim();
        if (!text) return;

        navigator.clipboard.writeText(text)
            .then(() => { this._log('[COPY]', 'Copied to clipboard'); })
            .catch(e => console.error(CONFIG.LOG.COPY_PREFIX, 'Error:', e));

        this.wsClient.send({
            type: 'clipboard',
            action: 'inject',
            content: text,
        });
    }

    _handleClear() {
        this.ui.clearDictation();
    }

    _handleSettingChange(key, value) {
        const settings = this.ui.getSettings();

        switch (key) {
            case 'sensitivity':
            case 'isScrollEnabled':
            case 'isReverseScroll':
                this.touchHandler.updateSettings({
                    sensitivityMultiplier: settings.sensitivity,
                    scrollEnabled: settings.isScrollEnabled,
                    reverseScroll: settings.isReverseScroll,
                });
                break;

            case 'isSpanish':
                this.voiceHandler.setSpanish(value);
                break;

            case 'isAutoHideBar':
                this.ui.uiStateManager.updateBottomBarVisibility(
                    this.ui.getDictationText()
                );
                break;
        }
    }

    _handleServerMessage(msg) {
    }

    _startQuoteRefresh() {
        this.ui.loadQuote();
        this.quoteRefreshInterval = setInterval(() => {
            this.ui.maybeRefreshQuote();
        }, CONFIG.QUOTE.CHECK_INTERVAL);
    }

    destroy() {
        if (this.quoteRefreshInterval) clearInterval(this.quoteRefreshInterval);
        if (this.touchHandler) this.touchHandler.detach(this.ui.elements.trackpad);
        if (this.wsClient) this.wsClient.disconnect();
        if (this.voiceHandler) this.voiceHandler.destroy();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        const app = new TrackpadApp();
        app.start();
        window.trackpadApp = app;
    });
} else {
    const app = new TrackpadApp();
    app.start();
    window.trackpadApp = app;
}
