const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const PORTABLE = path.resolve(__dirname, '..', 'index.html');

function makeMockDom() {
  const els = new Map();
  function createEl(id = '', tag = 'DIV') {
    let _innerHTML = '';
    let _textContent = '';
    const classes = new Set();
    const listeners = {};
    const el = {
      id,
      tagName: tag,
      dataset: {},
      style: {},
      disabled: false,
      value: '',
      classList: {
        add(...c) { c.forEach(x => classes.add(x)); },
        remove(...c) { c.forEach(x => classes.delete(x)); },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c); else classes.add(c);
          } else if (force) classes.add(c);
          else classes.delete(c);
        },
        contains(c) { return classes.has(c); }
      },
      addEventListener(evt, fn) {
        (listeners[evt] = listeners[evt] || []).push(fn);
      },
      click() {
        (listeners.click || []).forEach(fn => fn({ target: el }));
      },
      focus() {},
      scrollIntoView() {},
      setAttribute() {},
      removeAttribute() {},
      getAttribute() { return null; },
      querySelector() { return null; },
      querySelectorAll(sel) {
        const mAttr = sel.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
        if (mAttr && _innerHTML) {
          const attrName = mAttr[1];
          const re = new RegExp(`${attrName}="([^"]+)"`, 'g');
          const found = [];
          let match;
          while ((match = re.exec(_innerHTML)) !== null) {
            const child = createEl('', 'BUTTON');
            const camel = attrName.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            child.dataset[camel] = match[1];
            found.push(child);
          }
          return found;
        }
        return [];
      },
      set innerHTML(v) { _innerHTML = String(v); },
      get innerHTML() { return _innerHTML; },
      set textContent(v) { _textContent = String(v); },
      get textContent() { return _textContent; }
    };
    return el;
  }
  const store = new Map();
  const document = {
    body: createEl('body', 'BODY'),
    documentElement: createEl('html', 'HTML'),
    getElementById(id) {
      if (!els.has(id)) els.set(id, createEl(id));
      return els.get(id);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const window = {
    document,
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); }
    },
    scrollTo() {},
    __store: store
  };
  return { window, document, els };
}

function extractInlineScript(html) {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  assert(scripts.length >= 1, 'Expected inline script block');
  return scripts.map(m => m[1]).join('\n');
}

function verifyArtifactRules(html) {
  assert(html.includes('https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js'), 'Artifact must include Tailwind CDN');
  assert(!/:root\s*\{/.test(html), 'Artifact must NOT define :root CSS fallbacks');
  assert(!/\btext-\[10px\]|\btext-\[11px\]/.test(html), 'Artifact must keep minimum text-xs (12px)');
  assert(!/\b(bg-white|bg-black|bg-slate-|bg-gray-|text-slate-|text-gray-|dark:)/.test(html), 'Artifact must not hardcode light/dark utility classes');
}

function verifyPortableRules(html) {
  assert(!/<script[^>]+src=/i.test(html), 'Portable index.html must have zero external script src');
  assert(!/<link[^>]+href=["']https?:/i.test(html), 'Portable index.html must have zero external http/https links');
  assert(html.includes('id="btn-theme-toggle"'), 'Portable index.html must include #btn-theme-toggle');

  const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/i);
  assert(styleMatch, 'Portable index.html must have <style> block');
  const styleText = styleMatch[1];

  const staticHtml = html.replace(/<style>[\s\S]*?<\/style>/i, '');
  const classMatches = [...staticHtml.matchAll(/class="([^"]+)"/g)];
  const ignored = new Set(['nav-tab', 'tab-strip', 'anim-pop', 'tile-btn', 'milo-bob', 'milo-eye']);
  const missing = [];
  for (const m of classMatches) {
    const raw = m[1].replace(/\$\{[^}]+\}/g, ' ');
    for (const cls of raw.split(/\s+/).filter(Boolean)) {
      if (ignored.has(cls) || cls.includes('${')) continue;
      const cssEscaped = cls.replace(/([:\[\]()/.])/g, '\\$1');
      if (!styleText.includes('.' + cssEscaped)) {
        missing.push(cls);
      }
    }
  }
  assert.strictEqual(missing.length, 0, 'Missing CSS utilities in portable index.html <style>: ' + [...new Set(missing)].join(', '));
}

function makeCtx(scriptCode, dom, label) {
  const ctx = vm.createContext({
    window: dom.window,
    document: dom.document,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Date, Math, Set, Map, Array, Object, Number, String, Boolean, JSON
  });
  vm.runInContext(scriptCode, ctx, { filename: label });
  const bindings = vm.runInContext('({ TOPICS, RANKS, BADGES, state, VOCAB_ARTIKEL, PARTIZIP_BUCKETS, PLURAL_BUCKETS, WHATSAPP_QUESTIONS, FLIPPED_MODULES, EIN_TAG_VERBOS_TABS, EIN_TAG_SECTIONS, EIN_TAG_SCENES, ARTIKEL_27_28_ZOOM, ARTIKEL_27_28_KOFFER, ARTIKEL_27_28_DOCH, REPASO_SEMAFORO_WORDS, REPASO_MISSIONS, REPASO_DRILLS, SPRECHEN_TOPICS, SPRECHEN_UNIVERSAL_REDEMITTEL, SPRECHEN_GRAMMAR_FILTERS, buildEinTagInfinitePool, buildInfiniteCardPool })', ctx);
  Object.assign(ctx, bindings);
  return ctx;
}

function runSuite(label, html) {
  const scriptCode = extractInlineScript(html);
  const dom = makeMockDom();
  const ctx = makeCtx(scriptCode, dom, label);

  // 1. Structure counts
  assert.strictEqual(ctx.TOPICS.length, 16, `${label}: expected 16 topics (15 curriculum + 1 standalone)`);
  assert.strictEqual(ctx.RANKS.length, 6, `${label}: expected 6 ranks`);
  assert.strictEqual(ctx.BADGES.length, 26, `${label}: expected 26 badges`);
  assert.strictEqual(ctx.VOCAB_ARTIKEL.length, 33, `${label}: expected 33 vocab articles`);
  assert.strictEqual(ctx.PARTIZIP_BUCKETS.length, 22, `${label}: expected 22 partizip items`);
  assert.strictEqual(ctx.PLURAL_BUCKETS.length, 20, `${label}: expected 20 plural items`);

  // 2. Validate every topic's arrays (Alltag >= 18, Mixer >= 18 exact tokens, Blitz >= 18 valid correct idx)
  for (const topic of ctx.TOPICS) {
    assert(topic.alltag.length >= 18, `${label}/${topic.id}: alltag < 18`);
    for (const q of topic.alltag) {
      assert(q.options && q.options.length >= 2 && q.correct >= 0 && q.correct < q.options.length, `${label}/${topic.id}/${q.id}: invalid options/correct`);
    }
    if (topic.mixer) {
      const minMixer = topic.id === 'modalverben' ? 10 : 18;
      assert(topic.mixer.length >= minMixer, `${label}/${topic.id}: mixer < ${minMixer}`);
      for (const m of topic.mixer) {
        const tokSorted = [...m.tokens].sort().join('|');
        const solSorted = [...m.solutions[0].split(' ')].sort().join('|');
        assert.strictEqual(tokSorted, solSorted, `${label}/${topic.id}/${m.id}: tokens mismatch solution`);
      }
    }
    if (topic.blitz) {
      const minBlitz = topic.id === 'modalverben' ? 10 : 18;
      assert(topic.blitz.length >= minBlitz, `${label}/${topic.id}: blitz < ${minBlitz}`);
      for (const b of topic.blitz) {
        assert(b.correct >= 0 && b.correct < b.options.length, `${label}/${topic.id}/${b.id}: invalid blitz correct`);
        assert(b.question || b.promptEs, `${label}/${topic.id}/${b.id}: missing question`);
        assert(b.takeaway || b.explanation, `${label}/${topic.id}/${b.id}: missing takeaway`);
      }
    }
    if (topic.mirror) {
      assert(topic.mirror.length >= 18, `${label}/${topic.id}: mirror < 18`);
    }
  }

  // 3. Test all 11 Core Infinite Generators (80 cards each, zero immediate back-to-back repeats)
  const coreIds = ['modalverben', 'praesens', 'imperativ_trennbar', 'perfekt', 'genus_plural', 'nominativ', 'akkusativ', 'dativ_pronomen', 'pronomen_akk', 'pronomen_dat', 'indefinitpronomen'];
  for (const coreId of coreIds) {
    const t = ctx.TOPICS.find(x => x.id === coreId);
    assert(t && t.isCore && t.generator, `${label}: missing core generator on ${coreId}`);

    ctx.switchTopic(coreId);
    assert.strictEqual(ctx.state.waMode, 'infinite', `${label}/${coreId}: waMode should default to infinite`);
    if (t.generator.nextMixer) assert.strictEqual(ctx.state.mixMode, 'infinite', `${label}/${coreId}: mixMode should default to infinite`);
    if (t.generator.nextMirror) assert.strictEqual(ctx.state.mirrorMode, 'infinite', `${label}/${coreId}: mirrorMode should default to infinite`);
    if (t.generator.nextBlitz) assert.strictEqual(ctx.state.blitzMode, 'infinite', `${label}/${coreId}: blitzMode should default to infinite`);
    if (t.generator.nextCard) assert.strictEqual(ctx.state.flippedCardMode, 'infinite', `${label}/${coreId}: flippedCardMode should default to infinite`);

    const sAlltag = new Set();
    const sMixer = new Set();
    const sMirror = new Set();
    const sBlitz = new Set();
    const sCard = new Set();
    const sCardMix = new Set();
    let prevWaSig = '', prevMixSig = '', prevMirSig = '', prevBlitzSig = '', prevCardId = '', prevCardMixId = '';

    for (let i = 0; i < 80; i++) {
      const q = t.generator.nextAlltag('mix', sAlltag);
      assert(q && q.options && q.correct >= 0 && q.correct < q.options.length, `${label}/${coreId} nextAlltag invalid`);
      const waSig = `${q.promptDe}|${q.options[q.correct]}`;
      assert.notStrictEqual(waSig, prevWaSig, `${label}/${coreId}: back-to-back duplicate in nextAlltag (${waSig})`);
      prevWaSig = waSig;

      if (t.generator.nextMixer) {
        const m = t.generator.nextMixer(sMixer);
        assert.strictEqual([...m.tokens].sort().join('|'), [...m.solutions[0].split(' ')].sort().join('|'), `${label}/${coreId} nextMixer mismatch`);
        assert.notStrictEqual(m.solutions[0], prevMixSig, `${label}/${coreId}: back-to-back duplicate in nextMixer`);
        prevMixSig = m.solutions[0];
      }
      if (t.generator.nextMirror) {
        const mr = t.generator.nextMirror(sMirror);
        assert(mr && mr.sourceDe && mr.choices && mr.choices.length === 4, `${label}/${coreId} nextMirror invalid`);
        const mirSig = `${mr.sourceDe}|${mr.targetPrefix || ''}|${mr.expected ? mr.expected[0] : mr.expectedPartizip}`;
        assert.notStrictEqual(mirSig, prevMirSig, `${label}/${coreId}: back-to-back duplicate in nextMirror`);
        prevMirSig = mirSig;
      }
      if (t.generator.nextBlitz) {
        const bl = t.generator.nextBlitz(sBlitz);
        assert(bl && bl.options && bl.options.length >= 3 && bl.correct >= 0 && bl.correct < bl.options.length && bl.question && bl.takeaway, `${label}/${coreId} nextBlitz invalid`);
        const blSig = `${bl.question}|${bl.options[bl.correct]}`;
        assert.notStrictEqual(blSig, prevBlitzSig, `${label}/${coreId}: back-to-back duplicate in nextBlitz`);
        prevBlitzSig = blSig;
      }
      if (t.generator.nextCard) {
        if (coreId === 'akkusativ') {
          const cb = t.generator.nextCard('blue', sCard);
          assert(cb && cb.word && cb.def && cb.akk && cb.gender === 'm', `${label}/${coreId} nextCard('blue') invalid`);
          assert.notStrictEqual(cb.id, prevCardId, `${label}/${coreId}: back-to-back duplicate in nextCard('blue')`);
          prevCardId = cb.id;
          const cm = t.generator.nextCard('mix', sCardMix);
          assert(cm && cm.word && cm.def && cm.akk && cm.speak, `${label}/${coreId} nextCard('mix') invalid`);
          assert.notStrictEqual(cm.id, prevCardMixId, `${label}/${coreId}: back-to-back duplicate in nextCard('mix')`);
          prevCardMixId = cm.id;
        } else {
          const cn = t.generator.nextCard(sCard);
          assert(cn && cn.word && cn.def && cn.indef && cn.neg && cn.speak, `${label}/${coreId} nextCard invalid`);
          assert.notStrictEqual(cn.id, prevCardId, `${label}/${coreId}: back-to-back duplicate in nextCard`);
          prevCardId = cn.id;
        }
      }
    }
    if (t.generator.nextEinTag) {
      assert.strictEqual(ctx.state.einTagMode, 'infinite', `${label}/${coreId}: einTagMode should default to infinite`);
      for (const secF of ['all', 'morgens', 'schule', 'nachmittags']) {
        const sEt = new Set();
        let prevEtId = '', prevEtGender = '';
        for (let j = 0; j < 80; j++) {
          const es = t.generator.nextEinTag(secF, sEt);
          assert(es && es.promptDe && es.options && es.correct >= 0 && es.correct < es.options.length && es.nouns && es.nouns.length >= 1, `${label}/${coreId} nextEinTag(${secF}) invalid`);
          if (secF !== 'all') assert.strictEqual(es.section, secF, `${label}/${coreId} nextEinTag(${secF}) section mismatch`);
          assert.notStrictEqual(es.id, prevEtId, `${label}/${coreId} nextEinTag(${secF}): back-to-back duplicate id`);
          assert.notStrictEqual(es.nouns[0].gender, prevEtGender, `${label}/${coreId} nextEinTag(${secF}): back-to-back identical gender (${prevEtGender})`);
          prevEtId = es.id;
          prevEtGender = es.nouns[0].gender;
        }
      }
    }
  }
  for (const focusedId of ['negation', 'fundamentos']) {
    ctx.switchTopic(focusedId);
    assert.strictEqual(ctx.state.waMode, 'curated', `${label}/${focusedId}: non-core topic should stay curated`);
  }

  // 3b. Verify Nominativ, Akkusativ, Dativ, Pronomen Akk/Dat, Indefinitpronomen & Repaso disable countdown timer even if state.turboMode = true
  assert.strictEqual(ctx.isTimerAllowedForTopic('nominativ'), false, `${label}: nominativ must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('akkusativ'), false, `${label}: akkusativ must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('dativ_pronomen'), false, `${label}: dativ_pronomen must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('pronomen_akk'), false, `${label}: pronomen_akk must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('pronomen_dat'), false, `${label}: pronomen_dat must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('indefinitpronomen'), false, `${label}: indefinitpronomen must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('artikel_27'), false, `${label}: artikel_27 must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('artikel_28'), false, `${label}: artikel_28 must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('repaso'), false, `${label}: repaso must disallow timer`);
  assert.strictEqual(ctx.isTimerAllowedForTopic('modalverben'), true, `${label}: modalverben allows timer`);
  for (const untimedId of ['nominativ', 'akkusativ', 'dativ_pronomen', 'pronomen_akk', 'pronomen_dat', 'indefinitpronomen', 'artikel_27', 'artikel_28', 'repaso']) {
    ctx.switchTopic(untimedId);
    ctx.state.turboMode = true;
    ctx.startQuestionTimer(() => {});
    assert.strictEqual(ctx.state.timerInterval, null, `${label}/${untimedId}: startQuestionTimer must never start an interval`);
    assert.strictEqual(dom.document.getElementById('btn-mode-toggle').textContent, '🧘 Sin límite de tiempo');
  }
  ctx.state.turboMode = false;

  // 4. Test renderSpickzettel & ALL tabs across ALL 6 topics without crashes
  const viewEl = dom.document.getElementById('view-container');
  for (const t of ctx.TOPICS) {
    ctx.switchTopic(t.id);
    for (const tab of t.tabs) {
      ctx.switchTab(tab.id);
      assert(viewEl.innerHTML.length > 100, `${label}/${t.id}/${tab.id} rendered empty`);
    }
  }

  // 5. Test Mirror (Espejo de Mutaciones): Curated deterministic checks + 2-step Milo coaching
  ctx.switchTopic('praesens');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // Er spricht
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('sprecht', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && ctx.state.mirrorMiloTip.length > 10, `${label}: mirror Milo tip missing`);
  assert(!ctx.state.mirrorMiloTip.includes('spricht'), `${label}: mirror Milo tip must NOT spoil answer`);
  ctx.submitMirrorAnswer('spricht', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 1);

  // Switch to Perfekt Mirror
  ctx.switchTopic('perfekt');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // habe ... gegessen
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('habe ... geesst', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('gegessen'), `${label}: perfekt mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('habe ... gegessen', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 2);

  // Topic 7: Género & Plural Mirror
  ctx.switchTopic('genus_plural');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // Filme
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('Films', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: genus_plural mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('Filme'), `${label}: genus_plural mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('Filme', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 3);

  // Topic 8: Nominativ Mirror
  ctx.switchTopic('nominativ');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // Der
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('Die', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: nominativ mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('Der '), `${label}: nominativ mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('Der', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 4);

  // Topic 9: Akkusativ Mirror
  ctx.switchTopic('akkusativ');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // einen
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('ein', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: akkusativ mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('einen'), `${label}: akkusativ mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('einen', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 5);

  // Topic 11: Personalpronomen im Akkusativ Mirror (Cap. 24)
  ctx.switchTopic('pronomen_akk');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // ihn
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('ihm', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: pronomen_akk mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('ihn'), `${label}: pronomen_akk mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('ihn', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 6);

  // Topic 12: Personalpronomen im Dativ Mirror (Cap. 25)
  ctx.switchTopic('pronomen_dat');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // mir
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('mich', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: pronomen_dat mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('mir'), `${label}: pronomen_dat mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('mir', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 7);

  // Topic 13: Indefinitpronomen Mirror (Cap. 26)
  ctx.switchTopic('indefinitpronomen');
  ctx.state.mirrorMode = 'curated';
  ctx.switchTab('mirror');
  ctx.state.mirrorIndex = 0; // spricht
  ctx.resetMirrorCardState();
  ctx.submitMirrorAnswer('sprechen', viewEl); // wrong 1st try
  assert.strictEqual(ctx.state.mirrorResolved, false, `${label}: indefinitpronomen mirror should allow retry after 1st mistake`);
  assert(ctx.state.mirrorMiloTip && !ctx.state.mirrorMiloTip.includes('spricht'), `${label}: indefinitpronomen mirror Milo must not spoil`);
  ctx.submitMirrorAnswer('spricht', viewEl); // 2nd try right
  assert.strictEqual(ctx.state.mirrorResolved, true);
  assert.strictEqual(ctx.state.mirrorCorrect, true);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 8);

  // 5b. Test Infinite Blitz on Topic 5 (imperativ_trennbar) with 2-step Milo coaching
  ctx.switchTopic('imperativ_trennbar');
  ctx.switchTab('blitz');
  assert.strictEqual(ctx.state.blitzMode, 'infinite', `${label}: imperativ_trennbar should default to infinite blitz`);
  const blitzCard = ctx.state.blitzGenCard;
  assert(blitzCard && blitzCard.options && blitzCard.correct >= 0, `${label}: infinite blitz card should render`);
  const wrongBlitzIdx = blitzCard.options.findIndex((_, i) => i !== blitzCard.correct);
  ctx.handleBlitzChoice(wrongBlitzIdx);
  assert.strictEqual(ctx.state.blitzResolved, false, `${label}: infinite blitz must allow 2nd try after Milo hint`);
  assert(ctx.state.blitzMiloTip && !ctx.state.blitzMiloTip.includes(blitzCard.options[blitzCard.correct]), `${label}: infinite blitz Milo must not spoil`);
  ctx.handleBlitzChoice(blitzCard.correct);
  assert.strictEqual(ctx.state.blitzResolved, true);
  assert.strictEqual(ctx.state.blitzGenCount, 1);
  assert(ctx.state.stats.infiniteSolved >= 1, `${label}: infinite blitz solve should increment infiniteSolved`);

  // 6. Test Classifier (Artículos, Participios & Plurales) with 2-step Milo coaching
  ctx.switchTopic('genus_plural');
  ctx.switchTab('classifier');
  ctx.state.clfSubMode = 'plural';
  ctx.state.clfIndex = 0;
  ctx.resetClfCardState();
  const plItem = ctx.state.clfDeckPlural[0];
  const wrongPl = ['en', 'e', 'er', 's-zero'].find(b => b !== plItem.bucket);
  ctx.handleClassifierChoice(wrongPl, viewEl);
  assert.strictEqual(ctx.state.clfResolved, false, `${label}: plural classifier should allow retry`);
  assert(ctx.state.clfMiloTip && ctx.state.clfMiloTip.length > 10);
  ctx.handleClassifierChoice(plItem.bucket, viewEl);
  assert.strictEqual(ctx.state.clfResolved, true);
  assert.strictEqual(ctx.state.stats.classifierSolved, 1);

  ctx.state.clfSubMode = 'artikel';
  ctx.state.clfIndex = 0;
  ctx.resetClfCardState();
  const artItem = ctx.state.clfDeckArtikel[0];
  const wrongArt = ['der', 'die', 'das'].find(a => a !== artItem.article);
  ctx.handleClassifierChoice(wrongArt, viewEl);
  assert.strictEqual(ctx.state.clfResolved, false, `${label}: classifier should allow retry`);
  assert(ctx.state.clfMiloTip && ctx.state.clfMiloTip.length > 10);
  ctx.handleClassifierChoice(artItem.article, viewEl);
  assert.strictEqual(ctx.state.clfResolved, true);
  assert.strictEqual(ctx.state.stats.classifierSolved, 2);

  ctx.state.clfSubMode = 'partizip';
  ctx.state.clfIndex = 0;
  ctx.resetClfCardState();
  const partItem = ctx.state.clfDeckPartizip[0];
  const wrongB = ['ge-t', 'no-ge', 'ge-en'].find(b => b !== partItem.bucket);
  ctx.handleClassifierChoice(wrongB, viewEl);
  assert.strictEqual(ctx.state.clfResolved, false);
  ctx.handleClassifierChoice(partItem.bucket, viewEl);
  assert.strictEqual(ctx.state.clfResolved, true);
  assert.strictEqual(ctx.state.stats.classifierSolved, 3);

  // Classifier continuous auto-reshuffle check at end of deck
  dom.els.delete('btn-clf-next');
  ctx.state.clfIndex = ctx.state.clfDeckPartizip.length - 1;
  const prevLastPartizip = ctx.state.clfDeckPartizip[ctx.state.clfIndex];
  ctx.renderClassifier(viewEl);
  const clfNextBtn = dom.document.getElementById('btn-clf-next');
  assert(clfNextBtn, `${label}: clf next button missing`);
  clfNextBtn.click();
  assert.strictEqual(ctx.state.clfIndex, 0, `${label}: classifier should wrap to 0 and reshuffle`);
  assert.notStrictEqual(ctx.state.clfDeckPartizip[0].id, prevLastPartizip.id, `${label}: classifier reshuffle must avoid immediate repeat`);

  // 6b. Test Blended Learning / Flipped Classroom (🃏 Cartas & Clase) on Nominativ & Akkusativ
  assert.strictEqual(ctx.FLIPPED_MODULES.nominativ.cards.length, 10, `${label}: nominativ flipped cards === 10`);
  assert.strictEqual(ctx.FLIPPED_MODULES.nominativ.sprint.length, 6, `${label}: nominativ flipped sprint === 6`);
  assert.strictEqual(ctx.FLIPPED_MODULES.nominativ.after.length, 10, `${label}: nominativ flipped after === 10`);
  assert.strictEqual(ctx.FLIPPED_MODULES.akkusativ.cards.length, 8, `${label}: akkusativ flipped cards === 8`);
  assert.strictEqual(ctx.FLIPPED_MODULES.akkusativ.sprint.length, 10, `${label}: akkusativ flipped sprint === 10`);
  assert.strictEqual(ctx.FLIPPED_MODULES.akkusativ.after.length, 9, `${label}: akkusativ flipped after === 9`);

  // Phase 1 (Infinite + Curated): Reversible Wortkarten 3D flip + Ya me la sé + Repasar luego + Mazo Infinito
  const nomPool = ctx.buildInfiniteCardPool('nominativ');
  const akkBluePool = ctx.buildInfiniteCardPool('akkusativ', 'blue');
  const akkMixPool = ctx.buildInfiniteCardPool('akkusativ', 'mix');
  assert(nomPool.length >= 70, `${label}: expected >= 70 Nominativ infinite cards, got ${nomPool.length}`);
  assert(akkBluePool.length >= 30, `${label}: expected >= 30 Akkusativ blue cards, got ${akkBluePool.length}`);
  assert(akkMixPool.length >= 70, `${label}: expected >= 70 Akkusativ mix cards, got ${akkMixPool.length}`);

  ctx.switchTopic('nominativ');
  ctx.switchTab('flipped');
  assert.strictEqual(ctx.state.flippedPhase, 'pre');
  assert.strictEqual(ctx.state.flippedCardMode, 'infinite', `${label}: flippedCardMode defaults to infinite`);
  dom.els.delete('flipped-card-inner');
  dom.els.delete('btn-flipped-toggle');
  dom.els.delete('btn-flipped-later');
  dom.els.delete('btn-flipped-known');
  ctx.renderFlipped(viewEl);
  assert(viewEl.innerHTML.includes('Check-in en mi cuarto en Alemania'), `${label}: missing Modulo 1 title`);
  assert(viewEl.innerHTML.includes('Mazo Infinito'), `${label}: missing Mazo Infinito button`);
  assert(viewEl.innerHTML.includes('wortkarte-deck') && viewEl.innerHTML.includes('wortkarte-inner') && viewEl.innerHTML.includes('wortkarte-front') && viewEl.innerHTML.includes('wortkarte-back'), `${label}: missing 3D playing-card markup`);
  dom.document.getElementById('btn-flipped-toggle').click();
  assert.strictEqual(ctx.state.flippedCardFlipped, true, `${label}: Wortkarte toggle must flip`);
  assert.strictEqual(dom.document.getElementById('flipped-card-inner').classList.contains('is-flipped'), true, `${label}: #flipped-card-inner must gain is-flipped class`);
  dom.document.getElementById('btn-flipped-toggle').click();
  assert.strictEqual(ctx.state.flippedCardFlipped, false, `${label}: Wortkarte toggle must flip back`);
  assert.strictEqual(dom.document.getElementById('flipped-card-inner').classList.contains('is-flipped'), false, `${label}: #flipped-card-inner must remove is-flipped class`);

  // Infinite review queue + endless advancement
  const queuedInfCardId = ctx.state.flippedCardCurrent.id;
  dom.document.getElementById('btn-flipped-later').click();
  assert.strictEqual(ctx.state.flippedCardReviewQueue.length, 1, `${label}: Repasar luego in infinite mode adds card to review queue`);
  assert.strictEqual(ctx.state.flippedCardReviewQueue[0].card.id, queuedInfCardId);
  assert.strictEqual(ctx.state.flippedCardCount, 2, `${label}: infinite card count increments`);
  for (let s = 0; s < 5; s++) {
    dom.els.delete('btn-flipped-known');
    ctx.renderFlipped(viewEl);
    dom.document.getElementById('btn-flipped-known').click();
  }
  assert.strictEqual(ctx.state.flippedSectionHits, 5, `${label}: infinite Ya me la sé increments section hits`);
  assert.strictEqual(ctx.state.flippedCardReviewQueue.length, 0, `${label}: spaced review card surfaced back from queue`);

  // Also test curated 10-card deck re-queue behavior
  ctx.state.flippedCardMode = 'curated';
  ctx.initFlippedSection('pre', false, true);
  dom.els.delete('btn-flipped-later');
  dom.els.delete('btn-flipped-known');
  ctx.renderFlipped(viewEl);
  const firstCardWord = ctx.state.flippedDeck[0].word;
  dom.document.getElementById('btn-flipped-later').click();
  assert.strictEqual(ctx.state.flippedDeck[ctx.state.flippedDeck.length - 1].word, firstCardWord, `${label}: Repasar luego must re-queue card in curated mode`);
  dom.els.delete('btn-flipped-known');
  ctx.renderFlipped(viewEl);
  dom.document.getElementById('btn-flipped-known').click();
  assert.strictEqual(ctx.state.flippedSectionHits, 1, `${label}: Ya me la sé increments section hits in curated mode`);

  // Phase 2 Sprint: 2-step Socratic Milo coaching on Nominativ + Phase 3 render
  ctx.initFlippedSection('sprint', false);
  const nomSpr0 = ctx.state.flippedDeck[0]; // Das ist ___ Bett -> ein
  const wrongNomIdx = nomSpr0.options.findIndex((_, i) => i !== nomSpr0.correct);
  ctx.handleFlippedChoice(wrongNomIdx, viewEl);
  assert.strictEqual(ctx.state.flippedResolved, false, `${label}: flipped sprint must allow retry after Milo tip`);
  assert(ctx.state.flippedMiloTip && !ctx.state.flippedMiloTip.includes(`"${nomSpr0.options[nomSpr0.correct]}"`), `${label}: flipped Milo tip must not spoil answer`);
  ctx.handleFlippedChoice(nomSpr0.correct, viewEl);
  assert.strictEqual(ctx.state.flippedResolved, true);
  assert.strictEqual(ctx.state.flippedSectionHits, 1);
  assert.strictEqual(ctx.state.flippedSectionStreak, 1);
  ctx.initFlippedSection('after', false);
  ctx.renderFlipped(viewEl);
  assert(viewEl.innerHTML.includes('der Montag'), `${label}: Nominativ flipped after must show days reference`);

  // Topic 9 (Akkusativ) Flipped Classroom: Wortkarten "Solo Azules", Sprint "Detector de Azul", Misiones + Bonus J5
  ctx.switchTopic('akkusativ');
  ctx.switchTab('flipped');
  assert(viewEl.innerHTML.includes('Solo Azules'), `${label}: Akkusativ flipped must render Solo Azules`);
  ctx.initFlippedSection('sprint', false);
  const akkSpr0 = ctx.state.flippedDeck[0]; // Ich bestelle ___ Salat -> einen
  const wrongAkkIdx = akkSpr0.options.findIndex((_, i) => i !== akkSpr0.correct);
  ctx.handleFlippedChoice(wrongAkkIdx, viewEl);
  assert.strictEqual(ctx.state.flippedResolved, false);
  assert(ctx.state.flippedMiloTip && !ctx.state.flippedMiloTip.includes(akkSpr0.options[akkSpr0.correct]), `${label}: Akkusativ Milo must not spoil`);
  ctx.handleFlippedChoice(akkSpr0.correct, viewEl);
  assert.strictEqual(ctx.state.flippedResolved, true);
  ctx.initFlippedSection('after', false);
  ctx.state.flippedQIndex = 6; // Bonus J5
  ctx.renderFlipped(viewEl);
  assert(viewEl.innerHTML.includes('Hat er einen Fisch gefangen?'), `${label}: Bonus J5 mission should render`);

  // 6c. Test "Ein Tag in Deutschland (∞)" (Infinite + Curated interleaved genders + Verbos pocket + Ruedita + 3-step Milo)
  assert.strictEqual(ctx.EIN_TAG_VERBOS_TABS.length, 3, `${label}: 3 Verbos pocket tabs`);
  assert.strictEqual(ctx.EIN_TAG_SECTIONS.length, 3, `${label}: 3 story sections`);
  assert.strictEqual(ctx.EIN_TAG_SCENES.length, 21, `${label}: 21 curated Ein Tag scenes`);
  for (let i = 1; i < ctx.EIN_TAG_SCENES.length; i++) {
    assert.notStrictEqual(ctx.EIN_TAG_SCENES[i].nouns[0].gender, ctx.EIN_TAG_SCENES[i - 1].nouns[0].gender, `${label}: curated EIN_TAG_SCENES[${i}] must mix gender`);
  }
  const einTagInfPool = ctx.buildEinTagInfinitePool('all');
  assert(einTagInfPool.length >= 110, `${label}: expected >= 110 Ein Tag infinite scenes, got ${einTagInfPool.length}`);

  ctx.switchTopic('akkusativ');
  ctx.switchTab('eintag');
  ctx.resetEinTagStory(false, false);
  assert.strictEqual(ctx.state.einTagMode, 'infinite', `${label}: Ein Tag defaults to infinite mode`);
  assert(ctx.state.einTagCurrent && ctx.state.einTagCurrent.promptDe, `${label}: einTagCurrent drawn`);
  dom.els.delete('eintag-fab-root');
  dom.els.delete('btn-eintag-verbos-toggle');
  dom.els.delete('btn-eintag-step-next');
  dom.els.delete('btn-eintag-open-verbos');
  dom.els.delete('btn-eintag-next');
  ctx.renderEinTag(viewEl);
  assert(viewEl.innerHTML.includes('Ein Tag in Deutschland'), `${label}: Ein Tag title missing`);
  assert(viewEl.innerHTML.includes('Modo Infinito'), `${label}: Modo Infinito button missing`);
  assert(viewEl.innerHTML.includes('data-rueda-active="1"'), `${label}: Ein Tag defaults to Ruedita Nivel 1`);
  assert.strictEqual(dom.document.getElementById('btn-eintag-verbos-toggle').tagName !== undefined, true, `${label}: floating Verbos button present`);

  // Open floating Verbos drawer & switch tabs without losing scene state
  dom.document.getElementById('btn-eintag-verbos-toggle').click();
  assert.strictEqual(ctx.state.einTagVerbosOpen, true, `${label}: Verbos drawer should open`);
  assert(dom.document.getElementById('eintag-fab-root').innerHTML.includes('haben'), `${label}: Casa tab should list haben`);
  ctx.state.einTagVerbosTab = 'amigos';
  ctx.renderEinTagVerbosDrawer();
  assert(dom.document.getElementById('eintag-fab-root').innerHTML.includes('treffen'), `${label}: Amigos tab should list treffen`);
  const infBeforeId = ctx.state.einTagCurrent.id;

  // Wrong answer in Infinite mode -> 3-step Socratic Milo Segunda Oportunidad (NEVER reveals or advances)
  const infCur = ctx.state.einTagCurrent;
  const wrongInfIdx = infCur.options.findIndex((_, i) => i !== infCur.correct);
  ctx.handleEinTagChoice(wrongInfIdx, viewEl);
  assert.strictEqual(ctx.state.einTagResolved, false, `${label}: Ein Tag Infinite must NOT resolve on wrong answer`);
  assert.strictEqual(ctx.state.einTagCurrent.id, infBeforeId, `${label}: Ein Tag Infinite must NOT advance on wrong answer`);
  assert.strictEqual(ctx.state.einTagCoachActive, true, `${label}: Milo coach activates on miss`);
  assert.strictEqual(ctx.state.einTagCoachStep, 1, `${label}: starts at Step 1 (verb)`);
  assert.strictEqual(ctx.state.einTagRevanchaReady, false, `${label}: revancha locked during step 1`);

  // Advance Step 1 -> Step 2 (color) -> Step 3 (revancha)
  dom.els.delete('btn-eintag-step-next');
  ctx.renderEinTag(viewEl);
  dom.document.getElementById('btn-eintag-step-next').click();
  assert.strictEqual(ctx.state.einTagCoachStep, 2, `${label}: advances to Step 2 (color)`);
  dom.els.delete('btn-eintag-step-next');
  ctx.renderEinTag(viewEl);
  dom.document.getElementById('btn-eintag-step-next').click();
  assert.strictEqual(ctx.state.einTagCoachStep, 3, `${label}: advances to Step 3 (revancha)`);
  assert.strictEqual(ctx.state.einTagRevanchaReady, true, `${label}: revancha unlocked at step 3`);

  // Switch to Nivel 2 (Sin rueditas) preserves state & hides color cues
  ctx.state.einTagLevel = 2;
  ctx.renderEinTag(viewEl);
  assert(viewEl.innerHTML.includes('data-rueda-active="0"'), `${label}: Nivel 2 hides color rueditas`);
  assert.strictEqual(ctx.state.einTagCoachStep, 3, `${label}: switching Ruedita level preserves coach state`);

  // Correct answer in revancha resolves cleanly & advances infinite counter
  ctx.handleEinTagChoice(infCur.correct, viewEl);
  assert.strictEqual(ctx.state.einTagResolved, true);
  assert.strictEqual(ctx.state.einTagHits, 1);
  dom.els.delete('btn-eintag-next');
  ctx.renderEinTag(viewEl);
  dom.document.getElementById('btn-eintag-next').click();
  assert.strictEqual(ctx.state.einTagGenCount, 2, `${label}: infinite next increments einTagGenCount`);

  // Also test Curated mode ("Historia guiada") starting with et0
  ctx.state.einTagMode = 'curated';
  ctx.resetEinTagStory(true, true);
  ctx.renderEinTag(viewEl);
  const et0 = ctx.EIN_TAG_SCENES[0]; // Ich esse ___ Apfel -> einen
  assert(viewEl.innerHTML.includes('Ich esse'), `${label}: First Morgens curated scene missing`);
  const spokenEt = ctx.handleEinTagChoice(et0.correct, viewEl);
  assert.strictEqual(spokenEt, 'Ich esse einen Apfel.');
  assert.strictEqual(ctx.state.einTagResolved, true);
  ctx.state.einTagLevel = 1;
  ctx.state.einTagVerbosOpen = false;

  // 6d. Anti-literal-translation & natural Spanish regression guard
  const literalRegex = /(el\/la|un\/una|ning[uú]n\/ninguna|nuevo\/a|lindo\/a|muchos\/as|\bde hecho\b|Encuentro\s+(?:el|la|al)\s+[^\n]*?(?:genial|interesante|c[oó]mod))/i;
  for (const sc of [...ctx.EIN_TAG_SCENES, ...einTagInfPool]) {
    const txt = `${sc.promptDe} || ${sc.promptEs} || ${sc.context}`;
    assert(!literalRegex.test(txt) && !txt.includes('Wo ist Sie?'), `${label}: literal or awkward Spanish/German found in Ein Tag (${sc.id}): ${txt}`);
  }
  for (const tid of ['genus_plural', 'nominativ', 'akkusativ', 'dativ_pronomen', 'pronomen_akk', 'pronomen_dat', 'indefinitpronomen']) {
    const tObj = ctx.TOPICS.find(t => t.id === tid);
    const s1 = new Set(), s2 = new Set(), s3 = new Set();
    for (let k = 0; k < 80; k++) {
      const a = tObj.generator.nextAlltag('mix', s1);
      assert(!literalRegex.test(`${a.promptDe} || ${a.promptEs}`), `${label}/${tid}: literal Spanish in nextAlltag: ${a.promptEs}`);
      if (tObj.generator.nextMirror) {
        const m = tObj.generator.nextMirror(s2);
        assert(!literalRegex.test(m.sourceEs), `${label}/${tid}: literal Spanish in nextMirror: ${m.sourceEs}`);
      }
      if (tObj.generator.nextBlitz) {
        const b = tObj.generator.nextBlitz(s3);
        assert(!literalRegex.test(b.question), `${label}/${tid}: literal Spanish in nextBlitz: ${b.question}`);
      }
    }
  }

  // 6e. Standalone Hub — Mejora Continua (84 drills, apart from Tema switcher, anti-spoiler, natural Spanish, spaced repetition)
  const repasoTopic = ctx.TOPICS.find(t => t.id === 'repaso');
  assert(repasoTopic && repasoTopic.isStandalone === true, `${label}: Mejora Continua must be standalone`);
  assert(!repasoTopic.title.includes('10.') && !repasoTopic.title.toLowerCase().includes('repaso'), `${label}: title must not say 10. or Repaso`);
  assert(repasoTopic && repasoTopic.tabs.length === 8, `${label}: Mejora Continua must have 8 tabs`);
  assert.strictEqual(repasoTopic.alltag.length, 84, `${label}: Mejora Continua must have 84 total drills`);
  assert.strictEqual(ctx.REPASO_SEMAFORO_WORDS.length, 9, `${label}: expected 9 Semaforo words`);
  assert.strictEqual(ctx.REPASO_MISSIONS.length, 7, `${label}: expected 7 Mejora Continua missions`);

  // Verify standalone hub is excluded from #topic-switcher & toggled by #btn-repaso-open (while topics 10-13 ARE included)
  ctx.switchTopic('modalverben');
  const swHtml = dom.document.getElementById('topic-switcher').innerHTML;
  assert(swHtml.includes('data-topic-id="dativ_pronomen"'), `${label}: #topic-switcher must include Topic 10 dativ_pronomen`);
  assert(swHtml.includes('data-topic-id="pronomen_akk"'), `${label}: #topic-switcher must include Topic 11 pronomen_akk`);
  assert(swHtml.includes('data-topic-id="pronomen_dat"'), `${label}: #topic-switcher must include Topic 12 pronomen_dat`);
  assert(swHtml.includes('data-topic-id="indefinitpronomen"'), `${label}: #topic-switcher must include Topic 13 indefinitpronomen`);
  assert(swHtml.includes('data-topic-id="artikel_27"'), `${label}: #topic-switcher must include Topic 14 artikel_27`);
  assert(swHtml.includes('data-topic-id="artikel_28"'), `${label}: #topic-switcher must include Topic 15 artikel_28`);
  assert(!swHtml.includes('data-topic-id="repaso"'), `${label}: #topic-switcher must NOT list standalone Mejora Continua`);
  const repasoHeaderBtn = dom.document.getElementById('btn-repaso-open');
  repasoHeaderBtn.click();
  assert.strictEqual(ctx.state.activeTopicId, 'repaso', `${label}: clicking #btn-repaso-open must open standalone hub`);
  assert.strictEqual(dom.document.getElementById('repaso-header-count').textContent, '0/84', `${label}: initial repaso header count should be 0/84`);
  repasoHeaderBtn.click();
  assert.strictEqual(ctx.state.activeTopicId, 'modalverben', `${label}: clicking #btn-repaso-open again must toggle back to previous topic`);

  for (const m of ctx.REPASO_MISSIONS) {
    assert(!literalRegex.test(`${m.title} || ${m.trickText} || ${m.exampleEs}`), `${label}/repaso mission ${m.tabId}: literal Spanish found`);
    const drills = ctx.REPASO_DRILLS[m.tabId];
    assert.strictEqual(drills.length, 12, `${label}/repaso/${m.tabId}: expected 12 drills`);
    let prevGender = '';
    for (const d of drills) {
      assert(d.trickTitle && d.trickText && d.miloHint && d.speakDe && !d.speakDe.includes('___'), `${label}/${d.id}: missing metadata or blank in speakDe`);
      assert(!literalRegex.test(`${d.context} || ${d.promptEs} || ${d.trickText} || ${d.miloHint}`), `${label}/${d.id}: literal Spanish found`);
      const winningOpt = String(d.options[d.correct] || '').trim();
      const escapedWin = winningOpt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const spoilerRe = new RegExp(`(^|[^a-zA-ZäöüßÄÖÜ])${escapedWin}([^a-zA-ZäöüßÄÖÜ]|$)`, 'i');
      if (m.tabId === 'repaso_akk') {
        assert(d.gender === 'n' || d.gender === 'f' || d.gender === 'm', `${label}/${d.id}: missing gender`);
        assert.notStrictEqual(d.gender, prevGender, `${label}/${d.id}: consecutive identical gender (${d.gender})`);
        prevGender = d.gender;
      }
      assert(!spoilerRe.test(d.miloHint), `${label}/${d.id}: miloHint MUST NOT spoil answer "${winningOpt}": ${d.miloHint}`);
    }
  }

  // Interactive test: 1st wrong answer queues 2-turn spaced review & 2nd try resolves as Milo rescue
  ctx.switchTopic('repaso');
  ctx.switchTab('repaso_mapa');
  assert(viewEl.innerHTML.includes('Semáforo de Género') && viewEl.innerHTML.includes('das') && viewEl.innerHTML.includes('Geschenk'), `${label}: repaso_mapa missing Semaforo`);
  ctx.switchTab('repaso_akk');
  const firstRep = ctx.getCurrentRepasoCard('repaso_akk').item;
  const wrongIdx = firstRep.options.findIndex((_, i) => i !== firstRep.correct);
  ctx.handleRepasoChoice('repaso_akk', wrongIdx, viewEl);
  assert.strictEqual(ctx.state.repasoResolved, false, `${label}: repaso should stay unresolved on 1st mistake`);
  assert(ctx.state.repasoMiloTip && ctx.state.repasoMiloTip.length > 10, `${label}: repaso Milo hint missing`);
  assert.strictEqual(ctx.state.repasoReviewQueue.repaso_akk.length, 1, `${label}: 1st mistake must enqueue spaced review`);
  const repSpoken = ctx.handleRepasoChoice('repaso_akk', firstRep.correct, viewEl);
  assert.strictEqual(repSpoken, firstRep.speakDe, `${label}: resolved repaso should return speakDe`);
  assert.strictEqual(ctx.state.repasoResolved, true);
  assert(ctx.state.seenByTopic.repaso.includes(firstRep.id), `${label}: solved repaso id should persist in seenByTopic.repaso`);

  // Verify slot & order tabs render interactive controls and resolve cleanly
  ctx.switchTab('repaso_neg');
  assert(viewEl.innerHTML.includes('data-repaso-opt="0"'), `${label}: repaso_neg options missing`);
  ctx.switchTab('repaso_modales');
  assert(viewEl.innerHTML.includes('data-repaso-opt="0"'), `${label}: repaso_modales options missing`);
  ctx.switchTab('repaso_dativ_casos');
  assert(viewEl.innerHTML.includes('data-repaso-opt="0"'), `${label}: repaso_dativ_casos options missing`);
  ctx.switchTab('repaso_pron_casos');
  assert(viewEl.innerHTML.includes('data-repaso-opt="0"'), `${label}: repaso_pron_casos options missing`);
  ctx.switchTab('repaso_orden_bloques');
  assert(viewEl.innerHTML.includes('data-repaso-opt="0"'), `${label}: repaso_orden_bloques options missing`);

  // 6f. Standalone Panel — Charla A1 (Dados de Conversación + Redemittel, 11 topics #2..#12)
  assert.strictEqual(ctx.SPRECHEN_TOPICS.length, 11, `${label}: expected 11 SPRECHEN_TOPICS (#2..#12)`);
  assert.strictEqual(ctx.SPRECHEN_UNIVERSAL_REDEMITTEL.length, 8, `${label}: expected 8 SPRECHEN_UNIVERSAL_REDEMITTEL`);
  const seenSprNums = new Set();
  for (const st of ctx.SPRECHEN_TOPICS) {
    assert(st.num >= 2 && st.num <= 12 && !seenSprNums.has(st.num), `${label}: invalid/duplicate SPRECHEN num ${st.num}`);
    seenSprNums.add(st.num);
    assert(st.questions.length >= 3, `${label}/${st.id}: expected >= 3 questions`);
    assert(st.redemittel.length >= 5, `${label}/${st.id}: expected >= 5 redemittel`);
    assert(st.vocab.length >= 8, `${label}/${st.id}: expected >= 8 vocab`);
    const textCheck = [
      st.titleEs, st.miloIntro, st.miloChallenge,
      ...st.questions.map(q => q.es),
      ...st.redemittel.map(r => r.es),
      ...st.vocab.map(w => w.es)
    ].join(' || ');
    assert(!literalRegex.test(textCheck), `${label}/${st.id}: literal Spanish found in SPRECHEN topic`);
    for (const r of st.redemittel) {
      assert(r.speakDe && !r.speakDe.includes('...') && !r.speakDe.includes('___'), `${label}/${st.id}: speakDe must be clean full German sentence`);
    }
  }
  const sprechenHeaderBtn = dom.document.getElementById('btn-sprechen-open');
  sprechenHeaderBtn.click();
  assert.strictEqual(ctx.state.showSprechenPanel, true, `${label}: clicking #btn-sprechen-open must open Charla A1`);
  assert(viewEl.innerHTML.includes('dice-cube') && viewEl.innerHTML.includes('btn-sprechen-roll'), `${label}: Charla A1 dice UI missing`);
  let prevSprNum = null;
  for (let i = 0; i < 30; i++) {
    const rolled = ctx.rollSprechenTopic({ instant: true });
    assert(rolled && rolled.num >= 2 && rolled.num <= 12, `${label}: rolled invalid topic`);
    assert(ctx.state.sprechenDie1 >= 1 && ctx.state.sprechenDie1 <= 6, `${label}: invalid die1`);
    assert(ctx.state.sprechenDie2 >= 1 && ctx.state.sprechenDie2 <= 6, `${label}: invalid die2`);
    assert.strictEqual(ctx.state.sprechenDie1 + ctx.state.sprechenDie2, rolled.num, `${label}: dice sum mismatch`);
    if (prevSprNum !== null) {
      assert.notStrictEqual(rolled.num, prevSprNum, `${label}: back-to-back duplicate Charla A1 roll (${rolled.num})`);
    }
    prevSprNum = rolled.num;
  }
  const firstSprId = ctx.SPRECHEN_TOPICS[0].id;
  ctx.toggleSprechenTalked(firstSprId);
  assert(ctx.state.talkedSprechenTopics.includes(firstSprId), `${label}: talkedSprechenTopics did not record topic`);
  assert.strictEqual(dom.document.getElementById('sprechen-header-count').textContent, '1/11', `${label}: sprechen-header-count should update to 1/11`);

  // Verify class grammar integration (grammarLinks, classPhrases & grammar filters)
  const validTopicIds = new Set(ctx.TOPICS.map(t => t.id));
  assert(ctx.SPRECHEN_GRAMMAR_FILTERS.length >= 6, `${label}: expected >= 6 SPRECHEN_GRAMMAR_FILTERS`);
  for (const st of ctx.SPRECHEN_TOPICS) {
    assert(Array.isArray(st.grammarLinks) && st.grammarLinks.length >= 2, `${label}/${st.id}: expected >= 2 grammarLinks`);
    for (const gl of st.grammarLinks) {
      assert(validTopicIds.has(gl.topicId), `${label}/${st.id}: invalid grammarLink topicId ${gl.topicId}`);
    }
    assert(Array.isArray(st.classPhrases) && st.classPhrases.length >= 2, `${label}/${st.id}: expected >= 2 classPhrases`);
    for (const cp of st.classPhrases) {
      assert(cp.speakDe && !cp.speakDe.includes('...') && !cp.speakDe.includes('___'), `${label}/${st.id}: classPhrase speakDe must be clean full German`);
      assert(!literalRegex.test(cp.es), `${label}/${st.id}: literal Spanish in classPhrase: ${cp.es}`);
    }
  }
  for (const fid of ['recent_24_26', 'pronomen_akk', 'pronomen_dat', 'indefinitpronomen']) {
    const fObj = ctx.SPRECHEN_GRAMMAR_FILTERS.find(f => f.id === fid);
    assert(fObj, `${label}: missing SPRECHEN_GRAMMAR_FILTER ${fid}`);
    ctx.state.sprechenGrammarFilter = fid;
    for (let k = 0; k < 10; k++) {
      const r = ctx.rollSprechenTopic({ instant: true });
      assert(r.grammarLinks.some(gl => fObj.topicIds.includes(gl.topicId)), `${label}: rolled ${r.id} does not match filter ${fid}`);
    }
  }
  ctx.state.sprechenGrammarFilter = 'all';

  sprechenHeaderBtn.click();
  assert.strictEqual(ctx.state.showSprechenPanel, false, `${label}: clicking #btn-sprechen-open again must close Charla A1`);

  // 6g. Separate Topics 14 (Cap. 27) & 15 (Cap. 28)
  assert.strictEqual(ctx.ARTIKEL_27_28_ZOOM.length, 18, `${label}: expected 18 Zoom cards`);
  assert.strictEqual(ctx.ARTIKEL_27_28_KOFFER.length, 10, `${label}: expected 10 Koffer cards`);
  assert(ctx.ARTIKEL_27_28_KOFFER.filter(c => c.blank1.gender === 'pl' || c.blank2.gender === 'pl').length >= 3, `${label}: expected >= 3 plural Koffer cards`);
  assert.strictEqual(ctx.ARTIKEL_27_28_DOCH.length, 8, `${label}: expected 8 Doch cards`);
  for (const c of [...ctx.ARTIKEL_27_28_ZOOM, ...ctx.ARTIKEL_27_28_KOFFER, ...ctx.ARTIKEL_27_28_DOCH]) {
    assert(c.speakDe && !c.speakDe.includes('___') && !c.speakDe.includes('---'), `${label}/${c.id}: invalid speakDe`);
    assert(!literalRegex.test(`${c.context} || ${c.promptEs} || ${c.explanation}`), `${label}/${c.id}: literal Spanish found`);
  }
  ctx.switchTopic('artikel_27');
  ctx.switchTab('art27_zoom');
  assert(viewEl.innerHTML.includes('data-rueda-active="1"'), `${label}: art27 should start Con rueditas`);
  ctx.state.art27Rueditas = false;
  ctx.renderArt27Trainer(viewEl, 'art27_zoom');
  assert(viewEl.innerHTML.includes('data-rueda-active="0"'), `${label}: art27 toggle Sin rueditas failed`);
  ctx.state.art27Rueditas = true;

  dom.els.delete('art27-fab-root');
  ctx.state.art27DrawerOpen = true;
  ctx.state.art27DrawerTab = 'zoom';
  ctx.renderArt27Drawer();
  assert(dom.document.getElementById('art27-fab-root').innerHTML.includes('Regla Zoom'), `${label}: Zoom drawer tab missing`);
  ctx.state.art27DrawerTab = 'espejo';
  ctx.renderArt27Drawer();
  assert(dom.document.getElementById('art27-fab-root').innerHTML.includes('keinen Regenschirm'), `${label}: Espejo drawer tab missing`);
  ctx.state.art27DrawerOpen = false;

  // Test Socratic Segunda Oportunidad (wrong answer must NOT resolve or advance)
  ctx.state.art27IndexByTab.art27_zoom = 0;
  ctx.resetArt27CardState();
  ctx.state.art27Sel1 = 'ein';
  ctx.state.art27Sel2 = 'der';
  ctx.submitArt27Answer('art27_zoom', viewEl);
  assert.strictEqual(ctx.state.art27Resolved, false, `${label}: art27 must NOT resolve on error`);
  assert.strictEqual(ctx.state.art27IndexByTab.art27_zoom, 0, `${label}: art27 must NOT advance on error`);
  assert(ctx.state.art27MiloTip && ctx.state.art27MiloTip.includes('Akkusativ'), `${label}: art27 masc Akk hint missing`);
  ctx.state.art27Sel1 = 'einen';
  ctx.state.art27Sel2 = 'der';
  const zSpoken = ctx.submitArt27Answer('art27_zoom', viewEl);
  assert.strictEqual(ctx.state.art27Resolved, true, `${label}: art27 revancha should resolve`);
  assert.strictEqual(zSpoken, 'Ich suche einen Stift. Hier liegt der Stift!');

  ctx.switchTab('art27_resumen');
  assert(viewEl.innerHTML.includes('Tu balance de Die Zoom-Kamera'), `${label}: art27 summary missing`);

  ctx.switchTopic('artikel_28');
  ctx.switchTab('art28_koffer');
  assert(viewEl.innerHTML.includes('Koffer-Check'), `${label}: art28 koffer missing`);
  ctx.switchTab('art28_doch');
  assert(viewEl.innerHTML.includes('Das ist doch kein...!'), `${label}: art28 doch missing`);
  ctx.switchTab('art28_resumen');
  assert(viewEl.innerHTML.includes('Tu balance de Kein-Check'), `${label}: art28 summary missing`);

  assert(ctx.SPRECHEN_GRAMMAR_FILTERS.some(f => f.id === 'artikel_27'), `${label}: Charla A1 missing artikel_27 filter`);
  assert(ctx.SPRECHEN_GRAMMAR_FILTERS.some(f => f.id === 'artikel_28'), `${label}: Charla A1 missing artikel_28 filter`);

  // 7. Test badges unlocking & polyglot-month
  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'genus', isCorrect: true, topicId: 'genus_plural', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['genus-plural-pro'], `${label}: genus-plural-pro should unlock`);

  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'nom-bestimmt', isCorrect: true, topicId: 'nominativ', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['nominativ-star'], `${label}: nominativ-star should unlock`);

  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'akk-maskulin', isCorrect: true, topicId: 'akkusativ', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['akkusativ-boss'], `${label}: akkusativ-boss should unlock`);

  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'pakk-ich-du', isCorrect: true, topicId: 'pronomen_akk', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['pronomen-akk-pro'], `${label}: pronomen-akk-pro should unlock`);

  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'pdat-mir-dir', isCorrect: true, topicId: 'pronomen_dat', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['pronomen-dat-pro'], `${label}: pronomen-dat-pro should unlock`);

  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'indef-man', isCorrect: true, topicId: 'indefinitpronomen', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['indefinit-pro'], `${label}: indefinit-pro should unlock`);

  for (let i = 0; i < 10; i++) ctx.recordAttempt({ skillId: 'vokalwechsel', isCorrect: true, topicId: 'praesens', modeType: 'mirror' });
  assert(ctx.state.stats.unlockedBadges['vokal-mirror'], `${label}: vokal-mirror should unlock`);

  for (let i = 0; i < 15; i++) ctx.recordAttempt({ skillId: 'artikel-vocab', isCorrect: true, topicId: 'perfekt', modeType: 'classifier' });
  assert(ctx.state.stats.unlockedBadges['artikel-guru'], `${label}: artikel-guru should unlock`);
  assert(ctx.state.stats.unlockedBadges['perfekt-hero'], `${label}: perfekt-hero should unlock`);

  for (let i = 0; i < 10; i++) ctx.recordAttempt({ skillId: 'du-sie', isCorrect: true, topicId: 'fundamentos', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['du-sie-pro'], `${label}: du-sie-pro should unlock`);

  for (let i = 0; i < 12; i++) ctx.recordAttempt({ skillId: 'trennbar', isCorrect: true, topicId: 'imperativ_trennbar', modeType: 'mixer' });
  assert(ctx.state.stats.unlockedBadges['pinza-pro'], `${label}: pinza-pro should unlock`);

  ctx.recordAttempt({ skillId: 'können', isCorrect: true, topicId: 'modalverben', modeType: 'alltag' });
  ctx.recordAttempt({ skillId: 'kein', isCorrect: true, topicId: 'negation', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['polyglot-month'], `${label}: polyglot-month should unlock after >=6 topics have right`);

  assert.strictEqual(dom.document.getElementById('badge-header-count').textContent.endsWith('/26'), true);

  // 8. Test resetAllHistory
  ctx.resetAllHistory();
  assert.strictEqual(ctx.state.xp, 0);
  assert.strictEqual(ctx.state.stats.mirrorSolved, 0);
  assert.strictEqual(ctx.state.stats.classifierSolved, 0);
  assert.strictEqual(Object.keys(ctx.state.stats.unlockedBadges).length, 0);
  assert.strictEqual(dom.document.getElementById('badge-header-count').textContent, '0/26');

  // 9. Backward compatibility: load an older 2-topic v2 localStorage save without mirrorSolved/classifierSolved/new topics
  const oldDom = makeMockDom();
  oldDom.window.localStorage.setItem('deutsch_studio_maite_v2', JSON.stringify({
    activeTopicId: 'modalverben',
    xp: 260,
    streak: 4,
    dailyDate: '2026-12-14',
    dailyCount: 3,
    masteryByTopic: {
      modalverben: { können: { right: 4, total: 5 }, wollen: { right: 2, total: 2 }, möchten: { right: 0, total: 0 }, dürfen: { right: 0, total: 0 }, sollen: { right: 0, total: 0 } },
      negation: { kein: { right: 3, total: 3 }, 'nicht-uso': { right: 0, total: 0 }, 'nicht-pos': { right: 0, total: 0 } }
    },
    seenByTopic: { modalverben: ['wa-1'], negation: ['na-1'] },
    stats: {
      totalCorrect: 9,
      maxStreak: 4,
      miloRescues: 1,
      mixerSolved: 2,
      blitzSolved: 1,
      infiniteSolved: 0,
      turboSolved: 0,
      daysPracticed: ['2026-12-14'],
      aventuraCompleted: false,
      unlockedBadges: { 'first-step': '2026-12-14' }
    }
  }));
  const oldCtx = makeCtx(scriptCode, oldDom, label + '-old-save');
  assert.strictEqual(oldCtx.state.stats.mirrorSolved, 0);
  assert.strictEqual(oldCtx.state.stats.classifierSolved, 0);
  assert(oldCtx.state.masteryByTopic.perfekt && oldCtx.state.masteryByTopic.perfekt['perfekt-reg'], `${label}: missing default bucket for new topic`);
  assert(oldCtx.state.masteryByTopic.genus_plural && oldCtx.state.masteryByTopic.genus_plural.genus, `${label}: missing default bucket for topic 7`);
  assert(oldCtx.state.masteryByTopic.nominativ && oldCtx.state.masteryByTopic.nominativ['nom-bestimmt'], `${label}: missing default bucket for topic 8`);
  assert(oldCtx.state.masteryByTopic.akkusativ && oldCtx.state.masteryByTopic.akkusativ['akk-maskulin'], `${label}: missing default bucket for topic 9`);
  assert(oldCtx.state.masteryByTopic.pronomen_akk && oldCtx.state.masteryByTopic.pronomen_akk['pakk-ich-du'], `${label}: missing default bucket for topic 11`);
  assert(oldCtx.state.masteryByTopic.pronomen_dat && oldCtx.state.masteryByTopic.pronomen_dat['pdat-mir-dir'], `${label}: missing default bucket for topic 12`);
  assert(oldCtx.state.masteryByTopic.indefinitpronomen && oldCtx.state.masteryByTopic.indefinitpronomen['indef-man'], `${label}: missing default bucket for topic 13`);
  assert(oldCtx.state.masteryByTopic.artikel_27 && oldCtx.state.masteryByTopic.artikel_27['art27-zoom'], `${label}: missing default bucket for topic 14`);
  assert(oldCtx.state.masteryByTopic.artikel_28 && oldCtx.state.masteryByTopic.artikel_28['art28-espejo'], `${label}: missing default bucket for topic 15`);
  assert.strictEqual(oldCtx.state.talkedSprechenTopics.length, 0, `${label}: legacy save should default talkedSprechenTopics to []`);
  assert.strictEqual(oldCtx.state.masteryByTopic.modalverben.können.right, 4);

  console.log(`PASS: ${label} (16 topics, 26 badges, 11 core infinite generators x80 + Cap 27 + Cap 28 + Mejora Continua 84 drills + Charla A1 11 dice topics verified)`);
}

const portableHtml = fs.readFileSync(PORTABLE, 'utf8');

verifyPortableRules(portableHtml);

runSuite('index.html', portableHtml);

console.log('ALL VERIFICATION CHECKS PASSED!');
