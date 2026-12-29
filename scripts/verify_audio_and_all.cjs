const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const PORTABLE = path.join(ROOT, 'index.html');
const AUDIO_DIR = path.join(ROOT, 'audio');

function verifyAudioSuite(label, html, expectedBase) {
  const script = html.match(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/i)[1];
  const playedAudio = [];
  const spokenFallback = [];

  function MockAudio(src) {
    this.src = src;
    this.playbackRate = 1.0;
    this.preservesPitch = true;
    this.paused = false;
    this.currentTime = 0;
    this.pause = () => { this.paused = true; };
    this.play = () => {
      playedAudio.push({ src: this.src, playbackRate: this.playbackRate });
      return Promise.resolve();
    };
  }

  let mockVoices = [
    { name: 'Eddy (German (Germany))', lang: 'de-DE' },
    { name: 'Anna', lang: 'de-DE' },
    { name: 'Google Deutsch', lang: 'de-DE' },
    { name: 'Microsoft Tanja Online (Natural)', lang: 'de-DE' }
  ];

  const els = new Map();
  const makeEl = id => {
    let _html = '';
    return {
      id,
      tagName: 'DIV',
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {},
      click() {},
      focus() {},
      setAttribute() {},
      removeAttribute() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      set innerHTML(v) { _html = String(v); },
      get innerHTML() { return _html; },
      set textContent(v) {},
      get textContent() { return ''; }
    };
  };

  const document = {
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById(id) {
      if (!els.has(id)) els.set(id, makeEl(id));
      return els.get(id);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };

  const window = {
    document,
    Audio: MockAudio,
    SpeechSynthesisUtterance: function(txt) { this.text = txt; },
    speechSynthesis: {
      getVoices: () => mockVoices,
      cancel() {},
      speak(u) { spokenFallback.push(u); }
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    scrollTo() {}
  };

  const ctx = vm.createContext({
    window,
    document,
    SpeechSynthesisUtterance: window.SpeechSynthesisUtterance,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Date, Math, Set, Map, Array, Object, Number, String, Boolean, JSON
  });
  vm.runInContext(script, ctx, { filename: label });
  const bindings = vm.runInContext('({ AUDIO_BASE, AUDIO_KEYS, ARTIKEL_27_28_ZOOM, ARTIKEL_27_28_KOFFER, ARTIKEL_27_28_DOCH, REPASO_SEMAFORO_WORDS, REPASO_MISSIONS, REPASO_DRILLS, SPRECHEN_TOPICS, SPRECHEN_UNIVERSAL_REDEMITTEL, state })', ctx);

  // 1. Check AUDIO_BASE & AUDIO_KEYS
  assert.strictEqual(bindings.AUDIO_BASE, expectedBase, `${label}: unexpected AUDIO_BASE`);
  assert(bindings.AUDIO_KEYS.size >= 450, `${label}: expected >= 450 AUDIO_KEYS, got ${bindings.AUDIO_KEYS.size}`);

  // 2. Verify every single key in AUDIO_KEYS exists on disk > 1000 bytes
  for (const key of bindings.AUDIO_KEYS) {
    const filePath = path.join(AUDIO_DIR, `${key}.mp3`);
    assert(fs.existsSync(filePath), `${label}: Missing MP3 for key ${key}`);
    const sz = fs.statSync(filePath).size;
    assert(sz > 1000, `${label}: MP3 too small (${sz} bytes) for key ${key}`);
  }

  // 3. Check fillBlanks
  assert.strictEqual(
    ctx.fillBlanks('Ich ___ um 7 Uhr ___.', 'stehe / auf'),
    'Ich stehe um 7 Uhr auf.',
    `${label}: fillBlanks multi-blank failed`
  );
  assert.strictEqual(
    ctx.fillBlanks('Ich ___ heute ___.', 'aufstehe / ...'),
    'Ich aufstehe heute.',
    `${label}: fillBlanks ellipsis removal failed`
  );

  // 4. Check speakDe hits neural MP3 with ttsRate
  bindings.state.ttsRate = 0.75;
  ctx.speakDe('Ich kann ein bisschen Deutsch sprechen.');
  assert.strictEqual(playedAudio.length, 1, `${label}: Expected neural MP3 playback`);
  const expectedKey = ctx.hashPhrase('Ich kann ein bisschen Deutsch sprechen.');
  assert.strictEqual(playedAudio[0].src, expectedBase + expectedKey + '.mp3');
  assert.strictEqual(playedAudio[0].playbackRate, 0.75);

  // 5. Check speakDe fallback for Infinite Mode phrases not in AUDIO_KEYS
  ctx.speakDe('Am Wochenende hat Jonas eine nagelneue Gitarre aus Köln gekauft.');
  assert.strictEqual(spokenFallback.length, 1, `${label}: Expected browser fallback for dynamic phrase`);
  assert.strictEqual(spokenFallback[0].voice.name, 'Microsoft Tanja Online (Natural)');

  // 6. Check pickBestGermanVoice preference ranking
  mockVoices = [
    { name: 'Eddy (German (Germany))', lang: 'de-DE' },
    { name: 'Anna', lang: 'de-DE' },
    { name: 'Google Deutsch', lang: 'de-DE' }
  ];
  assert.strictEqual(ctx.pickBestGermanVoice().name, 'Google Deutsch');

  mockVoices = [
    { name: 'Anna', lang: 'de-DE' },
    { name: 'Eddy (German (Germany))', lang: 'de-DE' }
  ];
  assert.strictEqual(ctx.pickBestGermanVoice().name, 'Anna');

  // 7. Verify 100% of Infinite Espejo sentences across all 9 Espejo topics hit neural AUDIO_KEYS (zero browser fallback)
  const beforeEspejoFallback = spokenFallback.length;
  const beforeEspejoAudio = playedAudio.length;
  let espejoChecked = 0;
  for (const tid of ['praesens', 'perfekt', 'genus_plural', 'nominativ', 'akkusativ', 'dativ_pronomen', 'pronomen_akk', 'pronomen_dat', 'indefinitpronomen']) {
    const topic = vm.runInContext('TOPICS', ctx).find(t => t.id === tid);
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      const item = topic.generator.nextMirror(seen);
      const fullTarget = tid === 'perfekt'
        ? `${item.targetPrefix}${item.expectedAux}${item.targetMid}${item.expectedPartizip}${item.targetSuffix}`
        : `${item.targetPrefix}${item.expected[0]}${item.targetSuffix}`;
      const srcKey = ctx.hashPhrase(item.sourceDe);
      const tgtKey = ctx.hashPhrase(fullTarget);
      assert(bindings.AUDIO_KEYS.has(srcKey), `${label}/${tid}: Missing Espejo sourceDe AUDIO_KEY for "${item.sourceDe}"`);
      assert(bindings.AUDIO_KEYS.has(tgtKey), `${label}/${tid}: Missing Espejo fullTarget AUDIO_KEY for "${fullTarget}"`);
      if (i < 3) {
        ctx.speakDe(item.sourceDe);
        ctx.speakDe(fullTarget);
      }
      espejoChecked += 2;
    }
  }
  assert.strictEqual(spokenFallback.length, beforeEspejoFallback, `${label}: Infinite Espejo must NEVER fall back to robotic browser TTS`);
  assert.strictEqual(playedAudio.length, beforeEspejoAudio + 54, `${label}: Expected neural MP3 playback for sampled Espejo phrases`);

  // 7b. Verify sampled Infinite Alltag sentences for Cap. 24-26 topics hit neural AUDIO_KEYS (zero fallback)
  const beforeNewAlltagFallback = spokenFallback.length;
  let newAlltagChecked = 0;
  for (const tid of ['pronomen_akk', 'pronomen_dat', 'indefinitpronomen']) {
    const topic = vm.runInContext('TOPICS', ctx).find(t => t.id === tid);
    const seen = new Set();
    for (let i = 0; i < 30; i++) {
      const q = topic.generator.nextAlltag('mix', seen);
      const line = ctx.fillBlanks(q.promptDe, q.options[q.correct]);
      const k = ctx.hashPhrase(line);
      assert(bindings.AUDIO_KEYS.has(k), `${label}/${tid}: Missing Infinite Alltag AUDIO_KEY for "${line}"`);
      ctx.speakDe(line);
      newAlltagChecked += 1;
    }
  }
  assert.strictEqual(spokenFallback.length, beforeNewAlltagFallback, `${label}: New Cap. 24-26 Infinite Alltag must NEVER fall back to robotic browser TTS`);

  // 8. Verify 100% of Infinite Wortkarten cards & Ein Tag scenes hit neural AUDIO_KEYS
  const beforeCardsFallback = spokenFallback.length;
  const cardPools = [
    ...ctx.buildInfiniteCardPool('nominativ'),
    ...ctx.buildInfiniteCardPool('akkusativ', 'mix')
  ];
  for (const c of cardPools) {
    const k = ctx.hashPhrase(c.speak);
    assert(bindings.AUDIO_KEYS.has(k), `${label}: Missing infinite card AUDIO_KEY for "${c.speak}"`);
    ctx.speakDe(c.speak);
  }
  const einTagScenes = ctx.buildEinTagInfinitePool('all');
  for (const sc of einTagScenes) {
    const line = ctx.fillBlanks(sc.promptDe, sc.options[sc.correct]);
    const k = ctx.hashPhrase(line);
    assert(bindings.AUDIO_KEYS.has(k), `${label}: Missing Ein Tag AUDIO_KEY for "${line}"`);
    ctx.speakDe(line);
  }
  assert.strictEqual(spokenFallback.length, beforeCardsFallback, `${label}: Infinite Wortkarten & Ein Tag must NEVER fall back to robotic browser TTS`);

  // 9. Verify 100% of Topic 10 Repaso phrases hit neural AUDIO_KEYS (zero fallback)
  const beforeRepasoFallback = spokenFallback.length;
  const repasoPhrases = [
    ...bindings.REPASO_SEMAFORO_WORDS.map(w => w.speakDe),
    ...bindings.REPASO_MISSIONS.map(m => m.exampleDe),
    ...Object.values(bindings.REPASO_DRILLS).flat().map(d => d.speakDe)
  ];
  for (const line of repasoPhrases) {
    const k = ctx.hashPhrase(line);
    assert(bindings.AUDIO_KEYS.has(k), `${label}: Missing Repaso AUDIO_KEY for "${line}"`);
    ctx.speakDe(line);
  }
  assert.strictEqual(spokenFallback.length, beforeRepasoFallback, `${label}: Repaso must NEVER fall back to robotic browser TTS`);

  // 10. Verify 100% of Charla A1 (Dados de conversación + Redemittel) hit neural AUDIO_KEYS (zero fallback)
  const beforeSprechenFallback = spokenFallback.length;
  const sprechenPhrases = [
    ...bindings.SPRECHEN_UNIVERSAL_REDEMITTEL.map(u => u.speakDe),
    ...bindings.SPRECHEN_TOPICS.flatMap(t => [
      t.titleDe,
      ...t.questions.map(q => q.de),
      ...t.redemittel.map(r => r.speakDe),
      ...t.vocab.map(w => w.de),
      ...(t.classPhrases || []).map(cp => cp.speakDe)
    ])
  ];
  for (const line of sprechenPhrases) {
    const k = ctx.hashPhrase(line);
    assert(bindings.AUDIO_KEYS.has(k), `${label}: Missing Charla A1 AUDIO_KEY for "${line}"`);
    ctx.speakDe(line);
  }
  assert.strictEqual(spokenFallback.length, beforeSprechenFallback, `${label}: Charla A1 must NEVER fall back to robotic browser TTS`);

  // 11. Verify 100% of Caps. 27–28 phrases hit neural AUDIO_KEYS (zero fallback)
  const beforeArt27Fallback = spokenFallback.length;
  const art27Phrases = [
    ...bindings.ARTIKEL_27_28_ZOOM.map(c => c.speakDe),
    ...bindings.ARTIKEL_27_28_KOFFER.map(c => c.speakDe),
    ...bindings.ARTIKEL_27_28_DOCH.flatMap(c => [c.speakDe, c.catPromptDe]),
    'Ich habe einen Rucksack, aber keinen Regenschirm.',
    'Ich habe Stifte, aber keine Hefte.'
  ];
  for (const line of art27Phrases) {
    const k = ctx.hashPhrase(line);
    assert(bindings.AUDIO_KEYS.has(k), `${label}: Missing Caps. 27-28 AUDIO_KEY for "${line}"`);
    ctx.speakDe(line);
  }
  assert.strictEqual(spokenFallback.length, beforeArt27Fallback, `${label}: Caps. 27-28 must NEVER fall back to robotic browser TTS`);

  console.log(`PASS AUDIO SUITE: ${label} (${bindings.AUDIO_KEYS.size} MP3s verified, ${espejoChecked} Espejo checks, ${newAlltagChecked} Cap.24-26 Alltag checks, ${cardPools.length} card checks, ${einTagScenes.length} Ein Tag checks, ${repasoPhrases.length} Repaso checks, ${sprechenPhrases.length} Charla A1 checks, ${art27Phrases.length} Caps.27-28 checks)`);
}

verifyAudioSuite('index.html', fs.readFileSync(PORTABLE, 'utf8'), 'audio/');
