/* PapusBank — fotos de rangos: completa las que faltan en el catálogo del servidor.
   - Jujutsu Kaisen: el catálogo no trae imagen → assets/images/ranks/jjk_<rango>.jpg
   - Imágenes con ruta suelta (p. ej. tesoros de Nanatsu, que no existen) se descartan
     para no pedir archivos inexistentes: la tarjeta muestra su icono. */
(function () {
  'use strict';
  var JJK = ['itadori', 'nobara', 'megumi', 'maki', 'todo', 'nanami', 'meimei', 'shoko', 'yuki', 'yuta', 'rika', 'sukuna', 'gojo'];
  var WEBP = {'berserk_casca':1,'berserk_femto':1,'berserk_ganishka':1,'berserk_god_hand':1,'berserk_griffith':1,'berserk_guts':1,'berserk_skull_knight':1,'bocchi_bocchi':1,'bocchi_kita':1,'bocchi_legend':1,'bocchi_nijika':1,'bocchi_ryo':1,'chainsaw_aki':1,'chainsaw_darkness':1,'chainsaw_denji':1,'chainsaw_makima':1,'chainsaw_power':1,'chainsaw_quanxi':1,'chainsaw_reze':1,'deathnote_L':1,'deathnote_light':1,'deathnote_misa':1,'deathnote_near':1,'deathnote_ryuk':1,'elfen_bando':1,'elfen_diclonius':1,'elfen_kurama':1,'elfen_lucy':1,'elfen_mariko':1,'mha_aizawa':1,'mha_allforone':1,'mha_allmight':1,'mha_bakugo':1,'mha_deku':1,'mha_endevor':1,'mha_iida':1,'mha_shigaraki':1,'mha_todoroki':1,'mha_uraraka':1,'mushoku_eris':1,'mushoku_orsted':1,'mushoku_roxanne':1,'mushoku_rudeus':1,'mushoku_sylphie':1,'nanatsu_diane':1,'nanatsu_meliodas':1,'nanatsu_merlin':1,'rezero_emilia':1,'rezero_ram':1,'rezero_rem':1,'rezero_roswaal':1,'rezero_satella':1,'rezero_subaru':1,'rimuru_benimaru':1,'rimuru_guy':1,'rimuru_milim':1,'rimuru_rimuru_awakened':1,'rimuru_rimuru_true':1,'rimuru_shion':1};
  window.PBRankPhotos = {
    fix: function (items) {
      (items || []).forEach(function (it) {
        if (!it) return;
        if (it.group === 'jjk' && it.kind === 'rank' && !it.img && JJK.indexOf(it.key) !== -1) it.img = 'assets/images/ranks/jjk_' + it.key + '.jpg';
        if (it.img) {
          var wm = String(it.img).match(/assets\/images\/ranks\/([^/.]+)\.jpg$/);
          if (wm && WEBP[wm[1]]) it.img = 'assets/images/ranks/' + wm[1] + '.webp';
        }
        if (it.img && !/^(assets\/|https?:|data:)/.test(it.img)) it.img = '';
      });
      return items;
    }
  };
})();
