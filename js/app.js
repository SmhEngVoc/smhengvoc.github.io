// Uygulamanın giriş noktası: yönlendirme (router) ve ana menü
import { sb, authState, onAuth, getProfile } from './sb.js';
import { h, mount, brand, toast, trDay } from './ui.js';
import { loginScreen, signupScreen, verifyScreen, forgotScreen, newPasswordScreen } from './auth.js';
import { feedbackFab, showFab, setFeedbackContext } from './feedback.js';
import { tagFab, setTagMember, loadLists, neverSet } from './lists.js';
import { lookFab } from './lookup.js';
import { prevFab, resetPrev } from './prevq.js';
import { listSaves, deleteSave, ago } from './saves.js';
import { installButton } from './install.js';
import { homePointsBox, startActivity } from './points.js';

export const GAMES = [
  { id: 'akis',           ico: '📱', name: 'Kelime Akışı',        desc: 'Aşağı kaydırdıkça yeni kelimeler, örnek cümleler ve mini testler. Sadece öğrenmek için; istatistiğe yansımaz.', wide: true, ready: true },
  { id: 'kelime-testi',   ico: '📝', name: 'Kelime Testi',        desc: 'Kartlarla çalış, eşiğe ulaşana kadar test et.', ready: true },
  { id: 'bil-bitir',      ico: '🃏', name: 'Bil Bitir',           desc: 'Desteyi eşleştirerek bitir.', ready: true },
  { id: 'zamana-karsi',   ico: '⏱️', name: 'Zamana Karşı',        desc: 'Süre bitmeden en çok kelimeyi bil.', ready: true },
  { id: 'a-dan-z',        ico: '🔤', name: "A'dan Z'ye",          desc: 'Her harften bir kelime.', ready: true },
  { id: 'hizli-test',     ico: '⚡', name: 'Hızlı Test',          desc: 'Her kelime bir kez, hızlıca.', ready: true },
  { id: 'surpriz-test',   ico: '🔀', name: 'Sürpriz Test',        desc: 'Her soru başka yönden: EN→TR, TR→EN, açıklama…', ready: true },
  { id: 'kayip-harfler',  ico: '🧩', name: 'Kayıp Harfler',       desc: 'Eksik harfleri tamamla.', ready: true },
  { id: 'cumle',          ico: '✍️', name: 'Cümle Tamamlama',     desc: 'Boşluğa doğru kelimeyi koy.', ready: true },
  { id: 'dinle-yaz',      ico: '🎧', name: 'Dinle ve Yaz',        desc: 'Duyduğun kelimeyi yaz.', ready: true },
  { id: 'dogru-yanlis',   ico: '✅', name: 'Doğru mu Yanlış mı?', desc: 'Eşleşme doğru mu, hızlı karar ver.', ready: true },
  { id: 'bulmaca',        ico: '🧠', name: 'Çengel Bulmaca',      desc: 'Kesişen İngilizce kelimelerle bulmacayı çöz.', ready: true },
  { id: 'karisik',        ico: '🎲', name: 'Karışık',             desc: 'Her soru rastgele: test, cümle ya da dinleme.', ready: true },
  { id: 'denemeler',      ico: '📄', name: 'Denemeler',           desc: 'YDS, YÖKDİL ve kelime denemelerini PDF üzerinde çöz; bölüm bölüm sonuç al.', memberOnly: true, wide: true, ready: true },
  { id: 'gunun-tekrari',  ico: '📅', name: 'Günün Tekrarı',       desc: 'Unutmak üzere olduğun kelimeler.', memberOnly: true, wide: true, ready: true },
  { id: 'oda',            ico: '👥', name: 'Birlikte Oyna',       desc: 'Oda kur ya da koda katıl, arkadaşlarınla aynı anda yarış.', memberOnly: true, wide: true, ready: true },
];

// ---------------------------------------------------------------- yönlendirme
const PUBLIC = { giris: loginScreen, kayit: signupScreen, dogrula: verifyScreen, 'sifremi-unuttum': forgotScreen };
const PRIVATE = {
  menu: menuScreen,
  'yeni-sifre': newPasswordScreen,
  // Admin paneli sadece açılınca yüklenir; oyuncular bu kodu hiç indirmez
  admin: async (p) => (await import('./admin.js')).adminScreen(p),
  // Oyunlar da açıldıklarında yüklenir
  'hizli-test': async (p) => (await import('./games/hizli-test.js')).hizliTestScreen(p),
  'surpriz-test': async (p) => (await import('./games/surpriz-test.js')).surprizTestScreen(p),
  'kelime-testi': async (p) => (await import('./games/kelime-testi.js')).kelimeTestiScreen(p),
  'bil-bitir': async (p) => (await import('./games/bil-bitir.js')).bilBitirScreen(p),
  'zamana-karsi': async (p) => (await import('./games/zamana-karsi.js')).zamanaKarsiScreen(p),
  'a-dan-z': async (p) => (await import('./games/a-dan-z.js')).aDanZScreen(p),
  'dogru-yanlis': async (p) => (await import('./games/dogru-yanlis.js')).dogruYanlisScreen(p),
  'kayip-harfler': async (p) => (await import('./games/kayip-harfler.js')).kayipHarflerScreen(p),
  'dinle-yaz': async (p) => (await import('./games/dinle-yaz.js')).dinleYazScreen(p),
  cumle: async (p) => (await import('./games/cumle.js')).cumleScreen(p),
  ilerleme: async () => (await import('./progress.js')).progressScreen(),
  profil: async () => (await import('./profile.js')).profileScreen(),
  puanlar: async () => (await import('./rewards.js')).pointsScreen(),
  listelerim: async () => (await import('./lists.js')).listsScreen(),
  akis: async () => (await import('./feed.js')).feedScreen(),
  denemeler: async () => (await import('./exam.js')).examsScreen(),
  'deneme-coz': async (p) => (await import('./exam.js')).examSolveScreen(p),
  'deneme-sonuc': async (p) => (await import('./exam.js')).examResultScreen(p),
  'deneme-istatistik': async () => (await import('./exam.js')).examStatsScreen(),
  meydan: async () => (await import('./rewards.js')).challengesScreen(),
  'gunun-tekrari': async (p) => (await import('./games/gunun-tekrari.js')).gununTekrariScreen(p),
  karisik: async (p) => (await import('./games/karisik.js')).karisikScreen(p),
  bulmaca: async (p) => (await import('./games/bulmaca.js')).bulmacaScreen(p),
  oda: async () => (await import('./room.js')).odaScreen(),
  'nasil-oynanir': async () => (await import('./howto.js')).howtoScreen(),
  'kelime-ara': async () => (await import('./wordsearch.js')).wordSearchScreen(),
  plan: async () => (await import('./plan.js')).planScreen(),
};
let params = {};

export function go(name, p = {}) {
  params = p;
  const target = '#/' + name;
  if (location.hash === target) render();
  else location.hash = target;
}

async function render() {
  const name = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'menu';
  const { data: { session } } = await sb.auth.getSession();
  const p = params; params = {};
  setFeedbackContext(null);
  resetPrev();
  showFab(!!session && !!PRIVATE[name] && name !== 'yeni-sifre');
  if (session) getProfile().then(setTagMember).catch(() => {}); else setTagMember(null);

  if (authState.recovery && session) { authState.recovery = false; return newPasswordScreen(); }
  if (session && await isDisabled(session)) {
    await sb.auth.signOut();
    toast('Bu hesap yönetici tarafından pasif hale getirildi. Giriş yapamazsın.', 6000);
    return loginScreen();
  }
  if (PRIVATE[name] && !session) {
    // Davet linkiyle gelen, giriş yaptıktan sonra odaya dönsün
    if (name === 'oda' || name === 'meydan') try { sessionStorage.setItem('mme.after', location.hash); } catch {}
    return loginScreen();
  }
  if (PRIVATE[name]) return PRIVATE[name](p);
  if (PUBLIC[name]) {
    // Üye zaten giriş yaptıysa giriş/kayıt ekranlarını atla (misafir kayıt olabilir)
    const { data: { user } } = await sb.auth.getUser();
    if (session && user && !user.is_anonymous && name !== 'dogrula') return go('menu');
    return PUBLIC[name](p);
  }
  go('menu');
}

// Pasif yapılmış hesap açık kalan oturumla da kullanılamasın (her oturum için bir kez bakılır)
let checkedFor = null;
async function isDisabled(session) {
  if (session.user?.is_anonymous || checkedFor === session.user?.id) return false;
  const { data, error } = await sb.from('profiles').select('disabled_at').eq('id', session.user.id).maybeSingle();
  if (error) return false;
  if (data?.disabled_at) return true;
  checkedFor = session.user.id;
  return false;
}

// ---------------------------------------------------------------- Nefes Al (mola oyunu)
// Oyun nefes/ klasöründe ayrı sayfadır ve süreyi 'nefes.gun' anahtarına yazar.
// Kural: bir seferde en fazla 5 dakika, günde toplam 20 dakika, iki oyun arasında en az 30 dakika.
// Aynı kurallar nefes/index.html içinde de var; değişirse ikisini birlikte değiştir.
const NEFES_GUN = 20 * 60, NEFES_TUR = 5 * 60, NEFES_ARA = 30 * 60 * 1000;
function nefesState() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem('nefes.gun')) || {}; } catch { /* kayıt yoksa hak tam */ }
  const now = Date.now(), t = Number(v.t) || 0;
  const same = t <= now + 60000 && now - t < NEFES_ARA; // yarım saat geçmediyse aynı oyun sayılır
  const day = Math.max(0, NEFES_GUN - (v.d === trDay() ? Number(v.s) || 0 : 0));
  const left = Math.min(day, Math.max(0, NEFES_TUR - (same ? Number(v.o) || 0 : 0)));
  return { day, left, at: t + NEFES_ARA };
}
const nefesSaat = (ms) => new Date(ms).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' });
function nefesText() {
  const n = nefesState(), dk = (s) => Math.ceil(s / 60);
  if (n.day <= 0) return 'Bugünkü 20 dakikan doldu. Yarın yine bekleriz!';
  if (n.left <= 0) return `Sonraki oyun saat ${nefesSaat(n.at)} gibi açılır. Bugün ${dk(n.day)} dakikan daha var.`;
  return `Kısa bir mola ver: çizgi çek, kaçan cismi yakala. ${dk(n.left)} dakikalık oyunun hazır, bugün toplam ${dk(n.day)} dakikan var.`;
}
function nefesButton() {
  const desc = h('p');
  const draw = () => {
    desc.textContent = nefesText();
    btn.classList.toggle('locked', nefesState().left <= 0);
  };
  const btn = h('button', {
    class: 'game wide', id: 'nefes-al', type: 'button',
    style: 'display:flex;align-items:center;gap:14px;width:100%;margin:14px 0',
    onclick: () => {
      if (nefesState().left > 0) { location.href = 'nefes/'; return; }
      draw(); toast(nefesText(), 4500);
    },
  }, h('div', { class: 'ico', 'aria-hidden': 'true', style: 'flex:none;margin:0' }, '🍃'),
    h('div', {}, h('h3', {}, 'Nefes Al'), desc));
  btn.addEventListener('nefes', draw);
  draw();
  return btn;
}
// Geri tuşuyla dönülünce ve bekleme süresi dolunca yazı yenilensin
const nefesRefresh = () => document.getElementById('nefes-al')?.dispatchEvent(new Event('nefes'));
window.addEventListener('pageshow', nefesRefresh);
setInterval(nefesRefresh, 15000);

// Ödül molası: uygulamada geçen her 30 aktif dakikada bir 5 dakikalık oyun önerilir.
// Aktif süre: sayfa açık ve son 3 dakika içinde dokunma, tuş ya da kaydırma varsa sayılır.
const ODUL_S = 30 * 60, ODUL_KEY = 'mme.aktif';
const ODUL_EKRAN = ['menu', 'akis', 'ilerleme', 'puanlar', 'listelerim', 'plan', 'kelime-ara', 'nasil-oynanir'];
let lastTouch = Date.now(), lastTick = Date.now();
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'scroll']) {
  window.addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
}
function activeToday() {
  try {
    const v = JSON.parse(localStorage.getItem(ODUL_KEY));
    if (v?.d === trDay()) return { d: v.d, s: Number(v.s) || 0, n: Number(v.n) || 0 };
  } catch { /* kayıt yoksa sıfırdan başla */ }
  return { d: trDay(), s: 0, n: 0 };
}
const saveActive = (v) => { try { localStorage.setItem(ODUL_KEY, JSON.stringify(v)); } catch { /* kaydedilemezse geç */ } };
setInterval(() => {
  const now = Date.now(), dt = Math.min(20, (now - lastTick) / 1000);
  lastTick = now;
  if (document.visibilityState !== 'visible' || now - lastTouch > 180000) return;
  if (!PRIVATE[screenName()]) return; // giriş ve kayıt ekranları sayılmaz
  const v = activeToday();
  v.s += dt;
  saveActive(v);
  offerBreak();
}, 10000);
const screenName = () => (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'menu';
// Soru çözerken, odada ya da denemede araya girmez; oyuncu menüye dönünce gösterir
function offerBreak() {
  const v = activeToday(), step = Math.floor(v.s / ODUL_S);
  if (step <= v.n || !ODUL_EKRAN.includes(screenName())) return;
  if (nefesState().left < 60 || !document.querySelector('#app .topbar, #app button') || document.querySelector('.modal-bg')) return;
  v.n = step;
  saveActive(v);
  const close = () => bg.remove();
  const bg = h('div', { class: 'modal-bg', id: 'odul-molasi', onclick: (e) => e.target === bg && close() },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'odul-h' },
      h('h3', { id: 'odul-h' }, '🍃 Ödülünü hak ettin!'),
      h('p', {}, `Bugün ${step * 30} dakikadır çalışıyorsun. ${Math.ceil(nefesState().left / 60)} dakika oyun oynayıp nefes almaya ne dersin?`),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn secondary small', type: 'button', onclick: close }, 'Şimdi değil'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { close(); location.href = 'nefes/'; } }, 'Oyna'))));
  document.body.append(bg);
  bg.querySelector('.modal-actions .btn:last-child').focus();
}
window.addEventListener('hashchange', () => setTimeout(offerBreak, 900));

// ---------------------------------------------------------------- ana menü
async function menuScreen() {
  try { sessionStorage.removeItem('mme.review'); } catch {} // Günün Tekrarı modundan çık
  const me = await getProfile();
  if (!me) return go('giris');
  // Davet linkinden gelen üye giriş yaptıktan sonra odaya döner
  let after = null;
  try { after = sessionStorage.getItem('mme.after'); } catch {}
  if (after && !me.isGuest) {
    try { sessionStorage.removeItem('mme.after'); } catch {}
    location.hash = after;
    return;
  }

  if (!me.isGuest) startActivity();

  const badge = me.isGuest
    ? h('span', { class: 'badge guest' }, 'Misafir')
    : me.isAdmin ? h('span', { class: 'badge admin' }, 'Admin') : null;

  const logout = h('button', {
    class: 'btn ghost small', type: 'button',
    onclick: async () => { await sb.auth.signOut(); go('giris'); },
  }, me.isGuest ? 'Çık' : 'Çıkış');

  const games = GAMES.map((g) => {
    const locked = g.memberOnly && me.isGuest;
    return h('button', {
      class: 'game' + (g.wide ? ' wide' : '') + (locked ? ' locked' : ''), type: 'button',
      onclick: () => (locked ? toast(`${g.name} için üye olman gerekiyor.`)
        : g.ready ? go(g.id) : toast(`${g.name} çok yakında geliyor.`)),
    },
      !g.ready && h('span', { class: 'soon' }, locked ? 'Üyelere özel' : 'Yakında'),
      h('div', { class: 'ico', 'aria-hidden': 'true' }, g.ico),
      h('h3', {}, g.name),
      h('p', {}, g.desc));
  });

  // Tema düğmesi: Otomatik → Açık → Koyu
  const THEMES = { auto: ['🌓', 'Tema: cihaza göre'], light: ['☀️', 'Tema: açık'], dark: ['🌙', 'Tema: koyu'] };
  const themeBtn = h('button', { class: 'btn ghost small theme-btn', type: 'button' });
  const drawTheme = () => {
    const [ico, label] = THEMES[window.mmeTheme?.get() || 'auto'];
    themeBtn.textContent = ico; themeBtn.title = label; themeBtn.setAttribute('aria-label', label + ' (değiştirmek için dokun)');
  };
  themeBtn.addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(window.mmeTheme?.get() || 'auto') + 1) % 3];
    window.mmeTheme?.set(next); drawTheme(); toast(THEMES[next][1]);
  });
  drawTheme();

  // Yarım kalan oyunlar
  const savedBox = h('div');
  const icons = Object.fromEntries(GAMES.map((g) => [g.id, g.ico]));
  const drawSaved = async () => {
    const list = await listSaves(me);
    if (!list.length) return savedBox.replaceChildren();
    savedBox.replaceChildren(h('div', { class: 'card saved' },
      h('h3', {}, '⏸ Yarım kalanlar'),
      list.map((sv) => h('div', { class: 'saved-row' },
        h('span', { class: 'saved-ico', 'aria-hidden': 'true' }, icons[sv.route] || '🎮'),
        h('div', { class: 'grow' }, h('b', {}, sv.title),
          h('div', { class: 'muted small' }, [sv.summary, ago(sv.updated_at)].filter(Boolean).join(' · '))),
        h('button', { class: 'btn small', type: 'button', onclick: () => go(sv.route, { resume: true }) }, 'Devam et'),
        h('button', {
          class: 'btn ghost small', type: 'button', title: 'Sil', 'aria-label': `${sv.title} kaydını sil`,
          onclick: async () => {
            if (!(await confirmDelete(sv.title))) return;
            await deleteSave(me, sv.game);
            toast('Yarım kalan oyun silindi.');
            drawSaved();
          },
        }, '🗑')))));
  };
  drawSaved();

  // Öğrenilen kelime özeti: en az 3 kez sorulan kelimeler / tüm kelimeler
  const learnBox = h('div', { class: 'learn-mini' });
  if (!me.isGuest) (async () => {
    try {
      const [w, l] = await Promise.all([
        sb.from('words').select('id', { count: 'exact', head: true }),
        sb.from('user_word_stats').select('word_id', { count: 'exact', head: true }).gt('asked', 2),
      ]);
      const known = await loadLists(me).then((st) => neverSet(st)?.size || 0).catch(() => 0);
      if (w.error || l.error || !w.count) return;
      const v = (l.count / w.count) * 100;
      const pct = v > 0 && v < 10 ? v.toLocaleString('tr', { maximumFractionDigits: 1 }) : Math.round(v);
      learnBox.replaceChildren(
        h('button', { class: 'learn-mini-btn', type: 'button', onclick: () => go('ilerleme'), 'aria-label': 'İlerlemem sayfasını aç' },
          h('span', { class: 'learn-mini-ico', 'aria-hidden': 'true' }, '📚'),
          h('span', {}, h('b', {}, l.count), ' kelime öğrendin'),
          h('span', { class: 'learn-mini-pct' }, `tüm kelimelerin %${pct} kadarı` + (known ? ` · 🚫 ${known} kelimeyi zaten biliyorsun` : '')),
          h('span', { class: 'learn-mini-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.min(100, v)}%` }))));
    } catch { /* özet gösterilemezse menü yine açılır */ }
  })();

  // Veritabanında kaç kelime ve kaç cümle var: ana sayfada büyük punto
  const dbStat = (ico, label) => {
    const n = h('b', { class: 'db-num' }, '…');
    return [h('div', { class: 'db-stat' }, h('span', { class: 'db-ico', 'aria-hidden': 'true' }, ico), n, h('span', { class: 'db-label' }, label)), n];
  };
  const [wordStat, wordNum] = dbStat('📚', 'kelime');
  const [sentStat, sentNum] = dbStat('🧩', 'cümle');
  const dbBox = h('div', { class: 'db-stats', 'aria-label': 'Veritabanındaki kelime ve cümle sayısı' }, wordStat, sentStat);
  (async () => {
    try {
      const [w, c] = await Promise.all([
        sb.from('words').select('id', { count: 'exact', head: true }),
        sb.from('sentences').select('id', { count: 'exact', head: true }),
      ]);
      wordNum.textContent = w.error ? '–' : (w.count ?? 0).toLocaleString('tr');
      sentNum.textContent = c.error ? '–' : (c.count ?? 0).toLocaleString('tr');
    } catch { wordNum.textContent = sentNum.textContent = '–'; }
  })();

  // 📋 Benim için Planla: üyelerde bugünkü plan ya da plan kurma kartı (modül sonradan yüklenir)
  const planBox = h('div');
  if (!me.isGuest) import('./plan.js').then((m) => planBox.replaceChildren(m.planHomeCard(me))).catch(() => {});

  const name = me.nickname || (me.email ? me.email.split('@')[0] : '');
  mount(
    h('div', { class: 'topbar' }, brand(), h('div', { class: 'who' }, badge, themeBtn, logout)),
    h('h2', { class: 'hello' }, me.isGuest ? 'Hoş geldin!' : `Merhaba ${name}!`),
    h('div', { class: 'hello-row' },
      h('p', { class: 'muted' }, 'Bugün hangi oyunu oynamak istersin?'),
      h('div', { class: 'hello-btns' },
        h('button', { class: 'btn small secondary howto-btn', type: 'button', onclick: () => go('kelime-ara') }, '🔍 Kelime ara'),
        h('button', { class: 'btn small secondary howto-btn', type: 'button', onclick: () => go('nasil-oynanir') }, '❓ Nasıl oynanır?'))),
    nefesButton(),
    dbBox,
    planBox,
    // Geniş ekranda puan, öğrenilen kelime ve yarım kalanlar yan yana
    h('div', { class: 'home-dash' },
      homePointsBox(me, go),
      h('div', { class: 'home-side' }, learnBox, savedBox)),
    me.isGuest && h('div', { class: 'guest-banner' },
      h('span', {}, 'Misafir olarak oynuyorsun. Üye olursan ilerlemen kaydedilir.'),
      h('button', { class: 'btn small', type: 'button', onclick: () => go('kayit') }, 'Üye ol')),
    h('div', { class: 'games' }, games),
    h('div', { class: 'menu-actions' },
      !me.isGuest && h('button', { class: 'btn secondary', type: 'button', onclick: () => go('ilerleme') }, '📈 İlerlemem'),
      !me.isGuest && h('button', { class: 'btn secondary', type: 'button', onclick: () => go('listelerim') }, '🏷️ Listelerim'),
      !me.isGuest && h('button', { class: 'btn secondary', type: 'button', onclick: () => go('profil') }, '👤 Profilim'),
      me.isAdmin && h('button', { class: 'btn', type: 'button', onclick: () => go('admin') }, '🛠️ Admin paneli')),
    installButton({ compact: true }),
  );
  document.getElementById('app').classList.add('home');
}

function confirmDelete(title) {
  return new Promise((resolve) => {
    const close = (v) => { bg.remove(); resolve(v); };
    const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close(false) },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, `Yarım kalan "${title}" oyunu silinsin mi? Bu oyuna bir daha devam edemezsin.`),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn secondary small', type: 'button', onclick: () => close(false) }, 'Vazgeç'),
          h('button', { class: 'btn danger small', type: 'button', onclick: () => close(true) }, 'Sil'))));
    document.body.append(bg);
  });
}

// ---------------------------------------------------------------- başlatma
async function start() {
  // Mail linkinden hata ile dönüldüyse (ör. süresi dolmuş link) göster
  const hashParams = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
  const linkError = hashParams.get('error_description');

  await sb.auth.getSession(); // URL'deki oturum bilgisini işler
  if (linkError) {
    history.replaceState(null, '', location.pathname);
    return loginScreen({ type: 'error', text: 'Bu link geçersiz ya da süresi dolmuş. Yeniden deneyebilirsin.' });
  }
  if (!/^#\/[\w-]+/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/menu');
  render();
}

document.body.append(feedbackFab(), tagFab(), lookFab(), prevFab());
window.addEventListener('hashchange', render);
onAuth((event) => {
  if (event === 'PASSWORD_RECOVERY') newPasswordScreen();
  if (event === 'SIGNED_OUT' && !/#\/(giris|kayit|dogrula|sifremi-unuttum)/.test(location.hash)) go('giris');
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

start();
