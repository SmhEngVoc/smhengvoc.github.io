// Oyun 9: Günün Tekrarı — başarısı düşük ya da uzun süredir sorulmayan kelimeler, istenen oyunla
import { h, mount, message } from '../ui.js';
import { go } from '../app.js';
import { getProfile, trError } from '../sb.js';
import { speakBtn } from '../speech.js';
import { loadGameData, gameTop, chips, section, setReview, clearReview } from '../game.js';

const DAY = 86400000;
const COUNT_KEY = 'mme.review.count';
const GAMES = [
  ['hizli-test', '⚡', 'Hızlı Test'], ['surpriz-test', '🔀', 'Sürpriz Test'], ['kelime-testi', '📝', 'Kelime Testi'], ['bil-bitir', '🃏', 'Bil Bitir'],
  ['zamana-karsi', '⏱️', 'Zamana Karşı'], ['dogru-yanlis', '✅', 'Doğru mu Yanlış mı?'], ['a-dan-z', '🔤', "A'dan Z'ye"],
  ['kayip-harfler', '🧩', 'Kayıp Harfler'], ['dinle-yaz', '🎧', 'Dinle ve Yaz'], ['karisik', '🎲', 'Karışık'],
];

// Tekrar önceliği: başarı düşükse ve uzun süredir sorulmadıysa yüksek
export function reviewScore(s, now = Date.now()) {
  const rate = s.asked ? s.correct / s.asked : 0;
  const days = Math.max(0, (now - new Date(s.last_asked_at).getTime()) / DAY);
  return (1 - rate) * 3 + Math.min(days, 30) / 6 + (s.asked < 3 ? 0.3 : 0);
}

// Önce "gerçekten tekrar gereken" kelimeler (başarı < %70 ya da 3+ gündür sorulmadı), eksik kalırsa en yüksek puanlılar
export function pickReview(words, stats, n, now = Date.now()) {
  const rows = words.filter((w) => stats.get(w.id)?.asked > 0).map((w) => {
    const s = stats.get(w.id);
    const rate = s.correct / s.asked;
    const days = (now - new Date(s.last_asked_at).getTime()) / DAY;
    return { w, s, rate, days, score: reviewScore(s, now), need: rate < 0.7 || days >= 3 };
  });
  rows.sort((a, b) => (b.need - a.need) || (b.score - a.score));
  return rows.slice(0, n);
}

const ago = (d) => (d < 1 ? 'bugün' : d < 2 ? 'dün' : `${Math.floor(d)} gün önce`);

export async function gununTekrariScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) return go('menu');
  clearReview();
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, 'M')));
  let data;
  try { data = await loadGameData(me); }
  catch (e) { return mount(gameTop('Günün Tekrarı'), message('error', trError(e))); }

  let count = 20;
  try { count = +localStorage.getItem(COUNT_KEY) || 20; } catch {}
  const listBox = h('div');
  const gameBox = h('div', { class: 'review-games' });
  let picked = [];

  const draw = () => {
    const never = data.lists?.lists.find((l) => l.kind === 'never')?.words;
    picked = pickReview(never?.size ? data.words.filter((w) => !never.has(w.id)) : data.words, data.stats, count);
    if (!picked.length) {
      listBox.replaceChildren(message('info', 'Henüz sana hiç kelime sorulmamış. Birkaç oyun oynadıktan sonra burada tekrar etmen gereken kelimeler çıkacak.'));
      gameBox.replaceChildren();
      return;
    }
    listBox.replaceChildren(
      h('p', { class: 'pool-info' }, picked.length < count
        ? `Şimdiye kadar ${picked.length} farklı kelime sorulmuş, hepsi listede.`
        : `Bugün tekrar etmen gereken ${picked.length} kelime:`),
      h('div', { class: 'card review-list' }, picked.map(({ w, s, rate, days }) =>
        h('div', { class: 'review-item' },
          h('div', { class: 'grow' }, h('b', {}, w.en), speakBtn(w.en, 'en'),
            h('div', { class: 'muted' }, w.tr.join(', '))),
          h('div', { class: 'review-meta' },
            h('span', { class: 'chip ' + (rate < 0.5 ? 'bad' : rate < 0.7 ? 'info' : 'ok') }, '%' + Math.round(rate * 100)),
            h('div', { class: 'muted small' }, `${s.asked} kez · ${ago(days)}`))))));
    gameBox.replaceChildren(
      h('h3', {}, 'Hangi oyunla çalışmak istersin?'),
      h('div', { class: 'games' }, GAMES.map(([id, ico, name]) =>
        h('button', {
          class: 'game', type: 'button',
          onclick: () => { setReview(picked.map((r) => r.w.id)); go(id); },
        }, h('div', { class: 'ico', 'aria-hidden': 'true' }, ico), h('h3', {}, name)))));
  };

  mount(
    gameTop('Günün Tekrarı'),
    h('div', { class: 'setup-head' },
      h('div', { class: 'ico big', 'aria-hidden': 'true' }, '📅'),
      h('p', { class: 'muted' }, 'Başarın düşük olan ya da uzun süredir sorulmayan kelimeler. Listeyi istediğin oyunla çalış; cevapların istatistiklerine işlenir.')),
    h('div', { class: 'card setup' },
      section('Kelime sayısı', chips([10, 20, 30].map((n) => [n, String(n)]), count, {
        onChange: (v) => { count = v; try { localStorage.setItem(COUNT_KEY, v); } catch {} draw(); },
      }))),
    listBox,
    gameBox,
  );
  draw();
}
