const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT, 'audio');

const FILES = [
  { name: 'index.html', path: path.join(ROOT, 'index.html'), isArtifact: false }
];

function createStubEnv(initialStorage = {}) {
  const storage = { ...initialStorage };
  const elements = {};
  const makeEl = (id) => {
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
        addEventListener: () => {},
        querySelectorAll: () => [],
        querySelector: () => null,
        closest: () => null
      };
    }
    return elements[id];
  };

  const audioCalls = [];
  const fallbackCalls = [];
  function MockAudio(src) {
    this.src = src;
    this.playbackRate = 1.0;
    this.pause = () => {};
    this.play = () => { audioCalls.push(src); return Promise.resolve(); };
  }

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
    SpeechSynthesisUtterance: function(t) { this.text = t; },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    fetch: () => Promise.resolve({ json: () => Promise.resolve({ ok: true }) }),
    document: {
      documentElement: { setAttribute: () => {}, removeAttribute: () => {} },
      getElementById: (id) => makeEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    },
    window: {
      location: { search: '' },
      Audio: MockAudio,
      speechSynthesis: {
        getVoices: () => [],
        cancel: () => {},
        speak: (u) => { fallbackCalls.push(u.text); }
      },
      localStorage: {
        getItem: (k) => (k in storage ? storage[k] : null),
        setItem: (k, v) => { storage[k] = String(v); },
        removeItem: (k) => { delete storage[k]; }
      },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {}
      }
    }
  };
  sandbox.window.document = sandbox.document;
  return { sandbox, storage, elements, makeEl, audioCalls, fallbackCalls };
}

function runSuite(file) {
  const html = fs.readFileSync(file.path, 'utf8');

  // 1. Artifact / Portable hygiene checks
  if (file.isArtifact) {
    assert(!/:root\s*\{/.test(html), `${file.name}: artifact MUST NOT define :root`);
    assert(!/\b(bg-white|text-gray-\d+|dark:)/.test(html), `${file.name}: artifact MUST NOT use bg-white/text-gray-*/dark:`);
  } else {
    assert(html.includes('--background: #f9f8f6;'), `${file.name}: missing refreshed minimalist :root palette`);
    assert(html.includes('.hover\\:bg-\\[var\\(--card\\)\\]:hover'), `${file.name}: missing hover:bg-[var(--card)] CSS utility`);
    assert(html.includes('id="btn-theme-toggle"'), `${file.name}: missing portable theme toggle`);
    assert(html.includes("const AUDIO_BASE = 'audio/';"), `${file.name}: missing portable AUDIO_BASE`);
  }

  // Extract inline script (last <script>...</script>)
  const scriptMatch = html.match(/<script>([\s\S]*)<\/script>\s*<\/body>/);
  assert(scriptMatch, `${file.name}: missing main inline script`);
  const script = scriptMatch[1];

  // Boot fresh VM
  const env = createStubEnv();
  const ctx = vm.createContext(env.sandbox);
  vm.runInContext(script, ctx);

  // Expose top-level const/let helpers via eval inside context
  const facts = vm.runInContext('GERMAN_CULTURE_FACTS', ctx);
  assert.strictEqual(facts.length, 32, `${file.name}: expected 32 culture facts, got ${facts.length}`);
  const idSet = new Set(facts.map(f => f.id));
  assert.strictEqual(idSet.size, 32, `${file.name}: duplicate IDs in GERMAN_CULTURE_FACTS`);
  facts.forEach(f => {
    assert(f.category && f.emoji && f.title && f.fact && f.dePhrase && f.deMeaning, `${file.name}: incomplete fact ${f.id}`);
  });

  // 2. Zero repetition test across all 32 facts + persistence check
  const picked = [];
  for (let i = 0; i < 32; i++) {
    const f = vm.runInContext('pickNextUnseenCultureFact()', ctx);
    assert(f && f.id, `${file.name}: pickNextUnseenCultureFact returned null early at ${i}`);
    picked.push(f.id);
  }
  assert.strictEqual(new Set(picked).size, 32, `${file.name}: picked facts contained duplicates`);
  const overflow = vm.runInContext('pickNextUnseenCultureFact()', ctx);
  assert.strictEqual(overflow, null, `${file.name}: expected null once all 32 facts seen`);

  const savedRaw = env.storage['deutsch_studio_maite_v2'];
  assert(savedRaw, `${file.name}: state not persisted to localStorage`);
  const saved = JSON.parse(savedRaw);
  assert.strictEqual(saved.seenCultureFacts.length, 32, `${file.name}: seenCultureFacts not persisted cleanly`);

  // Reload into a fresh VM with persisted localStorage -> still 0 unseen facts left
  const envReload = createStubEnv({ deutsch_studio_maite_v2: savedRaw });
  const ctxReload = vm.createContext(envReload.sandbox);
  vm.runInContext(script, ctxReload);
  assert.strictEqual(vm.runInContext('state.seenCultureFacts.length', ctxReload), 32);
  assert.strictEqual(vm.runInContext('getUnseenCultureFacts().length', ctxReload), 0);

  // 3. Cadence, cooldown, mute, Lehrer & Turbo guards on fresh VM
  const envCadence = createStubEnv();
  const ctxCadence = vm.createContext(envCadence.sandbox);
  vm.runInContext(script, ctxCadence);

  // Answers 1..5 -> must NOT pop up
  for (let i = 1; i <= 5; i++) {
    const shown = vm.runInContext(`maybeTriggerCultureFact({ now: ${100000 + i * 1000} })`, ctxCadence);
    assert.strictEqual(shown, false, `${file.name}: popup triggered too early at answer ${i}`);
  }
  // Answer 6 -> MUST pop up
  assert.strictEqual(vm.runInContext('maybeTriggerCultureFact({ now: 200000 })', ctxCadence), true, `${file.name}: expected trigger at answer 6`);
  assert(vm.runInContext('Boolean(state.activeCultureFact)', ctxCadence), `${file.name}: activeCultureFact not set`);
  assert(!envCadence.elements['culture-popup-host']._classes.has('hidden'), `${file.name}: popup host remained hidden`);

  // Closing works
  vm.runInContext('closeCulturePopup()', ctxCadence);
  assert.strictEqual(vm.runInContext('state.activeCultureFact', ctxCadence), null);
  assert(envCadence.elements['culture-popup-host']._classes.has('hidden'), `${file.name}: popup host not hidden after close`);

  // Answers 7..13 -> false
  for (let i = 7; i <= 13; i++) {
    assert.strictEqual(vm.runInContext(`maybeTriggerCultureFact({ now: ${200000 + i * 20000} })`, ctxCadence), false);
  }
  // Answer 14 within cooldown (200000 + 50000 < 200000 + 150000) -> false!
  assert.strictEqual(vm.runInContext('maybeTriggerCultureFact({ now: 250000 })', ctxCadence), false, `${file.name}: cooldown ignored`);

  // Mute today suppresses popup even at milestone after cooldown
  vm.runInContext('state.cultureSessionAnswers = 23;', ctxCadence);
  vm.runInContext('muteCulturePopupToday()', ctxCadence);
  assert.strictEqual(vm.runInContext('maybeTriggerCultureFact({ now: 900000 })', ctxCadence), false, `${file.name}: muteCulturePopupToday ignored`);

  // Unmute & test Lehrer + Turbo timer suppression
  vm.runInContext("state.culturePopupMutedDate = ''; state.cultureSessionAnswers = 23; state.showLehrerPanel = true;", ctxCadence);
  assert.strictEqual(vm.runInContext('maybeTriggerCultureFact({ now: 900000 })', ctxCadence), false, `${file.name}: Lehrer guard failed`);
  vm.runInContext('state.showLehrerPanel = false; state.turboMode = true; state.timerInterval = 99;', ctxCadence);
  assert.strictEqual(vm.runInContext('maybeTriggerCultureFact({ now: 900000 })', ctxCadence), false, `${file.name}: Turbo active timer guard failed`);
  vm.runInContext('state.turboMode = false; state.timerInterval = null; state.cultureSessionAnswers = 23;', ctxCadence);
  assert.strictEqual(vm.runInContext('maybeTriggerCultureFact({ now: 900000 })', ctxCadence), true, `${file.name}: expected trigger at answer 24 after cooldown`);

  // 4. Legacy v2 save compatibility check (no seenCultureFacts field)
  const legacyPayload = JSON.stringify({
    activeTopicId: 'perfekt',
    xp: 420,
    streak: 7,
    dailyDate: '2026-01-01',
    dailyCount: 3,
    masteryByTopic: { modalverben: { koennen: { right: 5, total: 6 } } },
    stats: { totalCorrect: 28, maxStreak: 9, unlockedBadges: { first_step: '2026-01-01' } }
  });
  const envLegacy = createStubEnv({ deutsch_studio_maite_v2: legacyPayload });
  const ctxLegacy = vm.createContext(envLegacy.sandbox);
  vm.runInContext(script, ctxLegacy);
  assert.strictEqual(vm.runInContext('state.xp', ctxLegacy), 420, `${file.name}: legacy xp lost`);
  assert.strictEqual(vm.runInContext('state.streak', ctxLegacy), 7, `${file.name}: legacy streak lost`);
  assert.strictEqual(vm.runInContext('state.seenCultureFacts.length', ctxLegacy), 0, `${file.name}: legacy seenCultureFacts should start empty`);
  assert.strictEqual(vm.runInContext('Boolean(state.stats.unlockedBadges.first_step)', ctxLegacy), true, `${file.name}: legacy badge lost`);

  // 5. Verify all 32 GERMAN_CULTURE_FACTS phrases resolve to neural MP3s (zero browser fallback)
  for (const f of facts) {
    const k = vm.runInContext(`hashPhrase(${JSON.stringify(f.dePhrase)})`, ctx);
    assert(vm.runInContext(`AUDIO_KEYS.has(${JSON.stringify(k)})`, ctx), `${file.name}: missing AUDIO_KEY for culture fact ${f.id}`);
    const mp3Path = path.join(AUDIO_DIR, `${k}.mp3`);
    assert(fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 1000, `${file.name}: missing or small MP3 ${mp3Path}`);
    vm.runInContext(`speakDe(${JSON.stringify(f.dePhrase)})`, ctx);
  }
  assert.strictEqual(env.audioCalls.length, 32, `${file.name}: expected 32 MP3 Audio calls`);
  assert.strictEqual(env.fallbackCalls.length, 0, `${file.name}: culture facts fell back to robotic browser TTS`);

  console.log(`PASS CULTURE & AESTHETIC SUITE: ${file.name}`);
}

FILES.forEach(runSuite);
console.log('ALL CULTURE POPUP & AESTHETIC VERIFICATION CHECKS PASSED!');
