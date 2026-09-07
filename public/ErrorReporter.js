/**
 * ErrorReporter — captures client-side JS errors and ships them to the
 * server for persistent logging. Queues in localStorage while the
 * WebSocket is down (disconnects are exactly when errors matter most)
 * and flushes on reconnect.
 */
(function () {
  const QUEUE_KEY = 'trackpad_error_queue';
  const MAX_QUEUE = 50;
  let client = null;

  function loadQueue() {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); }
    catch (_) { return []; }
  }

  function saveQueue(q) {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE))); } catch (_) {}
  }

  function send(payload) {
    if (client && client.isConnected) {
      client.send({ type: 'client_error', ...payload });
    } else {
      const q = loadQueue();
      q.push(payload);
      saveQueue(q);
    }
  }

  function flush() {
    const q = loadQueue();
    if (!q.length) return;
    saveQueue([]);
    q.forEach(send);
  }

  function capture(message, stack, context) {
    send({
      message: String(message).slice(0, 500),
      stack: String(stack || '').slice(0, 2000),
      context: context || {},
    });
  }

  window.addEventListener('error', (e) => {
    capture(e.message, e.error && e.error.stack, { file: e.filename, line: e.lineno });
  });

  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    capture(r && r.message ? r.message : String(r), r && r.stack, { kind: 'unhandledrejection' });
  });

  window.ErrorReporter = {
    /** Attach the app's WebSocketClient; call once after constructing it. */
    attach(wsClient) {
      client = wsClient;
      flush();
      // Also flush whenever the socket (re)opens later.
      const origOnOpen = client.onOpen;
      client.onOpen = () => { flush(); if (origOnOpen) origOnOpen(); };
    },
    /** Manual reporting from app code: ErrorReporter.report('x broke', {detail}) */
    report: capture,
  };
})();
