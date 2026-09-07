// analytics.js — persistent behavioral analytics & error reporting.
//
// Design: append-only event log (events.jsonl) is the source of truth and
// is never deleted; daily/<date>.json rollups are derived and rebuilt on
// server start if missing. That is what makes the app "not forget" — raw
// events survive, and summaries survive restarts.

const fs = require('fs');
const path = require('path');

const DATA_DIR = __dirname;
const EVENTS_FILE = path.join(DATA_DIR, 'events.jsonl');
const DAILY_DIR = path.join(DATA_DIR, 'daily');
const MAX_EVENT_BYTES = 10 * 1024 * 1024; // rotate events.jsonl → .old.jsonl
const MAX_ERROR_RING = 50;
const MAX_LATENCY_RING = 500;

const errorRing = [];        // recent errors for /errors endpoint
const latencyRing = [];      // recent client→server latency samples (ms)
let eventCount = 0;
let pendingFeatures = {};    // feature -> count since last flush
let pendingLatencies = [];   // ms since last flush (capped)
const FLUSH_MS = 5 * 60 * 1000;

function ensureDirs() {
  try { fs.mkdirSync(DAILY_DIR, { recursive: true }); } catch (_) {}
}

function append(obj) {
  ensureDirs();
  const line = JSON.stringify({ ts: new Date().toISOString(), ...obj }) + '\n';
  try {
    const st = fs.existsSync(EVENTS_FILE) && fs.statSync(EVENTS_FILE);
    if (st && st.size > MAX_EVENT_BYTES) {
      try { fs.renameSync(EVENTS_FILE, EVENTS_FILE.replace('.jsonl', '.old.jsonl')); } catch (_) {}
    }
    fs.appendFileSync(EVENTS_FILE, line);
    eventCount++;
  } catch (_) {}
}

// --- Public recording API ---

function event(type, data = {}) {
  append({ kind: type, ...data });
}

function reportError(source, message, context = {}) {
  const entry = {
    ts: new Date().toISOString(),
    source,                              // 'server' | 'client' | 'mouse' | 'transcription' | 'protocol'
    message: String(message).slice(0, 500),
    context,
  };
  errorRing.push(entry);
  if (errorRing.length > MAX_ERROR_RING) errorRing.shift();
  append({ kind: 'error', ...entry });
  console.error(`[ANALYTICS-ERROR][${source}]`, entry.message, Object.keys(context).length ? context : '');
}

function latency(ms) {
  if (!Number.isFinite(ms) || ms < 0 || ms > 60000) return; // clock-skew garbage guard
  latencyRing.push(Math.round(ms));
  if (latencyRing.length > MAX_LATENCY_RING) latencyRing.shift();
  if (pendingLatencies.length < 500) pendingLatencies.push(Math.round(ms));
}

function feature(name) {
  pendingFeatures[name] = (pendingFeatures[name] || 0) + 1;
}

// High-frequency signals (features, latency) are too voluminous to log per
// event, so they are folded into the event log as aggregate batches every
// FLUSH_MS — the rollups below consume these batches.
function flushAggregates() {
  if (Object.keys(pendingFeatures).length)
    append({ kind: 'feature_batch', counts: pendingFeatures });
  if (pendingLatencies.length)
    append({ kind: 'latency_batch', samples: pendingLatencies.slice() });
  pendingFeatures = {};
  pendingLatencies = [];
}

let flushTimer = null;
function start() {
  if (flushTimer) return;
  flushTimer = setInterval(flushAggregates, FLUSH_MS);
  flushTimer.unref();
}

// --- Daily rollup ---

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[i]);
}

function readEvents(file = EVENTS_FILE) {
  try {
    return fs.readFileSync(file, 'utf8').trim().split('\n')
      .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } })
      .filter(Boolean);
  } catch (_) { return []; }
}

function summarizeDay(dateStr, events) {
  const dayEvents = events.filter((e) => e.ts && e.ts.startsWith(dateStr));
  const errors = {};
  const features = {};
  const sessions = [];
  let latencies = [];
  let reconnects = 0;

  let openSession = null;
  for (const e of dayEvents) {
    if (e.kind === 'error') errors[e.source] = (errors[e.source] || 0) + 1;
    else if (e.kind === 'feature') features[e.name] = (features[e.name] || 0) + 1;
    else if (e.kind === 'feature_batch')
      for (const [k, v] of Object.entries(e.counts || {})) features[k] = (features[k] || 0) + v;
    else if (e.kind === 'latency_sample') latencies.push(e.ms);
    else if (e.kind === 'latency_batch') latencies.push(...(e.samples || []));
    else if (e.kind === 'session_start') {
      if (openSession) reconnects++;
      openSession = Date.parse(e.ts);
    } else if (e.kind === 'session_end' && openSession) {
      sessions.push(Math.max(0, Date.parse(e.ts) - openSession));
      openSession = null;
    }
  }
  if (openSession) sessions.push(0); // crashed/never-closed session

  latencies = latencies.sort((a, b) => a - b);
  const totalSessionMs = sessions.reduce((a, b) => a + b, 0);
  return {
    date: dateStr,
    events: dayEvents.length,
    errors,
    errorTotal: Object.values(errors).reduce((a, b) => a + b, 0),
    features,
    sessions: sessions.length,
    reconnects,
    usageMinutes: Math.round(totalSessionMs / 60000),
    latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95), samples: latencies.length },
  };
}

// Rebuild/update daily rollups for every day present in the event log that
// lacks a summary (or is today, which is always regenerated). Runs at startup
// so crashes never lose accumulated knowledge.
function rebuildRollups() {
  flushAggregates(); // persist in-flight aggregates before summarizing
  ensureDirs();
  const events = [...readEvents(), ...readEvents(EVENTS_FILE.replace('.jsonl', '.old.jsonl'))];
  const dates = new Set(events.map((e) => e.ts && e.ts.slice(0, 10)).filter(Boolean));
  const today = new Date().toISOString().slice(0, 10);
  let rebuilt = 0;
  for (const d of dates) {
    const out = path.join(DAILY_DIR, `${d}.json`);
    if (d !== today && fs.existsSync(out)) continue;
    try {
      fs.writeFileSync(out, JSON.stringify(summarizeDay(d, events), null, 1));
      rebuilt++;
    } catch (_) {}
  }
  return rebuilt;
}

function trends(days = 14) {
  ensureDirs();
  try {
    const files = fs.readdirSync(DAILY_DIR).filter((f) => f.endsWith('.json')).sort().slice(-days);
    return files.map((f) => { try { return JSON.parse(fs.readFileSync(path.join(DAILY_DIR, f), 'utf8')); } catch (_) { return null; } }).filter(Boolean);
  } catch (_) { return []; }
}

function recentErrors(limit = 20) {
  return errorRing.slice(-limit).reverse();
}

// Compare current snapshot of in-process rings + today's rollup into a report.
function report() {
  const t = trends(14);
  const last7 = t.slice(-7);
  const prev7 = t.slice(-14, -7);
  const sum = (arr, f) => arr.reduce((a, d) => a + f(d), 0);
  const errNow = sum(last7, (d) => d.errorTotal);
  const errPrev = sum(prev7, (d) => d.errorTotal);
  const latNow = last7.length ? Math.round(sum(last7, (d) => d.latencyMs.p95) / last7.length) : 0;
  const latPrev = prev7.length ? Math.round(sum(prev7, (d) => d.latencyMs.p95) / prev7.length) : 0;

  const insights = [];
  if (errPrev > 0 && errNow > errPrev * 1.5)
    insights.push(`Errors up ${Math.round((errNow / errPrev - 1) * 100)}% week-over-week (${errPrev}→${errNow}). Check /errors.`);
  if (errPrev > 0 && errNow < errPrev * 0.6)
    insights.push(`Errors down ${Math.round((1 - errNow / errPrev) * 100)}% week-over-week — recent fixes are working.`);
  if (latPrev > 50 && latNow > latPrev * 1.3)
    insights.push(`Input latency p95 worsened ${latPrev}ms→${latNow}ms over the last two weeks.`);
  if (t.length && t[t.length - 1].reconnects > 3)
    insights.push(`Tablet reconnected ${t[t.length - 1].reconnects}x today — connection stability is the top annoyance right now.`);
  const feat = t.length ? t[t.length - 1].features : {};
  const totalFeat = Object.values(feat).reduce((a, b) => a + b, 0);
  if (totalFeat > 0) {
    const top = Object.entries(feat).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([k, v]) => `${k} (${Math.round((v / totalFeat) * 100)}%)`).join(', ');
    insights.push(`Today's top features: ${top}.`);
  }

  return {
    days: t,
    recentErrors: recentErrors(10),
    recentLatencyP95: latencyRing.length ? percentile([...latencyRing].sort((a, b) => a - b), 95) : 0,
    insights: insights.length ? insights : ['Not enough history yet — keep using the app; trends appear after 2+ days.'],
  };
}

module.exports = { event, reportError, latency, feature, start, rebuildRollups, trends, report, recentErrors };
