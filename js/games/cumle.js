// Oyun 7: Cümle Tamamlama — cümledeki boşluğa doğru kelime / edat / bağlaç
import { h, mount, toast, busy, message } from '../ui.js';
import { go } from '../app.js';
import { sb, getProfile, trError } from '../sb.js';
import { speakBtn } from '../speech.js';
import { openLookup, setLookupSentence } from '../lookup.js';
import {
  shuffle, chips, section, speechPanel, gameTop, questionView, resultView, useGuestPlay, guestRemaining,
  autosave, deleteSave, loadResume, byIds, resumeBanner,
} from '../game.js';

const GAME = {
  id: 'cumle',
  title: 'Cümle Tamamlama',
  icon: '✍️',
  desc: 'Cümledeki boşluğa uyan kelimeyi, edatı ya da bağlacı seç. Bu oyunda istatistik tutulmaz.',
};
const KIND_FIELD = { kelime: 'key_words', edat: 'prepositions', 'bağlaç': 'conjunctions' };
const KIND_LABEL = { kelime: 'Kelime', edat: 'Edat', 'bağlaç': 'Bağlaç', karisik: 'Karışık' };
const PLURAL = { kelime: 'kelimeler', edat: 'edatlar', 'bağlaç': 'bağlaçlar' };
const SETUP_KEY = 'mme.setup.cumle';

const low = (s) => String(s).toLowerCase();
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// Parçanın cümlede ayrı kelime olarak geçtiği yerler: [{start, end}]
export function occurrences(sentence, part) {
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escRe(part)}(?![\\p{L}\\p{N}])`, 'giu');
  return [...sentence.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }));
}

// Bir cümlenin bu türde sorulabilecek hedefleri (cümlede gerçekten bulunanlar)
const targetsOf = (s, kind) => [...new Map((s[KIND_FIELD[kind]] || [])
  .filter((p) => occurrences(s.sentence, p).length).map((p) => [low(p), p])).values()];

const kindsOf = (s) => Object.keys(KIND_FIELD).filter((k) => targetsOf(s, k).length);

export function eligibleSentences(sentences, tur) {
  return sentences.filter((s) => (tur === 'karisik' ? kindsOf(s).length : targetsOf(s, tur).length));
}

/**
 * Bir soru üretir. pool: { kelime: [...], edat: [...], 'bağlaç': [...] } (küçük harf)
 * Dönen: { kind, blanks: [{start,end,text}], correct, options: [{text, correct}] } ya da null
 */
export function buildSentenceQuestion(s, tur, nOptions, pool, rnd = Math.random) {
  const kinds = tur === 'karisik' ? kindsOf(s) : [tur];
  if (!kinds.length) return null;
  const kind = kinds[Math.floor(rnd() * kinds.length)];
  const targets = shuffle(targetsOf(s, kind));
  if (!targets.length) return null;
  const two = kind !== 'kelime' && targets.length >= 2 && rnd() < 0.5;

  // Boşlukları seç (aynı parça birden çok geçiyorsa rastgele biri)
  const blanks = [];
  for (const t of targets) {
    if (blanks.length === (two ? 2 : 1)) break;
    const free = occurrences(s.sentence, t).filter((o) => !blanks.some((b) => o.start < b.end && b.start < o.end));
    if (free.length) blanks.push(free[Math.floor(rnd() * free.length)]);
  }
  if (!blanks.length) return null;
  blanks.sort((a, b) => a.start - b.start);
  const answers = blanks.map((b) => low(b.text));
  const correct = answers.join(' / ');

  // Cümlede zaten geçen parçaları ve doğru cevapları yanlış şık olarak kullanma
  const used = new Set(answers);
  const others = shuffle((pool[kind] || []).filter((w) => !used.has(low(w))));
  const wrongs = new Set();
  const need = nOptions - 1;
  if (blanks.length === 1) {
    for (const w of others) { if (wrongs.size >= need) break; wrongs.add(low(w)); }
  } else {
    // Bazı yanlış çiftlerde bir öğe doğru olsun, bazılarında ikisi de yanlış
    const [a, b] = answers;
    const cands = [];
    for (const w of others) cands.push([a, low(w)], [low(w), b]);
    for (let i = 0; i + 1 < others.length; i++) cands.push([low(others[i]), low(others[i + 1])]);
    const half = shuffle(cands.filter(([x, y]) => x === a || y === b));
    const none = shuffle(cands.filter(([x, y]) => x !== a && y !== b));
    const partialTarget = Math.ceil(need / 2);
    const add = (p) => { const t = p.join(' / '); if (t !== correct && p[0] !== p[1]) wrongs.add(t); };
    for (const p of half) { if (wrongs.size >= partialTarget) break; add(p); }
    for (const p of none) { if (wrongs.size >= need) break; add(p); }
    for (const p of half) { if (wrongs.size >= need) break; add(p); }
  }
  if (!wrongs.size) return null;
  const options = shuffle([{ text: correct, correct: true }, ...[...wrongs].slice(0, need).map((text) => ({ text, correct: false }))]);
  return { kind, blanks, correct, options };
}

// Boşluklu cümle (görsel + sesli okuma metni)
export function sentenceParts(s, blanks, fill) {
  const nodes = [];
  let speakText = '', at = 0;
  blanks.forEach((b, i) => {
    nodes.push(s.sentence.slice(at, b.start));
    speakText += s.sentence.slice(at, b.start) + ' … ';
    nodes.push(fill
      ? h('b', { class: 'blank filled' }, b.text)
      : h('span', { class: 'blank' }, blanks.length > 1 ? `(${i + 1}) ____` : '____'));
    at = b.end;
  });
  nodes.push(s.sentence.slice(at));
  speakText += s.sentence.slice(at);
  return { node: h('span', { class: 'sentence-q' }, nodes), speakText: speakText.replace(/\s+/g, ' ').trim() };
}

export async function loadData() {
  const sentences = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('sentences').select('id, sentence, key_words, prepositions, conjunctions')
      .order('id').range(from, from + 999);
    if (error) throw error;
    sentences.push(...data);
    if (data.length < 1000) break;
  }
  const { data: fw, error } = await sb.from('function_words').select('kind, word');
  if (error) throw error;
  const pool = { kelime: [], edat: [], 'bağlaç': [] };
  for (const r of fw) pool[r.kind]?.push(low(r.word));
  return { sentences, pool };
}

export async function cumleScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (p?.resume) {
    const r = await loadResume(me, GAME.id, () => cumleScreen(), () => loadData());
    if (!r) return;
    const m = new Map(r.data.sentences.map((x) => [x.id, x]));
    const wrong = r.st.wrong.filter((x) => m.has(x.sid)).map((x) => ({ s: m.get(x.sid), blanks: x.blanks, chosen: x.chosen }));
    const pos = r.st.ids.slice(0, r.st.pos).filter((id) => m.has(id)).length;
    return play(r.st.cfg, byIds(r.data.sentences, r.st.ids), r.data, me, { ...r.st, pos, wrong });
  }
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, 'M')));
  let data;
  try { data = await loadData(); }
  catch (e) { return mount(gameTop(GAME.title), message('error', trError(e))); }

  let cfg = { tur: 'karisik', count: 10, choices: 4 };
  try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(SETUP_KEY) || '{}') }; } catch {}

  const info = h('div', { class: 'pool-info' });
  const startBtn = h('button', { class: 'btn', type: 'button' }, 'Başla');
  const refresh = () => {
    const n = eligibleSentences(data.sentences, cfg.tur).length;
    info.className = 'pool-info' + (n ? '' : ' empty');
    info.textContent = n
      ? `Bu seçimle ${n} cümle var.` + (n < cfg.count ? ` Oyun ${n} soruyla oynanacak.` : '')
      : (data.sentences.length ? 'Bu türde soru sorulabilecek cümle yok. Başka bir tür seç.' : 'Henüz hiç cümle eklenmemiş.');
    startBtn.disabled = !n;
  };
  const bind = (k) => (v) => { cfg[k] = v; refresh(); };

  const guestNote = h('div');
  if (me.isGuest) guestRemaining(GAME.id).then(({ left }) => {
    guestNote.replaceChildren(h('div', { class: 'guest-banner' },
      h('span', {}, left > 0 ? `Misafir olarak bu oyun için bugün ${left} hakkın kaldı.` : 'Bu oyun için bugünkü hakların doldu.'),
      h('button', { class: 'btn small', type: 'button', onclick: () => go('kayit') }, 'Üye ol')));
  });

  startBtn.addEventListener('click', () => busy(startBtn, async () => {
    try { localStorage.setItem(SETUP_KEY, JSON.stringify(cfg)); } catch {}
    const list = shuffle(eligibleSentences(data.sentences, cfg.tur));
    if (!list.length) return;
    if (!(await useGuestPlay(me, GAME.id))) return;
    if (list.length < cfg.count) toast(`Bu türde ${list.length} cümle var, oyun ${list.length} soruyla başlıyor.`, 4000);
    play({ ...cfg }, list.slice(0, cfg.count), data, me);
  }));

  mount(
    gameTop(GAME.title),
    h('div', { class: 'setup-head' },
      h('div', { class: 'ico big', 'aria-hidden': 'true' }, GAME.icon),
      h('p', { class: 'muted' }, GAME.desc)),
    guestNote,
    resumeBanner(me, GAME.id),
    h('div', { class: 'card setup' },
      section('Tür', chips(Object.entries(KIND_LABEL), cfg.tur, { onChange: bind('tur') }),
        'Edat ve bağlaçta bazen iki boşluk olur; o zaman şıklar "in / over" gibi çift gelir.'),
      section('Soru sayısı', chips([5, 10, 15, 20, 30].map((n) => [n, String(n)]), cfg.count, { onChange: bind('count') })),
      section('Şık sayısı', chips([3, 4, 5, 6].map((n) => [n, String(n)]), cfg.choices, { onChange: bind('choices') })),
      speechPanel()),
    info,
    startBtn,
  );
  refresh();
}

function play(cfg, sentences, data, me, rs = null) {
  let i = rs?.pos || 0, correct = rs?.correct || 0, asked = rs?.asked || 0;
  const wrong = [...(rs?.wrong || [])];
  const save = () => autosave(me, GAME, `Soru ${asked} / ${sentences.length} · ${correct} doğru`, {
    cfg, ids: sentences.map((x) => x.id), pos: i, asked, correct,
    wrong: wrong.map((x) => ({ sid: x.s.id, blanks: x.blanks, chosen: x.chosen })),
  });

  const finish = () => {
    deleteSave(me, GAME.id);
    const pct = asked ? Math.round((correct / asked) * 100) : 0;
    resultView({
      title: GAME.title,
      award: { me, game: GAME.id, total: asked, correct },
      stats: {
        emoji: pct >= 80 ? '🏆' : pct >= 50 ? '👏' : '💪',
        headline: pct >= 80 ? 'Harika!' : pct >= 50 ? 'Güzel gidiyor!' : 'Pratik yaptıkça gelişeceksin!',
        items: [['Doğru', correct, 'ok'], ['Yanlış', wrong.length, 'bad'], ['Başarı', '%' + pct]],
      },
      extra: wrong.length ? h('div', { class: 'card wrong-list' },
        h('h3', {}, 'Yanlış yaptığın cümleler'),
        wrong.map(({ s, blanks, chosen }) => h('div', { class: 'wrong-item sentence-item' },
          h('div', {}, sentenceParts(s, blanks, true).node, speakBtn(s.sentence, 'en'),
            h('button', { type: 'button', class: 'linklike look-inline', style: 'text-decoration:none;margin-left:6px', 'aria-label': 'Cümleyi webde bak', title: 'Webde bak', onclick: () => openLookup(null, [s.sentence]) }, '🔎'),
            h('div', { class: 'muted' }, 'Senin cevabın: ', h('s', {}, chosen)))))) : null,
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => cumleScreen() }, 'Tekrar oyna'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön'),
      ],
    });
  };

  const next = () => {
    let q, s;
    while (i < sentences.length && !q) {
      s = sentences[i++];
      q = buildSentenceQuestion(s, cfg.tur, cfg.choices, data.pool);
    }
    if (!q) return finish();
    asked++;
    const { node, speakText } = sentenceParts(s, q.blanks, false);
    questionView({
      title: GAME.title,
      progress: `${asked} / ${sentences.length}`,
      label: q.blanks.length > 1 ? `Boşluklara hangi ${PLURAL[q.kind]} gelmeli?` : `Boşluğa hangi ${KIND_LABEL[q.kind].toLowerCase()} gelmeli?`,
      q: { type: 'cumle', prompt: s.sentence, promptNode: node, speakText, promptLang: 'en', optLang: 'en', options: q.options },
      onAnswer: (ok, chosen) => {
        if (ok) correct++; else wrong.push({ s, blanks: q.blanks, chosen });
        save();
        node.replaceChildren(...sentenceParts(s, q.blanks, true).node.childNodes); // doğru hali göster
        setLookupSentence(s.sentence, node); // cevaptan sonra 🔎 ile cümle webde aranabilir
      },
      onNext: next,
      onQuit: () => go('menu'),
    });
  };
  next();
}
