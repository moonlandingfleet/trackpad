class UIStateManager {
  constructor(elements, settingsManager) {
    this.elements = elements;
    this.settingsManager = settingsManager;
    this.isListening = false;
    this._finalText = '';
    this._interimText = '';
    this._recTimerInterval = null;
    this._recStartTime = 0;
    this._recMaxMs = (typeof CONFIG !== 'undefined' && CONFIG.VOICE && CONFIG.VOICE.MAX_DURATION_MS) || 180000;
    this._init();
  }

    _toggleHasText() {
    const wrap = this.elements.dictationBox ? this.elements.dictationBox.parentElement : null;
    if (!wrap) return;
    const hasText = this._finalText.trim().length > 0;
    wrap.classList.toggle('has-text', hasText);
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
    const dictationWrap = this.elements.dictationBox ? this.elements.dictationBox.parentElement : null;
    if (this.elements.bottomBar) {
      if (listening) {
        this.elements.bottomBar.classList.remove('hidden');
        this.elements.bottomBar.classList.add('recording');
      } else {
        this.elements.bottomBar.classList.remove('recording');
      }
    }
    if (dictationWrap) {
      if (listening) {
        dictationWrap.classList.add('recording');
      } else {
        dictationWrap.classList.remove('recording');
      }
    }
    if (listening) {
      this._startRecTimer();
    } else {
      this._stopRecTimer();
    }
    if (!listening) {
      this._renderText();
    }
    this.updateBottomBarVisibility();
    if (!listening && this.elements.dictationBox) {
      this.elements.dictationBox.scrollTop = this.elements.dictationBox.scrollHeight;
    }
  }

    _startRecTimer() {
    if (this._recTimerInterval) {
      clearInterval(this._recTimerInterval);
      this._recTimerInterval = null;
    }
    this._recStartTime = Date.now();
    const timer = this.elements.recTimer;
    if (!timer) return;
    timer.classList.add('active');
    timer.classList.remove('warning');
    this._updateRecTimerDisplay();
    this._recTimerInterval = setInterval(() => this._updateRecTimerDisplay(), 250);
  }

  _stopRecTimer() {
    if (this._recTimerInterval) {
      clearInterval(this._recTimerInterval);
      this._recTimerInterval = null;
    }
    const timer = this.elements.recTimer;
    if (timer) {
      timer.classList.remove('active', 'warning');
    }
  }

  _updateRecTimerDisplay() {
    const elapsed = Date.now() - this._recStartTime;
    const remaining = Math.max(0, this._recMaxMs - elapsed);
    const timer = this.elements.recTimer;
    if (!timer) return;
    timer.textContent = this._formatTime(remaining);
    if (remaining <= 30000) {
      timer.classList.add('warning');
    } else {
      timer.classList.remove('warning');
    }
  }

  _formatTime(ms) {
    const totalSec = Math.ceil(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return min + ':' + (sec < 10 ? '0' : '') + sec;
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
      const current = this._finalText.trim();
      if (current && trimmed.startsWith(current)) {
        const suffix = trimmed.substring(current.length).trim();
        if (suffix) {
          this._finalText = current + ' ' + suffix;
        }
      } else {
        this._finalText = current ? current + ' ' + trimmed : trimmed;
      }
    }
    this._interimText = '';
    this._renderText();
    this._toggleHasText();
    this.updateBottomBarVisibility();
    if (this.elements.dictationBox) {
      this.elements.dictationBox.scrollTop = this.elements.dictationBox.scrollHeight;
    }
  }

  // Used by AI refinement: swap the whole transcript instead of appending.
  replaceDictationText(text) {
    if (!this.elements.dictationBox) return;
    this._finalText = (text || '').trim();
    this._interimText = '';
    this._renderText();
    this._toggleHasText();
    this.updateBottomBarVisibility();
    if (this.elements.dictationBox) {
      this.elements.dictationBox.scrollTop = this.elements.dictationBox.scrollHeight;
    }
  }

  clearDictation() {
    if (this.elements.dictationBox) {
      this._finalText = '';
      this._interimText = '';
      this.elements.dictationBox.value = '';
      this._toggleHasText();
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
