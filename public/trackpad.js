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
    this._aiRefineBusy = false;
    this._aiRefinePending = false;
    this._refineUndoText = null;
    }
    start() {
        console.log(CONFIG.LOG.APP_PREFIX, 'STARTING');

        this.ui = new UIManager({
            onCopy: () => this._handleCopy(),
            onClear: () => this._handleClear(),
            onAiRefine: () => this._handleAiRefine(),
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
                // A dropped tablet must never leave a held left button on the PC.
                if (this.touchHandler) this.touchHandler.cancelHoldSelect();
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
            onZoom: (steps) => {
              // Pinch zoom: send Ctrl+scroll (works in browsers, image viewers, etc.)
              // TouchHandler accumulates fractional steps; only whole notches cross the wire.
              this.wsClient.send({ type: 'scroll', dy: steps, control: true });
              this._log('[ZOOM]', 'steps:', steps);
            },
            onClick: (button) => {
                this.wsClient.send({ type: 'click', button });
            },
            onSelectStart: () => {
                this.ui.statusDotSet('selecting');
                this.wsClient.send({ type: 'mousedown', button: 'left' });
            },
            onSelectEnd: () => {
                this._restoreStatusDot();
                this.wsClient.send({ type: 'mouseup', button: 'left' });
            },
        });

        this.touchHandler.attach(this.ui.elements.trackpad);
        window.addEventListener('blur', () => {
            if (this.touchHandler) this.touchHandler.cancelHoldSelect();
        });

        if (this.ui.elements.waveform) {
            this.waveformRenderer = new WaveformRenderer(this.ui.elements.waveform);
        }

        this.voiceHandler = new VoiceHandler({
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
                this.ui.statusDotSet('listening');
                if (this.waveformRenderer) this.waveformRenderer.start();
            },
      onEnd: () => {
        this._log('[VOICE]', 'onEnd callback');
        this.ui.setListeningStatus(false);
        this.ui.statusDotSet('connected');
        if (this.waveformRenderer) this.waveformRenderer.stop();
        if (this._pendingTranscription) {
          this.ui.setDictationText(this._pendingTranscription);
          this._pendingTranscription = null;
        }
      },
            onError: (err) => {
                this._log('[VOICE]', 'onError callback:', err);
                console.error(CONFIG.LOG.VOICE_PREFIX, 'Error:', err);
                this.ui.showToast('Voice error — check logs', 'error');
                this.ui.statusDotSet('error');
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
            ((window.TouchHandler && window.TouchHandler.BUILD) || 'PRE-V42 (STALE CACHE!)'));
    }

    _log(...args) {
        if (this._remoteLog) {
            try { this._remoteLog(...args); } catch (_) {}
        }
    }
    _restoreStatusDot() {
        if (!this.ui) return;
        if (this.voiceHandler && this.voiceHandler.isListening) {
            this.ui.statusDotSet('listening');
        } else if (this._aiRefineBusy) {
            this.ui.statusDotSet('refining');
        } else if (this.wsClient && this.wsClient.isConnected) {
            this.ui.statusDotSet('connected');
        } else if (this.ui.elements.statusDot) {
            this.ui.elements.statusDot.classList.remove('selecting');
        }
    }
    _handleCopy() {
        const text = this.ui.getDictationText().trim();
        if (!text) return;

        navigator.clipboard.writeText(text)
            .then(() => {
                this._log('[COPY]', 'Copied to clipboard');
                this.ui.showToast('Copied to clipboard ✓', 'info');
            })
            .catch(e => {
                console.error(CONFIG.LOG.COPY_PREFIX, 'Error:', e);
                this.ui.showToast('Copy failed — clipboard blocked', 'error');
            });

        this.wsClient.send({
            type: 'clipboard',
            action: 'inject',
            content: text,
        });
    }

  _handleClear() {
        if (this._aiRefineBusy) {
            // Discard the in-flight refinement so its result won't repopulate the box.
            this._aiRefinePending = false;
        }
      this._refineUndoText = null;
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

    if (msg.type === 'ai_refine_result') {
      this._aiRefineBusy = false;
      this._aiRefinePending = false;
      this.ui.setAiBusy(false);
      // Surface error/toast and status dot to user — never silently swallow
      if (msg.fallback === 'raw') {
        this._log('[AI]', 'Refine fallback to raw transcript');
        this.ui.setDictationText(msg.text || '');
        const previous = this._refineUndoText;
        this._refineUndoText = null;
        this.ui.showToast(msg.error || 'Refine failed — showing raw text', 'warn', previous ? {
            label: 'Undo',
            onClick: () => this.ui.replaceDictationText(previous),
        } : null);
        this.ui.statusDotSet('error');
        return;
      }
      if (!this._aiRefinePending) {
        this._log('[AI]', 'Refine result ignored (box cleared)');
        return;
      }
      this._aiRefinePending = false;
      if (msg.text) {
        this._log('[AI]', 'Refined text applied');
        const previous = this._refineUndoText;
        this._refineUndoText = (this.ui.getDictationText() || '').trim();
        this.ui.replaceDictationText(msg.text);
        this.ui.statusDotSet('connected');
        this._flashBar();
        if (previous && previous !== msg.text.trim()) {
            this.ui.showToast('AI refine applied', 'info', {
                label: 'Undo',
                onClick: () => {
                    this.ui.replaceDictationText(previous);
                    this._refineUndoText = null;
                    this._log('[AI]', 'Refine undone');
                },
            });
        }
      } else {
        this._log('[AI]', 'Refine failed:', msg.error || 'unknown error');
        this.ui.showToast(msg.error || 'Refine failed', 'error');
        this.ui.statusDotSet('error');
      }
    }
    }

  _handleAiRefine() {
    if (this._aiRefineBusy) return;
    const text = (this.ui.getDictationText() || '').trim();
    if (!text) return;
    this._aiRefineBusy = true;
    this._aiRefinePending = true;
    this._refineUndoText = text;
    this.ui.setAiBusy(true);
    this.ui.statusDotSet('refining');
    this._log('[AI]', 'Refining dictation text');
    this.wsClient.send({ type: 'ai_refine', text });
  }

  // One-shot green border flash on the dictation bar — 'refine worked'.
  _flashBar() {
    const bar = this.ui.elements.bottomBar;
    if (!bar) return;
    bar.classList.remove('flash-ok');
    void bar.offsetWidth; // restart animation
    bar.classList.add('flash-ok');
    setTimeout(() => bar.classList.remove('flash-ok'), 1000);
  }

    _startQuoteRefresh() {
        this.ui.loadQuote();
        this.quoteRefreshInterval = setInterval(() => {
            this.ui.maybeRefreshQuote();
        }, CONFIG.QUOTE.CHECK_INTERVAL);
    }

    destroy() {
        if (this.quoteRefreshInterval) clearInterval(this.quoteRefreshInterval);
        if (this.touchHandler) {
            this.touchHandler.cancelHoldSelect();
            this.touchHandler.detach(this.ui.elements.trackpad);
        }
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
