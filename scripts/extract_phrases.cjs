const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const INDEX_HTML = path.join(ROOT, 'index.html');
const MANIFEST_PATH = path.join(__dirname, 'phrases_manifest.json');

function normalizeSpeechText(str) {
  return String(str || '')
    .replace(/[„“"«»]/g, '')
    .replace(/🔊/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.?!,;:])/g, '$1')
    .trim();
}

function hashPhrase(str) {
  const s = normalizeSpeechText(str).toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = ((h2 << 5) + h2 + c) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function fillBlanks(promptDe, answer) {
  const parts = String(answer || '').split(' / ');
  let out = String(promptDe || '');
  for (const rawPart of parts) {
    const trimmed = rawPart.trim();
    const part = (trimmed === '...' || trimmed === '---') ? '' : trimmed;
    out = out.replace('___', part);
  }
  return normalizeSpeechText(out);
}

const html = fs.readFileSync(INDEX_HTML, 'utf8');
const script = html.match(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/i)[1];

function makeDom() {
  const els = new Map();
  const makeEl = id => {
    let _html = '';
    return {
      id,
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {},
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
  return {
    window: {
      document,
      speechSynthesis: { getVoices: () => [], speak() {}, cancel() {} },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      scrollTo() {}
    },
    document
  };
}

const dom = makeDom();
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
vm.runInContext(script, ctx);
const bindings = vm.runInContext('({ TOPICS, VERBS, AVENTURA_SCENES, VOCAB_ARTIKEL, PARTIZIP_BUCKETS, PLURAL_BUCKETS, GERMAN_CULTURE_FACTS, PRAESENS_INF_BANK, PRAESENS_SUBJECTS, PERFEKT_INF_VERBS, PERFEKT_INF_SUBJECTS, NOMEN_BANK, FLIPPED_MODULES, EIN_TAG_SCENES, DATIV_MIRROR_BANK, DATIV_ALLTAG_REPL_ITEMS, DATIV_ALLTAG_PREP_ITEMS, DATIV_ALLTAG_PRON_ITEMS, PRONOMEN_AKK_MIRROR_BANK, PRONOMEN_AKK_ALLTAG_OBJ_ITEMS, PRONOMEN_AKK_ALLTAG_PERSON_ITEMS, PRONOMEN_DAT_MIRROR_BANK, PRONOMEN_DAT_ALLTAG_VERB_ITEMS, PRONOMEN_DAT_ALLTAG_PREP_ITEMS, PRONOMEN_DAT_ALLTAG_DUEL_ITEMS, INDEFINIT_MIRROR_BANK, INDEFINIT_ALLTAG_MAN_ITEMS, INDEFINIT_ALLTAG_JEMAND_ITEMS, INDEFINIT_ALLTAG_EINER_ITEMS, ARTIKEL_27_28_ZOOM, ARTIKEL_27_28_KOFFER, ARTIKEL_27_28_DOCH, REPASO_SEMAFORO_WORDS, REPASO_MISSIONS, REPASO_DRILLS, SPRECHEN_TOPICS, SPRECHEN_UNIVERSAL_REDEMITTEL, buildEinTagInfinitePool, buildInfiniteCardPool, state, renderSpickzettel })', ctx);

const phrases = new Set();
const addPhrase = raw => {
  const clean = normalizeSpeechText(raw);
  if (clean && !clean.includes('___')) phrases.add(clean);
};

// 1. Render all Spickzettel variations and scrape every data-speak attribute
const container = dom.document.getElementById('view-container');
for (const topic of bindings.TOPICS) {
  bindings.state.activeTopicId = topic.id;
  for (const mode of ['statement', 'question']) {
    bindings.state.sandwichMode = mode;
    for (const negChoice of ['noun', 'verb', 'adj', 'prep']) {
      bindings.state.negTreeChoice = negChoice;
      bindings.renderSpickzettel(container);
      for (const m of container.innerHTML.matchAll(/data-speak="([^"]+)"/g)) {
        const decoded = m[1]
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>');
        addPhrase(decoded);
      }
    }
  }
}

// 2. Helper to skip purely Spanish meta-answers in Blitz
const isSpanishOnly = s => /^(Tu |El |La |Los |Las |Un |A tu |Que |Es una |Ocupaci|Nacionalidad|C[oó]digo)/i.test(s.trim())
  || /(pila|apellido|calle|prefijo|profesi[oó]n|compa[ñn]era|adultos|hermanito)/i.test(s);

// 3. Extract from all 6 TOPICS
for (const t of bindings.TOPICS) {
  for (const q of (t.alltag || [])) {
    addPhrase(fillBlanks(q.promptDe, q.options[q.correct]));
  }
  for (const m of (t.mixer || [])) {
    addPhrase(m.solutions[0] + (m.punctuation || ''));
  }
  for (const b of (t.blitz || [])) {
    const opt = b.options[b.correct];
    if (!isSpanishOnly(opt)) addPhrase(opt);
  }
  for (const mr of (t.mirror || [])) {
    addPhrase(mr.sourceDe);
    if (mr.expectedAux) {
      addPhrase(`${mr.targetPrefix}${mr.expectedAux}${mr.targetMid}${mr.expectedPartizip}${mr.targetSuffix}`);
    } else {
      addPhrase(`${mr.targetPrefix}${mr.expected[0]}${mr.targetSuffix}`);
    }
  }
}

// 3B. All Infinite Espejo (Mirror) sentences across Presente, Perfekt, Género & Plural, Nominativ
for (const vItem of (bindings.PRAESENS_INF_BANK || [])) {
  addPhrase(`Ich ${vItem.forms.ich} ${vItem.obj}.`);
  for (const subj of (bindings.PRAESENS_SUBJECTS || []).filter(s => s.key !== 'ich')) {
    addPhrase(`${subj.label} ${vItem.forms[subj.key]} ${vItem.obj}.`);
  }
}
for (const vItem of (bindings.PERFEKT_INF_VERBS || [])) {
  for (const subj of (bindings.PERFEKT_INF_SUBJECTS || [])) {
    const subjLower = ['Ich', 'Du', 'Wir', 'Ihr'].includes(subj.label) ? subj.label.toLowerCase() : subj.label;
    addPhrase(`Heute ${vItem.pres[subj.label]} ${subjLower} ${vItem.obj}.`);
    addPhrase(`Gestern ${subj.aux} ${subjLower} ${vItem.obj} ${vItem.partizip}.`);
  }
}
for (const noun of (bindings.NOMEN_BANK || [])) {
  const artCap = noun.article.charAt(0).toUpperCase() + noun.article.slice(1);
  // Genus & Plural Mirror
  addPhrase(`${artCap} ${noun.word} ist hier.`);
  addPhrase(`Die ${noun.plural} sind hier.`);
  // Nominativ Mirror
  addPhrase(`Hier ist ${noun.ein} ${noun.word}.`);
  addPhrase(`${artCap} ${noun.word} ist super.`);
  addPhrase(`Das sind ${noun.plural}.`);
  addPhrase(`Das sind keine ${noun.plural}.`);
  addPhrase(`Das ist ${noun.ein} ${noun.word}.`);
  addPhrase(`Das ist ${noun.kein} ${noun.word}.`);
  // Akkusativ Mirror
  const isMasc = noun.article === 'der';
  const akkDef = isMasc ? 'den' : noun.article;
  const akkEin = isMasc ? 'einen' : noun.ein;
  const akkKein = isMasc ? 'keinen' : noun.kein;
  addPhrase(`Ich kaufe ${akkEin} ${noun.word}.`);
  addPhrase(`${artCap} ${noun.word} ist neu.`);
  addPhrase(`Wir sehen ${akkDef} ${noun.word}.`);
  addPhrase(`Ich habe ${akkKein} ${noun.word}.`);
  addPhrase(`Ich suche ${akkEin} ${noun.word}.`);
  addPhrase(`Hier liegt ${noun.ein} ${noun.word}.`);
}

// 3C. Blended Learning Flipped Classroom (Wortkarten, Sprint, Days/Prices, Missions)
for (const mod of Object.values(bindings.FLIPPED_MODULES || {})) {
  if (mod.daysRefText) addPhrase(mod.daysRefText);
  for (const c of (mod.cards || [])) {
    if (c.speak) addPhrase(c.speak);
  }
  for (const q of [...(mod.sprint || []), ...(mod.after || [])]) {
    if (q.npcDe) addPhrase(q.npcDe);
    if (q.promptDe) addPhrase(fillBlanks(q.promptDe, q.options[q.correct]));
    else addPhrase(q.options[q.correct]);
  }
}
for (const c of [
  ...(bindings.buildInfiniteCardPool ? bindings.buildInfiniteCardPool('nominativ') : []),
  ...(bindings.buildInfiniteCardPool ? bindings.buildInfiniteCardPool('akkusativ', 'mix') : [])
]) {
  if (c.speak) addPhrase(c.speak);
}
for (const sc of (bindings.buildEinTagInfinitePool ? bindings.buildEinTagInfinitePool('all') : bindings.EIN_TAG_SCENES || [])) {
  if (sc.promptDe) addPhrase(fillBlanks(sc.promptDe, sc.options[sc.correct]));
}

// 3D. Topic 10 — Repaso & Mejora Continua
for (const w of (bindings.REPASO_SEMAFORO_WORDS || [])) {
  if (w.speakDe) addPhrase(w.speakDe);
}
for (const m of (bindings.REPASO_MISSIONS || [])) {
  if (m.exampleDe) addPhrase(m.exampleDe);
}
for (const items of Object.values(bindings.REPASO_DRILLS || {})) {
  for (const item of items) {
    if (item.speakDe) addPhrase(item.speakDe);
  }
}

// 3E. Topic 10 — Dativ & er/es/sie (Mirror Bank + dynamic Alltag pools)
for (const mr of (bindings.DATIV_MIRROR_BANK || [])) {
  addPhrase(mr.sourceDe);
  addPhrase(`${mr.targetPrefix}${mr.expected[0]}${mr.targetSuffix}`);
}
for (const r of (bindings.DATIV_ALLTAG_REPL_ITEMS || [])) {
  const artCap = r.art.charAt(0).toUpperCase() + r.art.slice(1);
  addPhrase(`${artCap} ${r.word} ist ${r.adj}. ${r.pron} ist toll!`);
}
for (const p of (bindings.DATIV_ALLTAG_PREP_ITEMS || [])) {
  addPhrase(`${p.leadDe} ${p.prep} ${p.dat} ${p.word}.`);
}
for (const pr of (bindings.DATIV_ALLTAG_PRON_ITEMS || [])) {
  addPhrase(fillBlanks(pr.promptDe, pr.ans));
}

// 3F. Topics 11–13 — Personalpronomen Akk (Cap. 24), Dat (Cap. 25), Indefinitpronomen (Cap. 26)
for (const mr of [
  ...(bindings.PRONOMEN_AKK_MIRROR_BANK || []),
  ...(bindings.PRONOMEN_DAT_MIRROR_BANK || []),
  ...(bindings.INDEFINIT_MIRROR_BANK || [])
]) {
  addPhrase(mr.sourceDe);
  addPhrase(`${mr.targetPrefix}${mr.expected[0]}${mr.targetSuffix}`);
}
for (const o of (bindings.PRONOMEN_AKK_ALLTAG_OBJ_ITEMS || [])) {
  addPhrase(fillBlanks(o.promptDe, o.pron));
}
for (const p of (bindings.PRONOMEN_AKK_ALLTAG_PERSON_ITEMS || [])) {
  addPhrase(fillBlanks(p.promptDe, p.ans));
}
for (const item of [
  ...(bindings.PRONOMEN_DAT_ALLTAG_VERB_ITEMS || []),
  ...(bindings.PRONOMEN_DAT_ALLTAG_PREP_ITEMS || []),
  ...(bindings.PRONOMEN_DAT_ALLTAG_DUEL_ITEMS || []),
  ...(bindings.INDEFINIT_ALLTAG_JEMAND_ITEMS || []),
  ...(bindings.INDEFINIT_ALLTAG_EINER_ITEMS || [])
]) {
  addPhrase(fillBlanks(item.promptDe, item.ans));
}
for (const m of (bindings.INDEFINIT_ALLTAG_MAN_ITEMS || [])) {
  addPhrase(fillBlanks(m.promptDe, m.verb));
}

// 3G. Charla A1 — Dados de Conversación + Redemittel
for (const u of (bindings.SPRECHEN_UNIVERSAL_REDEMITTEL || [])) {
  if (u.speakDe) addPhrase(u.speakDe);
}
for (const t of (bindings.SPRECHEN_TOPICS || [])) {
  if (t.titleDe) addPhrase(t.titleDe);
  for (const q of (t.questions || [])) {
    if (q.de) addPhrase(q.de);
  }
  for (const r of (t.redemittel || [])) {
    if (r.speakDe) addPhrase(r.speakDe);
  }
  for (const w of (t.vocab || [])) {
    if (w.de) addPhrase(w.de);
  }
  for (const cp of (t.classPhrases || [])) {
    if (cp.speakDe) addPhrase(cp.speakDe);
  }
}

// 3H. Caps. 27–28: Zoom & Kein-Check (3 mini-juegos + Spickzettel)
for (const c of [
  ...(bindings.ARTIKEL_27_28_ZOOM || []),
  ...(bindings.ARTIKEL_27_28_KOFFER || []),
  ...(bindings.ARTIKEL_27_28_DOCH || [])
]) {
  if (c.speakDe) addPhrase(c.speakDe);
  if (c.catPromptDe) addPhrase(c.catPromptDe);
}
addPhrase('Ich habe einen Rucksack, aber keinen Regenschirm.');
addPhrase('Ich habe Stifte, aber keine Hefte.');

// 4. Aventura + Vocab + Partizip
for (const sc of bindings.AVENTURA_SCENES) {
  if (sc.npcLine) addPhrase(sc.npcLine);
  if (sc.type === 'choice') addPhrase(sc.options[sc.correct]);
  else addPhrase(`${sc.prefixDe}${sc.expected[0]}${sc.suffixDe}`);
}
for (const v of bindings.VOCAB_ARTIKEL) {
  addPhrase(`${v.article} ${v.word}`);
  addPhrase(v.exampleDe);
}
for (const p of bindings.PARTIZIP_BUCKETS) {
  addPhrase(p.exampleDe);
}
for (const pl of (bindings.PLURAL_BUCKETS || [])) {
  addPhrase(`${pl.article} ${pl.word}, die ${pl.plural}`);
  addPhrase(pl.exampleDe);
}
for (const cf of (bindings.GERMAN_CULTURE_FACTS || [])) {
  addPhrase(cf.dePhrase);
}

// 5. Friendly greeting for testing
addPhrase('Hallo Maite! Ich bin deine echte deutsche Stimme.');

const map = new Map();
for (const text of phrases) {
  const key = hashPhrase(text);
  if (!map.has(key)) map.set(key, text);
}

const manifest = [...map.entries()].map(([key, text]) => ({ key, text }));
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log(`Extracted ${manifest.length} unique German phrases -> ${MANIFEST_PATH}`);
