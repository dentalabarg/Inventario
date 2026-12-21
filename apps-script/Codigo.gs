/**
 * Inventario 2026 · Dentalab — Apps Script
 *
 * Hace de intermediario entre la app y el Drive:
 *  - lee el archivo "Datos" (artículos, nombres, encargados, vencimientos, ubicaciones y sectores)
 *  - crea o actualiza una planilla por sesión en la carpeta del depósito que corresponda
 *  - lleva el registro de qué sectores están en curso o finalizados (en las propiedades del script,
 *    una por sesión, con el prefijo S_), para que no se controle dos veces a la vez el mismo sector
 *    y para numerar el 2.º, 3.º... control
 *
 * La CLAVE no va en este código: se guarda en Configuración del proyecto > Propiedades de la secuencia
 * de comandos, con el nombre CLAVE.
 */

// ---------- Configuración ----------
var DATOS_ID = '1CveSNqERLov0Dpv_Bmn7Y3d9Th9wihynZaq1O9_S-4w';          // archivo "Datos"
var CARPETA_PRINCIPAL = '12T1Np4w14veoBCoKrHGBDnGqx_w4ao3s';            // Gestion > Inventario > Diciembre 2026

var CARPETAS = {
  'Depósito 1': '1cMS1c6OuxcslSY67YC8PufDvbHI5dkTQ',
  'Depósito Central': '18vSqhopDbmRYnDVq2PhxaRF7JmiAMBx1'
};

// Hoja de ubicación en "Datos"  ->  carpeta donde se guardan sus archivos
var UBICACIONES = {
  'Local 2085': 'Depósito 1',
  'Local 2087': 'Depósito 1',
  'Dep Central': 'Depósito Central',
  'Subsuelo Dep Central': 'Depósito Central'
};

// Hojas de "Datos" que NO son ubicaciones
var HOJAS_FIJAS = ['Articulos', 'Nombres', 'Encargados', 'Vencimientos'];

var ZONA = 'America/Argentina/Buenos_Aires';

// ---------- Entrada ----------
function doGet() {
  return json_({ ok: true, servicio: 'Inventario Dentalab' });
}

function doPost(e) {
  try {
    var p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
    if (!clave) return json_({ ok: false, error: 'sin_clave_configurada' });
    if (String(p.clave || '') !== clave) return json_({ ok: false, error: 'clave' });

    if (p.accion === 'ping') return json_({ ok: true });
    if (p.accion === 'datos') return json_(leerDatos_());
    if (p.accion === 'estado') return json_({ ok: true, sesiones: leerRegistro_() });
    if (p.accion === 'iniciar') return json_(conLock_(function () { return iniciar_(p); }));
    if (p.accion === 'guardar') return json_(guardar_(p));
    if (p.accion === 'reabrir') return json_(conLock_(function () { return reabrir_(p); }));
    if (p.accion === 'eliminar') return json_(conLock_(function () { return eliminar_(p); }));
    return json_({ ok: false, error: 'accion' });
  } catch (err) {
    return json_({ ok: false, error: 'interno', detalle: String((err && err.message) || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Lectura de "Datos" ----------
function sinTildes_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }

function columna_(hoja) {
  if (!hoja) return [];
  var n = hoja.getLastRow();
  if (n < 1) return [];
  return hoja.getRange(1, 1, n, 1).getDisplayValues()
    .map(function (r) { return String(r[0]).trim(); })
    .filter(function (v) { return v; });
}

function leerDatos_() {
  var ss = SpreadsheetApp.openById(DATOS_ID);

  // Articulos: columnas detectadas por el encabezado de la fila 1 (SKU, Nombre, Marca y "Nro de Serie").
  // "Nro de Serie" dice "Identificado" (nro. de serie obligatorio) o "No Identificado".
  // Sin encabezado reconocible: A = SKU, B = Nombre, C = Marca, D = Nro de Serie.
  var articulos = [];
  var ha = ss.getSheetByName('Articulos');
  if (ha && ha.getLastRow() > 0) {
    var nc = Math.max(4, ha.getLastColumn());
    var valores = ha.getRange(1, 1, ha.getLastRow(), nc).getDisplayValues();
    var cab = valores[0].map(function (v) { return sinTildes_(v).trim().toLowerCase(); });
    var buscar = function (f) { for (var i = 0; i < cab.length; i++) { if (f(cab[i])) return i; } return -1; };
    var cSku = buscar(function (c) { return c === 'sku'; });
    var cNom = buscar(function (c) { return c === 'nombre'; });
    var cMarca = buscar(function (c) { return c === 'marca'; });
    var cSerie = buscar(function (c) { return c.indexOf('serie') >= 0 || c.indexOf('identific') >= 0; });
    var conEncabezado = cSku >= 0 && cNom >= 0;
    if (!conEncabezado) { cSku = 0; cNom = 1; cMarca = 2; cSerie = 3; }
    valores.forEach(function (r, i) {
      if (i === 0 && conEncabezado) return;
      var sku = String(r[cSku]).trim(), nombre = String(r[cNom]).trim();
      if (!sku || !nombre) return;
      var marca = cMarca >= 0 ? String(r[cMarca] || '').trim() : '';
      var ident = cSerie >= 0 && sinTildes_(r[cSerie]).trim().toLowerCase() === 'identificado' ? 1 : 0;
      articulos.push([sku, nombre, marca, ident]);
    });
  }

  var nombres = columna_(ss.getSheetByName('Nombres'));
  var encargados = columna_(ss.getSheetByName('Encargados'));
  var vencimientos = columna_(ss.getSheetByName('Vencimientos'))
    .filter(function (v) { return v.charAt(0) !== '('; });   // aclaraciones entre paréntesis

  var ubicaciones = ss.getSheets().filter(function (h) {
    return HOJAS_FIJAS.indexOf(h.getName()) < 0 && !h.isSheetHidden();
  }).map(function (h) {
    var n = h.getLastRow();
    var sectores = n > 0 ? h.getRange(1, 1, n, 2).getDisplayValues()
      .map(function (r) { return [String(r[0]).trim(), String(r[1]).trim()]; })
      .filter(function (r) { return r[0]; }) : [];
    return { nombre: h.getName(), deposito: UBICACIONES[h.getName()] || '', sectores: sectores };
  });

  return {
    ok: true,
    generado: Utilities.formatDate(new Date(), ZONA, 'dd-MM-yyyy HH:mm:ss'),
    articulos: articulos,
    nombres: nombres,
    encargados: encargados.length ? encargados : nombres,
    vencimientos: vencimientos,
    ubicaciones: ubicaciones
  };
}

// ---------- Registro de sesiones ----------
function conLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function leerRegistro_() {
  var props = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(props).filter(function (k) { return k.indexOf('S_') === 0; }).map(function (k) {
    try { return JSON.parse(props[k]); } catch (e) { return null; }
  }).filter(function (r) { return r; });
}
function leerSesion_(id) {
  var v = PropertiesService.getScriptProperties().getProperty('S_' + id);
  return v ? JSON.parse(v) : null;
}
function escribirSesion_(r) {
  PropertiesService.getScriptProperties().setProperty('S_' + r.id, JSON.stringify(r));
}
function delMismoSector_(s) {
  return leerRegistro_().filter(function (r) { return r.ubicacion === s.ubicacion && r.sector === s.sector && r.id !== s.id; });
}
function enCurso_(otras) {
  return otras.filter(function (r) { return r.estado === 'EN CURSO'; })[0] || null;
}
function siguienteControl_(otras) {
  return otras.reduce(function (m, r) { return Math.max(m, Number(r.control) || 1); }, 0) + 1;
}
function idValido_(id) { return /^\d{8}-\d{4}-[0-9a-f]{6}$/.test(String(id || '')); }
function personasDe_(s) {
  var l = Array.isArray(s.personas) ? s.personas : String(s.persona || '').split(',');
  return l.map(function (x) { return String(x).trim(); }).filter(function (x) { return x; });
}

/* Empezar un sector: si está en curso se rechaza; si ya se finalizó, se pide confirmar el control siguiente */
function iniciar_(p) {
  var s = p.sesion || {};
  if (!idValido_(s.id)) return { ok: false, error: 'sesion' };
  var otras = delMismoSector_(s);
  var abierta = enCurso_(otras);
  if (abierta) return { ok: false, error: 'en_curso', personas: abierta.personas, inicio: abierta.inicio };
  var hechos = otras.filter(function (r) { return r.estado === 'FINALIZADA'; }).length;
  if (hechos > 0 && !p.confirmar) return { ok: false, error: 'ya_controlado', controles: hechos };
  var control = siguienteControl_(otras);
  var r = { id: s.id, ubicacion: s.ubicacion, sector: s.sector, personas: personasDe_(s), encargado: s.encargado || '',
            inicio: s.inicio || '', control: control, estado: 'EN CURSO', archivo: '' };
  var res = escribirPlanilla_(r, s, [], 'PARCIAL');
  r.archivo = res.archivoId;
  escribirSesion_(r);
  return { ok: true, control: control, url: res.url, carpeta: res.carpeta };
}

/* Se llama con cada cambio (sincronización en línea). La planilla de la sesión se escribe sin bloquear a los
   demás equipos: el lock solo protege el registro. La app manda los cambios de una sesión de a uno. */
function guardar_(p) {
  var s = p.sesion || {};
  if (!idValido_(s.id)) return { ok: false, error: 'sesion' };
  var estado = p.estado === 'PARCIAL' ? 'PARCIAL' : 'FINALIZADA';
  var r = conLock_(function () {
    var x = leerSesion_(s.id);
    if (!x) {   // sesión empezada antes de este registro: se agrega con el control que le toca
      x = { id: s.id, ubicacion: s.ubicacion, sector: s.sector, inicio: s.inicio || '', control: Number(s.control) || siguienteControl_(delMismoSector_(s)), archivo: '' };
    }
    x.personas = personasDe_(s);
    x.encargado = s.encargado || '';
    x.estado = estado === 'PARCIAL' ? 'EN CURSO' : 'FINALIZADA';
    escribirSesion_(x);
    return x;
  });
  var res = escribirPlanilla_(r, s, p.registros || [], estado);
  if (r.archivo !== res.archivoId) {
    conLock_(function () { var x = leerSesion_(s.id) || r; x.archivo = res.archivoId; escribirSesion_(x); });
  }
  return { ok: true, url: res.url, nombre: res.nombre, carpeta: res.carpeta, control: r.control, filas: (p.registros || []).length };
}

function reabrir_(p) {
  var r = leerSesion_(p.id);
  if (!r) return { ok: true };   // sesión vieja sin registro
  var abierta = enCurso_(delMismoSector_(r));
  if (abierta) return { ok: false, error: 'en_curso', personas: abierta.personas, inicio: abierta.inicio };
  r.estado = 'EN CURSO';
  escribirSesion_(r);
  return { ok: true };
}

/* Eliminar una sesión: borra su archivo del Drive (a la papelera) y su registro */
function eliminar_(p) {
  if (!idValido_(p.id)) return { ok: false, error: 'sesion' };
  var r = leerSesion_(p.id);
  var archivo = null;
  try { if (r && r.archivo) archivo = DriveApp.getFileById(r.archivo); } catch (e) { archivo = null; }
  if (!archivo && r) {
    var it = carpetaDe_(r.ubicacion).searchFiles("title contains '" + p.id + "' and trashed = false");
    if (it.hasNext()) archivo = it.next();
  }
  if (archivo) archivo.setTrashed(true);
  PropertiesService.getScriptProperties().deleteProperty('S_' + p.id);
  return { ok: true, archivoBorrado: !!archivo };
}

// ---------- Planilla de una sesión ----------
function limpiar_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '-').replace(/[^A-Za-z0-9_.-]/g, '').replace(/-+/g, '-');
}
function carpetaDe_(ubicacion) {
  var deposito = UBICACIONES[ubicacion] || '';
  return DriveApp.getFolderById(deposito ? CARPETAS[deposito] : CARPETA_PRINCIPAL);
}
function textoControl_(n) { return (Number(n) || 1) + '° control'; }

/* r: registro (control, archivo) · s: datos de la sesión que manda la app · regs: artículos */
function escribirPlanilla_(r, s, regs, estado) {
  var deposito = UBICACIONES[s.ubicacion] || '';
  var carpeta = carpetaDe_(s.ubicacion);
  var personas = personasDe_(s);
  var nombre = (estado === 'PARCIAL' ? 'PARCIAL_' : '') + limpiar_(
    'inventario_' + s.ubicacion + '_' + s.sector + '_control-' + r.control + '_' + personas.join('-').slice(0, 60) + '_' + s.id);

  // Un solo archivo por sesión: si ya existe se actualiza
  var ss = null;
  try { if (r.archivo) { var f = DriveApp.getFileById(r.archivo); if (!f.isTrashed()) ss = SpreadsheetApp.openById(r.archivo); } } catch (e) { ss = null; }
  if (!ss) {
    var it = carpeta.searchFiles("title contains '" + s.id + "' and trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'");
    if (it.hasNext()) ss = SpreadsheetApp.openById(it.next().getId());
  }
  if (!ss) {
    ss = SpreadsheetApp.create(nombre);
    DriveApp.getFileById(ss.getId()).moveTo(carpeta);
  }
  ss.rename(nombre);

  var hoja = ss.getSheets()[0];
  hoja.setName('Inventario');
  hoja.setFrozenRows(0);
  hoja.clear();

  var cab = [
    ['Personas', personas.join(', ')],
    ['Ubicación', s.ubicacion || ''],
    ['Sector', s.sector || ''],
    ['Control', textoControl_(r.control)],
    ['Encargado', s.encargado || ''],
    ['Fecha de inicio', s.inicio || ''],
    ['Fecha de cierre', estado === 'PARCIAL' ? '' : (s.cierre || '')],
    ['ID de sesión', s.id],
    ['Estado', estado]
  ];
  hoja.getRange(1, 1, cab.length, 2).setNumberFormat('@').setValues(cab);
  hoja.getRange(11, 1, 1, 5).setValues([['SKU', 'Nombre', 'Cantidad', 'Observaciones', 'Vencimiento/Nro. de Serie']]);

  if (regs.length) {
    var filas = regs.map(function (x) {
      return [String(x.sku || ''), String(x.nombre || ''), Number(x.cantidad) || 0, String(x.obs || ''), String(x.venc || '')];
    });
    hoja.getRange(12, 1, filas.length, 2).setNumberFormat('@');   // SKU como texto (conserva ceros)
    hoja.getRange(12, 3, filas.length, 1).setNumberFormat('0');
    hoja.getRange(12, 4, filas.length, 2).setNumberFormat('@');
    hoja.getRange(12, 1, filas.length, 5).setValues(filas);
  }

  hoja.getRange(1, 1, cab.length, 1).setFontWeight('bold');
  hoja.getRange(11, 1, 1, 5).setFontWeight('bold');
  hoja.setFrozenRows(11);
  hoja.setColumnWidth(1, 130);
  hoja.setColumnWidth(2, 380);
  hoja.setColumnWidth(3, 80);
  hoja.setColumnWidth(4, 260);
  hoja.setColumnWidth(5, 220);
  SpreadsheetApp.flush();

  return { archivoId: ss.getId(), url: ss.getUrl(), nombre: nombre, carpeta: deposito || 'Diciembre 2026' };
}

// ---------- Prueba manual desde el editor ----------
// Ejecutar esta función una vez para dar los permisos y comprobar que lee "Datos".
function probar() {
  var d = leerDatos_();
  Logger.log('Artículos: ' + d.articulos.length + ' · con marca: ' + d.articulos.filter(function (a) { return a[2]; }).length +
    ' · identificados (con nro. de serie): ' + d.articulos.filter(function (a) { return a[3]; }).length);
  Logger.log('Nombres: ' + d.nombres.length + ' · Encargados: ' + d.encargados.length + ' · Vencimientos: ' + d.vencimientos.length);
  d.ubicaciones.forEach(function (u) {
    Logger.log(u.nombre + ' → ' + (u.deposito || 'SIN CARPETA ASIGNADA') + ' · ' + u.sectores.length + ' sectores');
  });
  Object.keys(CARPETAS).forEach(function (k) { Logger.log(k + ': ' + DriveApp.getFolderById(CARPETAS[k]).getName()); });
  Logger.log('Clave configurada: ' + (PropertiesService.getScriptProperties().getProperty('CLAVE') ? 'sí' : 'NO'));
  var reg = leerRegistro_();
  Logger.log('Sesiones registradas: ' + reg.length + ' · en curso: ' + reg.filter(function (r) { return r.estado === 'EN CURSO'; }).length);
}

// Borra el registro de sesiones (por ejemplo, después de las pruebas). No borra archivos del Drive.
function borrarRegistroDePruebas() {
  var pr = PropertiesService.getScriptProperties();
  Object.keys(pr.getProperties()).forEach(function (k) { if (k.indexOf('S_') === 0) pr.deleteProperty(k); });
  Logger.log('Registro de sesiones borrado.');
}
