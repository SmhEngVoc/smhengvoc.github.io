// Puanlarım (geçmiş, rozetler) ve Meydan okumalar ekranları
import { h, mount, message, toast, busy } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { gameTop, fetchAll, confirmQuit } from './game.js';
import { challengePace, leftText } from './points.js';

const fmt = (n) => Number(n || 0).toLocaleString('tr');
const rpc = async (fn, args) => {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data;
};
const errText = (e) => {
  const m = e?.message || '';
  if (m.includes('CH_NOT_FOUND')) return 'Bu kodla bir meydan okuma bulunamadı.';
  if (m.includes('CH_ENDED')) return 'Bu meydan okumanın süresi bitmiş.';
  if (m.includes('TOO_MANY')) return 'Aynı anda en fazla 5 meydan okuma açabilirsin.';
  if (m.includes('BAD_DAYS')) return 'Süre 1 ile 14 gün arasında olmalı.';
  if (m.includes('BAD_TARGET')) return 'Hedef 10 ile 100.000 puan arasında olmalı.';
  if (m.includes('GUEST')) return 'Puan ve meydan okumalar üyelere özel.';
  return trError(e);
};
const dateText = (t) => new Date(t).toLocaleString('tr', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const link = (code) => `${location.origin}${location.pathname}#/meydan/${code}`;
async function share(c) {
  const url = link(c.code);
  const text = `"${c.title}" meydan okumasına katıl: ${fmt(c.target)} puan hedefi. Kod: ${c.code}`;
  try {
    if (navigator.share) return await navigator.share({ title: 'Mind My English · Meydan okuma', text, url });
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast('Davet linki kopyalandı. Arkadaşına gönder!');
  } catch { /* paylaşım iptal edildi */ }
}

const MILESTONES = [[10, 20, '🌱'], [50, 50, '🥉'], [100, 100, '🥈'], [250, 200, '🥇'], [500, 400, '🏆'], [1000, 800, '👑'], [2000, 1000, '💎']];
const REASON = { game: '🎮', daily: '☀️', time: '⏱️', milestone: '🏅', room: '👥', challenge: '🏁', exam: '📄', plan: '📋' };

// ================================================================ Puanlarım
export async function pointsScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) { toast('Puanlar üyelere özel.'); return go('menu'); }
  mount(gameTop('Puanlarım'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '⭐')));
  let p, log;
  try {
    [p, log] = await Promise.all([
      rpc('points_home'),
      fetchAll(() => sb.from('points_log').select('points, reason, ref, note, created_at').order('created_at', { ascending: false })),
    ]);
  } catch (e) { return mount(gameTop('Puanlarım'), message('error', errText(e))); }

  const got = new Set(log.filter((x) => x.reason === 'milestone').map((x) => Number(x.ref.slice(1))));
  const extra = [...got].filter((n) => n > 2000).sort((a, b) => a - b);
  const badges = [...MILESTONES, ...extra.map((n) => [n, 1000, '💎'])];

  mount(
    gameTop('Puanlarım'),
    h('div', { class: 'card pts-summary' },
      h('div', { class: 'pts-total big' }, `⭐ ${fmt(p.total)}`),
      h('div', { class: 'stat-grid three' },
        h('div', { class: 'stat' }, h('div', { class: 'stat-val' }, `+${fmt(p.today)}`), h('div', { class: 'stat-label' }, 'Bugün')),
        h('div', { class: 'stat' }, h('div', { class: 'stat-val' }, `+${fmt(p.last7)}`), h('div', { class: 'stat-label' }, 'Son 7 gün')),
        h('div', { class: 'stat info' }, h('div', { class: 'stat-val' }, `🔥 ${p.streak}`), h('div', { class: 'stat-label' }, 'Gün seri')))),
    h('button', { class: 'btn secondary', type: 'button', onclick: () => go('meydan') }, '🏁 Meydan okumalar'),

    h('h3', { class: 'sub-h' }, 'Rozetler'),
    h('div', { class: 'badge-grid' }, badges.map(([n, pts, ico]) => h('div', { class: 'ms-badge' + (got.has(n) ? ' on' : '') },
      h('div', { class: 'ms-ico', 'aria-hidden': 'true' }, got.has(n) ? ico : '🔒'),
      h('b', {}, `${fmt(n)} kelime`), h('span', { class: 'muted small' }, `+${fmt(pts)} ⭐`)))),
    h('p', { class: 'muted small center' }, `Şu an ${fmt(p.learned)} kelime öğrendin (en az 3 kez sorulan kelimeler).`),

    h('details', { class: 'card pts-rules' },
      h('summary', {}, 'Nasıl puan kazanırım?'),
      h('ul', {},
        h('li', {}, '🎮 Oyun sonunda her doğru cevap 2 puan. En az 5 soruda %80 ve üstü +5, hepsi doğruysa +10. Günde en fazla 600 oyun puanı.'),
        h('li', {}, '☀️ Her gün ilk girişte 10 puan; art arda girdiğin her gün +2 (en fazla 30).'),
        h('li', {}, '⏱️ Her gün sana özel 10–30 dakikalık bir süre hedefi çıkar. Uygulamada o kadar aktif kalırsan +25.'),
        h('li', {}, '🏅 10, 50, 100, 250, 500, 1000… kelime öğrendiğinde kilometre taşı ödülü.'),
        h('li', {}, '👥 Birlikte Oyna\'da 1. +20, 2. +10, 3. +5 (en az 2 kişilik odada).'),
        h('li', {}, '🏁 Meydan okumada hedefe ulaşırsan bonus puan.'),
        h('li', {}, '📄 Bir denemeyi ilk kez çözdüğünde her doğru 1 puan (en az 5 doğruda +10).'))),

    h('h3', { class: 'sub-h' }, 'Puan geçmişi'),
    log.length ? h('div', { class: 'card pts-log' }, log.slice(0, 100).map((x) => h('div', { class: 'pts-log-row' },
      h('span', { class: 'pts-log-ico', 'aria-hidden': 'true' }, REASON[x.reason] || '⭐'),
      h('div', { class: 'grow' },
        h('div', {}, { game: 'Oyun', daily: 'Günlük giriş', time: 'Süre hedefi', milestone: 'Kilometre taşı', room: 'Birlikte Oyna', challenge: 'Meydan okuma', exam: 'Deneme', plan: 'Plan' }[x.reason] || x.reason,
          x.note ? h('span', { class: 'muted' }, ' · ' + x.note) : null),
        h('div', { class: 'muted small' }, dateText(x.created_at))),
      h('b', { class: 'ok-text' }, `+${fmt(x.points)}`))))
      : message('info', 'Henüz puanın yok. Bir oyun oyna, ilk puanlarını kazan!'),
  );
}

// ================================================================ Meydan okumalar
export async function challengesScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) { toast('Meydan okumalar üyelere özel.'); return go('menu'); }
  const code = ((location.hash.match(/^#\/meydan\/([A-Za-z0-9]{6})/) || [])[1] || '').toUpperCase();
  mount(gameTop('Meydan okumalar'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '🏁')));

  let list, peek = null;
  try {
    [list, peek] = await Promise.all([rpc('my_challenges'), code ? rpc('challenge_peek', { p_code: code }).catch((e) => ({ error: errText(e) })) : null]);
  } catch (e) { return mount(gameTop('Meydan okumalar'), message('error', errText(e))); }
  list.filter((c) => c.won_bonus).forEach((c) => toast(`🏁 "${c.title}" hedefine ulaştın! +${c.won_bonus} ⭐`, 4500));

  const reload = () => challengesScreen();
  const join = (c) => async (e) => busy(e.currentTarget, async () => {
    try { await rpc('challenge_join', { p_code: c.code }); toast('Katıldın! Bu süre içinde kazandığın puanlar sayılır.'); reload(); }
    catch (err) { toast(errText(err), 5000); }
  });

  // Linkle gelen davet
  const invite = peek ? (peek.error ? message('error', peek.error)
    : peek.joined ? null
      : h('div', { class: 'card ch-card invite' },
        h('div', { class: 'ch-head' }, h('b', {}, '📩 ' + peek.title), h('span', { class: 'muted small' }, peek.ended ? 'bitti' : leftText(peek))),
        h('p', {}, peek.is_public ? 'Herkese açık meydan okuma.' : `${peek.owner} seni davet etti.`,
          ` Hedef: ${fmt(peek.target)} ⭐ · ${peek.members} kişi katıldı.`),
        peek.ended ? message('info', 'Bu meydan okumanın süresi bitmiş.')
          : h('button', { class: 'btn', type: 'button', onclick: join(peek) }, 'Meydan okumayı kabul et'))) : null;

  const active = list.filter((c) => c.joined && !c.ended);
  const open = list.filter((c) => !c.joined && !c.ended);
  const ended = list.filter((c) => c.joined && c.ended);

  const activeCard = (c) => {
    const pace = challengePace(c);
    const pct = Math.min(100, (c.mine / c.target) * 100);
    return h('div', { class: 'card ch-card' },
      h('div', { class: 'ch-head' }, h('b', {}, (c.is_public ? '🌍 ' : '🤝 ') + c.title), h('span', { class: 'muted small' }, leftText(c))),
      h('div', { class: 'pts-row' }, h('span', {}, h('b', { class: 'ch-mine' }, fmt(c.mine)), ` / ${fmt(c.target)} ⭐`),
        h('span', { class: 'muted small' }, `${c.members} kişi · bonus +${c.bonus}`)),
      h('div', { class: 'pts-bar' }, h('i', { style: `width:${pct}%` })),
      c.mine >= c.target ? h('div', { class: 'ch-ok' }, '✓ Hedefe ulaştın! Süre bitince bonusun eklenecek.')
        : pace.warn ? h('div', { class: 'pts-warn small' }, pace.warn)
          : h('div', { class: 'muted small' }, `Kalan ${fmt(pace.remaining)} puan · günde ~${fmt(pace.need)} puan yeter.`),
      h('p', { class: 'muted small' }, '🔒 Diğerlerinin puanı süre bitince görünecek.'),
      h('div', { class: 'ch-actions' },
        h('button', { class: 'btn small secondary', type: 'button', onclick: () => share(c) }, '🔗 Davet et'),
        h('button', {
          class: 'btn small ghost', type: 'button',
          onclick: (e) => busy(e.currentTarget, async () => {
            if (!(await confirmQuit(`"${c.title}" meydan okumasından ayrılmak istiyor musun?`, 'Ayrıl'))) return;
            try { await rpc('challenge_leave', { p_code: c.code }); toast('Ayrıldın.'); reload(); } catch (err) { toast(errText(err)); }
          }),
        }, 'Ayrıl')));
  };
  const openCard = (c) => h('div', { class: 'card ch-card' },
    h('div', { class: 'ch-head' }, h('b', {}, '🌍 ' + c.title), h('span', { class: 'muted small' }, leftText(c))),
    h('p', { class: 'muted' }, `Hedef ${fmt(c.target)} ⭐ · ${c.members} kişi katıldı · bonus +${c.bonus}`),
    h('button', { class: 'btn small', type: 'button', onclick: join(c) }, 'Katıl'));
  const endedCard = (c) => h('details', { class: 'card ch-card ended' },
    h('summary', {}, h('span', {}, (c.reached ? '🏆 ' : '🏁 ') + c.title),
      h('span', { class: 'muted small' }, `${fmt(c.mine)} / ${fmt(c.target)} ⭐`)),
    h('div', { class: 'ch-results' }, (c.results || []).map((r, i) => h('div', { class: 'ch-res' + (r.me ? ' me' : '') },
      h('span', { class: 'ch-rank' }, ['🥇', '🥈', '🥉'][i] || i + 1),
      h('span', { class: 'grow' }, r.nick, r.me ? ' (sen)' : ''),
      h('span', {}, `${fmt(r.points)} ⭐`), h('span', { class: 'ch-reach' }, r.reached ? '✓' : '')))),
    h('p', { class: 'muted small' }, c.reached ? `Hedefe ulaştın, +${c.bonus} ⭐ bonus aldın.` : 'Bu sefer hedefe ulaşamadın. Bir dahakine!'));

  // Yeni meydan okuma
  const title = h('input', { type: 'text', maxlength: 60, placeholder: 'Örn. Haftalık yarış', 'aria-label': 'Başlık' });
  const target = h('input', { type: 'number', min: 10, max: 100000, value: 300, inputmode: 'numeric', 'aria-label': 'Hedef puan' });
  const days = h('input', { type: 'number', min: 1, max: 14, value: 7, inputmode: 'numeric', 'aria-label': 'Süre (gün)' });
  const quick = (input, vals, suffix) => h('div', { class: 'chips' }, vals.map((v) => h('button', {
    type: 'button', class: 'chip-btn', onclick: () => { input.value = v; },
  }, fmt(v) + suffix)));
  const createBtn = h('button', { class: 'btn', type: 'submit' }, 'Oluştur ve davet et');
  const createForm = h('form', {
    class: 'card ch-new',
    onsubmit: (e) => {
      e.preventDefault();
      busy(createBtn, async () => {
        try {
          const c = await rpc('challenge_create', { p_title: title.value, p_target: Number(target.value), p_days: Number(days.value) });
          toast('Meydan okuma hazır! Şimdi arkadaşına gönder.');
          await share({ code: c, title: title.value.trim() || 'Meydan okuma', target: Number(target.value) });
          reload();
        } catch (err) { toast(errText(err), 5000); }
      });
    },
  },
    h('h3', { class: 'card-h' }, '🤝 Arkadaşına meydan oku'),
    h('label', { class: 'field' }, h('span', {}, 'Başlık'), title),
    h('label', { class: 'field' }, h('span', {}, 'Hedef puan'), target), quick(target, [100, 300, 500, 1000], ' ⭐'),
    h('label', { class: 'field' }, h('span', {}, 'Süre (gün, 1–14)'), days), quick(days, [1, 3, 7, 14], ' gün'),
    h('p', { class: 'muted small' }, 'Süre hemen başlar. Herkes sadece kendi puanını görür; süre bitince kim kaç puan topladı açıklanır. Hedefe ulaşan +50 ⭐ bonus alır.'),
    createBtn);

  const codeIn = h('input', { type: 'text', maxlength: 6, placeholder: 'KOD', class: 'code-input', 'aria-label': 'Meydan okuma kodu', autocapitalize: 'characters' });
  const joinForm = h('form', {
    class: 'card ch-join',
    onsubmit: (e) => {
      e.preventDefault();
      const c = codeIn.value.trim().toUpperCase();
      if (c.length !== 6) return toast('6 haneli kodu yaz.');
      busy(e.submitter || joinForm.querySelector('button'), async () => {
        try { await rpc('challenge_join', { p_code: c }); toast('Katıldın!'); go('meydan'); } catch (err) { toast(errText(err), 5000); }
      });
    },
  }, h('h3', { class: 'card-h' }, '🔑 Kodla katıl'), h('div', { class: 'ch-join-row' }, codeIn, h('button', { class: 'btn small', type: 'submit' }, 'Katıl')));

  mount(
    gameTop('Meydan okumalar'),
    invite,
    h('h3', { class: 'sub-h' }, 'Devam edenler'),
    active.length ? h('div', { class: 'ch-list' }, active.map(activeCard)) : h('p', { class: 'muted' }, 'Şu an katıldığın bir meydan okuma yok.'),
    open.length ? h('div', {}, h('h3', { class: 'sub-h' }, 'Herkese açık'), h('div', { class: 'ch-list' }, open.map(openCard))) : null,
    createForm,
    joinForm,
    ended.length ? h('div', {}, h('h3', { class: 'sub-h' }, 'Bitenler (son 30 gün)'), h('div', { class: 'ch-list' }, ended.map(endedCard))) : null,
  );
}
