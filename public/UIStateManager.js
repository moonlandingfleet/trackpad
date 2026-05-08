class UIStateManager {
    constructor(elements, settingsManager) {
        this.elements = elements;
        this.settingsManager = settingsManager;
        this.isListening = false;
        this._finalText = '';
        this._interimText = '';
        this._init();
    }

    _init() {
        this._syncFinalText();
        this.updateBottomBarVisibility();
    }

    _syncFinalText() {
        if (this.elements.dictationBox) {
            this._finalText = this.elements.dictationBox.value || '';
        }
    }

    _renderText() {
        if (!this.elements.dictationBox) return;
        const finalPart = this._finalText.trim();
        const interimPart = this._interimText.trim();
        this.elements.dictationBox.value = finalPart
            ? (interimPart ? finalPart + ' ' + interimPart : finalPart)
            : interimPart;
    }

    updateBottomBarVisibility(dictationText = '', isListening = null) {
        const bottomBar = this.elements.bottomBar;
        if (!bottomBar) return;
        const shouldShow = this._shouldShowBottomBar(dictationText, isListening);
        if (shouldShow) {
            bottomBar.classList.remove('hidden');
        } else {
            bottomBar.classList.add('hidden');
        }
    }

    _shouldShowBottomBar(dictationText, isListening) {
        if (this.settingsManager) {
            const settings = this.settingsManager.getSettings();
            if (!settings.isAutoHideBar) return true;
        }
        const text = dictationText || this._finalText;
        const hasText = text && text.trim().length > 0;
        const listening = isListening !== null ? isListening : this.isListening;
        return hasText || listening;
    }

    setConnectionStatus(connected) {
        if (this.elements.statusDot) {
            if (connected) {
                this.elements.statusDot.classList.add('connected');
            } else {
                this.elements.statusDot.classList.remove('connected');
            }
        }
    }

    setListeningStatus(listening) {
        this.isListening = listening;
        if (this.elements.pttBtn) {
            if (listening) {
                this.elements.pttBtn.classList.add('listening');
            } else {
                this.elements.pttBtn.classList.remove('listening');
            }
        }
        if (this.elements.bottomBar) {
            if (listening) {
                this.elements.bottomBar.classList.remove('hidden');
                this.elements.bottomBar.classList.add('recording');
            } else {
                this.elements.bottomBar.classList.remove('recording');
                this._resetBarBorder();
            }
        }
        if (!listening) {
            this._renderText();
        }
        this.updateBottomBarVisibility();
        if (!listening && this.elements.dictationBox) {
            this.elements.dictationBox.scrollTop = this.elements.dictationBox.scrollHeight;
        }
    }

    setInterimText(text) {
        if (!this.elements.dictationBox) return;
        const finalPart = this._finalText.trim();
        const interimPart = text.trim();
        this.elements.dictationBox.value = finalPart
            ? (interimPart ? finalPart + ' ' + interimPart : finalPart)
            : interimPart;
        this.elements.dictationBox.scrollTop = this.elements.dictationBox.scrollHeight;
    }

  setDictationText(text) {
    const trimmed = text.trim();
    if (trimmed) {
      this._finalText = this._finalText.trim()
        ? this._finalText.trim() + ' ' + trimmed
        : trimmed;
    } else {
      this._finalText = '';
    }
    this._interimText = '';
    this._renderText();
    this.updateBottomBarVisibility();
    if (this.elements.dictationBox) {
      this.elements.dictationBox.scrollTop = this.elements.dictationBox.scrollHeight;
    }
  }

  setAudioVolume(volume) {
    const bar = this.elements.bottomBar;
    if (!bar) return;
    if (!this.isListening) {
      this._resetBarBorder();
      return;
    }
    const v = Math.min(Math.max(volume, 0), 1);
    if (v < 0.005) {
      bar.style.boxShadow = '';
      return;
    }
    const blur = (8 + v * 60).toFixed(0);
    const spread = (v * 12).toFixed(0);
    const alpha = (0.05 + v * 0.6).toFixed(2);
    const innerBlur = (4 + v * 20).toFixed(0);
    const innerAlpha = (0.02 + v * 0.2).toFixed(2);
    bar.style.boxShadow = `0 0 ${blur}px ${spread}px rgba(255,255,255,${alpha}), inset 0 0 ${innerBlur}px rgba(255,255,255,${innerAlpha})`;
  }

    _resetBarBorder() {
        const bar = this.elements.bottomBar;
        if (!bar) return;
        bar.style.border = '';
        bar.style.boxShadow = '';
    }

    clearDictation() {
        if (this.elements.dictationBox) {
            this._finalText = '';
            this._interimText = '';
            this.elements.dictationBox.value = '';
            this.updateBottomBarVisibility();
        }
    }

    getDictationText() {
        return this._finalText || (this.elements.dictationBox ? this.elements.dictationBox.value : '');
    }

    toggleSettingsPanel() {
        const panel = this.elements.settingsPanel;
        if (!panel) return;
        const isHidden = panel.style.display === 'none' || panel.style.display === '';
        panel.style.display = isHidden ? 'block' : 'none';
    }
}

if (typeof window !== 'undefined') {
    window.UIStateManager = UIStateManager;
}
