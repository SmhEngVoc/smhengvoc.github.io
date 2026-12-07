// Birlikte Oyna: oda kur, kodla katıl, aynı soruları aynı anda cevapla.
// Süre ve puan sunucuda tutulur (sql/005_odalar.sql). Soruları oda sahibi hazırlar.
import { h, mount, toast, busy, message, planMark } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { speak, speakBtn, stopSpeaking } from './speech.js';
import {
  LEVELS, shuffle, conflicts, chips, multiSelect, section, countPicker, loadGameData, buildQuestion, gameTop, confirmQuit,
} from './game.js';
import { isLetter, letterCount, fitsPattern } from './games/typing.js';
import { setFeedbackContext } from './feedback.js';

export const MODES = {
  hizli: ['⚡', 'Hızlı Test'],
  dogru_yanlis: ['✅', 'Doğru mu Yanlış mı?'],
  kayip: ['🧩', 'Kayıp Harfler'],
  dinle: ['🎧', 'Dinle ve Yaz'],
  cumle: ['✍️', 'Cümle Tamamlama'],
  karisik: ['🎲', 'Karışık'],
};
const SECONDS = [10, 15, 20, 30];
const SETUP_KEY = 'mme.room.setup';
const NICK_KEY = 'mme.nick';
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ERR = {
  ROOM_NOT_FOUND: 'Bu kodla bir oda bulunamadı. Kodu kontrol et.',
  ROOM_STARTED: 'Bu odada oyun başlamış, artık katılamazsın.',
  ROOM_FULL: 'Oda dolu (en fazla 30 kişi).',
  MEMBERS_ONLY: 'Birlikte oynamak için üye olman gerekiyor.',
  NOT_HOST: 'Oyunu sadece odayı kuran başlatabilir.',
  NOT_IN_ROOM: 'Bu odada değilsin.',
  TIME_UP: 'Süre doldu, cevabın sayılmadı.',
};
const errText = (e) => {
  const code = Object.keys(ERR).find((k) => (e?.message || '').includes(k));
  return code ? ERR[code] : trError(e);
};
async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data;
}

const codeFromHash = () => ((location.hash.match(/^#\/oda\/([A-Za-z0-9]{6})/) || [])[1] || '').toUpperCase();
const roomLink = (code) => `${location.origin}${location.pathname}#/oda/${code}`;
const defaultNick = (me) => {
  if (me.nickname) return me.nickname.slice(0, 20);
  try { const n = localStorage.getItem(NICK_KEY); if (n) return n; } catch {}
  return (me.email || '').split('@')[0].slice(0, 20) || 'Oyuncu';
};
const saveNick = (n) => { try { localStorage.setItem(NICK_KEY, n); } catch {} };
const nickInput = (me) => h('input', { type: 'text', class: 'nick-input', maxlength: 20, value: defaultNick(me), 'aria-label': 'Takma adın', placeholder: 'Takma adın' });

// ================================================================ giriş ekranı
export async function odaScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) {
    try { sessionStorage.setItem('mme.after', location.hash); } catch {}
    return mount(gameTop('Birlikte Oyna'), h('div', { class: 'card' },
      h('p', {}, 'Arkadaşlarınla aynı odada yarışmak için üye olman gerekiyor. Üyelik ücretsiz.'),
      h('button', { class: 'btn', type: 'button', onclick: () => go('kayit') }, 'Üye ol')));
  }
  const code = codeFromHash();
  if (code) return openRoom(code, me);
  setupView(me);
}

async function setupView(me) {
  let cfg = { mode: 'karisik', count: 10, seconds: 15, levels: [], cats: [] };
  try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(SETUP_KEY) || '{}') }; } catch {}
  const save = () => { try { localStorage.setItem(SETUP_KEY, JSON.stringify(cfg)); } catch {} };
  const bind = (k) => (v) => { cfg[k] = v; save(); };

  const { data: cats } = await sb.from('categories').select('id, name').order('name');
  const nick = nickInput(me);
  const create = h('button', { class: 'btn', type: 'button' }, 'Oda kur');
  create.addEventListener('click', () => busy(create, async () => {
    const n = nick.value.trim();
    if (!n) return toast('Bir takma ad yaz.');
    saveNick(n);
    try {
      const code = await rpc('room_create', {
        p_mode: cfg.mode, p_q_count: cfg.count, p_q_seconds: cfg.seconds, p_nick: n,
        p_settings: { levels: cfg.levels, cats: cfg.cats },
      });
      go('oda/' + code);
    } catch (e) { toast(errText(e), 5000); }
  }));

  const joinCode = h('input', {
    type: 'text', class: 'code-input', maxlength: 6, placeholder: 'ABC123', autocomplete: 'off', autocapitalize: 'characters',
    spellcheck: 'false', 'aria-label': 'Oda kodu',
  });
  joinCode.addEventListener('input', () => (joinCode.value = joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '')));
  const joinNick = nickInput(me);
  const join = h('button', { class: 'btn', type: 'submit' }, 'Katıl');
  const doJoin = (e) => {
    e?.preventDefault();
    const c = joinCode.value.trim();
    if (c.length !== 6) return toast('Oda kodu 6 karakter olmalı.');
    if (!joinNick.value.trim()) return toast('Bir takma ad yaz.');
    busy(join, async () => {
      saveNick(joinNick.value.trim());
      try { await rpc('room_join', { p_code: c, p_nick: joinNick.value.trim() }); go('oda/' + c); }
      catch (err) { toast(errText(err), 5000); }
    });
  };

  mount(
    gameTop('Birlikte Oyna'),
    h('p', { class: 'muted' }, 'Bir oda kur, kodu arkadaşlarına gönder. Herkes aynı soruyu aynı anda görür. Süre içinde doğru cevap veren hızına göre +5 ile +10 puan alır; yanlış cevap ya da cevapsız kalan soru -5 puan. Puanlar ve doğru cevaplar oyunun sonunda açıklanır.'),
    h('form', { class: 'card room-join', onsubmit: doJoin },
      h('h2', { class: 'sub' }, 'Odaya katıl'),
      h('div', { class: 'join-row' }, joinCode, joinNick, join)),
    h('div', { class: 'card setup' },
      h('h2', { class: 'sub' }, 'Oda kur'),
      section('Oyun', chips(Object.entries(MODES).map(([k, [ico, name]]) => [k, `${ico} ${name}`]), cfg.mode, { onChange: bind('mode') }),
        'Karışık: her soru farklı türde olabilir.'),
      section('Soru sayısı', countPicker([5, 10, 15, 20, 25, 30, 40, 50], cfg.count, bind('count'), 100)),
      section('Soru başına süre', chips(SECONDS.map((s) => [s, s + ' sn']), cfg.seconds, { onChange: bind('seconds') })),
      section('Seviye', chips(LEVELS.map((l) => [l, l]), cfg.levels, { multi: true, onChange: bind('levels') }), 'Hiçbiri seçilmezse hepsi.'),
      (cats || []).length ? section('Kategori', multiSelect(cats.map((c) => [c.id, c.name]), cfg.cats, { all: 'Tüm kategoriler', unit: 'kategori', onChange: bind('cats') })) : null,
      section('Takma adın', nick, 'Puan tablosunda bu ad görünür.'),
      create),
  );
}

// ================================================================ oda
async function openRoom(code, me) {
  mount(gameTop('Birlikte Oyna'), h('p', { class: 'muted' }, 'Oda açılıyor…'));
  let st;
  try { st = await rpc('room_state', { p_code: code }); }
  catch (e) {
    if (!/NOT_IN_ROOM/.test(e.message)) return mount(gameTop('Birlikte Oyna'), message('error', errText(e)), backBtn());
    return joinView(code, me);
  }
  run(code, me, st);
}

const backBtn = () => h('button', { class: 'btn secondary', type: 'button', onclick: () => go('oda') }, 'Geri');

function joinView(code, me) {
  const nick = nickInput(me);
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Odaya katıl');
  mount(gameTop('Birlikte Oyna'),
    h('form', {
      class: 'card', onsubmit: (e) => {
        e.preventDefault();
        if (!nick.value.trim()) return toast('Bir takma ad yaz.');
        busy(btn, async () => {
          saveNick(nick.value.trim());
          try { await rpc('room_join', { p_code: code, p_nick: nick.value.trim() }); openRoom(code, me); }
          catch (err) { toast(errText(err), 5000); }
        });
      },
    },
    h('h2', { class: 'sub' }, `${code} odasına katıl`),
    section('Takma adın', nick), btn));
}

// Odanın canlı akışı: lobi → geri sayım → soru → cevap gösterimi → … → sonuç
function run(code, me, first) {
  let st = first;
  let offset = Date.parse(first.now) - Date.now(); // sunucu saati farkı
  const now = () => Date.now() + offset;
  const root = h('div', { class: 'room' });
  let view = '';      // o an çizilen ekran (ör. "q3", "r3", "lobby")
  let stopped = false;
  let loading = false;

  mount(root);
  const show = (...nodes) => root.replaceChildren(...nodes.flat().filter(Boolean));
  const stop = () => { stopped = true; clearInterval(loop); stopSpeaking(); };
  const alive = () => !stopped && root.isConnected;

  const refresh = async () => {
    const t0 = Date.now();
    st = await rpc('room_state', { p_code: code });
    offset = Date.parse(st.now) - (t0 + Date.now()) / 2;
  };

  // Şu an hangi aşamadayız?
  const phase = () => {
    if (st.status === 'lobby') return ['lobby'];
    const start = Date.parse(st.started_at);
    const step = (st.q_seconds + st.reveal_s) * 1000;
    const t = now() - start;
    if (t < 0) return ['count', Math.ceil(-t / 1000)];
    const i = Math.floor(t / step);
    if (i >= st.q_count) return ['end'];
    const inQ = t - i * step < st.q_seconds * 1000;
    return [inQ ? 'q' : 'r', i];
  };

  let lastPoll = 0;
  const tick = async () => {
    if (!alive()) return stop();
    if (loading) return;
    const [p, n] = phase();
    const id = p + (n ?? '');
    try {
      if (p === 'lobby') {
        if (Date.now() - lastPoll > 2000) {
          lastPoll = Date.now(); loading = true;
          await refresh(); loading = false;
          if (st.status !== 'lobby') return;
          drawLobby();
        }
        return;
      }
      if (id === view) return;
      view = id; loading = true;
      if (p === 'count') drawCountdown(n);
      else if (p === 'q') await drawQuestion(n);
      else if (p === 'r') await drawReveal(n);
      else if (p === 'end') { await refresh(); drawEnd(); stop(); }
      loading = false;
    } catch (e) {
      loading = false; view = '';
      if (!alive()) return;
      console.warn(e);
      await sleep(800);
    }
  };
  const loop = setInterval(tick, 250);

  // ------------------------------------------------ lobi
  function drawLobby() {
    const host = st.host === st.me;
    const [ico, name] = MODES[st.mode];
    const lv = st.settings?.levels?.length ? st.settings.levels.join(', ') : 'Tüm seviyeler';
    const startBtn = h('button', { class: 'btn', type: 'button' }, 'Oyunu başlat');
    startBtn.addEventListener('click', () => busy(startBtn, async () => {
      try {
        const qs = await buildRoomQuestions(st);
        if (!qs.length) return toast('Bu ayarlara uygun soru bulunamadı. Seviye ya da kategoriyi değiştir.', 5000);
        await rpc('room_start', { p_code: code, p_questions: qs });
        await refresh(); view = '';
      } catch (e) { toast(errText(e), 5000); }
    }));
    const share = async () => {
      const url = roomLink(code);
      try {
        if (navigator.share) await navigator.share({ title: 'Mind My English', text: `Benimle oyna! Oda kodu: ${code}`, url });
        else { await navigator.clipboard.writeText(url); toast('Link kopyalandı.'); }
      } catch {}
    };
    show(
      h('div', { class: 'game-top' },
        h('button', { class: 'btn ghost small', type: 'button', onclick: async () => { stop(); try { await rpc('room_leave', { p_code: code }); } catch {} go('oda'); } }, '← Ayrıl'),
        h('div', { class: 'game-title' }, 'Birlikte Oyna'), h('span')),
      h('div', { class: 'card lobby' },
        h('div', { class: 'muted' }, 'Oda kodu'),
        h('div', { class: 'room-code' }, code),
        h('button', { class: 'btn secondary small', type: 'button', onclick: share }, '🔗 Davet linkini paylaş'),
        h('div', { class: 'room-info' },
          h('span', { class: 'chip soft' }, `${ico} ${name}`),
          h('span', { class: 'chip soft' }, `${st.q_count} soru`),
          h('span', { class: 'chip soft' }, `${st.q_seconds} sn`),
          h('span', { class: 'chip soft' }, lv))),
      h('h2', { class: 'sub' }, `Oyuncular (${st.players.length})`),
      h('div', { class: 'card players' }, st.players.map((p) =>
        h('div', { class: 'player' }, h('span', { class: 'avatar' }, p.nick[0].toUpperCase()), h('span', { class: 'grow' }, p.nick),
          p.id === st.host && h('span', { class: 'chip info' }, '👑 Oda sahibi'), p.id === st.me && h('span', { class: 'chip soft' }, 'sen')))),
      host ? startBtn : h('p', { class: 'muted center' }, 'Oda sahibinin oyunu başlatması bekleniyor…'),
    );
  }

  // ------------------------------------------------ geri sayım
  function drawCountdown() {
    const num = h('div', { class: 'countdown' });
    const upd = () => {
      const [p, n] = phase();
      if (p !== 'count' || !num.isConnected) return clearInterval(t);
      num.textContent = n;
    };
    const t = setInterval(upd, 100);
    show(h('div', { class: 'count-wrap' }, h('p', { class: 'muted' }, 'Oyun başlıyor'), num, h('p', { class: 'muted' }, `${st.q_count} soru · soru başına ${st.q_seconds} sn`)));
    upd();
  }

  // ------------------------------------------------ soru
  async function fetchQuestion(i) {
    for (let k = 0; k < 8; k++) {
      try { return await rpc('room_question', { p_code: code, p_idx: i }); }
      catch (e) { if (!/TOO_EARLY/.test(e.message)) throw e; await sleep(300); }
    }
    throw new Error('Soru alınamadı');
  }

  async function drawQuestion(i) {
    const q = await fetchQuestion(i);
    if (!alive()) return;
    const p = q.payload;
    const end = Date.parse(q.end);
    const bar = h('div', { class: 'tbar-in' });
    const secs = h('span', { class: 'timer' });
    const status = h('div', { class: 'room-status' });
    const upd = () => {
      const left = Math.max(0, end - now());
      bar.style.width = (100 * left / (st.q_seconds * 1000)) + '%';
      bar.classList.toggle('urgent', left < 4000);
      secs.textContent = Math.ceil(left / 1000) + ' sn';
      if (left <= 0) ui.lock();
      if (!bar.isConnected || left <= 0) clearInterval(t);
    };
    const t = setInterval(upd, 100);

    // Doğru / yanlış oyun sonunda gösterilir. Süre bitene kadar cevap değiştirilebilir; son cevap sayılır.
    const showResult = () => {
      status.className = 'room-status';
      status.replaceChildren(h('b', {}, '✓ Cevabın alındı'), h('span', { class: 'muted' }, ' · Süre bitene kadar değiştirebilirsin'));
    };
    let sending = false, queued = null, last = q.mine?.answer ?? null;
    const submit = async (answer) => {
      if (answer === last && !sending) return showResult();
      if (sending) { queued = answer; return; }
      sending = true;
      status.className = 'room-status'; status.textContent = 'Gönderiliyor…';
      try {
        await rpc('room_answer', { p_code: code, p_idx: i, p_answer: answer });
        last = answer;
        showResult();
      } catch (e) { status.className = 'room-status bad'; status.textContent = errText(e); }
      sending = false;
      if (queued !== null && queued !== last) { const a = queued; queued = null; submit(a); } else queued = null;
    };

    const ui = answerUI(p, submit);
    if (q.mine) { ui.restore?.(q.mine.answer); showResult(); }

    const [ico, name] = MODES[p.kind];
    show(
      h('div', { class: 'game-top' },
        h('button', { class: 'btn ghost small', type: 'button', onclick: async () => { if (await confirmQuit()) { stop(); go('menu'); } } }, '✕ Çık'),
        h('div', { class: 'game-title' }, `Soru ${i + 1} / ${st.q_count}`),
        secs),
      h('div', { class: 'tbar' }, bar),
      h('div', { class: 'question card' }, h('div', { class: 'room-kind' }, `${ico} ${name}`), ui.prompt),
      ui.body,
      status,
    );
    upd();
    ui.onShow?.();
    setFeedbackContext(null);
  }

  // ------------------------------------------------ süre bitince 2 sn: aynı soru ekranında doğru cevap ve kim bildi
  async function drawReveal(i) {
    let q = null;
    try { q = await fetchQuestion(i); } catch {}
    if (!alive()) return;
    const last = i + 1 >= st.q_count;
    const top = h('div', { class: 'game-top' }, h('span'), h('div', { class: 'game-title' }, `Soru ${i + 1} / ${st.q_count}`),
      h('span', { class: 'timer' }, '⏰'));
    if (!q?.payload) {
      return show(top, h('div', { class: 'card reveal' }, h('p', { class: 'muted' }, last ? 'Sonuçlar birazdan…' : 'Sıradaki soru geliyor…')));
    }
    const p = q.payload;
    const ui = answerUI(p, () => {});
    ui.lock();
    if (q.mine) ui.restore?.(q.mine.answer);
    ui.reveal?.(q.shown, q.mine);
    const me = (q.results || []).find((r) => r.me);
    const verdict = !q.mine ? ['bad', '⏰ Cevap vermedin'] : me?.correct ? ['ok', '✓ Doğru bildin!'] : ['bad', '✗ Yanlış'];
    const typed = p.kind === 'kayip' || p.kind === 'dinle';
    const [ico, name] = MODES[p.kind];
    show(
      top,
      h('div', { class: 'tbar' }, h('div', { class: 'tbar-in', style: 'width:0' })),
      h('div', { class: 'question card' }, h('div', { class: 'room-kind' }, `${ico} ${name}`), ui.prompt),
      ui.body,
      h('div', { class: 'card room-flash' },
        h('div', { class: 'reveal-me ' + verdict[0] }, verdict[1]),
        (typed || p.kind === 'dogru_yanlis') && q.shown ? h('div', { class: 'small' }, 'Doğru cevap: ', h('b', {}, q.shown)) : null,
        typed && q.mine ? h('div', { class: 'muted small' }, 'Senin cevabın: ', answerText(q.mine.answer)) : null,
        h('div', { class: 'flash-players' }, (q.results || []).map((r) => h('span', {
          class: 'flash-p ' + (!r.answered ? 'none' : r.correct ? 'ok' : 'bad') + (r.me ? ' me' : ''),
        }, !r.answered ? '— ' : r.correct ? '✓ ' : '✗ ', r.nick))),
        h('p', { class: 'muted small' }, last ? 'Sonuçlar birazdan…' : 'Sıradaki soru geliyor…')),
    );
  }

  // ------------------------------------------------ sonuç
  function drawEnd() {
    const reviewBox = h('div', { class: 'card room-review' }, h('p', { class: 'muted' }, 'Cevaplar yükleniyor…'));
    rpc('room_review', { p_code: code }).then((rows) => reviewBox.replaceChildren(
      h('h3', {}, 'Soru soru cevapların'),
      ...rows.map((x) => h('div', { class: 'rv-row ' + (x.correct ? 'ok' : 'bad') },
        h('span', { class: 'rv-no' }, x.idx + 1),
        h('div', { class: 'grow' },
          h('div', { class: 'rv-q' }, questionText(x.payload)),
          h('div', { class: 'small' }, 'Doğru cevap: ', h('b', {}, x.shown || '—')),
          h('div', { class: 'muted small' }, x.answer == null ? 'Cevap vermedin' : `Senin cevabın: ${answerText(x.answer)}`)),
        h('b', { class: 'rv-pts' }, (x.points > 0 ? '+' : '') + x.points))),
    )).catch((e) => reviewBox.replaceChildren(message('error', errText(e))));
    const top = st.players.slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];
    const meRank = st.players.findIndex((p) => p.id === st.me) + 1;
    show(
      gameTop('Sonuçlar'),
      h('div', { class: 'card podium result' },
        h('div', { class: 'result-emoji' }, meRank === 1 ? '🏆' : meRank <= 3 ? '🎉' : '👏'),
        h('h2', {}, meRank === 1 ? 'Birinci oldun!' : `${meRank}. oldun`),
        h('div', { class: 'podium-row' }, top.map((p, k) => h('div', { class: 'podium-item' },
          h('div', { class: 'medal' }, medals[k]), h('b', {}, p.nick), h('div', { class: 'muted' }, `${p.score} puan`)))),
        rewardBox(code)),
      scoreboard(st),
      reviewBox,
      h('div', { class: 'menu-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => go('oda') }, 'Yeni oda'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => go('menu') }, 'Menüye dön')),
    );
  }

  // İlk çizim
  if (st.status === 'lobby') drawLobby();
  tick();
}

// Oda bitince genel puana ödül (1. +20, 2. +10, 3. +5); aynı oda için bir kez istenir
const rewards = new Map();
function rewardBox(code) {
  const box = h('div', { class: 'pts-earned' });
  planMark('oda');
  if (!rewards.has(code)) rewards.set(code, sb.rpc('room_claim_reward', { p_code: code }).then(({ data, error }) => (error ? null : data)));
  rewards.get(code).then((r) => {
    if (r?.points) box.replaceChildren(h('span', { class: 'pts-chip' }, `+${r.points} ⭐`), h('span', { class: 'muted small' }, ` ${r.rank}. olduğun için genel puanına eklendi`));
    else if (r && r.players < 2) box.replaceChildren(h('span', { class: 'muted small' }, '⭐ Genel puan ödülü en az 2 kişilik odalarda verilir.'));
  });
  return box;
}

// Sonuç listesinde sorunun kısa metni
function questionText(p) {
  const [ico] = MODES[p.kind] || ['•'];
  if (p.kind === 'hizli') return `${ico} ${p.prompt}`;
  if (p.kind === 'dogru_yanlis') return `${ico} ${p.prompt} = ${p.shown_tr}`;
  if (p.kind === 'kayip') return `${ico} ${p.clue}`;
  if (p.kind === 'dinle') return `${ico} Dinleme`;
  return `${ico} ${p.sentence}`;
}
const answerText = (a) => (a === 'dogru' ? 'Doğru' : a === 'yanlis' ? 'Yanlış' : a);

function scoreboard(st, limit) {
  const rows = limit ? st.players.slice(0, limit) : st.players;
  return h('div', { class: 'card scoreboard' }, rows.map((p, k) =>
    h('div', { class: 'score-row' + (p.id === st.me ? ' me' : '') },
      h('span', { class: 'rank' }, k + 1),
      h('span', { class: 'grow' }, p.nick),
      h('span', { class: 'muted small' }, `${p.correct} doğru`),
      h('b', { class: 'score' }, p.score))));
}

// ================================================================ cevap arayüzleri
function answerUI(p, submit) {
  const lockers = [];
  const lock = () => lockers.forEach((f) => f());

  if (p.kind === 'hizli' || p.kind === 'cumle') {
    const btns = p.options.map((text) => {
      const b = h('button', { type: 'button', class: 'option' }, h('span', { class: 'opt-text' }, text));
      b.addEventListener('click', () => {
        btns.forEach((x) => x.classList.toggle('picked', x === b));
        submit(text);
      });
      return b;
    });
    lockers.push(() => btns.forEach((b) => (b.disabled = true)));
    const prompt = p.kind === 'hizli'
      ? [h('div', { class: 'q-label' }, 'Türkçe karşılığı hangisi?'), h('div', { class: 'q-prompt' }, p.prompt, speakBtn(p.prompt, 'en', 'big'))]
      : [h('div', { class: 'q-label' }, `Boşluğa hangi ${p.label || 'kelime'} gelir?`),
        h('div', { class: 'q-prompt long' }, h('span', { class: 'sentence-q' }, p.sentence), speakBtn(p.speak, 'en', 'big'))];
    return {
      prompt, lock, body: h('div', { class: 'options' }, btns),
      restore: (ans) => btns.forEach((b, k) => p.options[k] === ans && b.classList.add('picked')),
      reveal: (shown, mine) => btns.forEach((b, k) => {
        const t = p.options[k];
        if (t === shown) b.classList.add('right');
        else if (mine && t === mine.answer) b.classList.add('wrong');
      }),
    };
  }

  if (p.kind === 'dogru_yanlis') {
    const yes = h('button', { type: 'button', class: 'tf-btn yes' }, '✓', h('small', {}, 'Doğru'));
    const no = h('button', { type: 'button', class: 'tf-btn no' }, '✗', h('small', {}, 'Yanlış'));
    const go2 = (b, v) => { yes.classList.toggle('picked', b === yes); no.classList.toggle('picked', b === no); submit(v); };
    yes.addEventListener('click', () => go2(yes, 'dogru'));
    no.addEventListener('click', () => go2(no, 'yanlis'));
    lockers.push(() => { yes.disabled = no.disabled = true; });
    return {
      lock,
      prompt: [h('div', { class: 'q-label' }, 'Bu eşleşme doğru mu?'),
        h('div', { class: 'tf-pair' },
          h('div', { class: 'tf-top' }, p.prompt, speakBtn(p.prompt, 'en')),
          h('div', { class: 'tf-eq' }, '='),
          h('div', { class: 'tf-bottom' }, p.shown_tr))],
      body: h('div', { class: 'tf-buttons' }, yes, no),
      restore: (ans) => (ans === 'dogru' ? yes : no).classList.add('picked'),
      reveal: (shown) => {
        const right = /^Doğru/.test(shown || '') ? yes : no;
        right.classList.add('right');
        (right === yes ? no : yes).classList.add('dim');
      },
    };
  }

  // Yazmalı sorular: kayip (harf kalıbı verilir), dinle (sadece uzunluk)
  const chars = [...p.pattern];
  const boxes = h('div', { class: 'letters', 'aria-hidden': 'true' });
  const input = h('input', {
    class: 'type-input', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off',
    spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'Cevabını yaz', maxlength: chars.length + 5, placeholder: 'Kelimeyi yaz',
  });
  const draw = () => {
    const typed = [...input.value.toLowerCase()].filter(isLetter);
    let t = 0;
    boxes.replaceChildren(...chars.map((ch) => {
      if (ch === ' ' || (ch !== '_' && !isLetter(ch))) return h('span', { class: 'gap' }, ch === ' ' ? '' : ch);
      const own = typed[t++];
      const given = ch !== '_';
      return h('span', { class: 'box' + (given ? ' given' : '') + (own ? ' typed' : '') }, own || (given ? ch : ''));
    }));
  };
  input.addEventListener('input', draw);
  const send = h('button', { class: 'btn', type: 'submit' }, 'Gönder');
  input.addEventListener('input', () => { if (sentOnce) send.textContent = 'Güncelle'; });
  let sentOnce = false;
  lockers.push(() => { input.disabled = send.disabled = true; });
  const form = h('form', {
    class: 'type-form', onsubmit: (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      sentOnce = true; send.textContent = 'Gönderildi ✓';
      submit(norm(input.value));
    },
  }, input, send);
  draw();
  const prompt = p.kind === 'kayip'
    ? [h('div', { class: 'q-label' }, 'İngilizcesini yaz'), h('div', { class: 'q-prompt' }, p.clue, speakBtn(p.clue, 'tr', 'big'))]
    : [h('div', { class: 'q-label' }, 'Duyduğun kelimeyi yaz'),
      h('div', { class: 'listen-btns' },
        h('button', { class: 'listen', type: 'button', onclick: () => speak(p.say, 'en') }, '🔊', h('small', {}, 'Dinle')))];
  return {
    prompt, lock,
    body: h('div', {}, boxes, form, h('p', { class: 'muted center small' }, 'Süre bitene kadar cevabını değiştirip tekrar gönderebilirsin; son gönderdiğin sayılır.')),
    restore: (ans) => { input.value = ans; sentOnce = true; send.textContent = 'Gönderildi ✓'; draw(); },
    onShow: () => { if (p.kind === 'dinle') setTimeout(() => speak(p.say, 'en'), 300); input.focus(); },
  };
}

// ================================================================ soruları hazırla (oda sahibi)
async function buildRoomQuestions(st) {
  const n = st.q_count;
  const levels = st.settings?.levels || [];
  const cats = st.settings?.cats || [];
  let kinds = st.mode === 'karisik' ? ['hizli', 'dogru_yanlis', 'kayip', 'dinle', 'cumle'] : [st.mode];

  // Cümleler (gerekirse)
  let sent = null;
  if (kinds.includes('cumle')) {
    const { loadData, eligibleSentences } = await import('./games/cumle.js');
    const d = await loadData();
    sent = { pool: d.pool, list: shuffle(eligibleSentences(d.sentences, 'karisik')) };
    if (!sent.list.length) { kinds = kinds.filter((k) => k !== 'cumle'); sent = null; }
  }
  // Kelimeler (gerekirse)
  let data = null, words = [];
  if (kinds.some((k) => k !== 'cumle')) {
    data = await loadGameData({ isGuest: true });
    words = shuffle(data.words.filter((w) => w.tr.length &&
      (!levels.length || levels.includes(w.level)) && (!cats.length || cats.includes(w.category_id))));
    if (!words.length) kinds = kinds.filter((k) => k === 'cumle');
  }
  if (!kinds.length) return [];

  const { buildSentenceQuestion } = sent ? await import('./games/cumle.js') : {};
  // Karışıkta türler sırayla karıştırılarak dağıtılır
  const plan = [];
  while (plan.length < n) plan.push(...shuffle(kinds));
  plan.length = n;

  const testWords = words.slice(0, Math.max(n, 30));
  let wi = 0, si = 0;
  const nextWord = (ok = () => true) => {
    for (let tries = 0; tries < words.length; tries++) {
      const w = words[wi++ % words.length];
      if (ok(w)) return w;
    }
    return null;
  };

  const out = [];
  for (const kind of plan) {
    let q = null;
    if (kind === 'cumle') {
      for (let tries = 0; tries < 20 && !q && sent.list.length; tries++) {
        const s = sent.list[si++ % sent.list.length];
        const sq = buildSentenceQuestion(s, 'karisik', 4, sent.pool);
        if (!sq) continue;
        let text = '', speakText = '', at = 0;
        sq.blanks.forEach((b, k) => {
          text += s.sentence.slice(at, b.start) + (sq.blanks.length > 1 ? `(${k + 1}) ____` : '____');
          speakText += s.sentence.slice(at, b.start) + ' … ';
          at = b.end;
        });
        text += s.sentence.slice(at); speakText += s.sentence.slice(at);
        q = {
          payload: { kind, sentence: text, speak: speakText.replace(/\s+/g, ' ').trim(), label: { kelime: 'kelime', edat: 'edat', 'bağlaç': 'bağlaç' }[sq.kind], options: sq.options.map((o) => o.text) },
          keys: [sq.correct], shown: sq.correct,
        };
      }
    } else if (kind === 'hizli') {
      const w = nextWord();
      const bq = buildQuestion(w, 'en_tr', 4, testWords, data.words);
      if (bq.options.length >= 2) q = { payload: { kind, prompt: w.en, options: bq.options.map((o) => o.text) }, keys: [bq.correct], shown: bq.correct };
    } else if (kind === 'dogru_yanlis') {
      const w = nextWord();
      const bq = buildQuestion(w, 'en_tr', 2, testWords, data.words);
      const wrongOpt = bq.options.find((o) => !o.correct);
      const isTrue = !wrongOpt || Math.random() < 0.5;
      q = {
        payload: { kind, prompt: w.en, shown_tr: isTrue ? bq.correct : wrongOpt.text },
        keys: [isTrue ? 'dogru' : 'yanlis'],
        shown: isTrue ? 'Doğru eşleşme' : `Yanlış eşleşme · ${w.en} = ${w.tr.join(', ')}`,
      };
    } else if (kind === 'kayip') {
      const w = nextWord((x) => letterCount(x.en) >= 4);
      if (w) {
        const text = w.en.trim();
        const idx = [...text].map((ch, k) => (isLetter(ch) ? k : -1)).filter((k) => k >= 0);
        const revealed = new Set([idx[0], idx[idx.length - 1]]);
        if (idx.length > 10) revealed.add(pick(idx.slice(1, -1)));
        const pattern = [...text].map((ch, k) => (!isLetter(ch) ? ch : revealed.has(k) ? ch.toLowerCase() : '_')).join('');
        const alts = data.words.filter((o) => o.id !== w.id && conflicts(w, o) && fitsPattern(norm(o.en), text, revealed)).map((o) => norm(o.en));
        q = { payload: { kind, clue: w.tr.join(', '), pattern }, keys: [...new Set([norm(text), ...alts])], shown: `${text} (${w.tr.join(', ')})` };
      }
    } else if (kind === 'dinle') {
      const w = nextWord((x) => letterCount(x.en) >= 2);
      if (w) {
        const text = w.en.trim();
        q = { payload: { kind, say: text, pattern: [...text].map((ch) => (isLetter(ch) ? '_' : ch)).join('') }, keys: [norm(text)], shown: `${text} (${w.tr.join(', ')})` };
      }
    }
    if (q) out.push(q);
  }
  return out;
}
