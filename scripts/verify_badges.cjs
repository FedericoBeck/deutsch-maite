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
    const children = [];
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
        // Parse attribute selectors in generated HTML so click handlers can bind & fire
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
        return children;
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

  // Collect static class strings in HTML & JS template literals
  const staticHtml = html.replace(/<style>[\s\S]*?<\/style>/i, '');
  const classMatches = [...staticHtml.matchAll(/class="([^"]+)"/g)];
  const ignored = new Set(['nav-tab', 'tab-strip', 'anim-pop', 'tile-btn', 'milo-bob', 'milo-eye']);
  const missing = [];
  for (const m of classMatches) {
    const raw = m[1].replace(/\$\{[^}]+\}/g, ' ');
    for (const cls of raw.split(/\s+/).filter(Boolean)) {
      if (ignored.has(cls)) continue;
      if (cls.includes('${')) continue;
      // Escape regex + CSS selector chars cleanly
      const cssEscaped = cls.replace(/([:\[\]()/.])/g, '\\$1');
      if (!styleText.includes('.' + cssEscaped)) {
        missing.push(cls);
      }
    }
  }
  assert.strictEqual(missing.length, 0, 'Missing CSS utilities in portable index.html <style>: ' + [...new Set(missing)].join(', '));
}

function runFunctionalSuite(label, html) {
  const scriptCode = extractInlineScript(html);
  const { window, document } = makeMockDom();
  const ctx = vm.createContext({
    window,
    document,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Date,
    Math,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    JSON
  });
  vm.runInContext(scriptCode, ctx, { filename: label });
  const bindings = vm.runInContext('({ RANKS, BADGES, state, WHATSAPP_QUESTIONS })', ctx);
  ctx.RANKS = bindings.RANKS;
  ctx.BADGES = bindings.BADGES;
  ctx.state = bindings.state;
  ctx.WHATSAPP_QUESTIONS = bindings.WHATSAPP_QUESTIONS;

  // 1. Ranks & Badges counts
  assert.strictEqual(ctx.RANKS.length, 6, `${label}: expected 6 ranks`);
  assert.strictEqual(ctx.BADGES.length, 26, `${label}: expected 26 badges`);

  // 2. getRankInfo boundaries
  const r0 = ctx.getRankInfo(0);
  assert.strictEqual(r0.current.title, 'Turista Curiosa');
  assert.strictEqual(r0.xpToNext, 80);
  assert.strictEqual(r0.progressPct, 0);

  const r250 = ctx.getRankInfo(250);
  assert.strictEqual(r250.current.title, 'Vecina del Barrio');
  assert.strictEqual(r250.xpToNext, 130);

  const rMax = ctx.getRankInfo(1000);
  assert.strictEqual(rMax.current.title, 'Vollprofi · Alemania');
  assert.strictEqual(rMax.progressPct, 100);
  assert.strictEqual(rMax.xpToNext, 0);

  // 3. Initial state
  assert.strictEqual(Object.keys(ctx.state.stats.unlockedBadges).length, 0);
  assert.strictEqual(document.getElementById('badge-header-count').textContent, '0/26');

  // 4. First correct answer unlocks first-step
  ctx.recordAttempt({ skillId: 'können', isCorrect: true, baseXp: 15, topicId: 'modalverben', modeType: 'alltag' });
  assert(ctx.state.stats.unlockedBadges['first-step'], `${label}: first-step should unlock`);
  assert.strictEqual(ctx.state.stats.totalCorrect, 1);
  assert.strictEqual(ctx.state.stats.daysPracticed.length, 1);
  assert(!document.getElementById('badge-unlock-banner').classList.contains('hidden'), `${label}: unlock banner should show`);

  // Re-evaluating should NOT re-trigger first-step
  const prevLen = ctx.state.recentUnlockedBadges.length;
  const dup = ctx.evaluateBadges();
  assert.strictEqual(dup.length, 0, `${label}: evaluateBadges must not re-trigger unlocked badge`);
  assert.strictEqual(ctx.state.recentUnlockedBadges.length, prevLen);

  // 5. Streak 5, Daily 10, Milo Rescues x3, Infinite x10, Turbo x5
  for (let i = 0; i < 9; i++) {
    ctx.state.turboMode = i < 5;
    ctx.recordAttempt({
      skillId: 'wollen',
      isCorrect: true,
      baseXp: 15,
      topicId: 'modalverben',
      modeType: 'alltag',
      isMiloRescue: i < 3,
      isInfinite: true
    });
  }
  ctx.state.turboMode = false;
  assert(ctx.state.stats.unlockedBadges['streak-5'], `${label}: streak-5 should unlock`);
  assert(ctx.state.stats.unlockedBadges['daily-10'], `${label}: daily-10 should unlock`);
  assert(ctx.state.stats.unlockedBadges['milo-friend'], `${label}: milo-friend should unlock`);
  assert(ctx.state.stats.unlockedBadges['turbo-5'], `${label}: turbo-5 should unlock`);

  // 10th infinite solve
  ctx.recordAttempt({ skillId: 'dürfen', isCorrect: true, baseXp: 15, topicId: 'modalverben', modeType: 'alltag', isInfinite: true });
  assert(ctx.state.stats.unlockedBadges['infinite-10'], `${label}: infinite-10 should unlock`);

  // 6. Negation 18 badge
  ctx.state.seenByTopic.negation = Array.from({ length: 18 }, (_, i) => `n${i + 1}`);
  ctx.evaluateBadges();
  assert(ctx.state.stats.unlockedBadges['negation-18'], `${label}: negation-18 should unlock`);

  // 7. Vitrina toggle & render
  document.getElementById('btn-badges-open').click();
  assert.strictEqual(ctx.state.showBadgesPanel, true);
  const vitrinaHtml = document.getElementById('view-container').innerHTML;
  assert(vitrinaHtml.includes('Vitrina de Medallas de Maite'), `${label}: Vitrina header missing`);
  assert.strictEqual((vitrinaHtml.match(/<article /g) || []).length, 26, `${label}: Expected 26 badge cards in Vitrina`);

  // Filter unlocked vs locked
  const unlockedCount = Object.keys(ctx.state.stats.unlockedBadges).length;
  ctx.state.badgeFilter = 'unlocked';
  ctx.renderBadgesGallery(document.getElementById('view-container'));
  assert.strictEqual((document.getElementById('view-container').innerHTML.match(/<article /g) || []).length, unlockedCount);

  ctx.state.badgeFilter = 'locked';
  ctx.renderBadgesGallery(document.getElementById('view-container'));
  assert.strictEqual((document.getElementById('view-container').innerHTML.match(/<article /g) || []).length, 26 - unlockedCount);

  // 8. Reset clears stats, badges, banner, panel
  ctx.resetAllHistory();
  assert.strictEqual(ctx.state.xp, 0);
  assert.strictEqual(ctx.state.stats.totalCorrect, 0);
  assert.strictEqual(Object.keys(ctx.state.stats.unlockedBadges).length, 0);
  assert.strictEqual(ctx.state.showBadgesPanel, false);
  assert.strictEqual(document.getElementById('badge-header-count').textContent, '0/26');
  assert(document.getElementById('badge-unlock-banner').classList.contains('hidden'));

  // 9. Legacy v2 localStorage backward compatibility (missing stats)
  const legacyDom = makeMockDom();
  legacyDom.window.localStorage.setItem('deutsch_studio_maite_v2', JSON.stringify({
    xp: 220,
    streak: 6,
    dailyDate: '2026-12-14',
    dailyCount: 4,
    avFinished: true,
    masteryByTopic: {
      modalverben: { können: { right: 5, total: 6 }, wollen: { right: 0, total: 0 }, möchten: { right: 0, total: 0 }, dürfen: { right: 0, total: 0 }, sollen: { right: 0, total: 0 } },
      negation: { kein: { right: 0, total: 0 }, nicht_verb: { right: 0, total: 0 }, nicht_adj: { right: 0, total: 0 }, doch: { right: 0, total: 0 } }
    },
    seenByTopic: {
      modalverben: Array.from({ length: 15 }, (_, i) => ctx.WHATSAPP_QUESTIONS[i].id),
      negation: []
    }
  }));
  const legacyCtx = vm.createContext({
    window: legacyDom.window, document: legacyDom.document, console,
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {},
    Date, Math, Set, Map, Array, Object, Number, String, Boolean, JSON
  });
  vm.runInContext(scriptCode, legacyCtx, { filename: label + '-legacy' });
  const legacyBindings = vm.runInContext('({ state })', legacyCtx);
  legacyCtx.state = legacyBindings.state;
  assert.strictEqual(legacyCtx.state.stats.totalCorrect, 5);
  assert.strictEqual(legacyCtx.state.stats.aventuraCompleted, true);
  assert(legacyCtx.state.stats.unlockedBadges['first-step']);
  assert(legacyCtx.state.stats.unlockedBadges['modal-15']);
  assert(legacyCtx.state.stats.unlockedBadges['first-day-hero']);
  assert(legacyCtx.state.stats.unlockedBadges['streak-5']);

  // 10. Existing Milo Socratic coaching check (wrong once -> tip without revealing answer)
  ctx.state.activeTopicId = 'modalverben';
  ctx.state.activeTab = 'whatsapp';
  ctx.state.waMode = 'curated';
  ctx.buildWaDeck('all', false);
  const q = ctx.state.waDeck[0];
  const wrongIdx = q.options.findIndex((_, i) => i !== q.correct);
  ctx.handleWaChoice(wrongIdx);
  assert.strictEqual(ctx.state.waResolved, false, `${label}: Milo must allow retry after 1st mistake`);
  assert(ctx.state.waMiloTip && ctx.state.waMiloTip.length > 10, `${label}: Milo tip should be populated`);

  console.log(`PASS: ${label} (${ctx.BADGES.length} badges, ${ctx.RANKS.length} ranks, legacy migration & Milo Socratic coaching verified)`);
}

const portableHtml = fs.readFileSync(PORTABLE, 'utf8');

verifyPortableRules(portableHtml);

runFunctionalSuite('index.html', portableHtml);

console.log('ALL VERIFICATION CHECKS PASSED!');
