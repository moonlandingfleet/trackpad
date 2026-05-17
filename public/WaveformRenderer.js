class WaveformRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.frequencyData = new Uint8Array(64);
    this.smoothedData = new Float32Array(64);
    this.peakData = new Float32Array(64);
    this.running = false;
    this._frameId = null;
    this._lastTime = 0;
    this._hasRoundRect = typeof this.ctx.roundRect === 'function';
    this._resize();
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = rect.width * (window.devicePixelRatio || 1);
    this.canvas.height = rect.height * (window.devicePixelRatio || 1);
    this.ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
  }

  start() {
    this.running = true;
    this.canvas.classList.add('active');
    this._resize();
    this.smoothedData.fill(0);
    this.peakData.fill(0);
    this._lastTime = performance.now();
    this._draw();
  }

  stop() {
    this.running = false;
    this.canvas.classList.remove('active');
    if (this._frameId) {
      cancelAnimationFrame(this._frameId);
      this._frameId = null;
    }
    const dpr = window.devicePixelRatio || 1;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  updateFrequencyData(data) {
    this.frequencyData = data;
  }

  _draw() {
    if (!this.running) return;
    this._frameId = requestAnimationFrame(() => this._draw());

    const now = performance.now();
    const dt = Math.min((now - this._lastTime) / 1000, 0.05);
    this._lastTime = now;

    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.width / dpr;
    const h = this.canvas.height / dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const barCount = this.frequencyData.length;
    if (barCount === 0) return;

    const attackSpeed = 18;
    const decaySpeed = 5;
    const peakFallSpeed = 0.4;

    if (this.smoothedData.length !== barCount) {
      this.smoothedData = new Float32Array(barCount);
      this.peakData = new Float32Array(barCount);
    }

    for (let i = 0; i < barCount; i++) {
      const target = this.frequencyData[i] / 255;
      if (target > this.smoothedData[i]) {
        this.smoothedData[i] += (target - this.smoothedData[i]) * Math.min(1, attackSpeed * dt);
      } else {
        this.smoothedData[i] += (target - this.smoothedData[i]) * Math.min(1, decaySpeed * dt);
      }
      if (this.smoothedData[i] > this.peakData[i]) {
        this.peakData[i] = this.smoothedData[i];
      } else {
        this.peakData[i] = Math.max(this.smoothedData[i], this.peakData[i] - peakFallSpeed * dt);
      }
    }

    const totalBarArea = w * 0.88;
    const barWidth = totalBarArea / barCount;
    const gap = Math.max(1, barWidth * 0.2);
    const drawWidth = Math.max(1, barWidth - gap);
    const maxBarH = h * 0.38;
    const minBarH = 1.5;
    const centerY = h / 2;
    const offsetX = (w - totalBarArea) / 2;
    const radius = Math.min(drawWidth / 2, 3);

    for (let i = 0; i < barCount; i++) {
      const value = this.smoothedData[i];
      const barH = Math.max(minBarH, value * maxBarH);
      const x = offsetX + i * barWidth + gap / 2;
      const halfH = barH / 2;

      const distFromCenter = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2);
      const centerWeight = 1 - distFromCenter * 0.3;
      const alpha = 0.3 + 0.7 * value * centerWeight;

      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      if (this._hasRoundRect) {
        ctx.roundRect(x, centerY - halfH, drawWidth, barH, radius);
      } else {
        this._roundedRect(ctx, x, centerY - halfH, drawWidth, barH, radius);
      }
      ctx.fill();

      const peakY = this.peakData[i] * maxBarH / 2;
      if (peakY > halfH + 2) {
        ctx.globalAlpha = 0.35 * (1 - distFromCenter * 0.4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, centerY - peakY - 1.5, drawWidth, 1.5);
        ctx.fillRect(x, centerY + peakY, drawWidth, 1.5);
      }
    }

    ctx.globalAlpha = 1;
  }

  _roundedRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }
}

if (typeof window !== 'undefined') {
  window.WaveformRenderer = WaveformRenderer;
}
