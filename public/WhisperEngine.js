class WhisperEngine {
  constructor({ language = 'en', onResult, onStart, onEnd, onError, onFrequencyData, wsClient, onVADStatus }) {
    this.language = language;
    this.onResult = onResult;
    this.onStart = onStart;
    this.onEnd = onEnd;
    this.onError = onError;
    this.onFrequencyData = onFrequencyData;
    this.wsClient = wsClient;
    this.onVADStatus = onVADStatus;

    this.isListening = false;
    this.stream = null;
    this.audioContext = null;
    this.analyser = null;
    this.workletNode = null;
    this.source = null;
    this.buffer = [];
    this.targetSampleRate = 16000;
    this._frequencyInterval = null;

    this._useWorklet = true;
    this._processor = null;

    this._maxDurationMs = (typeof CONFIG !== 'undefined' && CONFIG.VOICE && CONFIG.VOICE.MAX_DURATION_MS) || 60000;
    this._startTime = 0;
    this._maxDurationTimer = null;

    this._vadSilenceStart = 0;
    this._vadHasSpeech = false;
    this._vadSpeechCount = 0;
    this._vadSilenceTimer = null;
    this._silenceTimeout = (typeof CONFIG !== 'undefined' && CONFIG.VOICE && CONFIG.VOICE.SILENCE_TIMEOUT) || 8000;
    this._volumeThreshold = (typeof CONFIG !== 'undefined' && CONFIG.VOICE && CONFIG.VOICE.VOLUME_THRESHOLD) || 10;
  }

  async start() {
    if (this.isListening) return;

    try {
      const constraints = {
        audio: {
          channelCount: 1,
          sampleRate: this.targetSampleRate,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioContext = new AudioCtx();
      this.source = this.audioContext.createMediaStreamSource(this.stream);

      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.6;

      this.buffer = [];
      this.isListening = true;
      this._vadHasSpeech = false;
      this._vadSilenceStart = 0;
      this._vadSpeechCount = 0;

      let workletLoaded = false;

      if (this._useWorklet && this.audioContext.audioWorklet) {
        try {
          await this.audioContext.audioWorklet.addModule('whisper-processor.worklet.js?v=2');
          this.workletNode = new AudioWorkletNode(this.audioContext, 'whisper-processor');
          this.workletNode.port.onmessage = (e) => {
            if (e.data.samples) {
              this.buffer.push(e.data.samples);
            }
          };
          this.source.connect(this.analyser);
          this.analyser.connect(this.workletNode);
          this.workletNode.connect(this.audioContext.destination);
          workletLoaded = true;
        } catch (e) {
          console.warn('[WHISPER]', 'AudioWorklet failed, falling back to ScriptProcessor:', e.message);
        }
      }

      if (!workletLoaded) {
        this._useWorklet = false;
        const bufferSize = 4096;
        this._processor = this.audioContext.createScriptProcessor(bufferSize, 1, 1);
        this._processor.onaudioprocess = (e) => this._onAudioProcess(e);
        this.source.connect(this.analyser);
        this.analyser.connect(this._processor);
        this._processor.connect(this.audioContext.destination);
      }

      this._startFrequencyPoll();
      this._startVAD();

      this._startTime = Date.now();
      this._maxDurationTimer = setTimeout(() => {
        console.log('[WHISPER]', 'Max recording duration reached — auto-stopping');
        this.stop();
      }, this._maxDurationMs);

      if (this.onStart) this.onStart();
      console.log('[WHISPER]', 'Engine started —', workletLoaded ? 'AudioWorklet' : 'ScriptProcessor fallback', '— buffering until stop()');
    } catch (e) {
      console.error('[WHISPER]', 'Start failed:', e.message);
      if (this.onError) this.onError(e);
    }
  }

  stop() {
    if (!this.isListening) return;
    this.isListening = false;

    if (this._maxDurationTimer) {
      clearTimeout(this._maxDurationTimer);
      this._maxDurationTimer = null;
    }
    if (this._vadSilenceTimer) {
      clearInterval(this._vadSilenceTimer);
      this._vadSilenceTimer = null;
    }

    this._finalizeAndSend();
    this._cleanup();
    if (this.onEnd) this.onEnd();
    console.log('[WHISPER]', 'Engine stopped — audio sent for transcription');
  }

  setLanguage(lang) {
    this.language = lang;
  }

  destroy() {
    this.stop();
  }

  _onAudioProcess(e) {
    const input = e.inputBuffer.getChannelData(0);
    const downsampled = this._downsample(input, this.audioContext.sampleRate, this.targetSampleRate);
    this.buffer.push(downsampled);
  }

  _startFrequencyPoll() {
    const freqData = new Uint8Array(this.analyser.frequencyBinCount);
    const poll = () => {
      if (!this.isListening) return;
      this.analyser.getByteFrequencyData(freqData);
      if (this.onFrequencyData) this.onFrequencyData(freqData);
      this._frequencyInterval = requestAnimationFrame(poll);
    };
    poll();
  }

  _startVAD() {
    const timeData = new Float32Array(this.analyser.fftSize);
    this._vadSilenceTimer = setInterval(() => {
      if (!this.isListening) return;

      this.analyser.getFloatTimeDomainData(timeData);
      let sumSquares = 0;
      for (let i = 0; i < timeData.length; i++) {
        sumSquares += timeData[i] * timeData[i];
      }
      const rms = Math.sqrt(sumSquares / timeData.length);
      const db = 20 * Math.log10(Math.max(rms, 1e-10));
      const normalized = Math.max(0, Math.min(255, (db + 60) * (255 / 60)));
      const isSpeech = normalized > this._volumeThreshold;

      if (this.onVADStatus) this.onVADStatus(isSpeech, normalized);

      if (isSpeech) {
        this._vadHasSpeech = true;
        this._vadSpeechCount++;
        this._vadSilenceStart = 0;
      } else if (this._vadHasSpeech && this._vadSpeechCount > 5) {
        if (this._vadSilenceStart === 0) {
          this._vadSilenceStart = Date.now();
        } else if (Date.now() - this._vadSilenceStart >= this._silenceTimeout) {
          console.log('[WHISPER]', 'VAD: silence timeout reached — auto-stopping');
          this.stop();
        }
      }
    }, 200);
  }

  _finalizeAndSend() {
    if (this.buffer.length === 0) return;

    const totalLength = this.buffer.reduce((sum, arr) => sum + arr.length, 0);
    const combined = new Float32Array(totalLength);
    let offset = 0;
    for (const arr of this.buffer) {
      combined.set(arr, offset);
      offset += arr.length;
    }
    this.buffer = [];

    const trimmed = this._trimSilence(combined);
    if (trimmed.length === 0) {
      console.log('[WHISPER]', 'No speech detected — skipping transcription');
      return;
    }

    const wav = this._encodeWAV(trimmed, this.targetSampleRate);
    this._sendAudio(wav);
  }

  _trimSilence(samples) {
    const windowSize = 800;
    const threshold = 0.008;
    let speechStart = -1;
    let speechEnd = -1;

    for (let i = 0; i < samples.length; i += windowSize) {
      const end = Math.min(i + windowSize, samples.length);
      let sumSq = 0;
      for (let j = i; j < end; j++) {
        sumSq += samples[j] * samples[j];
      }
      const rms = Math.sqrt(sumSq / (end - i));
      if (rms > threshold) {
        if (speechStart === -1) speechStart = i;
        speechEnd = end;
      }
    }

    if (speechStart === -1) return new Float32Array(0);

    const padMs = 150;
    const padSamples = Math.floor(this.targetSampleRate * padMs / 1000);
    const start = Math.max(0, speechStart - padSamples);
    const end = Math.min(samples.length, speechEnd + padSamples);

    return samples.slice(start, end);
  }

  _sendAudio(wavBuffer) {
    if (!this.wsClient || !this.wsClient.isConnected) {
      console.warn('[WHISPER]', 'Cannot send — WebSocket not connected');
      return;
    }

    console.log('[WHISPER]', 'Sending audio, size:', (wavBuffer.byteLength / 1024).toFixed(0), 'KB');

    const ws = this.wsClient.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const header = JSON.stringify({
        type: 'whisper_transcribe',
        language: this.language,
        audioSize: wavBuffer.byteLength,
      });
      const headerBytes = new TextEncoder().encode(header);
      const headerLenBuf = new ArrayBuffer(4);
      new DataView(headerLenBuf).setUint32(0, headerBytes.byteLength, true);

      const merged = new Uint8Array(4 + headerBytes.byteLength + wavBuffer.byteLength);
      merged.set(new Uint8Array(headerLenBuf), 0);
      merged.set(headerBytes, 4);
      merged.set(new Uint8Array(wavBuffer), 4 + headerBytes.byteLength);

      try {
        ws.send(merged.buffer);
        console.log('[WHISPER]', 'Sent as binary frame');
        return;
      } catch (e) {
        console.warn('[WHISPER]', 'Binary send failed, falling back to base64:', e.message);
      }
    }

    const base64 = this._arrayBufferToBase64(wavBuffer);
    this.wsClient.send({
      type: 'whisper_transcribe',
      language: this.language,
      audio: base64,
    });
    console.log('[WHISPER]', 'Sent as base64 fallback');
  }

  _downsample(buffer, fromRate, toRate) {
    if (fromRate === toRate) return new Float32Array(buffer);

    const cutoff = toRate / 2;
    const rc = 1 / (2 * Math.PI * cutoff);
    const dt = 1 / fromRate;
    const alpha = dt / (rc + dt);

    const filtered = new Float32Array(buffer.length);
    let state = 0;
    for (let i = 0; i < buffer.length; i++) {
      state = state + alpha * (buffer[i] - state);
      filtered[i] = state;
    }

    const ratio = fromRate / toRate;
    const newLength = Math.floor(filtered.length / ratio);
    const result = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = filtered[idx];
      const s1 = idx + 1 < filtered.length ? filtered[idx + 1] : s0;
      result[i] = s0 + frac * (s1 - s0);
    }
    return result;
  }

  _encodeWAV(samples, sampleRate) {
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = sampleRate * numChannels * bitsPerSample / 8;
    const blockAlign = numChannels * bitsPerSample / 8;
    const dataSize = samples.length * blockAlign;
    const bufferSize = 44 + dataSize;
    const arrayBuffer = new ArrayBuffer(bufferSize);
    const view = new DataView(arrayBuffer);

    this._writeString(view, 0, 'RIFF');
    view.setUint32(4, bufferSize - 8, true);
    this._writeString(view, 8, 'WAVE');
    this._writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    this._writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    let idx = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      idx += 2;
    }

    return arrayBuffer;
  }

  _writeString(view, offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  _arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 8192;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }

  _cleanup() {
    if (this._frequencyInterval) {
      cancelAnimationFrame(this._frequencyInterval);
      this._frequencyInterval = null;
    }
    if (this._maxDurationTimer) {
      clearTimeout(this._maxDurationTimer);
      this._maxDurationTimer = null;
    }
    if (this._vadSilenceTimer) {
      clearInterval(this._vadSilenceTimer);
      this._vadSilenceTimer = null;
    }
    if (this.workletNode) {
      try { this.workletNode.disconnect(); } catch (_) {}
      this.workletNode = null;
    }
    if (this._processor) {
      try { this._processor.disconnect(); } catch (_) {}
      this._processor = null;
    }
    if (this.source) {
      try { this.source.disconnect(); } catch (_) {}
      this.source = null;
    }
    if (this.analyser) {
      try { this.analyser.disconnect(); } catch (_) {}
      this.analyser = null;
    }
    if (this.audioContext) {
      try { this.audioContext.close().catch(() => {}); } catch (_) {}
      this.audioContext = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
  }
}

if (typeof window !== 'undefined') {
  window.WhisperEngine = WhisperEngine;
}
