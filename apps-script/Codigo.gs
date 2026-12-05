/**
 * Inventario 2026 · Dentalab — Apps Script
 *
 * Hace de intermediario entre la app y el Drive:
 *  - lee el archivo "Datos" (artículos, nombres, encargados, vencimientos, ubicaciones y sectores)
 *  - crea o actualiza una planilla por sesión en la carpeta del depósito que corresponda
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
    if (p.accion === 'guardar') return json_(guardar_(p));
    return json_({ ok: false, error: 'accion' });
  } catch (err) {
    return json_({ ok: false, error: 'interno', detalle: String((err && err.message) || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Lectura de "Datos" ----------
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

  // Articulos: columnas detectadas por el encabezado de la fila 1 (SKU, Nombre y, si existe, Marca).
  // Sin encabezado reconocible: A = SKU, B = Nombre, C = Marca.
  var articulos = [];
  var ha = ss.getSheetByName('Articulos');
  if (ha && ha.getLastRow() > 0) {
    var nc = Math.max(3, ha.getLastColumn());
    var valores = ha.getRange(1, 1, ha.getLastRow(), nc).getDisplayValues();
    var cab = valores[0].map(function (v) { return String(v).trim().toLowerCase(); });
    var cSku = cab.indexOf('sku'), cNom = cab.indexOf('nombre'), cMarca = cab.indexOf('marca');
    var conEncabezado = cSku >= 0 && cNom >= 0;
    if (!conEncabezado) { cSku = 0; cNom = 1; cMarca = 2; }
    valores.forEach(function (r, i) {
      if (i === 0 && conEncabezado) return;
      var sku = String(r[cSku]).trim(), nombre = String(r[cNom]).trim();
      if (!sku || !nombre) return;
      var marca = cMarca >= 0 ? String(r[cMarca] || '').trim() : '';
      articulos.push(marca ? [sku, nombre, marca] : [sku, nombre]);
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

// ---------- Guardado de una sesión ----------
function limpiar_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '-').replace(/[^A-Za-z0-9_.-]/g, '').replace(/-+/g, '-');
}

function guardar_(p) {
  var s = p.sesion || {};
  var regs = p.registros || [];
  var estado = p.estado === 'PARCIAL' ? 'PARCIAL' : 'FINALIZADA';
  if (!/^\d{8}-\d{4}-[0-9a-f]{6}$/.test(String(s.id || ''))) return { ok: false, error: 'sesion' };

  var deposito = UBICACIONES[s.ubicacion] || '';
  var carpeta = DriveApp.getFolderById(deposito ? CARPETAS[deposito] : CARPETA_PRINCIPAL);
  var nombre = (estado === 'PARCIAL' ? 'PARCIAL_' : '') +
    limpiar_('inventario_' + s.ubicacion + '_' + s.sector + '_' + s.persona + '_' + s.id);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // Un solo archivo por sesión: si ya existe (respaldo previo, reintento o sector reabierto) se actualiza
    var ss = null;
    var it = carpeta.searchFiles("title contains '" + s.id + "' and trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'");
    if (it.hasNext()) {
      ss = SpreadsheetApp.openById(it.next().getId());
    } else {
      ss = SpreadsheetApp.create(nombre);
      DriveApp.getFileById(ss.getId()).moveTo(carpeta);
    }
    ss.rename(nombre);

    var hoja = ss.getSheets()[0];
    hoja.setName('Inventario');
    hoja.setFrozenRows(0);
    hoja.clear();

    var cab = [
      ['Persona', s.persona || ''],
      ['Ubicación', s.ubicacion || ''],
      ['Sector', s.sector || ''],
      ['Encargado', s.encargado || ''],
      ['Fecha de inicio', s.inicio || ''],
      ['Fecha de cierre', estado === 'PARCIAL' ? '' : (s.cierre || '')],
      ['ID de sesión', s.id],
      ['Estado', estado]
    ];
    hoja.getRange(1, 1, cab.length, 2).setNumberFormat('@').setValues(cab);
    hoja.getRange(10, 1, 1, 5).setValues([['SKU', 'Nombre', 'Cantidad', 'Observaciones', 'Vencimiento/Nro. de Serie']]);

    if (regs.length) {
      var filas = regs.map(function (r) {
        return [String(r.sku || ''), String(r.nombre || ''), Number(r.cantidad) || 0, String(r.obs || ''), String(r.venc || '')];
      });
      hoja.getRange(11, 1, filas.length, 2).setNumberFormat('@');   // SKU como texto (conserva ceros)
      hoja.getRange(11, 3, filas.length, 1).setNumberFormat('0');
      hoja.getRange(11, 4, filas.length, 2).setNumberFormat('@');
      hoja.getRange(11, 1, filas.length, 5).setValues(filas);
    }

    hoja.getRange(1, 1, cab.length, 1).setFontWeight('bold');
    hoja.getRange(10, 1, 1, 5).setFontWeight('bold');
    hoja.setFrozenRows(10);
    hoja.setColumnWidth(1, 130);
    hoja.setColumnWidth(2, 380);
    hoja.setColumnWidth(3, 80);
    hoja.setColumnWidth(4, 260);
    hoja.setColumnWidth(5, 220);
    SpreadsheetApp.flush();

    return { ok: true, url: ss.getUrl(), nombre: nombre, carpeta: deposito || 'Diciembre 2026' };
  } finally {
    lock.releaseLock();
  }
}

// ---------- Prueba manual desde el editor ----------
// Ejecutar esta función una vez para dar los permisos y comprobar que lee "Datos".
function probar() {
  var d = leerDatos_();
  Logger.log('Artículos: ' + d.articulos.length + ' · con marca: ' + d.articulos.filter(function (a) { return a[2]; }).length);
  Logger.log('Nombres: ' + d.nombres.length + ' · Encargados: ' + d.encargados.length + ' · Vencimientos: ' + d.vencimientos.length);
  d.ubicaciones.forEach(function (u) {
    Logger.log(u.nombre + ' → ' + (u.deposito || 'SIN CARPETA ASIGNADA') + ' · ' + u.sectores.length + ' sectores');
  });
  Object.keys(CARPETAS).forEach(function (k) { Logger.log(k + ': ' + DriveApp.getFolderById(CARPETAS[k]).getName()); });
  Logger.log('Clave configurada: ' + (PropertiesService.getScriptProperties().getProperty('CLAVE') ? 'sí' : 'NO'));
}
