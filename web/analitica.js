// Medición de visitas con Google Analytics. Solo en el sitio público: en local y en pruebas no carga nada.
// No se mandan textos, fotos ni videos de nadie: solo páginas vistas y tiempo en el sitio.
(function () {
  if (!/(^|\.)ponloenventa\.com$/.test(location.hostname)) return;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('set', { allow_google_signals: false, allow_ad_personalization_signals: false });
  gtag('js', new Date());
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-PVV62LFJ';
  document.head.appendChild(s);
})();
