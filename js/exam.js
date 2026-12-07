// Denemeler: liste, çözme ekranı (PDF + cevap kâğıdı), sonuç ve istatistikler
import { h, mount, message, toast, busy, planMark } from './ui.js';
import { go } from './app.js';
import { sb, getProfile, trError } from './sb.js';
import { gameTop, confirmQuit } from './game.js';
import { celebrate } from './points.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.esm.min.js';
let pdfjsLib = null;
const loadPdfjs = async () => {
  if (!pdfjsLib) {
    pdfjsLib = await import(PDFJS);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  }
  return pdfjsLib;
};

export const KINDS = { yds: 'YDS', yokdil: 'YÖKDİL', kelime: 'Kelime', ozel: 'Özel' };
const LETTERS = 'ABCDEF';
const fmtNum = (n) => Number(n || 0).toLocaleString('tr', { maximumFractionDigits: 2 });
const clock = (s) => {
  s = Math.max(0, Math.floor(s));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (hh ? hh + ':' + String(mm).padStart(2, '0') : String(mm)) + ':' + String(ss).padStart(2, '0');
};
const dur = (s) => { const m = Math.round((s || 0) / 60); return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`; };
const rpc = async (fn, args) => {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data;
};
const errText = (e) => {
  const m = e?.message || '';
  if (m.includes('EXAM_NOT_FOUND')) return 'Bu deneme artık yayında değil.';
  if (m.includes('ATTEMPT_DONE')) return 'Bu çözüm zaten bitmiş.';
  if (m.includes('ATTEMPT_NOT_FOUND')) return 'Bu çözüm bulunamadı; daha önce silinmiş olabilir.';
  if (m.includes('GUEST')) return 'Denemeler üyelere özel.';
  return trError(e);
};
const modal = (title, body, actions) => new Promise((resolve) => {
  const close = (v) => { bg.remove(); resolve(v); };
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close(null) },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', { style: 'margin:0 0 10px; font-size:20px' }, title), body,
      h('div', { class: 'modal-actions ex-modal-actions' }, actions.map(([label, val, cls]) =>
        h('button', { class: 'btn small ' + (cls || ''), type: 'button', onclick: () => close(val) }, label)))));
  document.body.append(bg);
});

// ================================================================ liste
export async function examsScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) { toast('Denemeler üyelere özel. Üye olursan çözebilirsin.'); return go('menu'); }
  mount(gameTop('Denemeler'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '📄')));
  let list;
  try { list = await rpc('exams_list'); } catch (e) { return mount(gameTop('Denemeler'), message('error', errText(e))); }
  mount(
    gameTop('Denemeler'),
    h('button', { class: 'btn secondary', type: 'button', onclick: () => go('deneme-istatistik') }, '📊 Deneme istatistiklerim'),
    list.length ? h('div', { class: 'ex-list' }, list.map((x) => h('div', { class: 'card ex-card' },
      h('div', { class: 'ex-head' }, h('span', { class: 'ex-kind k-' + x.kind }, KINDS[x.kind]), h('b', {}, x.title)),
      h('div', { class: 'muted small' },
        `${x.q_count} soru · ${x.n_opts} şık` + (x.duration_m ? ` · ${x.duration_m} dk` : '') + (x.scoring ? '' : ' · puansız'),
        x.done ? ` · ${x.done} kez çözdün` + (x.best != null ? `, en iyi ${fmtNum(x.best)}${x.scoring ? ' puan' : ' doğru'}` : '') : ''),
      x.open ? h('div', { class: 'ex-paused small' }, pausedText(x)) : null,
      h('div', { class: 'ex-actions' },
        x.open ? h('button', { class: 'btn small', type: 'button', onclick: () => go('deneme-coz', { exam: x.id, resume: true }) }, '▶ Devam et') : null,
        h('button', { class: 'btn small ' + (x.open ? 'secondary' : ''), type: 'button', onclick: () => startExam(x) }, x.open ? 'Baştan başla' : (x.done ? 'Tekrar çöz' : 'Başla'))))))
      : message('info', 'Şu an yayında deneme yok. Yakında eklenecek.'),
  );
}

// Yarım kalan çözümün özeti bu cihazda tutulur (cevaplar ve süre sunucuda kayıtlı)
const PKEY = (examId) => 'mme.exam.p.' + examId;
const readPaused = (examId) => { try { return JSON.parse(localStorage.getItem(PKEY(examId))); } catch { return null; } };
function pausedText(x) {
  const p = readPaused(x.id);
  if (!p || p.id !== x.open) return '⏸ Yarım kalan bir çözümün var; kaldığın yerden devam edebilirsin.';
  const when = new Date(p.at).toLocaleString('tr', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const time = p.t === 'down' ? (p.left > 0 ? ` · kalan süre ${clock(p.left)}` : ` · süre doldu (+${clock(p.over || 0)})`)
    : p.t === 'up' ? ` · geçen süre ${clock(p.el)}` : '';
  return `⏸ Yarım kaldı (${when}): ${p.k}/${p.n} soru işaretli${time}`;
}

async function startExam(x) {
  if (x.open && !(await confirmQuit('Yarım kalan çözümün silinip deneme baştan başlasın mı?', 'Baştan başla'))) return;
  const body = h('div', { class: 'ex-timer-pick' },
    h('p', { class: 'muted' }, 'Süreyi nasıl tutalım?'),
    x.duration_m ? h('div', { class: 'small' }, `⏳ Geri sayım: ${x.duration_m} dakika. Süre bitince uyarı verilir; istersen devam edebilirsin, aştığın süre ayrıca gösterilir.`) : null);
  const choice = await modal(x.title, body, [
    ...(x.duration_m ? [[`⏳ Geri sayım (${x.duration_m} dk)`, 'down']] : []),
    ['⏱ İleri sayım', 'up', 'secondary'],
    ['Süresiz', 'none', 'ghost'],
  ]);
  if (!choice) return;
  try { localStorage.removeItem(PKEY(x.id)); } catch {}
  go('deneme-coz', { exam: x.id, timer: choice, fresh: true });
}

// ================================================================ çözme ekranı
export async function examSolveScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (!p?.exam) return go('denemeler');
  mount(h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '📄'), h('p', { class: 'muted' }, 'Deneme hazırlanıyor…')));
  let st, bytes;
  try {
    st = await rpc('exam_start', { p_exam: p.exam, p_timer: p.timer || 'none', p_resume: !p.fresh });
    const { data: signed, error } = await sb.storage.from('exams').createSignedUrl(st.exam.pdf_path, 3600);
    if (error) throw error;
    const res = await fetch(signed.signedUrl);
    if (!res.ok) throw new Error('PDF indirilemedi (' + res.status + ')');
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) { return mount(gameTop('Deneme'), message('error', errText(e))); }
  runExam(me, st.exam, st.attempt, bytes);
}

function runExam(me, ex, at, bytes, opts = {}) {
  const n = ex.q_count;
  const review = opts.review || null; // bitmiş çözüm: PDF + cevap anahtarı, değişiklik yok
  const key = review ? (review.key || '').split('') : null;
  let answers = (at.answers || '').padEnd(n, '-').slice(0, n).split('');
  let elapsed = at.elapsed_s || 0, overtime = at.overtime_s || 0, warned = at.timer === 'down' && elapsed >= at.limit_s;
  let over = !!review, lastTick = Date.now();
  const strokes = opts.strokes || new Map(); // sayfa no -> [{tool, color, w, pts:[[x,y],...]}] (0..1 arası) — sadece bu oturumda

  // ---------------- üst çubuk
  const timerEl = h('span', { class: 'ex-timer' });
  const answeredEl = h('span', { class: 'ex-count' });
  const drawTimer = () => {
    if (at.timer === 'down') {
      const left = at.limit_s - elapsed;
      timerEl.className = 'ex-timer' + (left <= 0 ? ' over' : left < 300 ? ' urgent' : '');
      timerEl.textContent = left > 0 ? '⏳ ' + clock(left) : '⏰ +' + clock(overtime);
    } else if (at.timer === 'up') { timerEl.className = 'ex-timer'; timerEl.textContent = '⏱ ' + clock(elapsed); }
    else timerEl.textContent = '';
  };
  const drawCount = () => { const k = answers.filter((a) => a !== '-').length; answeredEl.textContent = `${k}/${n}`; };

  // Süre sadece ekran açıkken işler
  const tick = review ? null : setInterval(async () => {
    if (!root.isConnected) { clearInterval(tick); if (!over) { over = true; saveNow(); } return; }
    const now = Date.now(); const d = Math.min(5, (now - lastTick) / 1000); lastTick = now;
    if (document.visibilityState !== 'visible' || over) return;
    elapsed += d;
    if (at.timer === 'down' && elapsed > at.limit_s) overtime += d;
    drawTimer();
    if (at.timer === 'down' && !warned && elapsed >= at.limit_s) {
      warned = true;
      const v = await modal('⏰ Süre doldu', h('p', {}, `${ex.q_count} sorudan ${answers.filter((a) => a !== '-').length} tanesini işaretledin. Bitirebilir ya da devam edebilirsin; aştığın süre ayrıca gösterilir.`),
        [['Denemeyi bitir', 'finish'], ['Devam et', 'go', 'secondary']]);
      if (v === 'finish') finish(true);
    }
    if (elapsed - savedEl >= 15) save();
  }, 1000);

  let saveTimer = null, savedEl = elapsed;
  const saveNow = async () => {
    if (review) return;
    clearTimeout(saveTimer);
    const el = Math.round(elapsed), ov = Math.round(overtime);
    savedEl = elapsed;
    try {
      localStorage.setItem(PKEY(ex.id), JSON.stringify({ id: at.id, k: answers.filter((a) => a !== '-').length, n,
        t: at.timer, el, over: ov, left: at.timer === 'down' ? Math.max(0, Math.round(at.limit_s - elapsed)) : null, at: Date.now() }));
    } catch {}
    await rpc('exam_save', { p_attempt: at.id, p_answers: answers.join(''), p_elapsed: el, p_overtime: ov });
  };
  const save = (soon) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (!over) saveNow().catch((e) => console.warn('Kaydedilemedi', e.message)); }, soon ? 600 : 0);
  };
  const onHide = () => { if (document.visibilityState === 'hidden' && !over) saveNow().catch(() => {}); };
  if (!review) document.addEventListener('visibilitychange', onHide);

  // ---------------- cevap kâğıdı
  const sheet = h('div', { class: 'ex-sheet', role: 'group', 'aria-label': 'Cevap kâğıdı' });
  const rows = [];
  const secAt = new Map((ex.sections || []).map((s) => [Number(s.from), s.name]));
  for (let i = 0; i < n; i++) {
    if (secAt.has(i + 1)) sheet.append(h('div', { class: 'ex-sec' }, secAt.get(i + 1)));
    const btns = [...LETTERS.slice(0, ex.n_opts)].map((L) => {
      const b = h('button', { type: 'button', class: 'ex-bub', 'aria-label': `${i + 1}. soru ${L}`, 'aria-pressed': 'false' }, L);
      b.addEventListener('click', () => {
        if (over) return;
        answers[i] = answers[i] === L ? '-' : L; // tekrar dokununca boşalır
        drawRow(i); drawCount(); save(true);
      });
      return b;
    });
    let mark = null;
    if (review) {
      const res = answers[i] === '-' ? 'blank' : answers[i] === key[i] ? 'ok' : 'bad';
      mark = h('span', { class: 'ex-mark ' + res, title: res === 'ok' ? 'Doğru' : res === 'bad' ? 'Yanlış' : 'Boş' }, res === 'ok' ? '✓' : '✗');
    }
    const row = h('div', { class: 'ex-row' + (review ? ' rv' : '') }, h('span', { class: 'ex-no' }, i + 1), h('span', { class: 'ex-bubs' }, btns), mark);
    rows.push({ row, btns });
    sheet.append(row);
  }
  const drawRow = (i) => rows[i].btns.forEach((b) => {
    const L = b.textContent;
    if (review) {
      const isKey = L === key[i], mine = L === answers[i];
      b.classList.toggle('key', isKey); b.classList.toggle('wrong', mine && !isKey);
      b.disabled = true;
      b.setAttribute('aria-label', `${i + 1}. soru ${L}` + (isKey ? ', doğru cevap' : '') + (mine ? ', senin cevabın' : ''));
      return;
    }
    const on = L === answers[i];
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  });
  for (let i = 0; i < n; i++) drawRow(i);

  // ---------------- PDF görüntüleyici
  const pagesEl = h('div', { class: 'ex-pages' });
  const viewer = h('div', { class: 'ex-viewer' }, pagesEl);
  let doc = null, zoom = 1, tool = 'hand', color = '#e0242f';
  const pages = []; // {num, wrap, canvas, ink, vp1, rendered}
  const baseWidth = () => Math.max(280, viewer.clientWidth - 24);

  const layout = () => {
    for (const pg of pages) {
      const w = baseWidth() * zoom, hgt = w * (pg.vp1.height / pg.vp1.width);
      pg.wrap.style.width = w + 'px'; pg.wrap.style.height = hgt + 'px';
      pg.rendered = 0; // yeniden çizilsin
      drawInk(pg);
    }
    renderVisible();
  };
  const renderPage = async (pg) => {
    const w = baseWidth() * zoom;
    const scale = (w / pg.vp1.width) * Math.min(2, window.devicePixelRatio || 1);
    if (pg.rendered === scale || pg.busy) return;
    pg.busy = true;
    try {
      const page = await doc.getPage(pg.num);
      const vp = page.getViewport({ scale });
      const c = pg.canvas;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      pg.rendered = scale;
    } catch (e) { console.warn(e); }
    pg.busy = false;
    if (pg.rendered !== (baseWidth() * zoom / pg.vp1.width) * Math.min(2, window.devicePixelRatio || 1)) renderPage(pg);
  };
  const renderVisible = () => {
    const r = viewer.getBoundingClientRect();
    for (const pg of pages) {
      const b = pg.wrap.getBoundingClientRect();
      if (b.bottom > r.top - r.height && b.top < r.bottom + r.height) renderPage(pg);
    }
  };
  viewer.addEventListener('scroll', () => requestAnimationFrame(renderVisible), { passive: true });

  // Kalem çizimleri
  const drawInk = (pg) => {
    const c = pg.ink, w = pg.wrap.clientWidth || parseFloat(pg.wrap.style.width), hgt = parseFloat(pg.wrap.style.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.floor(w * dpr); c.height = Math.floor(hgt * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const s of strokes.get(pg.num) || []) {
      g.globalAlpha = s.tool === 'mark' ? 0.35 : 1;
      g.strokeStyle = s.color; g.lineWidth = s.w * w;
      g.beginPath();
      s.pts.forEach(([x, y], k) => (k ? g.lineTo(x * w, y * hgt) : g.moveTo(x * w, y * hgt)));
      if (s.pts.length === 1) g.lineTo(s.pts[0][0] * w + 0.1, s.pts[0][1] * hgt);
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const attachInk = (pg) => {
    let cur = null;
    const pos = (e) => { const b = pg.wrap.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
    const drawing = (e) => tool !== 'hand' || e.pointerType === 'pen';
    pg.ink.addEventListener('pointerdown', (e) => {
      if (!drawing(e) || e.button > 0 || pinching) return;
      e.preventDefault();
      pg.ink.setPointerCapture(e.pointerId);
      const t = tool === 'hand' ? 'pen' : tool;
      if (t === 'erase') { cur = { erase: true }; eraseAt(pg, pos(e)); return; }
      cur = { tool: t, color: t === 'mark' ? '#ffd60a' : color, w: t === 'mark' ? 0.022 : 0.0035, pts: [pos(e)] };
      if (!strokes.has(pg.num)) strokes.set(pg.num, []);
      strokes.get(pg.num).push(cur);
      drawInk(pg);
    });
    pg.ink.addEventListener('pointermove', (e) => {
      if (!cur) return;
      e.preventDefault();
      if (cur.erase) return eraseAt(pg, pos(e));
      cur.pts.push(pos(e)); drawInk(pg);
    });
    const end = () => { cur = null; };
    pg.ink.addEventListener('pointerup', end); pg.ink.addEventListener('pointercancel', end);
  };
  const eraseAt = (pg, [x, y]) => {
    const list = strokes.get(pg.num) || [];
    const r = 0.02;
    const keep = list.filter((s) => !s.pts.some(([a, b]) => Math.abs(a - x) < r && Math.abs(b - y) < r * (pg.vp1.width / pg.vp1.height)));
    if (keep.length !== list.length) { strokes.set(pg.num, keep); drawInk(pg); }
  };

  // Yakınlaştırma: düğme, Ctrl+tekerlek, iki parmak
  const zoomLabel = h('span', { class: 'ex-zoom-val' }, '100%');
  const setZoom = (z, cx, cy) => {
    const old = zoom;
    zoom = Math.round(Math.min(4, Math.max(0.5, z)) * 100) / 100;
    if (zoom === old) return;
    const r = viewer.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
    const ox = viewer.scrollLeft + px, oy = viewer.scrollTop + py;
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
    for (const pg of pages) {
      const w = baseWidth() * zoom;
      pg.wrap.style.width = w + 'px'; pg.wrap.style.height = w * (pg.vp1.height / pg.vp1.width) + 'px';
    }
    viewer.scrollLeft = ox * (zoom / old) - px; viewer.scrollTop = oy * (zoom / old) - py;
    clearTimeout(setZoom.t);
    setZoom.t = setTimeout(() => { pages.forEach(drawInk); renderVisible(); }, 120);
    pages.forEach((pg) => { pg.canvas.style.width = '100%'; pg.canvas.style.height = '100%'; });
  };
  viewer.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX, e.clientY); } }, { passive: false });
  const touches = new Map(); let pinch = null, pinching = false;
  viewer.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; pinching = true; }
  }, true);
  viewer.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      setZoom(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
  }, true);
  const tEnd = (e) => { touches.delete(e.pointerId); if (touches.size < 2) { pinch = null; setTimeout(() => (pinching = touches.size > 1), 50); } };
  ['pointerup', 'pointercancel'].forEach((t) => viewer.addEventListener(t, tEnd, true));

  // Araç çubuğu
  const toolBtns = {};
  const setTool = (t) => {
    tool = t;
    Object.entries(toolBtns).forEach(([k, b]) => b.classList.toggle('on', k === t));
    root.classList.toggle('drawing', t !== 'hand');
  };
  const tb = (t, label, title) => (toolBtns[t] = h('button', { type: 'button', class: 'ex-tool', title, 'aria-label': title, onclick: () => setTool(t) }, label));
  const colors = ['#e0242f', '#1f6feb', '#1f9d68', '#111111'].map((c) => h('button', {
    type: 'button', class: 'ex-color' + (c === color ? ' on' : ''), style: `background:${c}`, 'aria-label': 'Kalem rengi',
    onclick: (e) => { color = c; document.querySelectorAll('.ex-color').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); if (tool === 'hand' || tool === 'erase') setTool('pen'); },
  }));
  const toolbar = h('div', { class: 'ex-tools' },
    tb('hand', '✋', 'Kaydır'), tb('pen', '✏️', 'Kalem'), tb('mark', '🖍️', 'Fosforlu kalem'), tb('erase', '🧽', 'Silgi'),
    h('span', { class: 'ex-colors' }, colors),
    h('button', { type: 'button', class: 'ex-tool', title: 'Tüm çizimleri sil', 'aria-label': 'Tüm çizimleri sil', onclick: async () => {
      if (!strokes.size) return;
      if (await confirmQuit('Bu denemedeki tüm kalem çizimleri silinsin mi?', 'Sil')) { strokes.clear(); pages.forEach(drawInk); }
    } }, '🗑'),
    h('span', { class: 'ex-sep' }),
    h('button', { type: 'button', class: 'ex-tool', 'aria-label': 'Uzaklaştır', onclick: () => setZoom(zoom - 0.25) }, '−'),
    zoomLabel,
    h('button', { type: 'button', class: 'ex-tool', 'aria-label': 'Yakınlaştır', onclick: () => setZoom(zoom + 0.25) }, '+'));

  // ---------------- bitir
  const finish = async (fromTimer) => {
    if (over) return;
    const blank = answers.filter((a) => a === '-').length;
    if (!fromTimer && !(await confirmQuit(blank ? `${blank} soru boş. Denemeyi bitirmek istiyor musun?` : 'Denemeyi bitirmek istiyor musun?', 'Bitir'))) return;
    over = true;
    clearInterval(tick); clearTimeout(saveTimer);
    document.removeEventListener('visibilitychange', onHide);
    try {
      const r = await rpc('exam_finish', { p_attempt: at.id, p_answers: answers.join(''), p_elapsed: Math.round(elapsed), p_overtime: Math.round(overtime) });
      document.body.classList.remove('ex-on');
      try { localStorage.removeItem(PKEY(ex.id)); } catch {}
      planMark('deneme');
      resultView(r, { bytes, strokes, fresh: true });
    } catch (e) { over = false; toast(errText(e), 5000); }
  };
  const finishBtn = h('button', { class: 'btn small', type: 'button', onclick: () => finish(false) },
    h('span', { class: 'ex-long' }, 'Denemeyi bitir'), h('span', { class: 'ex-short' }, 'Bitir'));
  const quitBtn = h('button', { class: 'btn ghost small ex-quit', type: 'button', title: 'Kaydet ve çık', onclick: async (e) => {
    const btn = e.currentTarget;
    const left = at.timer === 'down' && at.limit_s > elapsed ? ` Kalan süren (${clock(at.limit_s - elapsed)}) da saklanır.` : '';
    if (!(await confirmQuit(`Deneme kaydedilip kapansın mı? İşaretlediğin cevaplar ve süren kaydedilir.${left} Denemeler sayfasından \"▶ Devam et\" ile kaldığın yerden sürdürebilirsin. Kalem çizimleri kaydedilmez.`, 'Kaydet ve çık'))) return;
    over = true; btn.disabled = true;
    try { await saveNow(); }
    catch (err) { over = false; btn.disabled = false; lastTick = Date.now(); return toast('Kaydedilemedi: ' + errText(err) + ' İnternet bağlantını kontrol edip tekrar dene.', 6000); }
    clearInterval(tick); document.removeEventListener('visibilitychange', onHide);
    document.body.classList.remove('ex-on');
    toast('💾 Deneme kaydedildi. Kaldığın yerden devam edebilirsin.', 4000);
    go('denemeler');
  } }, h('span', { class: 'ex-long' }, '💾 Kaydet ve çık'), h('span', { class: 'ex-short' }, '💾'));

  // Telefonda cevap kâğıdı alttan açılır
  const sheetToggle = h('button', { class: 'btn small ex-sheet-btn', type: 'button', onclick: () => root.classList.toggle('sheet-open') }, '📝 ', h('span', { class: 'ex-long' }, 'Cevaplar '), answeredEl);
  const sheetWrap = h('aside', { class: 'ex-side' },
    h('div', { class: 'ex-side-head' }, h('b', {}, 'Cevaplar'), h('button', { class: 'btn ghost small ex-sheet-close', type: 'button', onclick: () => root.classList.remove('sheet-open') }, 'Kapat')),
    sheet);

  const backBtn = review ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => {
    document.body.classList.remove('ex-on'); opts.onBack?.();
  } }, h('span', { class: 'ex-long' }, '← Sonuca dön'), h('span', { class: 'ex-short' }, '←')) : null;
  const summary = review ? h('span', { class: 'ex-rv-sum small' },
    h('span', { class: 'ok-text' }, `✓ ${review.correct}`), ' ', h('span', { class: 'bad-text' }, `✗ ${review.wrong}`), ' ', h('span', { class: 'muted' }, `– ${review.blank}`)) : null;
  if (review) {
    answeredEl.textContent = '';
    sheetWrap.querySelector('.ex-side-head b').textContent = 'Cevap anahtarı';
    sheet.prepend(h('div', { class: 'ex-legend small' },
      h('span', {}, h('i', { class: 'ex-bub key' }, 'A'), ' doğru cevap'), h('span', {}, h('i', { class: 'ex-bub wrong' }, 'B'), ' senin yanlışın'),
      h('span', {}, h('b', { class: 'ex-mark ok' }, '✓'), ' doğru'), h('span', {}, h('b', { class: 'ex-mark bad' }, '✗'), ' yanlış / boş')));
  }
  const root = h('div', { class: 'ex-root' + (review ? ' review' : '') },
    h('header', { class: 'ex-top' },
      review ? backBtn : quitBtn, h('div', { class: 'ex-title' }, ex.title), review ? summary : timerEl, sheetToggle, review ? null : finishBtn),
    toolbar,
    h('div', { class: 'ex-body' }, viewer, sheetWrap));
  mount(root);
  document.getElementById('app').classList.add('wide', 'ex-app');
  document.body.classList.add('ex-on');
  const cleanup = setInterval(() => { if (!root.isConnected) { document.body.classList.remove('ex-on'); clearInterval(cleanup); } }, 500);
  setTool('hand'); drawTimer(); drawCount();
  window.addEventListener('resize', () => { if (root.isConnected) layout(); });

  // PDF'i yükle
  (async () => {
    try {
      const lib = await loadPdfjs();
      doc = await lib.getDocument({ data: bytes.slice() }).promise;
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const canvas = h('canvas', { class: 'ex-canvas' });
        const ink = h('canvas', { class: 'ex-ink' });
        const wrap = h('div', { class: 'ex-page', 'data-page': i }, canvas, ink);
        const pg = { num: i, wrap, canvas, ink, vp1, rendered: 0 };
        pages.push(pg); pagesEl.append(wrap); attachInk(pg);
      }
      layout();
    } catch (e) {
      console.warn(e);
      pagesEl.replaceChildren(message('error', 'PDF açılamadı. Sayfayı yenileyip tekrar dene.'));
    }
  })();
}

// ================================================================ sonuç
async function resultView(r, extra = {}) {
  const ex = r.exam;
  const n = ex.q_count;
  const scored = r.score != null;
  if (extra.fresh && r.stars) celebrate(`📄 Deneme puanı +${r.stars} ⭐`, 4000);
  const pct = n ? Math.round((r.correct / n) * 100) : 0;
  const pdfBtn = ex.pdf_path || extra.bytes ? h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, () => openReview(r, extra)) }, '📄 Cevaplarımı PDF üzerinde gör') : null;
  const dl = extra.bytes ? h('button', { class: 'btn secondary', type: 'button', onclick: (e) => busy(e.currentTarget, () => downloadAnnotated(ex, extra.bytes, extra.strokes)) },
    extra.strokes?.size ? '⬇️ Çözümlü PDF\'i indir' : '⬇️ Deneme PDF\'ini indir') : null;
  mount(
    gameTop('Deneme sonucu'),
    h('div', { class: 'card result ex-result' },
      h('div', { class: 'muted small' }, `${KINDS[ex.kind]} · ${ex.title}`),
      scored ? h('div', { class: 'ex-score' }, fmtNum(r.score), h('span', {}, ' puan')) : h('div', { class: 'ex-score' }, `%${pct}`, h('span', {}, ' doğru')),
      h('div', { class: 'stat-grid' },
        h('div', { class: 'stat ok' }, h('div', { class: 'stat-val' }, r.correct), h('div', { class: 'stat-label' }, 'Doğru')),
        h('div', { class: 'stat bad' }, h('div', { class: 'stat-val' }, r.wrong), h('div', { class: 'stat-label' }, 'Yanlış')),
        h('div', { class: 'stat' }, h('div', { class: 'stat-val' }, r.blank), h('div', { class: 'stat-label' }, 'Boş')),
        h('div', { class: 'stat info' }, h('div', { class: 'stat-val' }, dur(r.elapsed_s)), h('div', { class: 'stat-label' },
          r.overtime_s > 30 ? `Süre (+${dur(r.overtime_s)} ek)` : 'Süre'))),
      (extra.fresh || extra.shownStars) && r.stars ? h('div', { class: 'pts-earned' }, h('span', { class: 'pts-chip' }, `+${r.stars} ⭐`), h('span', { class: 'muted small' }, ' puan kazandın')) : null,
      extra.fresh && !r.stars ? h('p', { class: 'muted small' }, '⭐ Deneme puanı her denemenin ilk çözümünde verilir.') : null),
    (r.sections || []).length ? h('div', { class: 'card ex-secs' },
      h('h3', {}, 'Bölüm bölüm'),
      h('div', { class: 'ex-sec-table', role: 'table' },
        h('div', { class: 'ex-sec-row head', role: 'row' }, ['Bölüm', 'Doğru', 'Yanlış', 'Boş'].map((x) => h('span', { role: 'columnheader' }, x))),
        r.sections.map((s) => {
          const tot = s.correct + s.wrong + s.blank;
          return h('div', { class: 'ex-sec-row', role: 'row' },
            h('span', { role: 'cell' }, h('b', {}, s.name), h('span', { class: 'muted small' }, ` (${s.from}–${s.to})`),
              h('div', { class: 'ex-bar' }, h('i', { class: 'ok', style: `width:${(s.correct / tot) * 100}%` }), h('i', { class: 'bad', style: `width:${(s.wrong / tot) * 100}%` }))),
            h('span', { role: 'cell', class: 'ok-text' }, s.correct), h('span', { role: 'cell', class: 'bad-text' }, s.wrong), h('span', { role: 'cell' }, s.blank));
        }))) : null,
    h('details', { class: 'card ex-review' },
      h('summary', {}, 'Soru soru cevapların'),
      h('div', { class: 'ex-rev-grid' }, [...Array(n)].map((_, i) => {
        const a = r.answers[i], k = r.key[i];
        const cls = a === '-' ? 'blank' : a === k ? 'ok' : 'bad';
        return h('div', { class: 'ex-rev ' + cls, title: `${i + 1}. soru` },
          h('span', { class: 'ex-no' }, i + 1), h('b', {}, a === '-' ? '–' : a), cls === 'ok' ? null : h('span', { class: 'ex-key' }, k));
      })),
      h('p', { class: 'muted small' }, 'Yeşil: doğru · Kırmızı: yanlış (yanında doğru şık) · Gri: boş')),
    h('div', { class: 'menu-actions' },
      pdfBtn,
      dl,
      h('button', { class: 'btn', type: 'button', onclick: () => go('denemeler') }, 'Denemelere dön'),
      h('button', { class: 'btn secondary', type: 'button', onclick: () => go('deneme-istatistik') }, '🎯 Genel durumum ve istatistikler')),
    extra.fresh && extra.strokes?.size ? h('p', { class: 'muted small center' }, 'Kalem çizimlerin sadece bu ekranda duruyor; saklamak istersen şimdi indir.') : null,
  );
}

// Bitmiş çözümü PDF'in yanında cevap anahtarıyla göster
async function openReview(r, extra) {
  let bytes = extra.bytes;
  try {
    if (!bytes) {
      const { data: signed, error } = await sb.storage.from('exams').createSignedUrl(r.exam.pdf_path, 3600);
      if (error) throw error;
      const res = await fetch(signed.signedUrl);
      if (!res.ok) throw new Error('PDF indirilemedi (' + res.status + ')');
      bytes = new Uint8Array(await res.arrayBuffer());
    }
  } catch (e) { return toast(errText(e), 5000); }
  const strokes = extra.strokes || new Map();
  const back = { ...extra, bytes, strokes, fresh: false, shownStars: extra.fresh ? r.stars : extra.shownStars };
  runExam(null, r.exam, { id: r.id, answers: r.answers, timer: 'none' }, bytes, { review: r, strokes, onBack: () => resultView(r, back) });
}

// Orijinal PDF + kalem çizimleri
async function downloadAnnotated(ex, bytes, strokes) {
  let out = bytes;
  if (strokes?.size) {
    const { PDFDocument, rgb } = await import(PDFLIB);
    const pdf = await PDFDocument.load(bytes);
    const hex = (c) => rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
    pdf.getPages().forEach((page, idx) => {
      const list = strokes.get(idx + 1);
      if (!list?.length) return;
      const { width, height } = page.getSize();
      for (const s of list) {
        const pts = s.pts.length === 1 ? [s.pts[0], [s.pts[0][0] + 0.001, s.pts[0][1]]] : s.pts;
        for (let k = 1; k < pts.length; k++) {
          page.drawLine({
            start: { x: pts[k - 1][0] * width, y: height - pts[k - 1][1] * height },
            end: { x: pts[k][0] * width, y: height - pts[k][1] * height },
            thickness: s.w * width, color: hex(s.color), opacity: s.tool === 'mark' ? 0.35 : 1, lineCap: 1,
          });
        }
      }
    });
    out = await pdf.save();
  }
  const url = URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
  const a = h('a', { href: url, download: `${ex.title}${strokes?.size ? ' - çözümüm' : ''}.pdf` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function examResultScreen(p) {
  const me = await getProfile();
  if (!me) return go('giris');
  if (!p?.id) return go('deneme-istatistik');
  try { resultView(await rpc('exam_result', { p_attempt: p.id })); }
  catch (e) { mount(gameTop('Deneme sonucu'), message('error', errText(e))); }
}

// ================================================================ genel durum analizi
// Bölüm adından türünü tanı (sıra önemli: özelden genele)
const SKILLS = [
  [/paragraf tamamlama/, 'Paragraf tamamlama', 'Boşluktan önceki ve sonraki cümleye bak; zamirler (this, they, such) ve bağlaçlar (however, therefore) hangi cümlenin geleceğini ele verir.', []],
  [/anlam[ıi] bozan|ak[ıi][şs][ıi] bozan|ilgisiz/, 'Anlamı bozan cümle', 'Paragrafın ana fikrini tek cümleyle özetle; konudan sapan, başka bir kişi, zaman ya da fikre geçen cümleyi ara.', []],
  [/yak[ıi]n anlam/, 'Yakın anlamlı cümle', 'Önce zamanı, olumlu/olumsuz yapıyı ve kesinlik derecesini (may, must, only, hardly) kontrol et; bunlara uymayan şıkları ele.', []],
  [/diyalog/, 'Diyalog tamamlama', 'Boşluktan sonra gelen konuşmaya bak: karşı taraf soru mu soruyor, itiraz mı ediyor, onaylıyor mu? Ona uyan tepkiyi seç.', []],
  [/[çc]eviri|translation/, 'Çeviri', 'Önce ana yüklemi ve zamanı bul, sonra yan cümleleri eşleştir. Fazladan bilgi ekleyen ya da bir parçayı atlayan şıkları ele.', []],
  [/c[üu]mle tamamlama/, 'Cümle tamamlama', 'Bağlaçlara (although, unless, so that) ve iki yarının zaman uyumuna odaklan; aradaki anlam ilişkisini (zıtlık, sebep, amaç) kur.', [['cumle', '✍️ Cümle Tamamlama']]],
  [/cloze/, 'Cloze test', 'Boşluğa gelen kelimenin hem cümlenin dilbilgisine hem paragrafın akışına uyduğunu kontrol et; edat ve bağlaç sorularına ağırlık ver.', [['cumle', '✍️ Cümle Tamamlama']]],
  [/bo[şs]luk doldurma/, 'Kelime ve dilbilgisi', 'Bu bölüm kelime ve dilbilgisi karışık. Eksik kelimeleri her gün tekrar et; zamanlar, edatlar ve bağlaçlarda kural tablosu çıkar.', [['gunun-tekrari', '📅 Günün Tekrarı'], ['cumle', '✍️ Cümle Tamamlama']]],
  [/dilbilgisi|gramer|grammar|tense|edat|ba[ğg]la[çc]/, 'Dilbilgisi', 'Zamanlar, edatlar, bağlaçlar ve sıfat/zarf cümleciklerinden hangisinde yanıldığına bak; o konunun kurallarını örnek cümlelerle tekrar et.', [['cumle', '✍️ Cümle Tamamlama']]],
  [/kelime|vocab|phrasal/, 'Kelime', 'Kelime bilgisi bütün bölümleri etkiler. Her gün tekrar yap; yanlış yaptığın kelimeleri kartlarla çalış.', [['gunun-tekrari', '📅 Günün Tekrarı'], ['kelime-testi', '📝 Kelime Testi'], ['surpriz-test', '🔀 Sürpriz Test']]],
  [/paragraf|okuma|reading/, 'Paragraf', 'Önce soruyu oku, sonra metinde ilgili yeri tara. Her gün kısa bir İngilizce metin okumak hız ve anlama kazandırır.', []],
];
const skillOf = (name) => {
  const n = (name || '').toLocaleLowerCase('tr');
  const m = SKILLS.find(([re]) => re.test(n));
  return m ? { tip: m[2], games: m[3] } : { tip: 'Bu bölümdeki yanlışlarını "Soru soru gör" ile tek tek incele; hangi soru tipinde yanıldığını not et.', games: [] };
};
const LEVELS = [[75, 'Güçlü', 'lv-good'], [55, 'İyi', 'lv-ok'], [35, 'Geliştirilmeli', 'lv-mid'], [0, 'Zayıf', 'lv-low']];
const levelOf = (p) => LEVELS.find(([min]) => p >= min);

function examInsights(list) {
  // list: en yeni en başta
  const secs = new Map();
  let blank = 0, total = 0, overRuns = 0, downRuns = 0;
  list.forEach((x, idx) => {
    total += x.correct + x.wrong + x.blank; blank += x.blank;
    if (x.timer === 'down') { downRuns++; if (x.overtime_s > 60) overRuns++; }
    for (const s of x.sections || []) {
      const key = (s.name || '').trim().toLocaleLowerCase('tr');
      if (!key) continue;
      const q = s.correct + s.wrong + s.blank;
      if (!q) continue;
      const g = secs.get(key) || { name: s.name.trim(), c: 0, w: 0, b: 0, runs: [] };
      g.c += s.correct; g.w += s.wrong; g.b += s.blank;
      g.runs.push({ idx, p: (s.correct / q) * 100 });
      secs.set(key, g);
    }
  });
  const rows = [...secs.values()].map((g) => {
    const q = g.c + g.w + g.b, p = (g.c / q) * 100;
    let trend = 0;
    if (g.runs.length >= 2) {
      const last = g.runs[0].p, prev = g.runs.slice(1).reduce((a, r) => a + r.p, 0) / (g.runs.length - 1);
      trend = last - prev >= 10 ? 1 : prev - last >= 10 ? -1 : 0;
    }
    return { ...g, q, p, trend, lv: levelOf(p), few: q < 5 };
  }).sort((a, b) => a.p - b.p);
  if (!rows.length) return null;

  const weak = rows.filter((r) => !r.few && r.p < 55).slice(0, 3);
  const focus = weak.length ? weak : rows.filter((r) => !r.few && r.p < 75).slice(0, 1);
  const general = [];
  if (total && blank / total > 0.2) general.push('Soruların %' + Math.round((blank / total) * 100) + '\'ini boş bırakıyorsun. Yanlışlar doğruyu götürmüyorsa (YDS ve YÖKDİL\'de götürmüyor) en mantıklı şıkkı işaretlemek puanını artırır.');
  if (downRuns && overRuns / downRuns >= 0.5) general.push('Geri sayımlı denemelerin çoğunda süreyi aştın. Paragraf sorularını sona bırakmayı, takıldığın soruyu işaretleyip geçmeyi dene.');
  const wrongHeavy = rows.filter((r) => !r.few && r.w > r.c);
  if (wrongHeavy.length) general.push(wrongHeavy.map((r) => r.name).join(', ') + ' bölümünde yanlışların doğrularından fazla; bu sorularda acele ediyor ya da bir kuralı yanlış biliyor olabilirsin.');
  const up = rows.filter((r) => r.trend > 0).map((r) => r.name);
  if (up.length) general.push('👏 Son denemende ' + up.join(', ') + ' bölümünde öncekilere göre ilerleme var.');
  if (list.length < 3) general.push('Analiz ' + list.length + ' denemeye dayanıyor; daha çok deneme çözdükçe sonuçlar netleşir.');

  return h('div', { class: 'card ex-ins' },
    h('h3', {}, '🎯 Genel durumum'),
    h('p', { class: 'muted small' }, `${list.length} denemedeki bütün bölümler birleştirildi. Başarı = doğru / soru sayısı.`),
    h('div', { class: 'ex-ins-table' }, rows.map((r) => h('div', { class: 'ex-ins-row' },
      h('div', { class: 'ex-ins-name' }, h('b', {}, r.name),
        h('span', { class: 'muted small' }, ` · ${r.q} soru · ${r.c}D ${r.w}Y ${r.b}B`)),
      h('div', { class: 'ex-ins-bar' }, h('i', { class: r.lv[2], style: `width:${Math.max(2, r.p)}%` })),
      h('div', { class: 'ex-ins-val' }, h('b', {}, '%' + Math.round(r.p)),
        r.trend ? h('span', { class: r.trend > 0 ? 'ok-text' : 'bad-text', title: r.trend > 0 ? 'Son denemende yükseldi' : 'Son denemende düştü' }, r.trend > 0 ? ' ↑' : ' ↓') : null),
      h('span', { class: 'ex-lv ' + (r.few ? 'lv-few' : r.lv[2]) }, r.few ? 'Az veri' : r.lv[1])))),
    focus.length ? h('div', { class: 'ex-ins-focus' },
      h('h4', {}, weak.length ? 'Öncelikle çalışman gerekenler' : 'Bir sonraki adım'),
      focus.map((r) => {
        const sk = skillOf(r.name);
        return h('div', { class: 'ex-ins-tip' },
          h('b', {}, `${r.name} (%${Math.round(r.p)})`),
          h('p', {}, sk.tip),
          sk.games.length ? h('div', { class: 'ex-ins-games' }, sk.games.map(([id, label]) =>
            h('button', { class: 'btn small secondary', type: 'button', onclick: () => go(id) }, label))) : null);
      }))
      : h('p', { class: 'ok-text' }, '🌟 Bütün bölümlerde güçlüsün. Daha zor denemelerle kendini zorlayabilirsin.'),
    general.length ? h('ul', { class: 'ex-ins-general' }, general.map((t) => h('li', {}, t))) : null);
}

// ================================================================ istatistikler
export async function examStatsScreen() {
  const me = await getProfile();
  if (!me) return go('giris');
  if (me.isGuest) return go('menu');
  mount(gameTop('Deneme istatistiklerim'), h('div', { class: 'splash' }, h('div', { class: 'logo-mark' }, '📊')));
  let list;
  try { list = await rpc('my_exam_stats'); } catch (e) { return mount(gameTop('Deneme istatistiklerim'), message('error', errText(e))); }
  const when = (t) => new Date(t).toLocaleString('tr', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  // Aynı denemenin kaçıncı çözümü
  const order = new Map();
  [...list].reverse().forEach((x) => { const k = (order.get('c' + x.exam_id) || 0) + 1; order.set('c' + x.exam_id, k); order.set(x.id, k); });
  mount(
    gameTop('Deneme istatistiklerim'),
    list.length ? examInsights(list) : null,
    list.length ? h('h3', { class: 'ex-stats-title' }, 'Çözdüğün denemeler') : null,
    list.length ? h('div', { class: 'ex-stats' }, list.map((x) => h('details', { class: 'card ex-stat' },
      h('summary', {},
        h('div', { class: 'grow' },
          h('div', {}, h('span', { class: 'ex-kind k-' + x.kind }, KINDS[x.kind]), h('b', {}, ' ' + x.title),
            order.get(x.id) > 1 ? h('span', { class: 'muted small' }, ` · ${order.get(x.id)}. çözüm`) : null),
          h('div', { class: 'muted small' }, when(x.finished_at) + ' · ' + dur(x.elapsed_s) + (x.overtime_s > 30 ? ` (+${dur(x.overtime_s)} ek)` : ''))),
        h('div', { class: 'ex-stat-nums' },
          x.scored ? h('b', { class: 'ex-stat-score' }, fmtNum(x.score)) : null,
          h('span', { class: 'small' }, h('span', { class: 'ok-text' }, `${x.correct}D`), ' ', h('span', { class: 'bad-text' }, `${x.wrong}Y`), ' ', h('span', { class: 'muted' }, `${x.blank}B`)))),
      (x.sections || []).length ? h('div', { class: 'ex-sec-table' },
        h('div', { class: 'ex-sec-row head' }, ['Bölüm', 'D', 'Y', 'B'].map((t) => h('span', {}, t))),
        x.sections.map((s) => h('div', { class: 'ex-sec-row' }, h('span', {}, s.name), h('span', { class: 'ok-text' }, s.correct), h('span', { class: 'bad-text' }, s.wrong), h('span', {}, s.blank))))
        : null,
      h('div', { class: 'ex-stat-actions' },
        h('button', { class: 'btn small secondary', type: 'button', onclick: () => go('deneme-sonuc', { id: x.id }) }, 'Soru soru gör'),
        h('button', { class: 'btn small ghost ex-del', type: 'button', onclick: async (e) => {
          const btn = e.currentTarget;
          const ok = await modal('Çözüm silinsin mi?', h('p', {}, `"${x.title}" (${when(x.finished_at)}) çözümünün sonucu ve bölüm istatistikleri kalıcı olarak silinir. Kazandığın ⭐ puanlar silinmez.`),
            [['Vazgeç', null, 'secondary'], ['🗑 Sil', 'del', 'danger']]);
          if (ok !== 'del') return;
          busy(btn, async () => {
            try { await rpc('delete_my_exam_attempt', { p_attempt: x.id }); toast('Deneme çözümü silindi.'); examStatsScreen(); }
            catch (err) { toast(errText(err), 5000); }
          });
        } }, '🗑 Sil')))))
      : message('info', 'Henüz bitirdiğin bir deneme yok. Denemeler sayfasından bir deneme çöz.'),
    h('button', { class: 'btn', type: 'button', onclick: () => go('denemeler') }, '📄 Denemeler'),
  );
}
