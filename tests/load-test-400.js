// ==============================================================
// AVNIET ARENA — 400 CONCURRENT STUDENTS LOAD TEST
// Simulates 200 Cognitive Game + 200 Aptitude Exam users in parallel
// against an isolated local server (no Supabase / Sheet pollution).
// ==============================================================

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = 5055;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');

const BACKUP_FILES = ['submissions.json', 'audit_logs.json', 'game_sessions.json', 'candidate_game_results.json'];

function backupDataFiles() {
  const backups = {};
  for (const f of BACKUP_FILES) {
    const p = path.join(DATA_DIR, f);
    backups[f] = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  }
  return backups;
}

function restoreDataFiles(backups) {
  for (const [f, content] of Object.entries(backups)) {
    const p = path.join(DATA_DIR, f);
    if (content === null) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } else {
      fs.writeFileSync(p, content, 'utf8');
    }
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function timedFetch(url, options, stats) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, options);
    const body = await res.json().catch(() => ({}));
    const ms = performance.now() - t0;
    stats.latencies.push(ms);
    if (res.ok) stats.ok++;
    else stats.httpErr++;
    return { ok: res.ok, status: res.status, body, ms };
  } catch (err) {
    const ms = performance.now() - t0;
    stats.latencies.push(ms);
    stats.netErr++;
    return { ok: false, status: 0, error: err.message, ms };
  }
}

async function runGameUser(idx, stats) {
  const roll = `24LOADG${String(idx).padStart(3, '0')}`;
  const student = { roll, batch: '2028', branch: 'CSE' };

  const startRes = await timedFetch(`${BASE_URL}/api/game/session/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ examId: 'EXAM-AVN-2026-COG', gameId: 'latin_square', student })
  }, stats.gameStart);

  if (!startRes.ok || !startRes.body?.session?.sessionId) return;
  let sessionId = startRes.body.session.sessionId;
  let q = startRes.body.session.currentQuestion;

  for (let step = 0; step < 3 && q; step++) {
    const choice = (q.choices && q.choices[0]) ? q.choices[0].key : 'circle';
    const ansRes = await timedFetch(`${BASE_URL}/api/game/session/${encodeURIComponent(sessionId)}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: q.questionId, answer: choice })
    }, stats.gameAnswer);
    q = ansRes.body?.nextQuestion || null;
  }

  await timedFetch(`${BASE_URL}/api/game/session/${encodeURIComponent(sessionId)}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, stats.gameComplete);
}

async function runAptitudeUser(idx, stats) {
  const roll = `24LOADA${String(idx).padStart(3, '0')}`;
  await timedFetch(`${BASE_URL}/api/exams`, { method: 'GET' }, stats.examsGet);
  await timedFetch(`${BASE_URL}/api/submissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      examId: 'EXAM-AVN-2026-APT',
      roll,
      batch: '2028',
      branch: 'CSE',
      score: 18 + (idx % 12),
      correct: 20,
      wrong: 4,
      unanswered: 6,
      accuracy: '83.3%',
      time: '12m 10s',
      trust: '100%',
      tabs: 0,
      status: 'VERIFIED'
    })
  }, stats.aptSubmit);
}

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return true;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Test server failed to start');
}

function summarize(name, s) {
  const sorted = [...s.latencies].sort((a, b) => a - b);
  const total = s.ok + s.httpErr + s.netErr;
  const min = sorted[0] ? sorted[0].toFixed(1) : '0';
  const p50 = percentile(sorted, 50).toFixed(1);
  const p95 = percentile(sorted, 95).toFixed(1);
  const p99 = percentile(sorted, 99).toFixed(1);
  const max = sorted.length ? sorted[sorted.length - 1].toFixed(1) : '0';
  console.log(
    `${name.padEnd(22)} | total=${String(total).padStart(3)} ok=${String(s.ok).padStart(3)} err=${s.httpErr + s.netErr} | ` +
    `min=${min}ms p50=${p50}ms p95=${p95}ms p99=${p99}ms max=${max}ms`
  );
}

(async () => {
  const backups = backupDataFiles();
  const env = {
    ...process.env,
    PORT: String(PORT),
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    GOOGLE_SHEET_WEBHOOK: ''
  };

  const srv = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], { env, stdio: 'pipe' });
  try {
    await waitForHealth();
    console.log('========================================================================');
    console.log('🚀 RUNNING 400-CONCURRENT-USER LOAD TEST (200 Game + 200 Aptitude)');
    console.log('========================================================================');

    const makeStat = () => ({ ok: 0, httpErr: 0, netErr: 0, latencies: [] });
    const stats = {
      gameStart: makeStat(),
      gameAnswer: makeStat(),
      gameComplete: makeStat(),
      examsGet: makeStat(),
      aptSubmit: makeStat()
    };

    const tStart = performance.now();
    const tasks = [];
    for (let i = 1; i <= 200; i++) {
      tasks.push(runGameUser(i, stats));
      tasks.push(runAptitudeUser(i, stats));
    }
    await Promise.all(tasks);
    const totalSec = ((performance.now() - tStart) / 1000).toFixed(2);

    const allReqs = Object.values(stats).reduce((acc, s) => acc + s.ok + s.httpErr + s.netErr, 0);
    const allOk = Object.values(stats).reduce((acc, s) => acc + s.ok, 0);
    const allErr = allReqs - allOk;

    console.log(`\nCompleted ${allReqs} requests in ${totalSec}s (${(allReqs / Number(totalSec)).toFixed(1)} req/s)`);
    console.log(`Overall Success: ${allOk}/${allReqs} (${((allOk / allReqs) * 100).toFixed(2)}%) | Errors: ${allErr}\n`);

    summarize('POST /game/start', stats.gameStart);
    summarize('POST /game/answer', stats.gameAnswer);
    summarize('POST /game/complete', stats.gameComplete);
    summarize('GET  /api/exams', stats.examsGet);
    summarize('POST /api/submissions', stats.aptSubmit);
  } finally {
    srv.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 300));
    restoreDataFiles(backups);
  }
})();
