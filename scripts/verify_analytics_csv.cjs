'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'sync_analytics_csv.cjs');
const ANALYTICS_DIR = path.join(REPO_ROOT, 'analytics');

const { HEADERS, FILE_NAMES, toCsv, parseCsv, resolvePin } = require(SCRIPT_PATH);

// 1. Unit test RFC-4180 toCsv / parseCsv (commas, quotes, embedded newlines, German umlauts, UTF-8 BOM)
{
  const headers = ['id', 'text', 'note'];
  const rows = [
    { id: '1', text: 'Größe, Straße & Äpfel', note: 'Er sagte: "Tschüs!"\nBis morgen' },
    { id: '2', text: 'ü ö ä ß', note: '' }
  ];
  const serialized = '\uFEFF' + toCsv(headers, rows);
  const parsed = parseCsv(serialized);
  assert.deepStrictEqual(parsed.headers, headers, 'parseCsv headers mismatch');
  assert.strictEqual(parsed.rows.length, 2, 'parseCsv row count mismatch');
  assert.deepStrictEqual(parsed.rows[0], rows[0], 'parseCsv roundtrip failed for quoted/multiline/umlaut row');
  assert.deepStrictEqual(parsed.rows[1], rows[1], 'parseCsv roundtrip failed for simple row');
  console.log('PASS: RFC-4180 CSV roundtrip (BOM, quotes, commas, newlines, umlauts)');
}

// 2. Verify initialized analytics/*.csv files in repo have valid headers
{
  for (const [key, fname] of Object.entries(FILE_NAMES)) {
    const fpath = path.join(ANALYTICS_DIR, fname);
    assert(fs.existsSync(fpath), `Missing initialized CSV file: ${fname}`);
    const parsed = parseCsv(fs.readFileSync(fpath, 'utf8'));
    assert.deepStrictEqual(parsed.headers, HEADERS[key], `Header mismatch in ${fname}`);
  }
  console.log('PASS: initialized analytics/*.csv headers match schema');
}

// 3. Test 2 sequential CLI syncs into temp dir (dedupe, chronological order, sliding window retention,
//    _system separation, skills weakest-first summary, overview daily upsert + multi-day append, reset_activity cutoff)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maite-analytics-test-'));
try {
  const outDir = path.join(tmpDir, 'analytics');
  const json1Path = path.join(tmpDir, 'sync1.json');
  const json2Path = path.join(tmpDir, 'sync2.json');
  const json3Path = path.join(tmpDir, 'sync3.json');

  const payload1 = {
    ok: true,
    updatedAt: '2026-12-20T14:00:00.000Z',
    snapshot: {
      xp: 200,
      streak: 3,
      dailyCount: 5,
      visitCount: 2,
      lastVisitAt: '2026-12-20T13:50:00.000Z',
      lastClickAt: '2026-12-20T13:58:00.000Z',
      lastClickLabel: 'Dato cultural 🥨',
      masteryByTopic: {
        akkusativ: { 'akk-maskulin': { right: 2, total: 5 }, 'akk-unchanged': { right: 4, total: 4 } },
        modalverben: { 'können': { right: 3, total: 4 }, 'wollen': { right: 0, total: 0 } }
      },
      seenCountsByTopic: { akkusativ: 6, modalverben: 10 },
      stats: {
        maxStreak: 4,
        miloRescues: 1,
        daysPracticed: ['2026-12-19', '2026-12-20'],
        unlockedBadges: { first_step: '2026-12-19', streak_3: '2026-12-20' }
      }
    },
    events: [
      { ts: '2026-12-20T13:59:00.000Z', topicId: 'akkusativ', skillId: 'akk-maskulin', mode: 'Alltag', prompt: 'Ich kaufe ___ Apfel, bitte "frisch".', chosen: 'ein', correct: 'einen', isCorrect: false, isMiloRescue: false },
      { ts: '2026-12-20T13:55:00.000Z', topicId: 'modalverben', skillId: 'können', mode: 'Alltag', prompt: 'Ich ___ schwimmen.', chosen: 'kann', correct: 'kann', isCorrect: true, isMiloRescue: false },
      { ts: '2026-12-20T13:50:00.000Z', topicId: '_system', skillId: 'visit', mode: 'visit', prompt: 'Entró a la plataforma', chosen: 'Akkusativ', correct: '', isCorrect: true, isMiloRescue: false },
      { ts: '2026-12-20T13:58:00.000Z', topicId: '_system', skillId: 'click', mode: 'click', prompt: 'Dato cultural 🥨', chosen: 'Akkusativ', correct: '', isCorrect: true, isMiloRescue: false }
    ]
  };

  // Sync 2: same day (upsert overview), overlapping event (must dedupe), 1 new rescue error, older event dropped from window (must remain!)
  const payload2 = {
    ok: true,
    updatedAt: '2026-12-20T18:30:00.000Z',
    snapshot: {
      xp: 260,
      streak: 5,
      dailyCount: 8,
      visitCount: 3,
      lastVisitAt: '2026-12-20T18:00:00.000Z',
      lastClickAt: '2026-12-20T18:25:00.000Z',
      lastClickLabel: 'Milo 🐱',
      masteryByTopic: {
        akkusativ: { 'akk-maskulin': { right: 3, total: 6 }, 'akk-unchanged': { right: 4, total: 4 } },
        modalverben: { 'können': { right: 3, total: 4 }, 'wollen': { right: 0, total: 0 } }
      },
      seenCountsByTopic: { akkusativ: 7, modalverben: 10 },
      stats: {
        maxStreak: 5,
        miloRescues: 2,
        daysPracticed: ['2026-12-19', '2026-12-20'],
        unlockedBadges: { first_step: '2026-12-19', streak_3: '2026-12-20', milo_friend: '2026-12-20' }
      }
    },
    events: [
      // Duplicate of payload1 event
      { ts: '2026-12-20T13:59:00.000Z', topicId: 'akkusativ', skillId: 'akk-maskulin', mode: 'Alltag', prompt: 'Ich kaufe ___ Apfel, bitte "frisch".', chosen: 'ein', correct: 'einen', isCorrect: false, isMiloRescue: false },
      // New event (rescued by Milo)
      { ts: '2026-12-20T18:20:00.000Z', topicId: 'akkusativ', skillId: 'akk-maskulin', mode: 'Ein Tag', prompt: 'Ich nehme ___ Bus.', chosen: 'den', correct: 'den', isCorrect: true, isMiloRescue: true },
      // Duplicate visit
      { ts: '2026-12-20T13:50:00.000Z', topicId: '_system', skillId: 'visit', mode: 'visit', prompt: 'Entró a la plataforma', chosen: 'Akkusativ', correct: '', isCorrect: true, isMiloRescue: false },
      // New visit
      { ts: '2026-12-20T18:00:00.000Z', topicId: '_system', skillId: 'visit', mode: 'visit', prompt: 'Entró a la plataforma', chosen: 'Akkusativ', correct: '', isCorrect: true, isMiloRescue: false }
    ]
  };

  // Sync 3: next day (append overview row) + reset_activity cutoff marker clears older visits/clicks while retaining attempts
  const payload3 = {
    ok: true,
    updatedAt: '2026-12-21T10:00:00.000Z',
    snapshot: {
      xp: 290,
      streak: 6,
      dailyCount: 2,
      visitCount: 3, // stale pre-cutoff count in snapshot
      lastVisitAt: '2026-12-20T18:00:00.000Z', // pre-cutoff
      lastClickAt: '2026-12-20T18:25:00.000Z', // pre-cutoff
      lastClickLabel: 'Old click',
      masteryByTopic: payload2.snapshot.masteryByTopic,
      seenCountsByTopic: payload2.snapshot.seenCountsByTopic,
      stats: payload2.snapshot.stats
    },
    events: [
      { ts: '2026-12-21T09:00:00.000Z', topicId: '_system', skillId: 'reset_activity', mode: 'reset_activity', prompt: 'Reinicio de conteo', chosen: '', correct: '', isCorrect: true, isMiloRescue: false },
      { ts: '2026-12-21T09:30:00.000Z', topicId: '_system', skillId: 'visit', mode: 'visit', prompt: 'Entró a la plataforma', chosen: 'Nominativ', correct: '', isCorrect: true, isMiloRescue: false }
    ]
  };

  fs.writeFileSync(json1Path, JSON.stringify(payload1));
  fs.writeFileSync(json2Path, JSON.stringify(payload2));
  fs.writeFileSync(json3Path, JSON.stringify(payload3));

  const run1 = spawnSync(process.execPath, [SCRIPT_PATH, `--input-json=${json1Path}`, `--out-dir=${outDir}`], { encoding: 'utf8' });
  assert.strictEqual(run1.status, 0, `sync1 failed: ${run1.stderr}`);
  const run2 = spawnSync(process.execPath, [SCRIPT_PATH, `--input-json=${json2Path}`, `--out-dir=${outDir}`], { encoding: 'utf8' });
  assert.strictEqual(run2.status, 0, `sync2 failed: ${run2.stderr}`);
  const run3 = spawnSync(process.execPath, [SCRIPT_PATH, `--input-json=${json3Path}`, `--out-dir=${outDir}`], { encoding: 'utf8' });
  assert.strictEqual(run3.status, 0, `sync3 failed: ${run3.stderr}`);

  // Verify maite_attempts.csv
  const attempts = parseCsv(fs.readFileSync(path.join(outDir, FILE_NAMES.attempts), 'utf8'));
  assert.deepStrictEqual(attempts.headers, HEADERS.attempts);
  assert.strictEqual(attempts.rows.length, 3, 'Attempts should retain dropped event & dedupe overlap (expected 3)');
  assert.strictEqual(attempts.rows[0].timestamp, '2026-12-20T13:55:00.000Z', 'Attempts must be chronological ascending');
  assert.strictEqual(attempts.rows[1].prompt, 'Ich kaufe ___ Apfel, bitte "frisch".', 'Quoted/comma prompt must roundtrip intact');
  assert.strictEqual(attempts.rows[2].is_milo_rescue, 'true', 'is_milo_rescue flag missing');

  // Verify maite_activity.csv
  const activity = parseCsv(fs.readFileSync(path.join(outDir, FILE_NAMES.activity), 'utf8'));
  assert.deepStrictEqual(activity.headers, HEADERS.activity);
  assert.strictEqual(activity.rows.length, 5, 'Activity should retain 5 deduplicated _system rows');
  assert.strictEqual(activity.rows[4].event_type, 'visit');

  // Verify maite_skills_summary.csv (weakest first, unpracticed last)
  const skills = parseCsv(fs.readFileSync(path.join(outDir, FILE_NAMES.skills), 'utf8'));
  assert.deepStrictEqual(skills.headers, HEADERS.skills);
  assert.strictEqual(skills.rows[0].skill_id, 'akk-maskulin');
  assert.strictEqual(skills.rows[0].accuracy_pct, '50');
  assert.strictEqual(skills.rows[0].recent_errors, '1');
  assert.strictEqual(skills.rows[0].recent_rescues, '1');
  assert.strictEqual(skills.rows[0].seen_alltag, '7');
  assert.strictEqual(skills.rows[1].skill_id, 'können');
  assert.strictEqual(skills.rows[1].accuracy_pct, '75');
  assert.strictEqual(skills.rows[2].skill_id, 'akk-unchanged');
  assert.strictEqual(skills.rows[2].accuracy_pct, '100');
  assert.strictEqual(skills.rows[3].skill_id, 'wollen');
  assert.strictEqual(skills.rows[3].accuracy_pct, '');

  // Verify maite_overview.csv (same-day upsert + next-day append + reset_activity cutoff)
  const overview = parseCsv(fs.readFileSync(path.join(outDir, FILE_NAMES.overview), 'utf8'));
  assert.deepStrictEqual(overview.headers, HEADERS.overview);
  assert.strictEqual(overview.rows.length, 2, 'Overview should upsert 2026-12-20 and append 2026-12-21');
  assert.strictEqual(overview.rows[0].date, '2026-12-20');
  assert.strictEqual(overview.rows[0].xp, '260', 'Same-day overview should reflect latest snapshot XP');
  assert.strictEqual(overview.rows[0].total_visits, '3');
  assert.strictEqual(overview.rows[0].weakest_skill_1, 'akkusativ:akk-maskulin (50%)');
  assert.strictEqual(overview.rows[0].weakest_skill_2, 'modalverben:können (75%)');
  assert.strictEqual(overview.rows[0].weakest_skill_3, 'akkusativ:akk-unchanged (100%)');

  assert.strictEqual(overview.rows[1].date, '2026-12-21');
  assert.strictEqual(overview.rows[1].total_visits, '1', 'reset_activity cutoff must reset pre-cutoff visits and count only post-cutoff visit');
  assert.strictEqual(overview.rows[1].last_visit_at, '2026-12-21T09:30:00.000Z');
  assert.strictEqual(overview.rows[1].last_click_at, '', 'reset_activity cutoff must clear pre-cutoff clicks/attempts from last_click_at');
  assert.strictEqual(overview.rows[1].total_attempts, '3', 'reset_activity cutoff must preserve cumulative attempts');

  console.log('PASS: sequential CSV sync, dedupe, retention, weakest-first summary, overview upsert/append & reset_activity cutoff');

  // 4. Verify resolvePin still works optionally, and PIN error from Apps Script prints helpful hint
  const envFile = path.join(tmpDir, '.env.local');
  fs.writeFileSync(envFile, '# comment\nLEHRER_PIN="abc-123"\n');
  assert.strictEqual(resolvePin('', envFile), 'abc-123');
  assert.strictEqual(resolvePin('cli-pin', envFile), 'cli-pin');

  const pinErrJsonPath = path.join(tmpDir, 'pin_err.json');
  fs.writeFileSync(pinErrJsonPath, JSON.stringify({ ok: false, error: 'PIN incorrecto' }));
  const pinErrRun = spawnSync(process.execPath, [SCRIPT_PATH, `--input-json=${pinErrJsonPath}`, `--out-dir=${outDir}`], {
    cwd: tmpDir,
    env: { ...process.env, LEHRER_PIN: '' },
    encoding: 'utf8'
  });
  assert.notStrictEqual(pinErrRun.status, 0, 'Apps Script PIN error must exit non-zero');
  assert(pinErrRun.stderr.includes('PIN incorrecto'), `Unexpected stderr for PIN error: ${pinErrRun.stderr}`);
  assert(pinErrRun.stderr.includes('doGet()'), `Expected Apps Script doGet() hint in stderr: ${pinErrRun.stderr}`);
  console.log('PASS: optional PIN resolution & Apps Script PIN-error hint');

  // 5. Verify dry-run does not create files
  const dryDir = path.join(tmpDir, 'dry');
  const dryRun = spawnSync(process.execPath, [SCRIPT_PATH, `--input-json=${json1Path}`, `--out-dir=${dryDir}`, '--dry-run'], { encoding: 'utf8' });
  assert.strictEqual(dryRun.status, 0, `dry-run failed: ${dryRun.stderr}`);
  assert.strictEqual(fs.existsSync(dryDir), false, 'dry-run must not write files');
  console.log('PASS: --dry-run writes no files');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('ALL ANALYTICS CSV VERIFICATION CHECKS PASSED!');
