// Supabase istemcisi ve oturum olaylarını tek yerde toplar.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Şifre sıfırlama linkinden gelindi mi? (olay, sayfa ilk açılırken tetiklenir)
export const authState = { recovery: false };
const listeners = new Set();
export const onAuth = (fn) => listeners.add(fn);

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') authState.recovery = true;
  // Supabase, olay içinde başka Supabase çağrısı yapılmasını önermiyor; bir sonraki tura erteliyoruz.
  setTimeout(() => listeners.forEach((fn) => fn(event, session)), 0);
});

export async function getProfile() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from('profiles').select('is_admin, nickname').eq('id', user.id).maybeSingle();
  return {
    id: user.id,
    email: user.email,
    isGuest: !!user.is_anonymous,
    isAdmin: !!data?.is_admin,
    nickname: data?.nickname || '',
  };
}

// Supabase'in İngilizce hata mesajlarını Türkçeye çevirir
export function trError(err) {
  const m = (err?.message || String(err || '')).toLowerCase();
  const wait = m.match(/after (\d+) seconds?/);
  if (wait) return `Güvenlik nedeniyle ${wait[1]} saniye bekleyip tekrar dene.`;
  if (m.includes('banned')) return 'Bu hesap yönetici tarafından pasif hale getirildi. Giriş yapamazsın.';
  if (m.includes('invalid login credentials')) return 'E-posta veya şifre hatalı.';
  if (m.includes('email not confirmed')) return 'E-posta adresin henüz doğrulanmadı.';
  if (m.includes('user already registered') || m.includes('already been registered'))
    return 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.';
  if (m.includes('password should be at least') || m.includes('weak password'))
    return 'Şifre en az 6 karakter olmalı.';
  if (m.includes('same as the old password') || m.includes('should be different'))
    return 'Yeni şifre eskisinden farklı olmalı.';
  if (m.includes('token has expired') || m.includes('otp') || m.includes('invalid token'))
    return 'Kod hatalı ya da süresi dolmuş. En son gelen maildeki kodu yazdığından emin ol (kodlar 60 dakika geçerli); gerekirse yeni kod iste.';
  if (m.includes('unable to validate email') || m.includes('invalid format') || m.includes('email address') && m.includes('invalid'))
    return 'Geçerli bir e-posta adresi yaz.';
  if (m.includes('rate limit') || m.includes('too many'))
    return 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar dene.';
  if (m.includes('anonymous sign-ins are disabled')) return 'Misafir girişi şu an kapalı.';
  if (m.includes('error sending') || m.includes('smtp'))
    return 'E-posta gönderilemedi. Biraz sonra tekrar dene.';
  if (m.includes('failed to fetch') || m.includes('network'))
    return 'İnternet bağlantısı yok gibi görünüyor.';
  return 'Bir sorun oluştu: ' + (err?.message || err);
}
