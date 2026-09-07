// perf.js — lightweight performance tracker for the trackpad server.
// Collects counters/gauges, samples OS/process stats every SAMPLE_MS,
// appends snapshots to perf-log.jsonl, and generates improvement suggestions.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { monitorEventLoopDelay } = require('perf_hooks');

const LOG_FILE = path.join(__dirname, 'perf-log.jsonl');
const SAMPLE_MS = Number(process.env.PERF_SAMPLE_MS) || 60_000; // 1 snapshot/min

// Rolling window of recent transcription latencies (ms)
const transcriptions = []; // { ms, bytes, ok, ts }
const MAX_TRANSCRIPTION_SAMPLES = 200;

const counters = {
  startedAt: Date.now(),
  wsConnections: 0,
  wsMessages: 0,
  wsBytesIn: 0,
  messagesByType: {},        // type -> count
  unparseableFrames: 0,
  mouseRestarts: 0,
  mouseStdinErrors: 0,
  transcriptions: 0,
  transcriptionFailures: 0,
  transcriptionRetries: 0,
};

const gauges = {
  tabletConnected: false,
  mouseRunning: false,
};

// Event-loop delay histogram — best built-in signal for "server feels laggy".
const eld = monitorEventLoopDelay();
eld.enable();

let lastCpu = process.cpuUsage();
let lastCpuAt = process.hrtime.bigint();

function sampleCpuPercent() {
  const now = process.hrtime.bigint();
  const cpu = process.cpuUsage();
  const wallUs = Number(now - lastCpuAt) / 1000;
  const usedUs = (cpu.user - lastCpu.user) + (cpu.system - lastCpu.system);
  lastCpu = cpu;
  lastCpuAt = now;
  return wallUs > 0 ? Math.min(100, (usedUs / wallUs) * 100) : 0;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[i];
}

function message(type, byteLength) {
  counters.wsMessages++;
  counters.wsBytesIn += byteLength;
  counters.messagesByType[type] = (counters.messagesByType[type] || 0) + 1;
}

function unparseable(byteLength) {
  counters.unparseableFrames++;
  counters.wsBytesIn += byteLength;
}

function transcriptionStart() {
  return process.hrtime.bigint();
}

function transcriptionEnd(startHrtime, { bytes = 0, ok = true, retried = false } = {}) {
  const ms = Number(process.hrtime.bigint() - startHrtime) / 1e6;
  counters.transcriptions++;
  if (!ok) counters.transcriptionFailures++;
  if (retried) counters.transcriptionRetries++;
  transcriptions.push({ ms: Math.round(ms), bytes, ok, ts: Date.now() });
  if (transcriptions.length > MAX_TRANSCRIPTION_SAMPLES) transcriptions.shift();
  return ms;
}

function snapshot() {
  const mem = process.memoryUsage();
  const eldMs = (ns) => ns / 1e6;
  const lat = transcriptions
    .filter((t) => t.ok)
    .map((t) => t.ms)
    .sort((a, b) => a - b);

  return {
    ts: new Date().toISOString(),
    uptimeMin: Math.round((Date.now() - counters.startedAt) / 60000),
    cpuPercent: +sampleCpuPercent().toFixed(1),
    rssMB: Math.round(mem.rss / 1048576),
    heapUsedMB: Math.round(mem.heapUsed / 1048576),
    freeMemMB: Math.round(os.freemem() / 1048576),
    eventLoopLagMs: {
      p50: +eldMs(eld.percentile(50)).toFixed(2),
      p95: +eldMs(eld.percentile(95)).toFixed(2),
      p99: +eldMs(eld.percentile(99)).toFixed(2),
    },
    tabletConnected: gauges.tabletConnected,
    mouseRunning: gauges.mouseRunning,
    wsMessages: counters.wsMessages,
    wsBytesInKB: Math.round(counters.wsBytesIn / 1024),
    messagesByType: { ...counters.messagesByType },
    unparseableFrames: counters.unparseableFrames,
    mouseRestarts: counters.mouseRestarts,
    transcription: {
      count: counters.transcriptions,
      failures: counters.transcriptionFailures,
      retries: counters.transcriptionRetries,
      p50ms: Math.round(percentile(lat, 50)),
      p95ms: Math.round(percentile(lat, 95)),
    },
  };
}

function appendSnapshot() {
  eld.reset();
  const snap = snapshot();
  try {
    // Cap the log at ~5 MB by rotating to perf-log.old.jsonl once.
    const st = fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE);
    if (st && st.size > 5 * 1024 * 1024) {
      fs.renameSync(LOG_FILE, LOG_FILE.replace('.jsonl', '.old.jsonl'));
    }
    fs.appendFileSync(LOG_FILE, JSON.stringify(snap) + '\n');
  } catch (_) {}
  return snap;
}

function suggestions() {
  const s = [];
  const snap = snapshot();
  const { eventLoopLagMs: el, transcription: tr } = snap;

  if (el.p95 > 100)
    s.push(`Event-loop p95 lag is ${el.p95}ms — something is blocking the loop (sync execSync/spawnSync calls, e.g. ADB/Python detection, are prime suspects). Move them off the hot path or run async.`);
  if (snap.rssMB > 300)
    s.push(`Server RSS is ${snap.rssMB}MB — check for buffer retention (audio buffers, transcription history) and release references after use.`);
  if (counters.mouseRestarts > 3)
    s.push(`MouseController restarted ${counters.mouseRestarts}x this session — inspect MouseController.exe stderr; frequent restarts destroy input smoothness.`);
  if (tr.count > 0 && tr.p50ms > 3000)
    s.push(`Median transcription is ${tr.p50ms}ms. Consider smaller audio chunks (streaming ASR), compressed audio (Opus), or checking network latency to the NVIDIA API.`);
  if (tr.count > 0 && tr.failures / tr.count > 0.15)
    s.push(`${Math.round((tr.failures / tr.count) * 100)}% of transcriptions fail — inspect whisper stderr; retries are masking a reliability problem.`);
  if (counters.unparseableFrames > 10)
    s.push(`${counters.unparseableFrames} unparseable WebSocket frames — client/server protocol may have drifted; version your message protocol.`);
  const total = counters.wsMessages || 1;
  if (total > 1000 && snap.wsBytesInKB / total > 2)
    s.push(`Average message size is ${(snap.wsBytesInKB / total).toFixed(1)}KB — high-frequency move events could switch to a binary or batched protocol to cut JSON parse cost.`);
  if (counters.messagesByType['mouse-move'] > total * 0.8 && total > 5000)
    s.push('Mouse-move events dominate traffic — consider client-side throttling (e.g. coalesce to animation frame rate) to cut parse/forward overhead.');

  if (!s.length) s.push('No obvious issues detected in current metrics. Checking in after a longer session will give better signal.');
  return s;
}

let timer = null;
function start() {
  if (timer) return;
  timer = setInterval(appendSnapshot, SAMPLE_MS);
  timer.unref();
}

function readHistory(limit = 100) {
  try {
    const lines = fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n');
    return lines.slice(-limit).map((l) => JSON.parse(l));
  } catch (_) {
    return [];
  }
}

module.exports = {
  counters, gauges, start, snapshot, appendSnapshot, suggestions, readHistory,
  message, unparseable, transcriptionStart, transcriptionEnd,
  onConnect: () => { counters.wsConnections++; gauges.tabletConnected = true; },
  onDisconnect: () => { gauges.tabletConnected = false; },
  onMouseRestart: () => { counters.mouseRestarts++; },
  onMouseStdinError: () => { counters.mouseStdinErrors++; },
};
