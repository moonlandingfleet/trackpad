const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const { spawn } = require('child_process');

const exePath = path.join(__dirname, 'MouseController.exe');
let mouseProcess = null;

// Configure logger
const log = {
  info: (...args) => console.log('[INFO]', ...args),
  debug: (...args) => {
    if (process.env.DEBUG) console.log('[DEBUG]', ...args);
  },
  error: (...args) => console.error('[ERROR]', ...args),
};

/**
 * Spawn or respawn the MouseController subprocess
 */
function spawnMouseController() {
  log.info('Starting MouseController at', exePath);
  mouseProcess = spawn(exePath, [], {
    stdio: ['pipe', 'inherit', 'inherit'],
    windowsVerbatimArguments: true,
  });

  mouseProcess.on('error', (err) => {
    log.error('Failed to start MouseController:', err.message);
  });

  mouseProcess.on('exit', (code) => {
    log.info(`MouseController exited (code ${code}). Restarting in 1s...`);
    setTimeout(spawnMouseController, 1000);
  });
}

/**
 * Send a JSON command to the MouseController process
 */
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

// Optional health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: mouseProcess && !mouseProcess.killed ? 'ok' : 'starting' });
});

// Log incoming connection attempts (useful during development)
server.on('upgrade', (request, socket, head) => {
  log.debug(`WebSocket upgrade from ${request.connection.remoteAddress}`);
});

/**
 * WebSocket connection handler — each tablet connects here
 */
wss.on('connection', (ws, req) => {
  log.info(`Tablet connected from ${req.connection.remoteAddress}`);

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      if (data.type === 'log') {
        console.log('[BROWSER]', ...data.args);
        return;
      }
      sendToMouse(data);
    } catch (e) {
      log.error('Invalid message received:', e.message);
    }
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
server.listen(PORT, '0.0.0.0', () => {
  console.log(`
=========================================
   USB TRACKPAD SERVER RUNNING
=========================================
1. Connect tablet via USB.
2. Enable USB Debugging.
3. Run: adb reverse tcp:3333 tcp:3333
4. Open http://localhost:3333 on tablet browser.
=========================================
  `);
});

// Start mouse controller subprocess
spawnMouseController();

// Graceful shutdown
process.on('SIGINT', () => {
  log.info('Shutting down...');
  if (mouseProcess) mouseProcess.kill();
  process.exit(0);
});
