// Yarım kalan oyunlar: oyun türü başına bir kayıt.
// Üyelerde hesapta (saved_games tablosu), misafirlerde bu cihazda (localStorage) tutulur.
import { sb } from './sb.js';

const LKEY = 'mme.saves';
const pending = new Map(); // game → { me, row, timer }

const local = () => { try { return JSON.parse(localStorage.getItem(LKEY) || '{}'); } catch { return {}; } };
const setLocal = (o) => { try { localStorage.setItem(LKEY, JSON.stringify(o)); } catch {} };

async function write(me, row) {
  if (me.isGuest) {
    const all = local();
    all[row.game] = row;
    return setLocal(all);
  }
  const { error } = await sb.from('saved_games').upsert(row, { onConflict: 'user_id,game' });
  if (error) console.warn('Oyun kaydedilemedi:', error.message);
}

/**
 * Oyunu kaydeder (kısa bir gecikmeyle; art arda gelen kayıtlar birleşir).
 * row: { game, route, title, summary, state }
 */
export function saveGame(me, row) {
  const full = { ...row, updated_at: new Date().toISOString() };
  const p = pending.get(row.game);
  if (p) clearTimeout(p.timer);
  pending.set(row.game, { me, row: full, timer: setTimeout(() => flush(row.game), 500) });
}

async function flush(game) {
  const p = pending.get(game);
  if (!p) return;
  pending.delete(game);
  clearTimeout(p.timer);
  await write(p.me, p.row);
}
export const flushSaves = () => Promise.all([...pending.keys()].map(flush));

// Uygulama kapanırken / arka plana alınırken bekleyen kayıtları gönder
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flushSaves());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSaves(); });
}

export async function deleteSave(me, game) {
  const p = pending.get(game);
  if (p) { clearTimeout(p.timer); pending.delete(game); }
  if (me.isGuest) {
    const all = local();
    delete all[game];
    return setLocal(all);
  }
  const { error } = await sb.from('saved_games').delete().eq('game', game);
  if (error) console.warn('Kayıt silinemedi:', error.message);
}

export async function listSaves(me) {
  await flushSaves();
  if (me.isGuest) return Object.values(local()).sort((a, b) => (b.updated_at > a.updated_at ? 1 : -1));
  const { data, error } = await sb.from('saved_games').select('game, route, title, summary, updated_at')
    .order('updated_at', { ascending: false });
  if (error) { console.warn(error.message); return []; }
  return data || [];
}

export async function getSave(me, game) {
  await flushSaves();
  if (me.isGuest) return local()[game] || null;
  const { data, error } = await sb.from('saved_games').select('*').eq('game', game).maybeSingle();
  if (error) { console.warn(error.message); return null; }
  return data;
}

// Kaydedilen kelime kimliklerinden kelimeleri geri getirir (silinmiş kelimeler atlanır)
export function byIds(list, ids) {
  const m = new Map(list.map((x) => [x.id, x]));
  return ids.map((id) => m.get(id)).filter(Boolean);
}

export const ago = (t) => {
  const min = Math.floor((Date.now() - new Date(t)) / 60000);
  if (min < 1) return 'az önce';
  if (min < 60) return `${min} dk önce`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} saat önce`;
  const d = Math.floor(hr / 24);
  return d === 1 ? 'dün' : `${d} gün önce`;
};
