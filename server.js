const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile, execSync } = require('child_process');
const perf = require('./perf');
const analytics = require('./analytics');

const exePath = path.join(__dirname, 'MouseController.exe');
let mouseProcess = null;

// --- Persistent file logging ---
// Console output disappears when the terminal closes, so everything is also
// teed to logs/server-YYYY-MM-DD.log. Closing the window mid-run now still
// leaves a full record of what happened (crashes, disconnects, errors).
const LOG_DIR = path.join(__dirname, 'logs');
try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (_) {}
const LOG_FILE = path.join(LOG_DIR, `server-${new Date().toISOString().slice(0, 10)}.log`);
const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });

function _stamp() { return new Date().toISOString(); }
function _line(level, args) {
  const line = `${_stamp()} ${level} ` + args.map((a) => (a instanceof Error ? a.stack : typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ') + '\n';
  try { logStream.write(line); } catch (_) {}
}

const log = {
  info: (...args) => { _line('INFO', args); console.log('[INFO]', ...args); },
  debug: (...args) => {
    _line('DEBUG', args);
    if (process.env.DEBUG) console.log('[DEBUG]', ...args);
  },
  error: (...args) => { _line('ERROR', args); console.error('[ERROR]', ...args); },
  warn: (...args) => { _line('WARN', args); console.warn('[WARN]', ...args); },
};

// Never die silently — a crash mid-session writes the stack to the log file
// and to analytics before exiting.
process.on('uncaughtException', (err) => {
  _line('FATAL', ['uncaughtException:', err.stack || err]);
  console.error('[FATAL]', err);
  try { analytics.reportError('server', `uncaughtException: ${err.message}`, { stack: (err.stack || '').slice(0, 2000) }); } catch (_) {}
});
process.on('unhandledRejection', (reason) => {
  _line('ERROR', ['unhandledRejection:', reason && reason.stack ? reason.stack : reason]);
  console.error('[ERROR] Unhandled rejection:', reason);
  try { analytics.reportError('server', `unhandledRejection: ${reason && reason.message ? reason.message : reason}`); } catch (_) {}
});
log.stream = logStream;
log.file = LOG_FILE;

let pythonCmd = null;

// Detection can stall up to 30s (three candidates × 10s execSync timeout),
// so it runs lazily on the first transcription request instead of at startup.
function getPythonCmd() {
  if (!pythonCmd) pythonCmd = _detectPython();
  return pythonCmd;
}

function _detectPython() {
  for (const cmd of ['python', 'python3', 'py']) {
    try {
      execSync(`${cmd} -c "import riva.client"`, { stdio: 'pipe', timeout: 10000 });
      log.info(`Python detected: ${cmd} (riva available)`);
      return cmd;
    } catch (_) {}
  }
  log.warn('No Python with riva.client found — transcription will fail');
  return 'python';
}

let mouseRestartDelay = 1000;
let shuttingDown = false;

let mouseStderrRing = ''; // last ~4KB of MouseController stderr, attached to crash events

function spawnMouseController() {
  log.info('Starting MouseController at', exePath);
  const startedAt = Date.now();
  let respawnScheduled = false;
  mouseProcess = spawn(exePath, [], {
    stdio: ['pipe', 'inherit', 'pipe'],
    windowsVerbatimArguments: true,
  });
  mouseStderrRing = '';
  mouseProcess.stderr.on('data', (chunk) => {
    process.stderr.write(chunk);
    mouseStderrRing = (mouseStderrRing + chunk.toString()).slice(-4096);
  });
  // An input message can race into the pipe after the exe dies (EPIPE);
  // without a handler that surfaces as an uncaughtException.
  mouseProcess.stdin.on('error', (e) => {
    log.debug(`MouseController stdin error (respawn race): ${e.message}`);
  });

  const scheduleRespawn = (why) => {
    if (shuttingDown || respawnScheduled) return;
    respawnScheduled = true;
    // Exponential backoff (1s → 30s max): a permanently broken exe must not
    // spawn-loop once per second forever. A run that lasted >10s is healthy
    // and resets the delay.
    const delay = mouseRestartDelay;
    mouseRestartDelay = Math.min(mouseRestartDelay * 2, 30000);
    log.info(`${why} Restarting in ${delay / 1000}s...`);
    setTimeout(spawnMouseController, delay);
  };

  mouseProcess.on('error', (err) => {
    log.error('Failed to start MouseController:', err.message);
    scheduleRespawn('');
  });

  mouseProcess.on('exit', (code) => {
    perf.gauges.mouseRunning = false;
    perf.onMouseRestart();
    analytics.event('mouse_exit', { code, uptimeMs: Date.now() - startedAt });
    if (!shuttingDown) {
      analytics.reportError('mouse', `MouseController exited (code ${code})`, {
        uptimeMs: Date.now() - startedAt,
        stderrTail: mouseStderrRing.slice(-1000),
      });
    }
    if (Date.now() - startedAt > 10000) mouseRestartDelay = 1000;
    scheduleRespawn(`MouseController exited (code ${code}).`);
  });
  perf.gauges.mouseRunning = true;
}

function sendToMouse(obj) {
  if (!mouseProcess || !mouseProcess.stdin || mouseProcess.killed) {
    log.debug('Cannot send — MouseController not running');
    return;
  }

  try {
    mouseProcess.stdin.write(JSON.stringify(obj) + '\n');
  } catch (e) {
    log.error('Failed to write to MouseController stdin:', e.message);
    perf.onMouseStdinError();
  }
}

// Start input immediately — must not wait on anything else at boot.
// rebuildRollups() first so knowledge survives crashes and missed days.
logStream.write(`\n===== SERVER SESSION START ${new Date().toISOString()} (PID ${process.pid}) =====\n`);
log.info(`Log file: ${LOG_FILE}`);
const rebuilt = analytics.rebuildRollups();
if (rebuilt) log.info(`Analytics: rebuilt ${rebuilt} daily rollup(s)`);
analytics.event('server_start');
spawnMouseController();
perf.start();
analytics.start();

function handleWhisperTranscribe(ws, audioBuffer, lang) {
  const apiKey = process.env.NVIDIA_API_KEY || '';
  if (!apiKey) {
    ws.send(JSON.stringify({ type: 'whisper_result', error: 'NVIDIA_API_KEY not set on server' }));
    return;
  }
  const t0 = perf.transcriptionStart();
  _transcribeWithRetry(ws, audioBuffer, lang, apiKey, 0, t0);
}

function _transcribeWithRetry(ws, audioBuffer, lang, apiKey, attempt, t0) {
  const pythonScript = path.join(__dirname, 'whisper_transcribe.py');

  const child = spawn(getPythonCmd(), [pythonScript, '-', lang], {
    env: { ...process.env, NVIDIA_API_KEY: apiKey },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  let killed = false;

  const timeout = setTimeout(() => {
    killed = true;
    child.kill();
  }, 30000);

  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => {
    const chunk = d.toString();
    stderr += chunk;
    log.debug('Python stderr:', chunk.trim());
  });
  child.stdout.on('error', () => {});
  child.stderr.on('error', () => {});

  child.stdin.on('error', () => {});
  child.stdin.write(audioBuffer);
  child.stdin.end();

  child.on('close', (code) => {
    clearTimeout(timeout);

    if (killed) {
      stderr += 'Process timed out after 30s';
    }

    if (code !== 0 || killed) {
      const errMsg = stderr || `Process exited with code ${code}`;
      const isRetryable = errMsg.includes('502') || errMsg.includes('UNAVAILABLE') || errMsg.includes('503');
      if (isRetryable && attempt < 2) {
        log.info(`Whisper API error (attempt ${attempt + 1}), retrying in 1s...`);
        setTimeout(() => _transcribeWithRetry(ws, audioBuffer, lang, apiKey, attempt + 1, t0), 1000);
        return;
      }
      perf.transcriptionEnd(t0, { bytes: audioBuffer.length, ok: false, retried: attempt > 0 });
      analytics.reportError('transcription', errMsg, { attempt, bytes: audioBuffer.length, lang });
      ws.send(JSON.stringify({ type: 'whisper_result', error: errMsg }));
      return;
    }

    try {
      const result = JSON.parse(stdout.trim());
      if (result.error) {
        perf.transcriptionEnd(t0, { bytes: audioBuffer.length, ok: false, retried: attempt > 0 });
        ws.send(JSON.stringify({ type: 'whisper_result', error: result.error }));
      } else {
        const ms = perf.transcriptionEnd(t0, { bytes: audioBuffer.length, ok: true, retried: attempt > 0 });
        analytics.feature('dictation');
        log.info(`Transcription done in ${ms.toFixed(0)}ms`);
        ws.send(JSON.stringify({ type: 'whisper_result', text: result.text }));
      }
    } catch (e) {
      perf.transcriptionEnd(t0, { bytes: audioBuffer.length, ok: false, retried: attempt > 0 });
      ws.send(JSON.stringify({ type: 'whisper_result', error: 'Failed to parse transcription' }));
    }
  });

  child.on('error', (err) => {
    clearTimeout(timeout);
    const isRetryable = err.message.includes('ENOENT');
    if (isRetryable && attempt < 2) {
      log.info(`Python spawn error (attempt ${attempt + 1}), retrying...`);
      setTimeout(() => _transcribeWithRetry(ws, audioBuffer, lang, apiKey, attempt + 1, t0), 1000);
      return;
    }
    perf.transcriptionEnd(t0, { bytes: audioBuffer.length, ok: false, retried: attempt > 0 });
    ws.send(JSON.stringify({ type: 'whisper_result', error: err.message }));
  });
}

function handleAiRefine(ws, text) {
  const apiKey = process.env.ZAI_API_KEY || '';
  if (!apiKey) {
    ws.send(JSON.stringify({ type: 'ai_refine_result', error: 'ZAI_API_KEY not set on server' }));
    return;
  }
  const trimmed = (text || '').trim();
  if (!trimmed) {
    ws.send(JSON.stringify({ type: 'ai_refine_result', error: 'No text to refine' }));
    return;
  }
  _aiRefineWithRetry(ws, trimmed, apiKey, 0, Date.now());
}

function _aiRefineWithRetry(ws, text, apiKey, attempt, t0) {
  const pythonScript = path.join(__dirname, 'refine_text.py');

  const child = spawn(getPythonCmd(), [pythonScript], {
    env: { ...process.env, ZAI_API_KEY: apiKey },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  let killed = false;

  // Thinking-disabled MiniMax answers in ~2-5s. Hard ceiling 70s (above
  // Python's 55s HTTP timeout) so the process never outlives its own retry;
  // on kill we surface a 'raw' fallback flag so the client shows the raw
  // transcript with a toast instead of a silent hang / lost text.
  const timeout = setTimeout(() => {
    killed = true;
    child.kill();
  }, 70000);

  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => {
    const chunk = d.toString();
    stderr += chunk;
    log.debug('Python stderr:', chunk.trim());
  });
  child.stdout.on('error', () => {});
  child.stderr.on('error', () => {});
  child.stdin.on('error', () => {});
  child.stdin.write(JSON.stringify({ text }));
  child.stdin.end();

  child.on('close', (code) => {
    clearTimeout(timeout);

    if (killed) {
      stderr += ' Process timed out after 70s';
    }

    if (code !== 0 || killed) {
      const errMsg = (stderr || `Process exited with code ${code}`).slice(0, 300);
      log.warn(`AI refine ${killed ? 'timed out' : 'failed'}:`, errMsg);
      analytics.reportError('ai_refine', errMsg, { attempt });
      // Send raw fallback with a 'raw' flag so the UI can badge it.
      ws.send(JSON.stringify({ type: 'ai_refine_result', error: errMsg, fallback: 'raw' }));
      return;
    }

    try {
      const result = JSON.parse(stdout.trim());
      if (result.error) {
        ws.send(JSON.stringify({ type: 'ai_refine_result', error: result.error, fallback: 'raw' }));
      } else {
        log.info(`AI refine done in ${(Date.now() - t0).toFixed(0)}ms`);
        ws.send(JSON.stringify({ type: 'ai_refine_result', text: result.text }));
      }
    } catch (e) {
      ws.send(JSON.stringify({ type: 'ai_refine_result', error: 'Failed to parse refinement', fallback: 'raw' }));
    }
  });

  child.on('error', (err) => {
    clearTimeout(timeout);
    log.error('Python spawn error:', err.message);
    analytics.reportError('ai_refine', err.message, { attempt });
    ws.send(JSON.stringify({ type: 'ai_refine_result', error: err.message, fallback: 'raw' }));
  });
}

function _parseBinaryAudioFrame(data) {
  if (!Buffer.isBuffer(data)) return null;

  if (data.length < 4) return null;

  const headerLen = data.readUInt32LE(0);

  if (headerLen > 4096 || headerLen > data.length - 4) return null;

  try {
    const headerStr = data.toString('utf8', 4, 4 + headerLen);
    const header = JSON.parse(headerStr);
    if (header.type !== 'whisper_transcribe') return null;

    const audioBuffer = data.slice(4 + headerLen);
    return { language: header.language || 'en', audio: audioBuffer };
  } catch (e) {
    return null;
  }
}

// --- Express + HTTP server ---
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  maxAge: 0,
  setHeaders: (res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
  },
}));

app.get('/health', (req, res) => {
  res.json({ status: mouseProcess && !mouseProcess.killed ? 'ok' : 'starting' });
});

// --- Performance endpoints ---
app.get('/perf', (req, res) => {
  res.json(perf.snapshot());
});

app.get('/perf/report', (req, res) => {
  res.json({
    current: perf.snapshot(),
    history: perf.readHistory(Number(req.query.limit) || 60),
    suggestions: perf.suggestions(),
    trends: analytics.report(),
  });
});

app.get('/errors', (req, res) => {
  res.json({ recent: analytics.recentErrors(Number(req.query.limit) || 20) });
});

app.get('/analytics', (req, res) => {
  res.json({ trends: analytics.trends(Number(req.query.days) || 14), report: analytics.report() });
});

server.on('upgrade', (request, socket, head) => {
  log.debug(`WebSocket upgrade from ${request.connection.remoteAddress}`);
});

let sessionSeq = 0;

wss.on('connection', (ws, req) => {
  log.info(`Tablet connected from ${req.connection.remoteAddress}`);
  perf.onConnect();
  const sessionId = ++sessionSeq;
  analytics.event('session_start', { sessionId, ip: req.connection.remoteAddress });

  ws.on('message', (message) => {
    let msgStr = null;
    try { msgStr = message.toString('utf8'); } catch(_) {}

    if (msgStr) {
      try {
        const data = JSON.parse(msgStr);
        perf.message(data.type || 'unknown', message.length);
        // Client stamps _t (tablet epoch ms) on sends; tablet/PC clock skew is
        // a per-session constant, so deltas and trends remain meaningful.
        if (data._t) analytics.latency(Date.now() - data._t);
        if (data.type) analytics.feature(data.type);
        if (data.type === 'log') {
          console.log('[BROWSER]', ...data.args);
          return;
        }
        if (data.type === 'client_error') {
          analytics.reportError('client', data.message, {
            stack: (data.stack || '').slice(0, 2000),
            context: data.context,
          });
          return;
        }
        if (data.type === 'whisper_transcribe') {
          const audioBuffer = Buffer.from(data.audio, 'base64');
          const lang = data.language || 'en';
          log.info('Received base64 audio, size:', (audioBuffer.length / 1024).toFixed(0), 'KB');
          handleWhisperTranscribe(ws, audioBuffer, lang);
          return;
        }
        if (data.type === 'ai_refine') {
          handleAiRefine(ws, typeof data.text === 'string' ? data.text : '');
          return;
        }
        sendToMouse(data);
        return;
      } catch (_) {}
    }

    const parsed = _parseBinaryAudioFrame(message);
    if (parsed) {
      perf.message('whisper_transcribe_bin', message.length);
      log.info('Received binary audio frame, size:', (parsed.audio.length / 1024).toFixed(0), 'KB');
      handleWhisperTranscribe(ws, parsed.audio, parsed.language);
      return;
    }
    perf.unparseable(message.length);
    log.debug('Received unrecognized frame');
    if (perf.counters.unparseableFrames % 25 === 1) // throttle: log 1st, 26th, 51st...
      analytics.reportError('protocol', `Unparseable WS frame (${message.length} bytes)`);
  });

  ws.on('close', () => {
    log.info('Tablet disconnected');
    // Belt-and-braces: if the tablet vanished mid-hold, release the mouse button.
    sendToMouse({ type: 'mouseup', button: 'left' });
    perf.onDisconnect();
    analytics.event('session_end', { sessionId });
  });

  ws.on('error', (e) => {
    log.error('WebSocket error:', e.message);
  });
});

// --- ADB auto-reverse watcher ---
let adbPath = null;
const adbCandidates = ['adb'];
if (process.env.LOCALAPPDATA) {
  const sdkPath = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe');
  adbCandidates.push(sdkPath);
}

function findAdb() {
  if (adbPath) return adbPath;
  for (const candidate of adbCandidates) {
    try {
      const result = require('child_process').spawnSync(candidate, ['version'], { timeout: 5000 });
      if (result.status === 0) {
        adbPath = candidate;
        log.info('ADB found at:', candidate);
        return adbPath;
      }
    } catch (_) {}
  }
  return null;
}

let lastAdbState = null;
function tryAdbReverse() {
  const adb = findAdb();
  if (!adb) {
    if (lastAdbState !== 'no-adb') {
      lastAdbState = 'no-adb';
      log.error('ADB not found. Install Android "platform-tools" (Android Studio itself is not required) or add adb to PATH.');
    }
    return;
  }
  try {
    const { spawnSync } = require('child_process');
    const result = spawnSync(adb, ['reverse', 'tcp:3333', 'tcp:3333'], { timeout: 10000 });
    if (result.status === 0) {
      if (lastAdbState !== 'ok') {
        lastAdbState = 'ok';
        log.info('ADB reverse successful');
      }
    } else if (lastAdbState !== 'fail') {
      lastAdbState = 'fail';
      const detail = (result.stderr || '').toString().trim().split('\n')[0] || `exit code ${result.status}`;
      log.error('ADB reverse failed:', detail);
    }
  } catch (e) {
    if (lastAdbState !== 'error') {
      lastAdbState = 'error';
      log.error('ADB reverse error:', e.message);
    }
  }
}

function startAdbWatcher() {
  tryAdbReverse();
  setInterval(tryAdbReverse, 15000);
}

setTimeout(startAdbWatcher, 5000);

// --- Start server ---
const PORT = Number(process.env.PORT) || 3333;
// Bound to all interfaces so both the USB-tethered tablet (adb reverse →
// loopback) and WiFi clients (phone) can reach it. The USB path works
// unchanged. Set HOST=127.0.0.1 to go back to USB-only (invisible to LAN).
// NOTE: there is no auth — anyone on the LAN could drive mouse/keyboard.
// Keep the firewall rule scoped to LocalSubnet (see setup-firewall.ps1).
const HOST = process.env.HOST || '0.0.0.0';

function lanUrls(port) {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) urls.push(`http://${ni.address}:${port}`);
    }
  }
  return urls;
}

server.listen(PORT, HOST, () => {
  const hasKey = !!process.env.NVIDIA_API_KEY;
  const wifiLines = lanUrls(PORT).map((u) => `             ${u}`).join('\n') || '             (no LAN IPv4 found — check the WiFi adapter)';
  console.log(`
=========================================
TRACKPAD SERVER RUNNING (USB + WiFi)
=========================================
USB tablet:  Open http://localhost:3333 (adb reverse auto-runs every 15s)
WiFi phone:  Open one of these on the phone (same WiFi network):
${wifiLines}
             One-time: powershell -ExecutionPolicy Bypass -File setup-firewall.ps1
             Phone mic needs a secure context — see the on-page banner.
Log: ${LOG_FILE}
-----------------------------------------
Whisper ASR: ${hasKey ? 'NVIDIA_API_KEY set ✓' : 'NVIDIA_API_KEY not set (browser ASR only)'}
Python refine: ${process.env.ZAI_API_KEY ? 'ZAI_API_KEY set ✓' : 'ZAI_API_KEY not set (use glm-4.7-flash)'}
Python:      ${pythonCmd || 'lazy (detected on first transcription)'}
=========================================
`);
});

// Graceful shutdown — note it in the log so later review can tell a clean
// stop (this line present) from an abrupt kill/terminal close (line absent).
process.on('SIGINT', () => {
  log.info('Shutting down (SIGINT, clean stop)...');
  analytics.event('server_stop');
  analytics.rebuildRollups();
  shuttingDown = true;
  if (mouseProcess) mouseProcess.kill();
  logStream.end(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
});
