// Açık / koyu tema: sayfa çizilmeden önce çalışır (yanıp sönmesin diye klasik betik)
(function () {
  var KEY = 'mme.theme'; // 'auto' | 'light' | 'dark'
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function pref() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  function apply() {
    var p = pref();
    var dark = p === 'dark' || (p === 'auto' && mq && mq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#11122a' : '#2b2d6e');
  }
  apply();
  if (mq && mq.addEventListener) mq.addEventListener('change', apply);
  window.mmeTheme = {
    get: pref,
    set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} apply(); },
  };
})();
