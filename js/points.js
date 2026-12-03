// Puanlar: oyun sonu puanı, günlük ödül, süre hedefi, kilometre taşları, ana sayfa kutusu
import { h, toast } from './ui.js';
import { sb, getProfile } from './sb.js';

const fmt = (n) => Number(n || 0).toLocaleString('tr');
const mins = (s) => Math.floor((s || 0) / 60);
const rpc = async (fn, args) => {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data;
};

// Üst üste gelen ödül mesajlarını sırayla göster
const queue = [];
let showing = false;
export function celebrate(text, ms = 3500) {
  queue.push([text, ms]);
  if (showing) return;
  showing = true;
  const next = () => {
    const it = queue.shift();
    if (!it) { showing = false; return; }
    toast(it[0], it[1]);
    setTimeout(next, it[1] + 300);
  };
  next();
}
const milestoneText = (m) => `🏅 ${fmt(m.n)} kelime öğrendin! +${fmt(m.points)} ⭐`;

// ---------------------------------------------------------------- oyun sonu
let last = null;
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Oyun bitince puanı ister; sonucu yazacağı küçük bir kutu döner. */
export function gamePointsBox(me, game, total, correct) {
  const box = h('div', { class: 'pts-earned' });
  if (!me || me.isGuest) {
    box.append(h('span', { class: 'muted small' }, '⭐ Üye olursan her oyundan puan kazanırsın.'));
    return box;
  }
  box.append(h('span', { class: 'muted small' }, '⭐ Puan hesaplanıyor…'));
  // Aynı sonuç ekranı yeniden çizilirse puan ikinci kez istenmez
  const sig = `${game}|${total}|${correct}`;
  if (!last || last.sig !== sig || Date.now() - last.at > 60000) {
    last = { sig, at: Date.now(), p: rpc('award_game', { p_game: game, p_total: total, p_correct: correct, p_key: newKey() }), shown: false };
  }
  const first = !last.shown;
  last.shown = true;
  last.p
    .then((r) => {
      const pts = r?.points || 0;
      box.replaceChildren(...(pts
        ? [h('span', { class: 'pts-chip' }, `+${fmt(pts)} ⭐`), h('span', { class: 'muted small' }, ' puan kazandın')]
        : [h('span', { class: 'muted small' }, r?.capped ? '⭐ Bugünkü oyun puanı sınırına ulaştın (600).' : '⭐ Bu oyundan puan çıkmadı. Doğru cevaplar puan kazandırır.')]));
      if (first) (r?.milestones || []).forEach((m) => celebrate(milestoneText(m), 4500));
    })
    .catch(() => box.replaceChildren());
  return box;
}

// ---------------------------------------------------------------- aktif süre (dakikada bir)
let pingTimer = null;
async function ping() {
  if (document.visibilityState !== 'visible') return;
  const me = await getProfile();
  if (!me || me.isGuest) return;
  try {
    const r = await rpc('activity_ping');
    if (r?.points) celebrate(`⏱️ Bugünkü ${mins(r.target_s)} dakikalık hedefini tamamladın! +${r.points} ⭐`, 5000);
    document.querySelectorAll('[data-time-bar]').forEach((el) => el.dispatchEvent(new CustomEvent('ping', { detail: r })));
  } catch { /* bağlantı yoksa sessizce geç */ }
}
export function startActivity() {
  if (pingTimer) return;
  pingTimer = setInterval(ping, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ping(); });
  ping();
}

// ---------------------------------------------------------------- ana sayfa kutusu
export function homePointsBox(me, go) {
  const box = h('div', { class: 'pts-home' });
  if (!me || me.isGuest) return box;
  Promise.all([rpc('points_home'), rpc('my_challenges').catch(() => [])]).then(([p, chs]) => {
    if (p.daily) celebrate(p.streak > 1 ? `🔥 ${p.streak}. gün üst üste! Günlük ödül +${p.daily} ⭐` : `☀️ Günlük giriş ödülü +${p.daily} ⭐`, 4000);
    (p.milestones || []).forEach((m) => celebrate(milestoneText(m), 4500));
    (chs || []).filter((c) => c.won_bonus).forEach((c) => celebrate(`🏁 "${c.title}" hedefine ulaştın! +${c.won_bonus} ⭐`, 4500));

    // Süre hedefi çubuğu (ping geldikçe güncellenir)
    const timeText = h('span');
    const timeFill = h('i');
    const timeBar = h('div', { class: 'pts-time', 'data-time-bar': '1' },
      h('div', { class: 'pts-row' }, h('span', {}, '⏱️ Bugünkü hedef'), timeText),
      h('div', { class: 'pts-bar' }, timeFill));
    let done = p.time_done;
    const drawTime = (a, t) => {
      done = done || a >= t;
      timeText.replaceChildren(done ? h('b', { class: 'ok-text' }, `✓ ${mins(t)} dk tamam · +25 ⭐`) : `${mins(a)} / ${mins(t)} dk · +25 ⭐`);
      timeFill.style.width = `${Math.min(100, (a / Math.max(1, t)) * 100)}%`;
    };
    drawTime(p.active_s, p.target_s);
    timeBar.addEventListener('ping', (e) => drawTime(e.detail.active_s, e.detail.target_s));

    // Sonraki kilometre taşı
    const ms = p.next_n ? h('div', { class: 'pts-row pts-ms' },
      h('span', {}, `🏅 ${fmt(p.next_n)} kelimeye ${fmt(p.next_n - p.learned)} kaldı`),
      h('span', { class: 'muted' }, `+${fmt(p.next_points)} ⭐`)) : null;

    // Yavaşlama uyarısı: son 7 gün, önceki 7 günün %70'inin altındaysa
    const drop = p.prev7 >= 30 && p.last7 < p.prev7 * 0.7 ? Math.round((1 - p.last7 / p.prev7) * 100) : 0;
    const warn = drop ? h('div', { class: 'pts-warn' },
      `🐢 Bu hafta geçen haftaya göre %${drop} yavaşladın (${fmt(p.last7)} / ${fmt(p.prev7)} ⭐). Bugün bir oyun oynayıp hızlan!`) : null;

    // Aktif meydan okumalar ve hız uyarıları
    const active = (chs || []).filter((c) => c.joined && !c.ended);
    const openPublic = (chs || []).filter((c) => !c.joined && !c.ended);
    const chLines = active.slice(0, 3).map((c) => {
      const pace = challengePace(c);
      return h('div', { class: 'pts-ch' },
        h('div', { class: 'pts-row' }, h('b', {}, '🏁 ' + c.title), h('span', {}, `${fmt(c.mine)} / ${fmt(c.target)} ⭐`)),
        h('div', { class: 'pts-bar' }, h('i', { style: `width:${Math.min(100, (c.mine / c.target) * 100)}%` })),
        pace.warn && h('div', { class: 'pts-warn small' }, pace.warn));
    });

    box.replaceChildren(...[h('button', { class: 'pts-card', type: 'button', onclick: () => go('puanlar'), 'aria-label': 'Puanlarım sayfasını aç' },
      h('div', { class: 'pts-top' },
        h('div', {}, h('div', { class: 'pts-total' }, `⭐ ${fmt(p.total)}`), h('div', { class: 'muted small' }, 'toplam puan')),
        h('div', { class: 'pts-side' },
          h('div', {}, `🔥 ${p.streak} gün seri`),
          h('div', { class: 'muted small' }, `bugün +${fmt(p.today)} ⭐`))),
      timeBar, ms),
      warn,
      chLines.length || openPublic.length ? h('button', { class: 'pts-chbox', type: 'button', onclick: () => go('meydan') },
        ...chLines,
        openPublic.length ? h('div', { class: 'pts-row pts-new' }, h('span', {}, `🏁 ${openPublic.length} yeni meydan okuma var`), h('b', {}, 'Katıl →')) : null)
        : null].filter(Boolean));
  }).catch(() => box.replaceChildren());
  return box;
}

// Meydan okumada hedefe yetişme hesabı
export function challengePace(c) {
  const now = new Date(c.now).getTime();
  const start = new Date(c.starts_at).getTime(), end = new Date(c.ends_at).getTime();
  const DAY = 86400000;
  const leftDays = Math.max(0, (end - now) / DAY);
  const passedDays = Math.max(0, (now - start) / DAY);
  const remaining = Math.max(0, c.target - (c.mine || 0));
  const need = leftDays > 0 ? Math.ceil(remaining / Math.max(leftDays, 1 / 24)) : 0;
  const avg = passedDays >= 1 ? Math.round((c.mine || 0) / passedDays) : null;
  let warn = null;
  if (remaining > 0 && avg != null && need > avg * 1.2) {
    warn = `🐢 Yavaşlıyorsun: hedefe yetişmek için günde ~${fmt(need)} puan gerekiyor, ortalaman ${fmt(avg)}.`;
  }
  return { leftDays, need, avg, remaining, warn };
}

export const leftText = (c) => {
  const ms = new Date(c.ends_at) - new Date(c.now);
  if (ms <= 0) return 'bitti';
  const d = Math.floor(ms / 86400000), hrs = Math.floor((ms % 86400000) / 3600000);
  return d ? `${d} gün ${hrs} saat kaldı` : hrs ? `${hrs} saat kaldı` : `${Math.max(1, Math.round(ms / 60000))} dk kaldı`;
};
