class WhisperProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._targetSampleRate = 16000;
    this._nativeSampleRate = sampleRate;
    this._ratio = this._nativeSampleRate / this._targetSampleRate;
    this._filterState = 0;
    this._filterAlpha = this._calculateFilterAlpha(this._nativeSampleRate, this._targetSampleRate);
    this._phase = 0;
  }

  _calculateFilterAlpha(nativeRate, targetRate) {
    const cutoff = targetRate / 2;
    const rc = 1 / (2 * Math.PI * cutoff);
    const dt = 1 / nativeRate;
    return dt / (rc + dt);
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const samples = input[0];
    const filtered = new Float32Array(samples.length);

    for (let i = 0; i < samples.length; i++) {
      this._filterState = this._filterState + this._filterAlpha * (samples[i] - this._filterState);
      filtered[i] = this._filterState;
    }

    if (this._ratio === 1) {
      this.port.postMessage({ samples: filtered });
      return true;
    }

    const outputLength = Math.floor((filtered.length + this._phase) / this._ratio);
    const output = new Float32Array(outputLength);
    let outIdx = 0;
    let pos = this._phase;

    while (pos < filtered.length && outIdx < outputLength) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = filtered[idx];
      const s1 = idx + 1 < filtered.length ? filtered[idx + 1] : s0;
      output[outIdx] = s0 + frac * (s1 - s0);
      outIdx++;
      pos += this._ratio;
    }

    this._phase = pos - Math.floor(pos);

    this.port.postMessage({ samples: output });
    return true;
  }
}

registerProcessor('whisper-processor', WhisperProcessor);
