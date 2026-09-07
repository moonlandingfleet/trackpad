/**
 * WebSocketClient
 * Manages WebSocket connection with auto-reconnect.
 * Provides safe send() that queues or drops when disconnected.
 */

class WebSocketClient {
  /**
   * @param {string} url - WebSocket URL
   * @param {Object} options
   * @param {Function} options.onMessage - Callback(parsedMessage)
   * @param {Function} options.onOpen
   * @param {Function} options.onClose
   * @param {Function} options.onError
   */
  constructor(url, { onMessage, onOpen, onClose, onError } = {}) {
    this.url = url;
    this.onMessage = onMessage;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.onError = onError;

    this.ws = null;
    this.reconnectTimer = null;
    this.shouldReconnect = true;
  }

  /**
   * Connect to WebSocket server
   */
  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    try {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        if (window.TRACKPAD_DEBUG) console.log(CONFIG.LOG.WS_PREFIX, 'Connected');
        if (this.onOpen) this.onOpen();
      };

      this.ws.onclose = () => {
        if (window.TRACKPAD_DEBUG) console.log(CONFIG.LOG.WS_PREFIX, 'Disconnected');
        if (this.onClose) this.onClose();
        if (this.shouldReconnect) {
          this.reconnectTimer = setTimeout(() => this.connect(), CONFIG.WS.RECONNECT_DELAY);
        }
      };

      this.ws.onerror = (e) => {
        if (window.TRACKPAD_DEBUG) console.error(CONFIG.LOG.WS_PREFIX, 'Error:', e);
        if (this.onError) this.onError(e);
      };

      this.ws.binaryType = 'arraybuffer';
      this.ws.onmessage = (e) => {
        if (typeof e.data !== 'string') return;
        try {
          const data = JSON.parse(e.data);
          if (this.onMessage) this.onMessage(data);
        } catch (err) {
          console.error(CONFIG.LOG.WS_PREFIX, 'Invalid JSON:', e.data);
        }
      };
    } catch (e) {
      console.error(CONFIG.LOG.WS_PREFIX, 'Connection error:', e);
    }
  }

  /**
   * Send data to server. Silently drops if not connected.
   * @param {Object} obj - Will be JSON.stringify'd
   */
  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      if (window.TRACKPAD_DEBUG) console.warn(CONFIG.LOG.WS_PREFIX, 'Cannot send — not connected');
      return false;
    }

    try {
      obj._t = Date.now(); // latency stamp; server measures arrival delta
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch (e) {
      console.error(CONFIG.LOG.WS_PREFIX, 'Send error:', e);
      return false;
    }
  }

  remoteLog(...args) {
    this.send({ type: 'log', args: args.map(a => {
      if (a instanceof Error) return a.name + ': ' + a.message;
      if (typeof a === 'object') try { return JSON.stringify(a); } catch (_) { return String(a); }
      return String(a);
    })});
  }

  /**
   * Disconnect and stop auto-reconnect
   */
  disconnect() {
    this.shouldReconnect = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) this.ws.close();
  }

  /**
   * Check if connected
   */
  get isConnected() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }
}

// Expose
if (typeof window !== 'undefined') {
  window.WebSocketClient = WebSocketClient;
}
