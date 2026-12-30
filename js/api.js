/* Comunicación con el Apps Script (lee "Datos" y guarda las planillas en el Drive).
   Se usa POST con text/plain para evitar la consulta previa de CORS. */
var API = (function () {
  var TIEMPO_MAX = 45000;

  function llamar(url, cuerpo) {
    if (!url) return Promise.reject(error('sin_url'));
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var temporizador = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIEMPO_MAX);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(cuerpo),
      redirect: 'follow',
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw error('http_' + r.status);
      return r.json().catch(function () { throw error('respuesta'); });
    }).then(function (j) {
      if (!j || !j.ok) { var e = error((j && j.error) || 'desconocido', j && j.detalle); e.datos = j || {}; throw e; }
      return j;
    }, function (e) {
      if (e && e.codigo) throw e;
      throw error('red');
    }).finally(function () { clearTimeout(temporizador); });
  }

  function error(codigo, detalle) {
    var e = new Error(codigo);
    e.codigo = codigo;
    e.detalle = detalle || '';
    return e;
  }

  function mensaje(e) {
    var c = e && e.codigo;
    if (c === 'clave') return 'Clave incorrecta.';
    if (c === 'red') return 'No hay conexión o el servidor no respondió.';
    if (c === 'sin_url') return 'La app todavía no tiene configurada la dirección del Apps Script.';
    if (c === 'sin_clave_configurada') return 'Falta configurar la clave en el Apps Script.';
    if (c === 'clave_admin') return 'Clave de administrador incorrecta.';
    if (c === 'sin_clave_admin') return 'Falta configurar la clave de administrador (CLAVE_ADMIN) en el Apps Script.';
    if (c === 'cerrado') return 'El administrador cerró este sector.';
    if (c === 'eliminado') return 'El administrador eliminó este sector.';
    if (c === 'conciliado') return 'Este sector ya tiene conciliación: no se pueden hacer, seguir ni reabrir controles comunes (solo el control final).';
    if (c === 'no_existe') return 'Ese sector ya no existe en el registro.';
    if (c === 'sin_conciliacion') return 'No se encontró el archivo de conciliación de este sector en la carpeta Conciliacion.';
    if (c === 'respuesta') return 'El Apps Script respondió algo inesperado. Revisar que esté publicado con acceso para "Cualquier persona".';
    if (c && c.indexOf('http_') === 0) return 'El servidor respondió con un error (' + c.slice(5) + ').';
    return 'Error del servidor' + (e && e.detalle ? ': ' + e.detalle : '.');
  }

  return {
    ping: function (url, clave) { return llamar(url, { accion: 'ping', clave: clave }); },
    datos: function (url, clave) { return llamar(url, { accion: 'datos', clave: clave }); },
    estado: function (url, clave) { return llamar(url, { accion: 'estado', clave: clave }); },
    iniciar: function (url, clave, sesion, confirmar, final) { return llamar(url, { accion: 'iniciar', clave: clave, sesion: sesion, confirmar: !!confirmar, final: !!final }); },
    reabrir: function (url, clave, id, claveAdmin) { return llamar(url, { accion: 'reabrir', clave: clave, id: id, claveAdmin: claveAdmin }); },
    imagenes: function (url, clave) { return llamar(url, { accion: 'imagenes', clave: clave }); },
    ver: function (url, clave, id) { return llamar(url, { accion: 'ver', clave: clave, id: id }); },
    verificar: function (url, clave, id) { return llamar(url, { accion: 'verificar', clave: clave, id: id }); },
    admin: function (url, clave, claveAdmin) { return llamar(url, { accion: 'admin', clave: clave, claveAdmin: claveAdmin }); },
    cerrar: function (url, clave, id, claveAdmin) { return llamar(url, { accion: 'cerrar', clave: clave, id: id, claveAdmin: claveAdmin }); },
    eliminarAdmin: function (url, clave, id, claveAdmin) { return llamar(url, { accion: 'eliminar_admin', clave: clave, id: id, claveAdmin: claveAdmin }); },
    eliminar: function (url, clave, id) { return llamar(url, { accion: 'eliminar', clave: clave, id: id }); },
    guardar: function (url, clave, sesion, registros, estado) {
      return llamar(url, { accion: 'guardar', clave: clave, sesion: sesion, registros: registros, estado: estado });
    },
    mensaje: mensaje
  };
})();
