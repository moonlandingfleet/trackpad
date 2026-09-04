const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile, execSync } = require('child_process');

const exePath = path.join(__dirname, 'MouseController.exe');
let mouseProcess = null;

const log = {
  info: (...args) => console.log('[INFO]', ...args),
  debug: (...args) => {
    if (process.env.DEBUG) console.log('[DEBUG]', ...args);
  },
  error: (...args) => console.error('[ERROR]', ...args),
  warn: (...args) => console.warn('[WARN]', ...args),
};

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

function spawnMouseController() {
  log.info('Starting MouseController at', exePath);
  const startedAt = Date.now();
  let respawnScheduled = false;
  mouseProcess = spawn(exePath, [], {
    stdio: ['pipe', 'inherit', 'inherit'],
    windowsVerbatimArguments: true,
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
    if (Date.now() - startedAt > 10000) mouseRestartDelay = 1000;
    scheduleRespawn(`MouseController exited (code ${code}).`);
  });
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
  }
}

// Start input immediately — must not wait on anything else at boot.
spawnMouseController();

function handleWhisperTranscribe(ws, audioBuffer, lang) {
  const apiKey = process.env.NVIDIA_API_KEY || '';
  if (!apiKey) {
    ws.send(JSON.stringify({ type: 'whisper_result', error: 'NVIDIA_API_KEY not set on server' }));
    return;
  }
  _transcribeWithRetry(ws, audioBuffer, lang, apiKey, 0);
}

function _transcribeWithRetry(ws, audioBuffer, lang, apiKey, attempt) {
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
        setTimeout(() => _transcribeWithRetry(ws, audioBuffer, lang, apiKey, attempt + 1), 1000);
        return;
      }
      ws.send(JSON.stringify({ type: 'whisper_result', error: errMsg }));
      return;
    }

    try {
      const result = JSON.parse(stdout.trim());
      if (result.error) {
        ws.send(JSON.stringify({ type: 'whisper_result', error: result.error }));
      } else {
        ws.send(JSON.stringify({ type: 'whisper_result', text: result.text }));
      }
    } catch (e) {
      ws.send(JSON.stringify({ type: 'whisper_result', error: 'Failed to parse transcription' }));
    }
  });

  child.on('error', (err) => {
    clearTimeout(timeout);
    const isRetryable = err.message.includes('ENOENT');
    if (isRetryable && attempt < 2) {
      log.info(`Python spawn error (attempt ${attempt + 1}), retrying...`);
      setTimeout(() => _transcribeWithRetry(ws, audioBuffer, lang, apiKey, attempt + 1), 1000);
      return;
    }
    ws.send(JSON.stringify({ type: 'whisper_result', error: err.message }));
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

server.on('upgrade', (request, socket, head) => {
  log.debug(`WebSocket upgrade from ${request.connection.remoteAddress}`);
});

wss.on('connection', (ws, req) => {
  log.info(`Tablet connected from ${req.connection.remoteAddress}`);

  ws.on('message', (message) => {
    let msgStr = null;
    try { msgStr = message.toString('utf8'); } catch(_) {}

    if (msgStr) {
      try {
        const data = JSON.parse(msgStr);
        if (data.type === 'log') {
          console.log('[BROWSER]', ...data.args);
          return;
        }
        if (data.type === 'whisper_transcribe') {
          const audioBuffer = Buffer.from(data.audio, 'base64');
          const lang = data.language || 'en';
          log.info('Received base64 audio, size:', (audioBuffer.length / 1024).toFixed(0), 'KB');
          handleWhisperTranscribe(ws, audioBuffer, lang);
          return;
        }
        sendToMouse(data);
        return;
      } catch (_) {}
    }

    const parsed = _parseBinaryAudioFrame(message);
    if (parsed) {
      log.info('Received binary audio frame, size:', (parsed.audio.length / 1024).toFixed(0), 'KB');
      handleWhisperTranscribe(ws, parsed.audio, parsed.language);
      return;
    }
    log.debug('Received unrecognized frame');
  });

  ws.on('close', () => {
    log.info('Tablet disconnected');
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
        return adbPath;
      }
    } catch (_) {}
  }
  return null;
}

function tryAdbReverse() {
  const adb = findAdb();
  if (!adb) return;
  try {
    const { spawnSync } = require('child_process');
    const result = spawnSync(adb, ['reverse', 'tcp:3333', 'tcp:3333'], { timeout: 10000 });
    if (result.status === 0) {
      log.info('ADB reverse successful (auto-retry)');
    }
  } catch (_) {}
}

function startAdbWatcher() {
  tryAdbReverse();
}

setTimeout(startAdbWatcher, 5000);

// --- Start server ---
const PORT = 3333;
// USB-only design: the tablet reaches us via `adb reverse` → PC loopback,
// so bind to 127.0.0.1 and stay invisible to the LAN.
server.listen(PORT, '127.0.0.1', () => {
  const hasKey = !!process.env.NVIDIA_API_KEY;
  console.log(`
=========================================
USB TRACKPAD SERVER RUNNING
=========================================
1. Connect tablet via USB.
2. Enable USB Debugging.
3. Run: adb reverse tcp:3333 tcp:3333
4. Open http://localhost:3333 on tablet browser.
-----------------------------------------
Whisper ASR: ${hasKey ? 'NVIDIA_API_KEY set ✓' : 'NVIDIA_API_KEY not set (browser ASR only)'}
Python:      ${pythonCmd || 'lazy (detected on first transcription)'}
=========================================
`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  log.info('Shutting down...');
  shuttingDown = true;
  if (mouseProcess) mouseProcess.kill();
  process.exit(0);
});
