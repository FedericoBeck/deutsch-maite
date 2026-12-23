#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const LEHRER_SYNC_URL = 'https://script.google.com/macros/s/AKfycbzki-cvTPL3yj4pauvfidI2LBkdcexpwj_fKgSl_ODc8ndZkiTjuZdBU9QrmFiWbbu7/exec';
const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'analytics');

const HEADERS = {
  attempts: [
    'timestamp',
    'topic_id',
    'skill_id',
    'mode',
    'prompt',
    'chosen',
    'correct',
    'is_correct',
    'is_milo_rescue'
  ],
  activity: [
    'timestamp',
    'event_type',
    'detail',
    'topic_context'
  ],
  skills: [
    'updated_at',
    'topic_id',
    'skill_id',
    'right',
    'total',
    'accuracy_pct',
    'recent_errors',
    'recent_rescues',
    'seen_alltag'
  ],
  overview: [
    'date',
    'updated_at',
    'xp',
    'streak',
    'max_streak',
    'daily_count',
    'days_practiced',
    'badges_unlocked',
    'milo_rescues',
    'total_visits',
    'last_visit_at',
    'last_click_at',
    'last_click_label',
    'total_attempts',
    'total_errors',
    'accuracy_pct',
    'weakest_skill_1',
    'weakest_skill_2',
    'weakest_skill_3'
  ]
};

const FILE_NAMES = {
  attempts: 'maite_attempts.csv',
  activity: 'maite_activity.csv',
  skills: 'maite_skills_summary.csv',
  overview: 'maite_overview.csv'
};

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map(h => escapeCsvCell(row[h])).join(','));
  }
  return lines.join('\n') + '\n';
}

function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      records.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      records.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  // Drop trailing completely empty lines
  while (records.length > 0 && records[records.length - 1].length === 1 && records[records.length - 1][0] === '') {
    records.pop();
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0];
  const rows = [];
  for (let r = 1; r < records.length; r++) {
    const rec = records[r];
    if (rec.length === 1 && rec[0] === '') continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = rec[c] !== undefined ? rec[c] : '';
    }
    rows.push(obj);
  }
  return { headers, rows };
}

function parseBoolString(value) {
  return value === true || value === 'true' || value === 'TRUE' || value === '1' ? 'true' : 'false';
}

function compareTimestampsAsc(a, b) {
  const ma = Date.parse(a || '');
  const mb = Date.parse(b || '');
  const va = !Number.isNaN(ma);
  const vb = !Number.isNaN(mb);
  if (va && vb && ma !== mb) return ma - mb;
  if (va && !vb) return -1;
  if (!va && vb) return 1;
  return String(a || '').localeCompare(String(b || ''));
}

function attemptKey(row) {
  return [
    row.timestamp,
    row.topic_id,
    row.skill_id,
    row.mode,
    row.prompt,
    row.chosen,
    row.correct,
    row.is_correct,
    row.is_milo_rescue
  ].join('|');
}

function activityKey(row) {
  return [
    row.timestamp,
    row.event_type,
    row.detail,
    row.topic_context
  ].join('|');
}

function readExistingRows(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  return parseCsv(raw).rows;
}

function parseArgs(argv) {
  const opts = { pin: '', outDir: DEFAULT_OUT_DIR, inputJson: '', dryRun: false };
  for (const arg of argv) {
    if (arg.startsWith('--pin=')) {
      opts.pin = arg.slice('--pin='.length);
    } else if (arg.startsWith('--out-dir=')) {
      opts.outDir = path.resolve(arg.slice('--out-dir='.length));
    } else if (arg.startsWith('--input-json=')) {
      opts.inputJson = path.resolve(arg.slice('--input-json='.length));
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    }
  }
  return opts;
}

function readEnvLocalPin(envFilePath) {
  if (!fs.existsSync(envFilePath)) return '';
  const content = fs.readFileSync(envFilePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?LEHRER_PIN\s*=\s*(.*)$/);
    if (!match) continue;
    let val = match[1].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) return val;
  }
  return '';
}

function resolvePin(cliPin = '', envLocalPath = path.join(REPO_ROOT, '.env.local')) {
  const fromCli = String(cliPin || '').trim();
  if (fromCli) return fromCli;
  const fromEnv = String(process.env.LEHRER_PIN || '').trim();
  if (fromEnv) return fromEnv;
  return readEnvLocalPin(envLocalPath).trim();
}

function mergeAndBuildAnalytics(remoteData, existing = {}) {
  const updatedAt = (remoteData && remoteData.updatedAt) ? String(remoteData.updatedAt) : new Date().toISOString();
  const snap = (remoteData && remoteData.snapshot && typeof remoteData.snapshot === 'object') ? remoteData.snapshot : null;
  const events = Array.isArray(remoteData && remoteData.events) ? remoteData.events : [];

  // 1. Merge attempts (cumulative, deduplicated, excludes _system)
  const attemptMap = new Map();
  for (const row of (existing.attempts || [])) {
    const normalized = {
      timestamp: String(row.timestamp || ''),
      topic_id: String(row.topic_id || ''),
      skill_id: String(row.skill_id || ''),
      mode: String(row.mode || ''),
      prompt: String(row.prompt || ''),
      chosen: String(row.chosen || ''),
      correct: String(row.correct || ''),
      is_correct: parseBoolString(row.is_correct),
      is_milo_rescue: parseBoolString(row.is_milo_rescue)
    };
    if (normalized.topic_id === '_system') continue;
    attemptMap.set(attemptKey(normalized), normalized);
  }
  const existingAttemptCount = attemptMap.size;

  // 2. Merge activity (cumulative, deduplicated, only _system)
  const activityMap = new Map();
  for (const row of (existing.activity || [])) {
    const normalized = {
      timestamp: String(row.timestamp || ''),
      event_type: String(row.event_type || ''),
      detail: String(row.detail || ''),
      topic_context: String(row.topic_context || '')
    };
    activityMap.set(activityKey(normalized), normalized);
  }
  const existingActivityCount = activityMap.size;

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const ts = String(ev.ts || ev.timestamp || '');
    const topicId = String(ev.topicId || ev.topic_id || '');
    if (topicId === '_system') {
      const actRow = {
        timestamp: ts,
        event_type: String(ev.mode || ev.skillId || 'system'),
        detail: String(ev.prompt || ''),
        topic_context: String(ev.chosen || '')
      };
      activityMap.set(activityKey(actRow), actRow);
    } else {
      const attRow = {
        timestamp: ts,
        topic_id: topicId,
        skill_id: String(ev.skillId || ev.skill_id || ''),
        mode: String(ev.mode || ''),
        prompt: String(ev.prompt || ''),
        chosen: String(ev.chosen || ''),
        correct: String(ev.correct || ''),
        is_correct: parseBoolString(ev.isCorrect !== undefined ? ev.isCorrect : ev.is_correct),
        is_milo_rescue: parseBoolString(ev.isMiloRescue !== undefined ? ev.isMiloRescue : ev.is_milo_rescue)
      };
      attemptMap.set(attemptKey(attRow), attRow);
    }
  }

  const attempts = Array.from(attemptMap.values()).sort((a, b) => compareTimestampsAsc(a.timestamp, b.timestamp));
  const activity = Array.from(activityMap.values()).sort((a, b) => compareTimestampsAsc(a.timestamp, b.timestamp));
  const newAttemptsAdded = attempts.length - existingAttemptCount;
  const newActivityAdded = activity.length - existingActivityCount;

  // 3. Recompute skills summary
  const skillAttemptStats = new Map();
  const skillPairs = new Map();
  const ensurePair = (topicId, skillId) => {
    const t = String(topicId || '');
    const s = String(skillId || '');
    if (!t || !s) return null;
    const k = `${t}\0${s}`;
    if (!skillPairs.has(k)) skillPairs.set(k, { topic_id: t, skill_id: s });
    return k;
  };

  for (const att of attempts) {
    const k = ensurePair(att.topic_id, att.skill_id);
    if (!k) continue;
    if (!skillAttemptStats.has(k)) {
      skillAttemptStats.set(k, { right: 0, total: 0, errors: 0, rescues: 0 });
    }
    const st = skillAttemptStats.get(k);
    st.total += 1;
    if (att.is_correct === 'true') st.right += 1;
    else st.errors += 1;
    if (att.is_milo_rescue === 'true') st.rescues += 1;
  }

  const masteryByTopic = (snap && snap.masteryByTopic && typeof snap.masteryByTopic === 'object') ? snap.masteryByTopic : {};
  const seenCountsByTopic = (snap && snap.seenCountsByTopic && typeof snap.seenCountsByTopic === 'object') ? snap.seenCountsByTopic : {};

  for (const [topicId, skillsObj] of Object.entries(masteryByTopic)) {
    if (!skillsObj || typeof skillsObj !== 'object') continue;
    for (const skillId of Object.keys(skillsObj)) {
      ensurePair(topicId, skillId);
    }
  }

  const skills = [];
  for (const [k, pair] of skillPairs.entries()) {
    const fromAttempts = skillAttemptStats.get(k) || { right: 0, total: 0, errors: 0, rescues: 0 };
    const snapEntry = masteryByTopic[pair.topic_id] && masteryByTopic[pair.topic_id][pair.skill_id];
    const hasSnapTotal = snapEntry && typeof snapEntry === 'object' && typeof snapEntry.total === 'number';
    const right = hasSnapTotal ? Number(snapEntry.right || 0) : fromAttempts.right;
    const total = hasSnapTotal ? Number(snapEntry.total || 0) : fromAttempts.total;
    const accuracyPct = total > 0 ? Math.round((right / total) * 100) : '';
    const seenAlltag = typeof seenCountsByTopic[pair.topic_id] === 'number' ? seenCountsByTopic[pair.topic_id] : '';

    skills.push({
      updated_at: updatedAt,
      topic_id: pair.topic_id,
      skill_id: pair.skill_id,
      right,
      total,
      accuracy_pct: accuracyPct,
      recent_errors: fromAttempts.errors,
      recent_rescues: fromAttempts.rescues,
      seen_alltag: seenAlltag
    });
  }

  skills.sort((a, b) => {
    const aEmpty = a.accuracy_pct === '';
    const bEmpty = b.accuracy_pct === '';
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    if (!aEmpty && !bEmpty && Number(a.accuracy_pct) !== Number(b.accuracy_pct)) {
      return Number(a.accuracy_pct) - Number(b.accuracy_pct);
    }
    if (b.recent_errors !== a.recent_errors) return b.recent_errors - a.recent_errors;
    const tc = a.topic_id.localeCompare(b.topic_id);
    if (tc !== 0) return tc;
    return a.skill_id.localeCompare(b.skill_id);
  });

  // 4. Activity cutoff metrics (matches computeActivityMetrics in modalverben-spiel.html)
  let cutoffMs = -1;
  for (const act of activity) {
    if (act.event_type === 'reset_activity' && act.timestamp) {
      const ms = Date.parse(act.timestamp);
      if (!Number.isNaN(ms) && ms > cutoffMs) cutoffMs = ms;
    }
  }
  const afterCutoff = ts => {
    if (cutoffMs <= 0) return true;
    if (!ts) return false;
    const ms = Date.parse(ts);
    return !Number.isNaN(ms) && ms > cutoffMs;
  };

  const visitEvents = activity.filter(a => a.event_type === 'visit' && afterCutoff(a.timestamp));
  const clickEvents = activity.filter(a => a.event_type === 'click' && afterCutoff(a.timestamp));

  const snapVisitValid = Boolean(snap && snap.lastVisitAt && afterCutoff(snap.lastVisitAt));
  const snapVisitCount = (snapVisitValid && typeof snap.visitCount === 'number') ? snap.visitCount : 0;
  const totalVisits = Math.max(snapVisitCount, visitEvents.length);

  let lastVisitAt = '';
  let lastVisitMs = -1;
  const visitCandidates = [];
  if (snapVisitValid) visitCandidates.push(snap.lastVisitAt);
  for (const v of visitEvents) {
    if (v.timestamp) visitCandidates.push(v.timestamp);
  }
  for (const ts of visitCandidates) {
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > lastVisitMs) {
      lastVisitMs = ms;
      lastVisitAt = ts;
    }
  }

  let lastClickAt = '';
  let lastClickLabel = '';
  let lastClickMs = -1;
  const considerClick = (ts, label) => {
    if (!ts || !afterCutoff(ts)) return;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > lastClickMs) {
      lastClickMs = ms;
      lastClickAt = ts;
      lastClickLabel = label || 'Interacción en plataforma';
    }
  };
  if (snap && snap.lastClickAt) {
    considerClick(snap.lastClickAt, snap.lastClickLabel || 'Interacción en plataforma');
  }
  for (const c of clickEvents) {
    considerClick(c.timestamp, c.detail || 'Clic en plataforma');
  }
  for (const att of attempts) {
    const lbl = att.topic_id ? `${att.mode} · ${att.topic_id}` : (att.mode || 'Interacción');
    considerClick(att.timestamp, lbl);
  }

  // 5. Upsert daily overview row
  const snapStats = (snap && snap.stats && typeof snap.stats === 'object') ? snap.stats : {};
  const totalAttempts = attempts.length;
  const totalErrors = attempts.filter(a => a.is_correct === 'false').length;
  const globalAcc = totalAttempts > 0 ? Math.round(((totalAttempts - totalErrors) / totalAttempts) * 100) : '';
  const practicedWeakest = skills.filter(s => Number(s.total) > 0).slice(0, 3);
  const fmtWeak = s => (s ? `${s.topic_id}:${s.skill_id} (${s.accuracy_pct}%)` : '');
  const dateKey = (updatedAt || new Date().toISOString()).slice(0, 10);

  const overviewMap = new Map();
  for (const row of (existing.overview || [])) {
    if (!row.date) continue;
    overviewMap.set(String(row.date), row);
  }
  overviewMap.set(dateKey, {
    date: dateKey,
    updated_at: updatedAt,
    xp: (snap && typeof snap.xp === 'number') ? snap.xp : 0,
    streak: (snap && typeof snap.streak === 'number') ? snap.streak : 0,
    max_streak: typeof snapStats.maxStreak === 'number' ? snapStats.maxStreak : 0,
    daily_count: (snap && typeof snap.dailyCount === 'number') ? snap.dailyCount : 0,
    days_practiced: Array.isArray(snapStats.daysPracticed) ? snapStats.daysPracticed.length : 0,
    badges_unlocked: (snapStats.unlockedBadges && typeof snapStats.unlockedBadges === 'object') ? Object.keys(snapStats.unlockedBadges).length : 0,
    milo_rescues: typeof snapStats.miloRescues === 'number' ? snapStats.miloRescues : 0,
    total_visits: totalVisits,
    last_visit_at: lastVisitAt,
    last_click_at: lastClickAt,
    last_click_label: lastClickLabel,
    total_attempts: totalAttempts,
    total_errors: totalErrors,
    accuracy_pct: globalAcc,
    weakest_skill_1: fmtWeak(practicedWeakest[0]),
    weakest_skill_2: fmtWeak(practicedWeakest[1]),
    weakest_skill_3: fmtWeak(practicedWeakest[2])
  });

  const overview = Array.from(overviewMap.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));

  return {
    attempts,
    activity,
    skills,
    overview,
    stats: {
      updatedAt,
      newAttemptsAdded,
      totalAttempts,
      totalErrors,
      accuracyPct: globalAcc,
      newActivityAdded,
      totalVisits,
      lastVisitAt,
      weakestSkills: practicedWeakest
    }
  };
}

function syncAnalytics(remoteData, { outDir = DEFAULT_OUT_DIR, dryRun = false } = {}) {
  const existing = {
    attempts: readExistingRows(path.join(outDir, FILE_NAMES.attempts)),
    activity: readExistingRows(path.join(outDir, FILE_NAMES.activity)),
    overview: readExistingRows(path.join(outDir, FILE_NAMES.overview))
  };

  const result = mergeAndBuildAnalytics(remoteData, existing);

  if (!dryRun) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, FILE_NAMES.attempts), toCsv(HEADERS.attempts, result.attempts), 'utf8');
    fs.writeFileSync(path.join(outDir, FILE_NAMES.activity), toCsv(HEADERS.activity, result.activity), 'utf8');
    fs.writeFileSync(path.join(outDir, FILE_NAMES.skills), toCsv(HEADERS.skills, result.skills), 'utf8');
    fs.writeFileSync(path.join(outDir, FILE_NAMES.overview), toCsv(HEADERS.overview, result.overview), 'utf8');
  }

  return result;
}

async function fetchRemoteReport(pin = '') {
  const cleanPin = String(pin || '').trim();
  const url = cleanPin ? `${LEHRER_SYNC_URL}?pin=${encodeURIComponent(cleanPin)}` : LEHRER_SYNC_URL;
  const res = await fetch(url, { method: 'GET', redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al consultar Google Apps Script.`);
  }
  return res.json();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let data;

  if (opts.inputJson) {
    const raw = fs.readFileSync(opts.inputJson, 'utf8');
    data = JSON.parse(raw);
  } else {
    const pin = resolvePin(opts.pin);
    data = await fetchRemoteReport(pin);
  }

  if (!data || data.ok !== true) {
    const msg = (data && data.error) ? String(data.error) : 'Respuesta inválida desde Google Apps Script.';
    const hint = msg.toLowerCase().includes('pin')
      ? '\nGoogle Apps Script todavía exige PIN en doGet(). Quitá la validación del PIN en tu Apps Script y reimplementalo como Nueva versión.'
      : '';
    console.error(`No se pudo sincronizar las analíticas: ${msg}${hint}`);
    process.exit(1);
  }

  const result = syncAnalytics(data, { outDir: opts.outDir, dryRun: opts.dryRun });
  const s = result.stats;
  const modeTag = opts.dryRun ? ' (dry-run, sin escribir archivos)' : '';
  console.log(`Sincronización completa${modeTag} · ${s.updatedAt}`);
  console.log(`- Intentos nuevos: ${s.newAttemptsAdded} | Total acumulado: ${s.totalAttempts} | Errores: ${s.totalErrors} | Precisión: ${s.accuracyPct === '' ? '—' : s.accuracyPct + '%'}`);
  console.log(`- Ingresos registrados: ${s.totalVisits} | Última visita: ${s.lastVisitAt || 'Sin registro'}`);
  if (s.weakestSkills.length > 0) {
    const weakText = s.weakestSkills.map(w => `${w.topic_id}:${w.skill_id} (${w.accuracy_pct}%)`).join(', ');
    console.log(`- Puntos más flojos: ${weakText}`);
  } else {
    console.log('- Puntos más flojos: todavía sin intentos suficientes.');
  }
}

module.exports = {
  LEHRER_SYNC_URL,
  HEADERS,
  FILE_NAMES,
  escapeCsvCell,
  toCsv,
  parseCsv,
  mergeAndBuildAnalytics,
  syncAnalytics,
  resolvePin
};

if (require.main === module) {
  main().catch(err => {
    console.error(`Error inesperado al sincronizar analíticas: ${err && err.message ? err.message : String(err)}`);
    process.exit(1);
  });
}
