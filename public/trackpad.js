class TrackpadApp {
    constructor() {
        this.touchHandler = null;
        this.wsClient = null;
        this.voiceHandler = null;
        this.ui = null;
        this.waveformRenderer = null;
    this.quoteRefreshInterval = null;
    this._remoteLog = null;
    this._pendingTranscription = null;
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
                if (window.ErrorReporter) ErrorReporter.attach(this.wsClient);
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
            horizontalScrollEnabled: settings.isHorizontalScrollEnabled,
            pinchZoomEnabled: settings.isPinchZoomEnabled,
            onMove: (dx, dy) => this.wsClient.send({ type: 'move', dx, dy }),
            onScroll: (dy) => this.wsClient.send({ type: 'scroll', dy }),
            onHScroll: (dx) => this.wsClient.send({ type: 'hscroll', dx }),
            onZoom: (delta) => {
              // Pinch zoom: send Ctrl+scroll (works in browsers, image viewers, etc.)
              const zoomSteps = Math.round(delta);
              if (zoomSteps !== 0) {
                this.wsClient.send({ type: 'scroll', dy: zoomSteps, control: true });
              }
            },
            onClick: (button) => this.wsClient.send({ type: 'click', button }),
        });

        this.touchHandler.attach(this.ui.elements.trackpad);

        if (this.ui.elements.waveform) {
            this.waveformRenderer = new WaveformRenderer(this.ui.elements.waveform);
        }

        this.voiceHandler = new VoiceHandler({
            isSpanish: settings.isSpanish,
            wsClient: this.wsClient,
      onResult: (text) => {
        console.log('[APP]', 'onResult fired:', JSON.stringify(text));
        this._log('[APP]', 'onResult:', text);
        if (!this.voiceHandler.isListening) {
          this.ui.setDictationText(text);
        } else {
          this._pendingTranscription = text;
        }
      },
            onStart: () => {
                this._log('[VOICE]', 'onStart callback');
                this.ui.setListeningStatus(true);
                if (this.waveformRenderer) this.waveformRenderer.start();
            },
      onEnd: () => {
        this._log('[VOICE]', 'onEnd callback');
        this.ui.setListeningStatus(false);
        if (this.waveformRenderer) this.waveformRenderer.stop();
        if (this._pendingTranscription) {
          this.ui.setDictationText(this._pendingTranscription);
          this._pendingTranscription = null;
        }
      },
            onError: (err) => {
                this._log('[VOICE]', 'onError callback:', err);
                console.error(CONFIG.LOG.VOICE_PREFIX, 'Error:', err);
            },
            onListeningChange: (listening) => {
                this.ui.setListeningStatus(listening);
            },
            onFrequencyData: (data) => {
                if (this.waveformRenderer) this.waveformRenderer.updateFrequencyData(data);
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
            if (msg.indexOf('[VOICE]') !== -1 || msg.indexOf('[APP]') !== -1 || msg.indexOf('[TH]') !== -1) {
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

        console.log(CONFIG.LOG.APP_PREFIX, 'READY — TouchHandler ' +
            ((window.TouchHandler && window.TouchHandler.BUILD) || 'PRE-V39 (STALE CACHE!)'));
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
            case 'isHorizontalScrollEnabled':
            case 'isPinchZoomEnabled':
                this.touchHandler.updateSettings({
                    sensitivityMultiplier: settings.sensitivity,
                    scrollEnabled: settings.isScrollEnabled,
                    reverseScroll: settings.isReverseScroll,
                    horizontalScrollEnabled: settings.isHorizontalScrollEnabled,
                    pinchZoomEnabled: settings.isPinchZoomEnabled,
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
    if (msg.type === 'whisper_result') {
      this._log('[WHISPER]', 'Result:', msg.text || msg.error);
      if (msg.text) {
        if (!this.voiceHandler.isListening) {
          this.ui.setDictationText(msg.text);
        } else {
          this._pendingTranscription = msg.text;
        }
      } else if (msg.error) {
        console.error('[WHISPER]', 'Server error:', msg.error);
            }
        }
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
