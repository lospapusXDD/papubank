/* PapusBank — fotos de rangos: completa las que faltan en el catálogo del servidor.
   - Jujutsu Kaisen: el catálogo no trae imagen → assets/images/ranks/jjk_<rango>.jpg
   - Imágenes con ruta suelta (p. ej. tesoros de Nanatsu, que no existen) se descartan
     para no pedir archivos inexistentes: la tarjeta muestra su icono.
   - Las que se veían enormes, cortadas o diminutas usan su versión ya encuadrada (3:2) de
     assets/images/ranks/encuadre/, hecha con scripts/encuadrar-rangos.py. */
(function () {
  'use strict';
  var JJK = ['itadori', 'nobara', 'megumi', 'maki', 'todo', 'nanami', 'meimei', 'shoko', 'yuki', 'yuta', 'rika', 'sukuna', 'gojo'];
  var WEBP = {'berserk_casca':1,'berserk_femto':1,'berserk_ganishka':1,'berserk_god_hand':1,'berserk_griffith':1,'berserk_guts':1,'berserk_skull_knight':1,'bocchi_bocchi':1,'bocchi_kita':1,'bocchi_legend':1,'bocchi_nijika':1,'bocchi_ryo':1,'chainsaw_aki':1,'chainsaw_darkness':1,'chainsaw_denji':1,'chainsaw_makima':1,'chainsaw_power':1,'chainsaw_quanxi':1,'chainsaw_reze':1,'deathnote_L':1,'deathnote_light':1,'deathnote_misa':1,'deathnote_near':1,'deathnote_ryuk':1,'elfen_bando':1,'elfen_diclonius':1,'elfen_kurama':1,'elfen_lucy':1,'elfen_mariko':1,'mha_aizawa':1,'mha_allforone':1,'mha_allmight':1,'mha_bakugo':1,'mha_deku':1,'mha_endevor':1,'mha_iida':1,'mha_shigaraki':1,'mha_todoroki':1,'mha_uraraka':1,'mushoku_eris':1,'mushoku_orsted':1,'mushoku_roxanne':1,'mushoku_rudeus':1,'mushoku_sylphie':1,'nanatsu_diane':1,'nanatsu_elizabeth':1,'nanatsu_meliodas':1,'nanatsu_merlin':1,'rezero_emilia':1,'rezero_ram':1,'rezero_rem':1,'rezero_roswaal':1,'rezero_satella':1,'rezero_subaru':1,'rimuru_benimaru':1,'rimuru_guy':1,'rimuru_milim':1,'rimuru_rimuru_awakened':1,'rimuru_rimuru_true':1,'rimuru_shion':1};
  var ENC = ('ben10_alienx ben10_cannonbolt ben10_diamondhead ben10_fourarms ben10_ghostfreak ben10_greymatter ben10_heatblast ben10_humungousaur ben10_rippjaws ben10_stinkfly ben10_swampfire ben10_waybig ben10_wildmutt ben10_xlr8 bocchi_kessoku chainsaw_darkness deathnote_kira elfen_bando elfen_nana frieren_fern_img frieren_frieren_img frieren_himmel_img frieren_stark_img godzilla_destroyah godzilla_godzilla_2000 godzilla_godzilla_54 godzilla_godzilla_84 godzilla_godzilla_blood godzilla_godzilla_fw godzilla_godzilla_gvk godzilla_godzilla_hell godzilla_godzilla_minus1 godzilla_godzilla_shin godzilla_godzilla_suit godzilla_king_ghidorah godzilla_kong godzilla_muto_prime godzilla_space_godzilla mha_endevor mha_iida mushoku_laplace nanatsu_ban nanatsu_escanor nanatsu_gowther nanatsu_merlin rezero_witch rimuru_rimuru_slime vocaloid_kaito vocaloid_len vocaloid_luka vocaloid_meiko vocaloid_miku vocaloid_rin vocaloid_teto vocaloid_virtual').split(' ');
  // Ruta que da el servidor → la foto que de verdad se muestra
  function url(u) {
    var m = /^assets\/images\/(?:ranks\/)?([^/.]+)\.(jpg|webp)$/.exec(String(u || ''));
    if (!m) return u;
    if (ENC.indexOf(m[1]) !== -1) return 'assets/images/ranks/encuadre/' + m[1] + '.webp';
    return WEBP[m[1]] ? 'assets/images/ranks/' + m[1] + '.webp' : u;
  }
  window.PBRankPhotos = {
    url: url,
    fix: function (items) {
      (items || []).forEach(function (it) {
        if (!it) return;
        if (it.group === 'jjk' && it.kind === 'rank' && !it.img && JJK.indexOf(it.key) !== -1) it.img = 'assets/images/ranks/jjk_' + it.key + '.jpg';
        if (it.img) it.img = url(it.img);
        if (it.img && !/^(assets\/|https?:|data:)/.test(it.img)) it.img = '';
        // Pareja Elizabeth y Meliodas: foto nueva de los dos juntos. El ?v=2 evita que el
        // caché de imágenes del service worker siga mostrando la foto anterior.
        if (it.kind === 'couple' && it.key === 'elizabeth') {
          it.img = 'assets/parejas/elizabeth.webp?v=2';
          if ('image' in it) it.image = it.img;
        }
      });
      return items;
    }
  };
})();
