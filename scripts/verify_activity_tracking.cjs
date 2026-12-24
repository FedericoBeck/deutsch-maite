const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const FILES = [
  { name: 'index.html', path: path.resolve(__dirname, '..', 'index.html') }
];

function createEnv({ search = '', initialStorage = {}, initialSession = {} } = {}) {
  const storage = { ...initialStorage };
  const session = { ...initialSession };
  const fetchCalls = [];
  const replaceStateCalls = [];
  const elements = {};

  const makeEl = id => {
    if (!elements[id]) {
      elements[id] = {
        id,
        innerHTML: '',
        textContent: '',
        value: '',
        style: {},
        dataset: {},
        disabled: false,
        _classes: new Set(),
        _listeners: {},
        classList: {
          add: (...c) => c.forEach(x => elements[id]._classes.add(x)),
          remove: (...c) => c.forEach(x => elements[id]._classes.delete(x)),
          toggle: (c, force) => {
            if (force === undefined) {
              if (elements[id]._classes.has(c)) elements[id]._classes.delete(c); else elements[id]._classes.add(c);
            } else if (force) elements[id]._classes.add(c);
            else elements[id]._classes.delete(c);
          },
          contains: (c) => elements[id]._classes.has(c)
        },
        addEventListener: (evt, fn) => {
          (elements[id]._listeners[evt] = elements[id]._listeners[evt] || []).push(fn);
        },
        click: () => {
          (elements[id]._listeners.click || []).forEach(fn => fn({ target: elements[id] }));
        },
        querySelectorAll: () => [],
        querySelector: () => null,
        closest: () => null
      };
    }
    return elements[id];
  };

  const sandbox = {
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    RegExp,
    Error,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    fetch: (url, opts) => {
      fetchCalls.push({ url, opts });
      return Promise.resolve({
        json: () => Promise.resolve({ ok: true, updatedAt: '2026-12-15T16:00:00.000Z' })
      });
    },
    document: {
      visibilityState: 'visible',
      documentElement: { setAttribute: () => {}, removeAttribute: () => {} },
      getElementById: id => makeEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    },
    window: {
      location: { search, pathname: '/deutsch-maite/' },
      history: {
        replaceState: (st, title, url) => { replaceStateCalls.push(url); }
      },
      addEventListener: () => {},
      localStorage: {
        getItem: k => (k in storage ? storage[k] : null),
        setItem: (k, v) => { storage[k] = String(v); },
        removeItem: k => { delete storage[k]; }
      },
      sessionStorage: {
        getItem: k => (k in session ? session[k] : null),
        setItem: (k, v) => { session[k] = String(v); },
        removeItem: k => { delete session[k]; }
      }
    }
  };
  sandbox.window.document = sandbox.document;
  return { sandbox, storage, session, fetchCalls, replaceStateCalls, elements };
}

function testFile(file) {
  const html = fs.readFileSync(file.path, 'utf8');
  const script = html.match(/<script>([\s\S]*)<\/script>\s*<\/body>/)[1];

  // 0. Random guest opening plain public URL ('') without verified Maite key: ZERO telemetry/sync!
  const envGuest = createEnv({ search: '' });
  const ctxGuest = vm.createContext(envGuest.sandbox);
  vm.runInContext(script, ctxGuest);
  assert.strictEqual(vm.runInContext('state.visitCount', ctxGuest), 0, `${file.name}: random guest must NOT increment visitCount`);
  assert.strictEqual(vm.runInContext('state.lastVisitAt', ctxGuest), '', `${file.name}: random guest must NOT set lastVisitAt`);
  assert.strictEqual(envGuest.fetchCalls.length, 0, `${file.name}: random guest must make 0 fetch calls`);
  const guestClickBtn = { id: 'btn-milo-mascot', textContent: 'Milo', closest: sel => (sel.includes('button') ? guestClickBtn : null) };
  assert.strictEqual(vm.runInContext('recordUserClick', ctxGuest)(guestClickBtn, { now: Date.now() }), false, `${file.name}: random guest click must be ignored`);
  vm.runInContext(`recordAttempt({ skillId: 'können', isCorrect: true, detail: { mode: 'Alltag', prompt: 'P', chosen: 'kann', correct: 'kann' } })`, ctxGuest);
  assert.strictEqual(vm.runInContext('state.xp > 0', ctxGuest), true, `${file.name}: guest still earns local XP`);
  assert.strictEqual(vm.runInContext('state.pendingSyncEvents.length', ctxGuest), 0, `${file.name}: guest must NOT queue remote events`);
  assert.strictEqual(envGuest.fetchCalls.length, 0, `${file.name}: guest exercise must NOT POST to remote`);
  assert.strictEqual(envGuest.elements['btn-lehrer-open'].classList.contains('hidden'), true, `${file.name}: guest must NOT see #btn-lehrer-open`);

  // 1. Maite opens personal link (?u=maite-2026) on new browser: binds device, strips URL via replaceState, logs visitCount=1 WITHOUT snapshot!
  const env1 = createEnv({ search: '?u=maite-2026' });
  const ctx1 = vm.createContext(env1.sandbox);
  vm.runInContext(script, ctx1);

  assert.strictEqual(env1.storage['deutsch_verified_student_v1'], 'maite', `${file.name}: personal URL must bind deutsch_verified_student_v1`);
  assert.strictEqual(env1.replaceStateCalls[0], '/deutsch-maite/', `${file.name}: personal URL must strip token via history.replaceState`);
  assert.strictEqual(vm.runInContext('state.visitCount', ctx1), 1, `${file.name}: initial verified visitCount should be 1`);
  assert(vm.runInContext('Boolean(state.lastVisitAt)', ctx1), `${file.name}: lastVisitAt should be set`);
  assert.strictEqual(env1.fetchCalls.length, 1, `${file.name}: initial verified visit should trigger 1 sync POST`);
  const firstBody = JSON.parse(env1.fetchCalls[0].opts.body);
  assert.strictEqual('snapshot' in firstBody, false, `${file.name}: MUST NOT send snapshot when xp===0`);
  assert.strictEqual(firstBody.events.length, 1);
  assert.strictEqual(firstBody.events[0].topicId, '_system');
  assert.strictEqual(firstBody.events[0].mode, 'visit');
  assert.strictEqual(env1.elements['btn-lehrer-open'].classList.contains('hidden'), true, `${file.name}: Maite must NOT see #btn-lehrer-open`);

  // 2. Maite returns to clean URL ('') on verified device: reload < 60s deduped; returning > 30m counts visitCount = 2
  const savedAfterVisit = env1.storage['deutsch_studio_maite_v2'];
  const envReload = createEnv({
    search: '',
    initialStorage: { deutsch_studio_maite_v2: savedAfterVisit, deutsch_verified_student_v1: 'maite' },
    initialSession: { deutsch_visit_logged_v1: env1.session.deutsch_visit_logged_v1 }
  });
  const ctxReload = vm.createContext(envReload.sandbox);
  vm.runInContext(script, ctxReload);
  assert.strictEqual(vm.runInContext('state.visitCount', ctxReload), 1, `${file.name}: quick reload double-counted visitCount`);

  const futureMs = Date.now() + 31 * 60 * 1000;
  vm.runInContext(`recordPlatformVisit({ now: ${futureMs}, forceNewSession: true })`, ctxReload);
  assert.strictEqual(vm.runInContext('state.visitCount', ctxReload), 2, `${file.name}: return after 30m should increment visitCount to 2`);

  // 3. Click tracking, 25s throttle, and #brand-badge-pill ignore
  const pillTarget = { id: 'brand-badge-pill', textContent: 'Deutsch-Studio', closest: sel => (sel.includes('#brand-badge-pill') ? pillTarget : null) };
  assert.strictEqual(vm.runInContext('recordUserClick', ctxReload)(pillTarget, { now: futureMs + 1000 }), false, `${file.name}: brand pill click should be ignored`);

  const miloBtn = { id: 'btn-milo-mascot', textContent: 'Milo', closest: sel => (sel.includes('button') ? miloBtn : null) };
  assert.strictEqual(vm.runInContext('recordUserClick', ctxReload)(miloBtn, { now: futureMs + 30000 }), true);
  assert.strictEqual(vm.runInContext('state.lastClickLabel', ctxReload), 'Milo 🐱');
  const afterClickQueue = vm.runInContext('state.pendingSyncEvents.filter(e => e.mode === "click").length', ctxReload);
  assert(afterClickQueue >= 1, `${file.name}: click should queue _system click event`);

  // Rapid second click within 25s updates local lastClickLabel without adding another remote click event
  const countBeforeRapid = vm.runInContext('state.pendingSyncEvents.length', ctxReload);
  const cultureBtn = { id: 'btn-culture-fact', textContent: '0/32', closest: sel => (sel.includes('button') ? cultureBtn : null) };
  vm.runInContext('recordUserClick', ctxReload)(cultureBtn, { now: futureMs + 35000 });
  assert.strictEqual(vm.runInContext('state.lastClickLabel', ctxReload), 'Dato cultural 🥨');
  assert.strictEqual(vm.runInContext('state.pendingSyncEvents.length', ctxReload), countBeforeRapid, `${file.name}: rapid click should be throttled from remote queue`);

  // 4. Modo Lehrer URL (?lehrer=1) marks browser permanently as teacher device, blocks all POST telemetry, and fetches GET without PIN
  const envLehrer = createEnv({ search: '?lehrer=1', initialStorage: { deutsch_studio_maite_v2: savedAfterVisit } });
  const ctxLehrer = vm.createContext(envLehrer.sandbox);
  vm.runInContext(script, ctxLehrer);
  assert.strictEqual(envLehrer.storage['deutsch_lehrer_device_v1'], '1', `${file.name}: ?lehrer=1 must set deutsch_lehrer_device_v1`);
  assert.strictEqual(vm.runInContext('state.visitCount', ctxLehrer), 1, `${file.name}: ?lehrer=1 must not increment visitCount`);
  const lehrerPosts = envLehrer.fetchCalls.filter(c => c.opts && c.opts.method === 'POST');
  assert.strictEqual(lehrerPosts.length, 0, `${file.name}: ?lehrer=1 must not POST telemetry`);
  assert.strictEqual(envLehrer.fetchCalls.length, 1, `${file.name}: ?lehrer=1 must fetch report automatically`);
  assert(!envLehrer.fetchCalls[0].url.includes('pin='), `${file.name}: ?lehrer=1 fetch must NOT include pin=`);
  assert.strictEqual(vm.runInContext('recordUserClick', ctxLehrer)(miloBtn, { now: futureMs + 60000 }), false, `${file.name}: ?lehrer=1 must not record clicks`);
  vm.runInContext('state.lehrerData = null; renderLehrerDashboard(document.getElementById("view-container"));', ctxLehrer);
  assert(!envLehrer.elements['view-container'].innerHTML.includes('lehrer-pin-input'), `${file.name}: Modo Lehrer must NOT render PIN input`);

  // 4a-bis. Persistent #btn-lehrer-open button remains visible after closing dashboard & re-opens Modo Lehrer on click
  assert.strictEqual(envLehrer.elements['btn-lehrer-open'].classList.contains('hidden'), false, `${file.name}: teacher device must see #btn-lehrer-open`);
  vm.runInContext('state.showLehrerPanel = false; renderHeaderStats(); renderView();', ctxLehrer);
  assert.strictEqual(envLehrer.elements['btn-lehrer-open'].classList.contains('hidden'), false, `${file.name}: #btn-lehrer-open must stay visible after closing panel`);
  envLehrer.elements['btn-lehrer-open'].click();
  assert.strictEqual(vm.runInContext('state.showLehrerPanel', ctxLehrer), true, `${file.name}: clicking #btn-lehrer-open must reopen Modo Lehrer`);

  // 4b. Re-opening personal URL (?u=maite-2026) on teacher's own browser MUST remain excluded and NEVER bind student key
  const envTeacherPlainUrl = createEnv({ search: '?u=maite-2026', initialStorage: { deutsch_studio_maite_v2: savedAfterVisit, deutsch_lehrer_device_v1: '1' } });
  const ctxTeacherPlain = vm.createContext(envTeacherPlainUrl.sandbox);
  vm.runInContext(script, ctxTeacherPlain);
  assert.strictEqual(envTeacherPlainUrl.storage['deutsch_verified_student_v1'], undefined, `${file.name}: teacher browser must NEVER bind student key`);
  assert.strictEqual(vm.runInContext('state.visitCount', ctxTeacherPlain), 1, `${file.name}: teacher browser on personal URL must NOT increment visitCount`);
  assert.strictEqual(envTeacherPlainUrl.fetchCalls.length, 0, `${file.name}: teacher browser on personal URL must make 0 fetch calls`);
  assert.strictEqual(vm.runInContext('recordUserClick', ctxTeacherPlain)(miloBtn, { now: futureMs + 90000 }), false, `${file.name}: teacher browser must ignore clicks`);

  // 5. Analytics exclusion & Modo Lehrer explicit attendance UI rendering
  const mockRemote = {
    ok: true,
    updatedAt: '2026-12-15T16:10:00.000Z',
    snapshot: {
      xp: 350,
      streak: 4,
      dailyCount: 6,
      visitCount: 5,
      lastVisitAt: '2026-12-15T15:50:00.000Z',
      lastClickAt: '2026-12-15T16:08:00.000Z',
      lastClickLabel: 'Dato cultural 🥨',
      masteryByTopic: { modalverben: { können: { right: 8, total: 10 } } },
      seenCountsByTopic: { modalverben: 9 },
      stats: { totalCorrect: 22, maxStreak: 6, miloRescues: 3, daysPracticed: ['2026-12-14', '2026-12-15'], unlockedBadges: { first_step: '2026-12-14' } }
    },
    events: [
      { ts: '2026-12-15T16:08:00.000Z', topicId: '_system', skillId: 'click', mode: 'click', prompt: 'Dato cultural 🥨', chosen: 'Modales', correct: '', isCorrect: true, isMiloRescue: false },
      { ts: '2026-12-15T15:50:00.000Z', topicId: '_system', skillId: 'visit', mode: 'visit', prompt: 'Entró a la plataforma', chosen: 'Modales', correct: '', isCorrect: true, isMiloRescue: false },
      { ts: '2026-12-15T16:05:00.000Z', topicId: 'modalverben', skillId: 'können', mode: 'Alltag', prompt: 'Ich ___ gut schwimmen.', chosen: 'will', correct: 'kann', isCorrect: false, isMiloRescue: false },
      { ts: '2026-12-15T16:04:00.000Z', topicId: 'modalverben', skillId: 'können', mode: 'Alltag', prompt: 'Wir ___ kommen.', chosen: 'können', correct: 'können', isCorrect: true, isMiloRescue: false }
    ]
  };
  vm.runInContext(`
    state.lehrerData = ${JSON.stringify(mockRemote)};
    state.lehrerFilter = 'errors';
    renderLehrerDashboard(document.getElementById('view-container'));
  `, ctxLehrer);
  const dashHtml = envLehrer.elements['view-container'].innerHTML;
  assert(dashHtml.includes('Total de veces que entró Maite: 5'), `${file.name}: missing explicit total visits`);
  assert(dashHtml.includes('Maite entró por última vez el '), `${file.name}: missing explicit Maite entered sentence`);
  assert(dashHtml.includes('Último clic de Maite:'), `${file.name}: missing explicit last click label`);
  assert(dashHtml.includes('Solo cuentan los dispositivos vinculados con el link exclusivo de Maite'), `${file.name}: missing exclusive link notice`);
  assert(dashHtml.includes('Copiar link exclusivo de Maite'), `${file.name}: missing Copy Maite link button`);
  assert(dashHtml.includes('Limpiar mis pruebas de accesos'), `${file.name}: missing reset activity button`);
  assert(dashHtml.includes('Dato cultural 🥨'), `${file.name}: missing lastClickLabel in dashboard`);
  assert(dashHtml.includes('Accesos y clics (2)'), `${file.name}: missing Accesos y clics (2) pill`);
  assert(dashHtml.includes('id="btn-lehrer-export-csv"'), `${file.name}: missing Exportar CSV button in Modo Lehrer`);
  assert(dashHtml.includes('50%'), `${file.name}: accuracy should ignore _system events (1/2 = 50%)`);

  // 5a. buildLehrerAttemptsCsv exports RFC-4180 CSV, excludes _system events, sorts chronologically ascending
  const csvSampleEvents = [
    { ts: '2026-12-15T16:08:00.000Z', topicId: '_system', skillId: 'click', mode: 'click', prompt: 'Dato cultural', chosen: 'Modales', correct: '', isCorrect: true, isMiloRescue: false },
    { ts: '2026-12-15T16:05:00.000Z', topicId: 'akkusativ', skillId: 'akk-maskulin', mode: 'Alltag', prompt: 'Ich sage: "Hallo, ich kaufe ___ Apfel".', chosen: 'ein', correct: 'einen', isCorrect: false, isMiloRescue: true },
    { ts: '2026-12-15T16:04:00.000Z', topicId: 'modalverben', skillId: 'können', mode: 'Alltag', prompt: 'Wir ___ kommen.', chosen: 'können', correct: 'können', isCorrect: true, isMiloRescue: false }
  ];
  const exportedCsv = vm.runInContext(`buildLehrerAttemptsCsv(${JSON.stringify(csvSampleEvents)})`, ctxLehrer);
  const csvLines = exportedCsv.trim().split('\n');
  assert.strictEqual(csvLines[0], 'timestamp,topic_id,skill_id,mode,prompt,chosen,correct,is_correct,is_milo_rescue', `${file.name}: unexpected CSV header`);
  assert.strictEqual(csvLines.length, 3, `${file.name}: CSV must exclude _system events (header + 2 rows)`);
  assert(csvLines[1].startsWith('2026-12-15T16:04:00.000Z,modalverben,können,Alltag,'), `${file.name}: CSV must be sorted chronologically ascending`);
  assert(csvLines[2].includes('"Ich sage: ""Hallo, ich kaufe ___ Apfel""."'), `${file.name}: CSV must RFC-4180 escape quotes and commas`);
  assert(csvLines[2].endsWith(',false,true'), `${file.name}: CSV booleans mismatch`);

  // 5b. reset_activity cutoff marker clears older test visits/clicks cleanly while keeping practice events
  const cutoffEvents = [
    { ts: '2026-12-15T16:12:00.000Z', topicId: '_system', skillId: 'reset_activity', mode: 'reset_activity', prompt: 'Reinicio de conteo de accesos', chosen: '', correct: '', isCorrect: true, isMiloRescue: false },
    ...mockRemote.events
  ];
  const afterReset = vm.runInContext(`computeActivityMetrics(${JSON.stringify(mockRemote.snapshot)}, ${JSON.stringify(cutoffEvents)})`, ctxLehrer);
  assert.strictEqual(afterReset.visitCount, 0, `${file.name}: cutoff should zero older visitCount`);
  assert.strictEqual(afterReset.lastVisitAt, '', `${file.name}: cutoff should clear older lastVisitAt`);
  assert.strictEqual(afterReset.lastClickAt, '', `${file.name}: cutoff should clear older lastClickAt`);
  assert.strictEqual(afterReset.practiceEvents.length, 2, `${file.name}: cutoff must preserve practiceEvents`);

  // New Maite visit strictly AFTER cutoff counts as 1
  const postCutoffEvents = [
    { ts: '2026-12-15T16:15:00.000Z', topicId: '_system', skillId: 'visit', mode: 'visit', prompt: 'Entró a la plataforma', chosen: 'Modales', correct: '', isCorrect: true, isMiloRescue: false },
    ...cutoffEvents
  ];
  const afterNewVisit = vm.runInContext(`computeActivityMetrics(${JSON.stringify(mockRemote.snapshot)}, ${JSON.stringify(postCutoffEvents)})`, ctxLehrer);
  assert.strictEqual(afterNewVisit.visitCount, 1, `${file.name}: post-cutoff visit should count as 1`);
  assert.strictEqual(afterNewVisit.lastVisitAt, '2026-12-15T16:15:00.000Z');

  // Switch filter to activity and render
  vm.runInContext(`
    state.lehrerFilter = 'activity';
    renderLehrerDashboard(document.getElementById('view-container'));
  `, ctxLehrer);
  const actHtml = envLehrer.elements['view-container'].innerHTML;
  assert(actHtml.includes('🚪 Entrada') && actHtml.includes('👆 Clic'), `${file.name}: activity filter log failed to render system events`);

  // 6. Legacy save compatibility check
  const legacyRaw = JSON.stringify({ xp: 180, streak: 3, masteryByTopic: { modalverben: { können: { right: 4, total: 4 } } } });
  const envLeg = createEnv({ search: '?lehrer=1', initialStorage: { deutsch_studio_maite_v2: legacyRaw } });
  const ctxLeg = vm.createContext(envLeg.sandbox);
  vm.runInContext(script, ctxLeg);
  assert.strictEqual(vm.runInContext('state.xp', ctxLeg), 180);
  assert.strictEqual(vm.runInContext('state.visitCount', ctxLeg), 0);

  console.log(`PASS ACTIVITY & LEHRER TRACKING SUITE: ${file.name}`);
}

FILES.forEach(testFile);
console.log('ALL ACTIVITY TRACKING VERIFICATION CHECKS PASSED!');
