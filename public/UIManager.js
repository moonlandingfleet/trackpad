class UIManager {
    constructor({ onCopy, onClear, onSettingsToggle, onSettingChange } = {}) {
        this.onCopy = onCopy;
        this.onClear = onClear;
        this.onSettingsToggle = onSettingsToggle;
        this.onSettingChange = onSettingChange;

        this.elements = this._cacheElements();
        this.settingsManager = new SettingsManager();
        this.uiStateManager = new UIStateManager(this.elements, this.settingsManager);
        this.fullscreenManager = new FullscreenManager(this.elements);
        this.quoteManager = new QuoteManager(this.elements);

        this._bindEvents();
        this._applySettingsToUI();
    }

    _cacheElements() {
        return {
            statusDot: document.getElementById('status-dot'),
            trackpad: document.getElementById('trackpad'),
            settingsBtn: document.getElementById('settingsBtn'),
            pttBtn: document.getElementById('pttBtn'),
            dictationBox: document.getElementById('dictationBox'),
            copyBtn: document.getElementById('copyBtn'),
            clearBtn: document.getElementById('clearBtn'),
            bottomBar: document.getElementById('bottom-bar'),
            quoteDisplay: document.getElementById('quote-display'),
            settingsPanel: document.getElementById('settings-panel'),
            scrollToggle: document.getElementById('scroll-toggle'),
            reverseScrollToggle: document.getElementById('reverse-scroll-toggle'),
            horizontalScrollToggle: document.getElementById('horizontal-scroll-toggle'),
            pinchZoomToggle: document.getElementById('pinch-zoom-toggle'),
            spanishToggle: document.getElementById('spanish-toggle'),
            autohideBarToggle: document.getElementById('autohide-bar-toggle'),
            waveform: document.getElementById('waveform'),
            sensitivitySensitive: document.getElementById('sensitivity-sensitive'),
            sensitivityNormal: document.getElementById('sensitivity-normal'),
            sensitivityPrecision: document.getElementById('sensitivity-precision'),
            fullscreenBtn: document.getElementById('fullscreenBtn'),
      recTimer: document.getElementById('recTimer'),
        };
    }

    _applySettingsToUI() {
        this.settingsManager.applySettingsToUI(this.elements);
    }

    _bindEvents() {
        const { elements } = this;

        if (elements.settingsBtn) {
            elements.settingsBtn.addEventListener('click', () => {
                this.uiStateManager.toggleSettingsPanel();
                if (this.onSettingsToggle) this.onSettingsToggle();
            });
        }

        if (elements.copyBtn) {
            elements.copyBtn.addEventListener('click', () => {
                if (this.onCopy) this.onCopy();
            });
        }

        if (elements.clearBtn) {
            elements.clearBtn.addEventListener('click', () => {
                this.uiStateManager.clearDictation();
                if (this.onClear) this.onClear();
            });
        }

        if (elements.dictationBox) {
            elements.dictationBox.addEventListener('input', () => {
                this.uiStateManager.updateBottomBarVisibility();
            });
        }

        document.addEventListener('click', (e) => {
            const panel = elements.settingsPanel;
            if (panel && panel.style.display === 'block') {
                if (!panel.contains(e.target) && e.target !== elements.settingsBtn && !e.target.closest('#settingsBtn')) {
                    panel.style.display = 'none';
                }
            }
        });

        this.settingsManager.bindToggle(elements.scrollToggle, 'isScrollEnabled', this.onSettingChange);
        this.settingsManager.bindToggle(elements.reverseScrollToggle, 'isReverseScroll', this.onSettingChange);
        this.settingsManager.bindToggle(elements.horizontalScrollToggle, 'isHorizontalScrollEnabled', this.onSettingChange);
        this.settingsManager.bindToggle(elements.pinchZoomToggle, 'isPinchZoomEnabled', this.onSettingChange);
        this.settingsManager.bindToggle(elements.spanishToggle, 'isSpanish', this.onSettingChange);
        this.settingsManager.bindToggle(elements.autohideBarToggle, 'isAutoHideBar', this.onSettingChange);

        const radios = [
            elements.sensitivitySensitive,
            elements.sensitivityNormal,
            elements.sensitivityPrecision,
        ];
        this.settingsManager.bindRadios(radios, this.onSettingChange);
    }

    setConnectionStatus(connected) {
        this.uiStateManager.setConnectionStatus(connected);
    }

    setListeningStatus(listening) {
        this.uiStateManager.setListeningStatus(listening);
    }

    setDictationText(text) {
        this.uiStateManager.setDictationText(text);
    }

    clearDictation() {
        this.uiStateManager.clearDictation();
    }

    getDictationText() {
        return this.uiStateManager.getDictationText();
    }

    loadQuote() {
        this.quoteManager.loadQuote();
    }

    maybeRefreshQuote() {
        this.quoteManager.maybeRefreshQuote();
    }

    toggleSettingsPanel() {
        this.uiStateManager.toggleSettingsPanel();
    }

    getSettings() {
        return this.settingsManager.getSettings();
    }
}

// Expose to global scope
if (typeof window !== 'undefined') {
    window.UIManager = UIManager;
}