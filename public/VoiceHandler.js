class VoiceHandler {
  constructor({ wsClient, onResult, onStart, onEnd, onError, onListeningChange, onFrequencyData, onVADStatus }) {
    this.wsClient = wsClient;
    this.onResult = onResult;
    this.onStart = onStart;
    this.onEnd = onEnd;
    this.onError = onError;
    this.onListeningChange = onListeningChange;
    this.onFrequencyData = onFrequencyData;
    this.onVADStatus = onVADStatus;

    this.whisperEngine = null;
    this.isListening = false;
  }

  init() {
    const hasMic = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    if (!hasMic) {
      console.error('[VOICE]', 'No microphone access available');
      // Insecure-origin case (phone over plain-HTTP WiFi): show the
      // explanatory banner instead of a bare alert.
      if (window.showMicBanner) window.showMicBanner();
      else alert('Microphone access is required for voice dictation.');
      return false;
    }
    console.log('[VOICE]', 'INIT OK — Whisper-only mode');
    return true;
  }

  start() {
    if (this.isListening) return;
    this.isListening = true;

    if (this.onListeningChange) this.onListeningChange(true);
    if (this.onStart) this.onStart();

  this.whisperEngine = new WhisperEngine({
      language: 'en',
      onResult: (text) => {
        console.log('[VOICE]', 'WHISPER RESULT:', text);
        if (this.onResult) this.onResult(text);
      },
      onStart: () => {
        console.log('[VOICE]', 'Whisper capture started');
      },
      onEnd: () => {
        console.log('[VOICE]', 'Whisper capture ended — auto-stop');
        if (this.isListening) this.stop();
      },
      onError: (err) => {
        console.error('[VOICE]', 'Whisper error:', err);
        if (this.onError) this.onError(err);
        if (this.isListening) this.stop();
      },
      onFrequencyData: (data) => {
        if (this.onFrequencyData) this.onFrequencyData(data);
      },
      onVADStatus: (isSpeech, level) => {
        if (this.onVADStatus) this.onVADStatus(isSpeech, level);
      },
      wsClient: this.wsClient,
    });
    this.whisperEngine.start();
  }

  stop() {
    if (!this.isListening) return;
    this.isListening = false;

    if (this.whisperEngine) {
      this.whisperEngine.stop();
      this.whisperEngine = null;
    }

    if (this.onListeningChange) this.onListeningChange(false);
    if (this.onEnd) this.onEnd();
  }

  toggle() {
    if (this.isListening) {
      this.stop();
    } else {
      this.start();
    }
  }

  destroy() {
    this.stop();
  }
}

if (typeof window !== 'undefined') {
  window.VoiceHandler = VoiceHandler;
}
