// Basit service worker: önce ağ, ağ yoksa önbellek.
// Böylece güncellemeler hemen gelir, internet kesilince son sürüm açılır.
const CACHE = 'mme-v54';
const SHELL = ['./', './index.html', './css/style.css', './js/app.js', './js/auth.js',
  './js/sb.js', './js/ui.js', './js/config.js', './js/admin.js', './js/game.js', './js/speech.js',
  './js/games/hizli-test.js', './js/games/kelime-testi.js', './js/games/bil-bitir.js',
  './js/games/zamana-karsi.js', './js/games/a-dan-z.js', './js/games/dogru-yanlis.js',
  './js/games/typing.js', './js/games/kayip-harfler.js', './js/games/dinle-yaz.js', './js/games/cumle.js', './js/games/gunun-tekrari.js', './js/progress.js', './manifest.webmanifest', './icons/icon.svg', './icons/logo.svg', './js/theme.js', './js/feedback.js', './js/room.js', './js/games/bulmaca.js', './js/saves.js', './js/games/karisik.js', './js/install.js', './js/profile.js', './js/points.js', './js/rewards.js', './js/games/surpriz-test.js', './js/exam.js', './js/lists.js', './js/feed.js', './js/lookup.js', './js/prevq.js', './js/howto.js', './js/wordsearch.js', './js/plan.js',
  './nefes/', './nefes/rubik.woff2', './nefes/rubik-ext.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Sadece kendi dosyalarımız ve kütüphane CDN'i; Supabase isteklerine dokunma
  const cacheable = req.method === 'GET' &&
    (url.origin === self.location.origin || url.hostname === 'cdn.jsdelivr.net');
  if (!cacheable) return;
  // Kendi dosyalarımızda tarayıcı önbelleğini atlayıp sunucuya sor: güncellemeler anında gelsin
  const fresh = url.origin === self.location.origin ? fetch(req, { cache: 'no-cache' }) : fetch(req);
  e.respondWith(
    fresh
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))),
  );
});
