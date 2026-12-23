/* Íconos SVG en línea, trazo al estilo Phosphor (regular). Sin dependencias externas. */
var ICONOS = (function () {
  var p = {
    menu: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/>',
    x: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
    caret: '<polyline points="6 9 12 15 18 9"/>',
    ajustes: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.4" fill="var(--superficie, #fff)"/><circle cx="15" cy="17" r="2.4" fill="var(--superficie, #fff)"/>',
    check: '<polyline points="5 12.5 10 17.5 19 7.5"/>',
    nube: '<path d="M7.5 18.5h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.2 4.7 4.7 0 0 0 7.5 18.5z"/>',
    nubeOk: '<path d="M7.5 18.5h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.2 4.7 4.7 0 0 0 7.5 18.5z"/><polyline points="9.5 13.5 11.5 15.5 15 12"/>',
    nubeSubir: '<path d="M7.5 18.5h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.2 4.7 4.7 0 0 0 7.5 18.5z"/><line x1="12" y1="16" x2="12" y2="11"/><polyline points="9.8 13 12 10.8 14.2 13"/>',
    alerta: '<path d="M12 4 2.8 19.5h18.4z"/><line x1="12" y1="10" x2="12" y2="14"/><circle cx="12" cy="16.8" r=".6" fill="currentColor"/>',
    descargar: '<line x1="12" y1="4" x2="12" y2="15"/><polyline points="7.5 10.5 12 15 16.5 10.5"/><line x1="5" y1="19.5" x2="19" y2="19.5"/>',
    reabrir: '<polyline points="4 5 4 10 9 10"/><path d="M5.3 15.5A7.5 7.5 0 1 0 6 8.4L4 10"/>',
    actualizar: '<polyline points="20 5 20 10 15 10"/><path d="M18.7 15.5A7.5 7.5 0 1 1 18 8.4L20 10"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
    bandera: '<line x1="6" y1="20.5" x2="6" y2="4"/><path d="M6 4.5h11l-2.5 4 2.5 4H6"/>',
    llave: '<circle cx="8" cy="15" r="4"/><line x1="11" y1="12" x2="20" y2="3"/><line x1="16.5" y1="6.5" x2="19" y2="9"/>',
    lapiz: '<path d="M4.5 19.5h4l10-10-4-4-10 10z"/><line x1="12.5" y1="7.5" x2="16.5" y2="11.5"/>',
    escoba: '<line x1="20" y1="4" x2="13.6" y2="10.4"/><path d="M10.4 8.9l4.7 4.7-1.3 1.3c-.9.9-1.5 2.6-1.8 4.8l-.1.8H4.5v-7.4l.8-.1c2.2-.3 3.9-.9 4.8-1.8z"/><line x1="8.6" y1="20.4" x2="9.6" y2="16.8"/><line x1="4.6" y1="16" x2="8" y2="15"/>',
    casa: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
    personas: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.8 14.6c2.4-.2 4.2 1.3 4.7 4.4"/>',
    ojo: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    ojoTachado: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><line x1="4" y1="20" x2="20" y2="4"/>',
    foto: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><polyline points="20.5 16 15.5 11.5 6 19"/>',
    flechaAbajo: '<line x1="12" y1="4.5" x2="12" y2="19"/><polyline points="6 13 12 19 18 13"/>',
    volver: '<line x1="19.5" y1="12" x2="4.5" y2="12"/><polyline points="10.5 6 4.5 12 10.5 18"/>',
    escudo: '<path d="M12 3.5 4.5 6.5v5c0 4.6 3.2 8 7.5 9 4.3-1 7.5-4.4 7.5-9v-5z"/><polyline points="8.8 12 11 14.2 15.3 9.9"/>',
    archivo: '<path d="M14 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z"/><polyline points="14 3.5 14 8 18.5 8"/>'
  };
  function svg(nombre, clase) {
    return '<svg class="ico' + (clase ? ' ' + clase : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (p[nombre] || '') + '</svg>';
  }
  return { svg: svg };
})();
