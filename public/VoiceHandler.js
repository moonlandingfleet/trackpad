class VoiceHandler {
  constructor({ isSpanish = false, onResult, onInterimResult, onStart, onEnd, onError, onListeningChange, onVolumeUpdate }) {
    this.isSpanish = isSpanish;
    this.onResult = onResult;
    this.onInterimResult = onInterimResult;
    this.onStart = onStart;
    this.onEnd = onEnd;
    this.onError = onError;
    this.onListeningChange = onListeningChange;
    this.onVolumeUpdate = onVolumeUpdate;

    this.recognition = null;
    this.isListening = false;
    this._manualStop = false;
    this._lastActivityTime = 0;
    this._silenceTimer = null;
    this._lastTranscript = '';
    this._committed = false;
    this._restartCount = 0;
    this._volumePulse = 0;
    this._pulseDecayId = null;

    this.audioContext = null;
    this.analyser = null;
    this.stream = null;
  }

  init() {
    const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
    if (!SR) {
      console.error('[VOICE]', 'No SpeechRecognition — use Chrome/Edge!');
      alert('Speech recognition only works in Chrome or Edge!');
      return false;
    }

    try {
      this.recognition = new SR();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = this.isSpanish ? CONFIG.VOICE.LANG_ES : CONFIG.VOICE.LANG_EN;
      this.recognition.maxAlternatives = 1;

      this.recognition.onstart = () => {
        console.log('[VOICE]', 'RECOGNITION STARTED');
        this.isListening = true;
        this._manualStop = false;
        this._bumpActivity();
        this._startSilenceTimer();
        this._startPulseDecay();
        if (this.onListeningChange) this.onListeningChange(true);
        if (this.onStart) this.onStart();
      };

      this.recognition.onaudiostart = () => {
        console.log('[VOICE]', 'AUDIO CAPTURE STARTED');
        this._bumpActivity();
      };

      this.recognition.onaudioend = () => {
        console.log('[VOICE]', 'AUDIO CAPTURE ENDED');
      };

      this.recognition.onsoundstart = () => {
        this._bumpActivity();
        this._volumePulse = 0.5;
        if (this.onVolumeUpdate) this.onVolumeUpdate(0.5);
      };

      this.recognition.onspeechstart = () => {
        console.log('[VOICE]', 'SPEECH DETECTED');
        this._bumpActivity();
        this._volumePulse = 0.75;
        if (this.onVolumeUpdate) this.onVolumeUpdate(0.75);
      };

      this.recognition.onspeechend = () => {
        console.log('[VOICE]', 'SPEECH ENDED');
      };

      this.recognition.onresult = (event) => {
        this._bumpActivity();

        let interimTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0].transcript.trim();

          if (result.isFinal) {
            if (transcript && this.onResult) {
              console.log('[VOICE]', 'FINAL SEGMENT:', transcript);
              this.onResult(transcript);
            }
          } else {
            interimTranscript += result[0].transcript;
          }
        }

        // The remaining unfinalized text
        this._lastTranscript = interimTranscript;

        if (this.onInterimResult) {
          this.onInterimResult(this._lastTranscript);
        }

        // Temporary visual kick until analyzer takes over
        this._volumePulse = 1.0;
        if (this.onVolumeUpdate) this.onVolumeUpdate(1.0);
      };

      this.recognition.onerror = (event) => {
        console.error('[VOICE]', 'ERROR:', event.error);

        if (event.error === 'not-allowed') {
          console.error('[VOICE]', 'MIC DENIED');
          this._commitAndStop();
          return;
        }
        if (event.error === 'network') {
          console.error('[VOICE]', 'NETWORK ERROR');
          this._commitAndStop();
          return;
        }
        if (event.error === 'no-speech') {
          this._bumpActivity();
          return;
        }
      };

      this.recognition.onend = () => {
        console.log('[VOICE]', 'ENDED | isListening:', this.isListening, '| manualStop:', this._manualStop, '| restarts:', this._restartCount, '| segment:', JSON.stringify(this._lastTranscript));
        this._clearSilenceTimer();

        if (this.isListening && !this._manualStop) {
          if (this._lastTranscript) {
            console.log('[VOICE]', 'SEGMENT COMMIT:', JSON.stringify(this._lastTranscript));
            this._commitSegment();
          }
          this._restartCount++;
          if (this._restartCount <= 5) {
            console.log('[VOICE]', 'Restarting (attempt', this._restartCount, ')...');
            setTimeout(() => {
              if (!this.isListening || this._manualStop) return;
              try {
                this.recognition.lang = this.isSpanish ? CONFIG.VOICE.LANG_ES : CONFIG.VOICE.LANG_EN;
                this.recognition.start();
              } catch (e) {
                console.error('[VOICE]', 'Restart failed:', e.message);
                this._commitAndStop();
              }
            }, 200);
          } else {
            console.log('[VOICE]', 'Too many restarts — committing and stopping');
            this._commitAndStop();
          }
        } else {
          this._commitAndStop();
        }
      };

      console.log('[VOICE]', 'INIT OK — VoiceHandler v25');
      return true;
    } catch (error) {
      console.error('[VOICE]', 'INIT ERROR:', error);
      alert('Speech recognition init error: ' + error.message);
      return false;
    }
  }

  _bumpActivity() {
    this._lastActivityTime = Date.now();
    this._restartCount = 0;
  }

  _commitSegment() {
    const text = this._lastTranscript.trim();
    if (!text) return;
    this._lastTranscript = '';
    if (this.onResult) this.onResult(text);
  }

  _commitAndStop() {
    if (this._committed) return;
    this._committed = true;
    console.log('[VOICE]', 'FINAL COMMIT:', JSON.stringify(this._lastTranscript));

    if (this._lastTranscript) {
      if (this.onResult) this.onResult(this._lastTranscript);
      this._lastTranscript = '';
      if (this.onInterimResult) this.onInterimResult('');
    }

    this.isListening = false;
    this._clearSilenceTimer();
    this._stopPulseDecay();
    this._stopAudioAnalyzer();
    if (this.onVolumeUpdate) this.onVolumeUpdate(0);
    if (this.onListeningChange) this.onListeningChange(false);
    if (this.onEnd) this.onEnd();
  }

  start() {
    if (!this.recognition) return;
    if (this.isListening) return;

    this._lastTranscript = '';
    this._lastActivityTime = Date.now();
    this._manualStop = false;
    this._committed = false;
    this._restartCount = 0;
    this._setupAudioAnalyzer();
    try {
      this.recognition.lang = this.isSpanish ? CONFIG.VOICE.LANG_ES : CONFIG.VOICE.LANG_EN;
      this.recognition.start();
    } catch (e) {
      console.error('[VOICE]', 'START FAILED:', e.message);
      if (e.name === 'InvalidStateError') {
        try { this.recognition.stop(); } catch (_) {}
        setTimeout(() => {
          try { this.recognition.start(); } catch (_) {}
        }, 300);
      }
    }
  }

  stop() {
    this._manualStop = true;
    this._clearSilenceTimer();
    if (this.recognition) {
      try { this.recognition.stop(); } catch (_) {}
    }
  }

  toggle() {
    if (this.isListening) {
      this.stop();
    } else {
      this.start();
    }
  }

  setSpanish(isSpanish) {
    this.isSpanish = isSpanish;
    if (this.recognition) {
      this.recognition.lang = isSpanish ? CONFIG.VOICE.LANG_ES : CONFIG.VOICE.LANG_EN;
    }
  }

  destroy() {
    this.stop();
    this.recognition = null;
  }

  async _setupAudioAnalyzer() {
    if (this.audioContext) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;

      this.audioContext = new AudioContext();
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume().catch(() => {});
      }
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const source = this.audioContext.createMediaStreamSource(this.stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);

      const bufferLength = this.analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const update = () => {
        if (!this.isListening) return;
        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        const average = sum / bufferLength;
        // Normalize 0-255 range to 0.0-1.0 with a slight boost for visibility
        const volume = Math.min(average / 100, 1.0); 
        
        if (this.onVolumeUpdate) {
          this.onVolumeUpdate(volume);
        }
        requestAnimationFrame(update);
      };
      update();
    } catch (e) {
      console.warn('[VOICE] Audio analyzer failed:', e);
    }
  }

  _stopAudioAnalyzer() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.audioContext) {
      if (this.audioContext.state !== 'closed') {
        this.audioContext.close().catch(() => {});
      }
      this.audioContext = null;
    }
    this.analyser = null;
  }

  _startPulseDecay() {
    this._stopPulseDecay();
    this._pulseDecayId = setInterval(() => {
      if (this._volumePulse > 0.01) {
        this._volumePulse *= 0.88;
      } else {
        this._volumePulse = 0;
      }
      if (this.onVolumeUpdate) this.onVolumeUpdate(this._volumePulse);
    }, 50);
  }

  _stopPulseDecay() {
    if (this._pulseDecayId) {
      clearInterval(this._pulseDecayId);
      this._pulseDecayId = null;
    }
    this._volumePulse = 0;
  }

  _startSilenceTimer() {
    this._clearSilenceTimer();
    this._silenceTimer = setInterval(() => {
      if (!this.isListening || this._manualStop) {
        this._clearSilenceTimer();
        return;
      }
      const elapsed = Date.now() - this._lastActivityTime;
      if (elapsed > CONFIG.VOICE.SILENCE_TIMEOUT) {
        console.log('[VOICE]', 'SILENCE TIMEOUT (' + Math.round(elapsed / 1000) + 's since last activity)');
        this._clearSilenceTimer();
        this.stop();
      }
    }, 500);
  }

  _clearSilenceTimer() {
    if (this._silenceTimer) {
      clearInterval(this._silenceTimer);
      this._silenceTimer = null;
    }
  }
}

if (typeof window !== 'undefined') {
  window.VoiceHandler = VoiceHandler;
}
