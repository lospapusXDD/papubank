/* PapusBank — fotos de rangos: completa las que faltan en el catálogo del servidor.
   - Jujutsu Kaisen: el catálogo no trae imagen → assets/images/ranks/jjk_<rango>.jpg
   - Imágenes con ruta suelta (p. ej. tesoros de Nanatsu, que no existen) se descartan
     para no pedir archivos inexistentes: la tarjeta muestra su icono. */
(function () {
  'use strict';
  var JJK = ['itadori', 'nobara', 'megumi', 'maki', 'todo', 'nanami', 'meimei', 'shoko', 'yuki', 'yuta', 'rika', 'sukuna', 'gojo'];
  window.PBRankPhotos = {
    fix: function (items) {
      (items || []).forEach(function (it) {
        if (!it) return;
        if (it.group === 'jjk' && it.kind === 'rank' && !it.img && JJK.indexOf(it.key) !== -1) it.img = 'assets/images/ranks/jjk_' + it.key + '.jpg';
        if (it.img && !/^(assets\/|https?:|data:)/.test(it.img)) it.img = '';
      });
      return items;
    }
  };
})();
