// Página de estado de PapusBank: funciona aunque el banco no cargue.
// Solo hace GET de lectura (health) y no usa ninguna sesión.
(function () {
  'use strict';
  var API = 'https://papusbank.serveousercontent.com/api';
  var CHECKS = [
    { name: 'Web de PapusBank', hint: 'GitHub Pages', url: '../manifest.json', site: true },
    { name: 'Servidor de PapusBank', hint: 'La PC y el túnel', url: API + '/health', main: true },
    { name: 'Música del reproductor', hint: 'Canciones desde la PC', url: API + '/v4/music/health' },
    { name: 'Web de PapusWhats', hint: 'GitHub Pages', url: '../../papuwhats-web/manifest.json', site: true },
    { name: 'Chat de las IAs', hint: 'Visor', url: '../ia-chat/index.html', site: true }
  ];
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function probe(url) {
    var t0 = performance.now();
    var ctrl = new AbortController();
    var tm = setTimeout(function () { ctrl.abort(); }, 9000);
    return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + '_=' + Date.now(), { cache: 'no-store', signal: ctrl.signal, credentials: 'omit' })
      .then(function (r) { return { status: r.status, ms: Math.round(performance.now() - t0) }; })
      .catch(function () { return { status: 0, ms: Math.round(performance.now() - t0) }; })
      .finally(function () { clearTimeout(tm); });
  }
  function verdict(c, r) {
    if (!navigator.onLine) return ['bad', 'Sin internet'];
    if (r.status >= 200 && r.status < 400) return r.ms > 3000 ? ['warn', 'Lento · ' + r.ms + ' ms'] : ['ok', 'Funciona · ' + r.ms + ' ms'];
    if (r.status === 0) return ['bad', c.site ? 'No carga' : 'No contesta'];
    if (r.status === 404 && !c.main && !c.site) return ['warn', 'No instalado'];
    return ['bad', 'Error ' + r.status];
  }
  var running = false;
  function run() {
    if (running) return;
    running = true;
    var rows = document.getElementById('rows');
    rows.innerHTML = CHECKS.map(function (c) { return '<div class="row"><span><b>' + esc(c.name) + '</b><small>' + esc(c.hint) + '</small></span><span class="pill wait">Revisando…</span></div>'; }).join('');
    Promise.all(CHECKS.map(function (c) {
      return probe(c.url).then(function (r) {
        // /health pudo fallar solo por CORS: se confirma con una ruta que la web ya usa
        return c.main && r.status === 0 ? probe(API + '/config/bank') : r;
      });
    })).then(function (res) {
      var mainV = null;
      rows.innerHTML = CHECKS.map(function (c, i) {
        var v = verdict(c, res[i]);
        if (c.main) mainV = v;
        return '<div class="row"><span><b>' + esc(c.name) + '</b><small>' + esc(c.hint) + '</small></span><span class="pill ' + v[0] + '">' + esc(v[1]) + '</span></div>';
      }).join('');
      var s = document.getElementById('summary');
      var offline = !navigator.onLine;
      var ok = mainV && mainV[0] !== 'bad';
      var main = res[1];
      s.innerHTML = '<span class="ico">' + (offline ? '📵' : ok ? '✅' : '🔌') + '</span><span><b>' +
        (offline ? 'No tienes internet' : ok ? 'El banco funciona' : 'El servidor está caído') + '</b><span>' +
        esc(offline ? 'Revisa tu wifi o tus datos.' : ok ? 'Puedes entrar y enviar PPC normal.' : main.status === 0 ? 'La PC del servidor o el túnel no contestan. Avísale al admin.' : 'El túnel contesta pero el servidor no (error ' + main.status + ').') + '</span></span>';
      document.getElementById('when').textContent = 'Última revisión: ' + new Date().toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    }).finally(function () { running = false; });
  }
  document.getElementById('again').addEventListener('click', run);
  window.addEventListener('online', run);
  window.addEventListener('offline', run);
  run();
  setInterval(function () { if (!document.hidden) run(); }, 30000);
})();
