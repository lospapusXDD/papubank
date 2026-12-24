/* PapusBank · Herramientas del Estudio (js/core/personalizar-herramientas.js)
   Lo hace Grok Bot (reto de personalización, dic 2026): presets de un toque, comparar antes y después,
   deshacer el último cambio y volver todo a como estaba. Por ahora está vacío y el Estudio usa su botón
   Restablecer de siempre.

   Cómo se conecta con el Estudio (js/core/personalizar.js):
     window.PBStudioTools = {
       barra(),            // HTML de los botones de la cabecera (si lo pones, reemplaza a "Restablecer")
       presets(),          // HTML que va arriba de la sección Aspecto
       wire(el, refresh)   // ponerles los eventos; el = contenido del Estudio, refresh() lo vuelve a pintar
     };
   Datos que sirven:
     window.addEventListener('pb-studio-change', (e) => e.detail)  // { antes, despues, origen: 'estudio' | 'cuenta' }
     window.PBStudio.snapshot()      // foto completa: { style, theme, plus }
     window.PBStudio.restore(foto)   // la aplica sin lanzar pb-studio-change (para deshacer y comparar)
     window.PBStudio.goTo('fondo')   // abre un apartado: tema, fondo, ambiente, interfaz, inicio, menu, tarjeta, extras, estilos
   Si este archivo carga después del Estudio, llama window.PBStudio.refresh() al final. */
