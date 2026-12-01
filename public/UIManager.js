class UIManager {
    constructor({ onCopy, onClear, onAiRefine, onSettingsToggle, onSettingChange } = {}) {
        this.onCopy = onCopy;
        this.onClear = onClear;
        this.onAiRefine = onAiRefine;
        this.onSettingsToggle = onSettingsToggle;
        this.onSettingChange = onSettingChange;

        this.elements = this._cacheElements();
        this.settingsManager = new SettingsManager();
        this.uiStateManager = new UIStateManager(this.elements, this.settingsManager);
        this.fullscreenManager = new FullscreenManager(this.elements);
        this.quoteManager = new QuoteManager(this.elements);

        this._bindEvents();
        this._applySettingsToUI();
        this._startClock();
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
            aiBtn: document.getElementById('aiBtn'),
            toast: document.getElementById('toast'),
            bottomBar: document.getElementById('bottom-bar'),
            quoteDisplay: document.getElementById('quote-display'),
            settingsPanel: document.getElementById('settings-panel'),
            scrollToggle: document.getElementById('scroll-toggle'),
            reverseScrollToggle: document.getElementById('reverse-scroll-toggle'),
            horizontalScrollToggle: document.getElementById('horizontal-scroll-toggle'),
            pinchZoomToggle: document.getElementById('pinch-zoom-toggle'),
            autohideBarToggle: document.getElementById('autohide-bar-toggle'),
            waveform: document.getElementById('waveform'),
            sensitivitySensitive: document.getElementById('sensitivity-sensitive'),
            sensitivityNormal: document.getElementById('sensitivity-normal'),
            sensitivityPrecision: document.getElementById('sensitivity-precision'),
            fullscreenBtn: document.getElementById('fullscreenBtn'),
      recTimer: document.getElementById('recTimer'),
            clockTime: document.getElementById('clockTime'),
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

        if (elements.aiBtn) {
            elements.aiBtn.addEventListener('click', () => {
                if (this.onAiRefine) this.onAiRefine();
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

    replaceDictationText(text) {
        this.uiStateManager.replaceDictationText(text);
    }

    setAiBusy(busy) {
        if (this.elements.aiBtn) {
            this.elements.aiBtn.classList.toggle('busy', !!busy);
            this.elements.aiBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
        }
    }

    statusDotSet(state) {
        const dot = this.elements.statusDot;
        if (!dot) return;
        dot.classList.remove('connected', 'listening', 'refining', 'error', 'selecting');
        dot.classList.add(state);
    }

    showToast(msg, type = 'error', action = null) {
        const toast = this.elements.toast || document.getElementById('toast');
        if (!toast) return;
        toast.textContent = '';
        const label = document.createElement('span');
        label.textContent = msg;
        toast.appendChild(label);
        if (action && action.label && typeof action.onClick === 'function') {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'toast-action';
            button.textContent = action.label;
            button.addEventListener('click', () => {
                action.onClick();
                toast.classList.remove('show');
                setTimeout(() => { toast.style.display = 'none'; }, 200);
            });
            toast.appendChild(button);
        }
        toast.className = 'toast ' + type;
        toast.style.display = 'block';
        void toast.offsetHeight; // force reflow
        toast.classList.add('show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => { toast.style.display = 'none'; }, 200);
        }, 3000);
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

    // Bottom-left clock: always shows Caracas time (UTC-4, no DST) regardless
    // of the device's own timezone or locale settings.
    _startClock() {
        if (!this.elements.clockTime) return;
        const fmt = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'America/Caracas',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        });
        const update = () => {
            // Some engines without hourCycle support render midnight as "24:xx".
            const value = fmt.format(new Date()).replace(/^24:/, '00:');
            if (value !== this.elements.clockTime.textContent) {
                this.elements.clockTime.textContent = value;
            }
        };
        update();
        setInterval(update, 1000);
    }
}

// Expose to global scope
if (typeof window !== 'undefined') {
    window.UIManager = UIManager;
}