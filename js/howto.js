// Nasıl oynanır? — tanıtım sayfası: önerilen çalışma sırası ve her oyunun kısa açıklaması
import { h, mount } from './ui.js';
import { go, GAMES } from './app.js';
import { gameTop } from './game.js';

// Oyunların sayfadaki açıklamaları (menüdeki kısa açıklamalardan biraz daha ayrıntılı)
const ABOUT = {
  'akis': 'Kelimeler kart kart, aşağı kaydırarak gelir: Türkçe anlamlar, açıklama, örnek cümleler ve eş anlamlılar. Arada mini testler çıkar. Bildiğin kelimeye 🚫 Bir daha sorma, zorlandığına 🔁 Daha sık sor etiketi koyabilirsin. İstatistiğe yazılmaz.',
  'kelime-testi': 'Önce kartlarla kelimelere bakarsın, sonra test başlar. Her kelime en az 3 kez sorulur; eşik seçersen o başarı oranına ulaşana kadar devam eder. Yeni bir grubu öğrenmenin ana oyunu.',
  'bil-bitir': 'Üstte bir kelime, altta kartlar var; doğru karşılığı bul. Bilince kart gider, yanlışta 2, ipucunda 3 kelime eklenir. Desteyi bitirmeye çalış.',
  'zamana-karsi': 'Seçtiğin süre bitmeden olabildiğince çok kelime bil. Yanlış cevap sana zaman kaybettirir.',
  'a-dan-z': 'A’dan Z’ye her harften bir kelime sorulur. Şıkların hepsi aynı harfle başlar, dikkatli oku.',
  'hizli-test': 'Her kelime bir kez sorulur, kart aşaması yok. Sonunda yanlış yaptığın kelimeleri tekrar çalışabilirsin.',
  'surpriz-test': 'Her soru başka yönden gelir: İngilizceden Türkçeye, Türkçeden İngilizceye, kelimeden açıklamaya ya da açıklamadan kelimeye.',
  'kayip-harfler': 'Baş ve son harfi verilen kelimeyi yazarsın. Sınırsız deneme hakkın var; ipucu bir harf açar, 3 pas hakkın var.',
  'cumle': 'Gerçek bir cümledeki boşluğa uyan kelimeyi, edatı ya da bağlacı seç. Kelimeyi bağlam içinde kullanmayı öğretir.',
  'dinle-yaz': 'Kelime sesli okunur, duyduğunu yazarsın. İstediğin kadar tekrar dinleyebilirsin.',
  'dogru-yanlis': 'Ekrandaki kelime ve anlam eşleşmesi doğru mu? Hızlıca ✓ ya da ✗ seç.',
  'bulmaca': 'Kesişen İngilizce kelimelerle çengel bulmacayı doldur. İpucu Türkçe anlamlar ya da İngilizce açıklamadır.',
  'karisik': 'Her soru rastgele başka bir oyundan gelir: test, cümle tamamlama ya da dinleme.',
  'denemeler': 'YDS, YÖKDİL ve kelime denemelerini PDF üzerinde çöz. Sonuçta bölüm bölüm başarını ve genel durum analizini görürsün.',
  'gunun-tekrari': 'Unutmak üzere olduğun, başarının düşük olduğu ya da uzun süredir sorulmayan kelimeler seçtiğin oyunla sorulur.',
  'oda': 'Bir oda kur ya da arkadaşının koduyla katıl; aynı sorulara aynı anda cevap verip yarışın.',
};

const STEPS = [
  { t: 'Yeni bir grupla Kelime Akışı başlat', go: 'akis',
    d: 'Akışın seçim ekranında 🆕 Yeni ve 📂 Kategori’den yeni bir grubu seç. Grubun bütün kelimelerine göz gezdir. Zaten bildiğin ve sorulmasını istemediğin kelimelere 🚫 Bir daha sorma, daha çok sorulmasını istediklerine 🔁 Daha sık sor etiketi koy.' },
  { t: 'Akış bitince Kelime Testi ile o grubu öğren', go: 'kelime-testi',
    d: 'Kelime Testi’nde aynı kategoriyi ve “Yeni kelimeler”i seç. Bu, grubun kelimelerini gerçekten öğrendiğin aşamadır.' },
  { t: 'Diğer oyunlarla pekiştir', go: null,
    d: 'Bil Bitir, Zamana Karşı, Hızlı Test, Sürpriz Test, Kayıp Harfler, Dinle ve Yaz gibi oyunları daha önce öğrendiğin kelimeleri pekiştirmek için kullan (“Eski kelimeler” seçeneği). Bir gruptaki bütün kelimelerle her oyunu en az bir kez oynamış ol.' },
  { t: 'Her gün en az bir Cümle Tamamlama yap', go: 'cumle',
    d: 'Kelimeleri cümle içinde görmek, anlamlarını ve kullanımlarını kalıcı hâle getirir.' },
  { t: 'Haftada bir deneme çöz', go: 'denemeler',
    d: 'Denemeler’den bir deneme çöz, sonra Deneme istatistiklerim sayfasındaki 🎯 Genel durumum analiziyle güçlü ve zayıf bölümlerini izle.' },
  { t: 'Arkadaşlarınla birlikte oyna', go: 'oda',
    d: 'Birlikte Oyna’da oda kur, kodu arkadaşlarına gönder ve aynı anda yarışın. Öğrenmenin keyfini kaçırma!' },
];

export function howtoScreen() {
  const games = GAMES.filter((g) => g.ready && ABOUT[g.id]);
  mount(
    gameTop('Nasıl oynanır?'),
    h('section', { class: 'howto' },
      h('div', { class: 'howto-intro card' },
        h('p', {}, 'Oyundaki kelimeler ', h('b', {}, '80’erli gruplar'), ' hâlinde düzenlenmiştir. Oyunlardaki ', h('b', {}, 'Kategori'),
          ' seçimi bu grupları (Group 1, Group 2 …) ifade eder. Her seferinde bir grup seçip aşağıdaki sırayla çalışmanı öneriyoruz.')),

      h('h3', { class: 'howto-h' }, '🧭 Önerilen çalışma sırası'),
      h('ol', { class: 'howto-steps' }, STEPS.map((s, i) => h('li', { class: 'howto-step card' },
        h('span', { class: 'howto-n', 'aria-hidden': 'true' }, String(i + 1)),
        h('div', { class: 'howto-body' },
          h('b', {}, s.t),
          h('p', {}, s.d),
          s.go && h('button', { class: 'btn small secondary', type: 'button', onclick: () => go(s.go) }, 'Aç →'))))),

      h('h3', { class: 'howto-h' }, '🎮 Oyunlar'),
      h('div', { class: 'howto-games' }, games.map((g) => h('button', { class: 'howto-game card', type: 'button', onclick: () => go(g.id) },
        h('span', { class: 'howto-ico', 'aria-hidden': 'true' }, g.ico),
        h('span', { class: 'howto-gtext' },
          h('b', {}, g.name, g.memberOnly ? h('span', { class: 'chip soft howto-member' }, 'üyeler') : null),
          h('span', {}, ABOUT[g.id]))))),

      h('h3', { class: 'howto-h' }, '🧰 Oyun içindeki düğmeler'),
      h('ul', { class: 'howto-tools card' },
        h('li', {}, h('b', {}, '🏷️ Listeler: '), 'O anki kelimeyi Favoriler, Daha sık sor, Bir daha sorma ya da kendi listelerine ekler (üyeler).'),
        h('li', {}, h('b', {}, '🔎 Webde bak: '), 'Kelimeyi ya da cümleyi Google Çeviri, Tureng, Cambridge gibi sitelerde açar.'),
        h('li', {}, h('b', {}, '◀ Önceki: '), 'Cevapladığın önceki soruları gösterir; cevabı değiştiremezsin ama inceleyebilirsin.'),
        h('li', {}, h('b', {}, '💬 Hata bildir: '), 'Yanlış bir çeviri ya da cümle görürsen bize yaz.')),

      h('div', { class: 'howto-end' }, h('button', { class: 'btn', type: 'button', onclick: () => go('menu') }, 'Oynamaya başla'))),
  );
}
