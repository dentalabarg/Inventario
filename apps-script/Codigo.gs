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
 * Las claves no van en este código: se guardan en Configuración del proyecto > Propiedades de script:
 *  - CLAVE: la del inventario (la que usa cada celular)
 *  - CLAVE_ADMIN: la de administrador (reabrir un sector finalizado y panel de administrador)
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

// Fotos de los artículos (solo para reconocerlos en la app; no van a las planillas del inventario)
var IMAGENES_ID = '1ynB-MEI1m435xBuCsAgXuxTOj0hwg6QZiChXrd90Wt0';   // "Imagenes (inventario)": SKU, Link, Imagen, Estado, Huella
var IMAGENES_BASE = 'https://dentalab.com.ar/images/virtuemart/product/';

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
    if (p.accion === 'estado') return json_({ ok: true, sesiones: publico_(leerRegistro_()), eliminadas: leerEliminadas_() });
    if (p.accion === 'iniciar') return json_(conLock_(function () { return iniciar_(p); }));
    if (p.accion === 'guardar') return json_(guardar_(p));
    if (p.accion === 'ver') return json_(ver_(p));
    if (p.accion === 'verificar') return json_(verificar_(p));
    if (p.accion === 'imagenes') return json_(leerImagenes_());
    if (p.accion === 'eliminar') return json_(conLock_(function () { return eliminar_(p); }));

    // Acciones que piden la clave de administrador
    var errAdmin = verificarAdmin_(p);
    if (p.accion === 'admin' || p.accion === 'reabrir' || p.accion === 'cerrar' || p.accion === 'eliminar_admin') {
      if (errAdmin) return json_({ ok: false, error: errAdmin });
    }
    if (p.accion === 'admin') return json_({ ok: true, sesiones: publico_(leerRegistro_()) });
    if (p.accion === 'reabrir') return json_(conLock_(function () { return reabrir_(p); }));
    if (p.accion === 'cerrar') return json_(conLock_(function () { return cerrar_(p); }));
    if (p.accion === 'eliminar_admin') return json_(conLock_(function () { return eliminar_(p); }));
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

function verificarAdmin_(p) {
  var c = PropertiesService.getScriptProperties().getProperty('CLAVE_ADMIN');
  if (!c) return 'sin_clave_admin';
  if (String(p.claveAdmin || '') !== c) return 'clave_admin';
  return '';
}
function ahora_() { return new Date().toISOString(); }
function fechaHora_() { return Utilities.formatDate(new Date(), ZONA, 'dd-MM-yyyy HH:mm'); }
function leerEliminadas_() {
  return Object.keys(PropertiesService.getScriptProperties().getProperties())
    .filter(function (k) { return k.indexOf('D_') === 0; }).map(function (k) { return k.slice(2); });
}

function leerRegistro_() {
  var props = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(props).filter(function (k) { return k.indexOf('S_') === 0; }).map(function (k) {
    try { return JSON.parse(props[k]); } catch (e) { return null; }
  }).filter(function (r) { return r; });
}
/* Lo que se manda a los celulares: sin la lista interna de SKU a corregir del control final */
function publico_(lista) {
  return lista.map(function (r) { var c = {}; Object.keys(r).forEach(function (k) { if (k !== 'precarga') c[k] = r[k]; }); return c; });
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
  return otras.filter(function (r) { return r.tipo !== 'final'; })
    .reduce(function (m, r) { return Math.max(m, Number(r.control) || 1); }, 0) + 1;
}
function finalDe_(otras) { return otras.filter(function (r) { return r.tipo === 'final'; })[0] || null; }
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
  if (abierta) return { ok: false, error: 'en_curso', id: abierta.id, personas: abierta.personas, inicio: abierta.inicio };
  if (p.final) return iniciarFinal_(s, otras);
  var hechos = otras.filter(function (r) { return r.estado === 'FINALIZADA' && r.tipo !== 'final'; }).length;
  if (hechos > 0 && !p.confirmar) {
    var fin = finalDe_(otras);
    return { ok: false, error: 'ya_controlado', controles: hechos, conciliacion: conciliado_(s.ubicacion, s.sector, true),
             final: fin ? { id: fin.id, estado: fin.estado, personas: fin.personas, inicio: fin.inicio, cierre: fin.cierre || '' } : null };
  }
  // con conciliación ya no se hacen controles comunes (solo el control final)
  if (hechos > 0 && conciliado_(s.ubicacion, s.sector)) return { ok: false, error: 'conciliado' };
  var control = siguienteControl_(otras);
  var r = { id: s.id, ubicacion: s.ubicacion, sector: s.sector, personas: personasDe_(s), encargado: s.encargado || '',
            inicio: s.inicio || '', control: control, estado: 'EN CURSO', archivo: '', filas: 0, actualizado: ahora_() };
  var res = escribirPlanilla_(r, s, [], 'PARCIAL');
  r.archivo = res.archivoId;
  escribirSesion_(r);
  return { ok: true, control: control, url: res.url, carpeta: res.carpeta };
}

/* Control final: recuento de los artículos con diferencias de la conciliación del sector.
   Uno solo por sector (en curso o finalizado). Su planilla va a <depósito> > Conciliacion > Correcciones. */
function iniciarFinal_(s, otras) {
  var fin = finalDe_(otras);
  if (fin) return { ok: false, error: 'final_existe', id: fin.id, estado: fin.estado, personas: fin.personas, inicio: fin.inicio, cierre: fin.cierre || '' };
  var conc = buscarConciliacion_(s.ubicacion, s.sector);
  if (!conc) return { ok: false, error: 'sin_conciliacion' };
  var precarga = leerPrecarga_(conc);
  var r = { id: s.id, ubicacion: s.ubicacion, sector: s.sector, personas: personasDe_(s), encargado: s.encargado || '',
            inicio: s.inicio || '', control: 0, tipo: 'final', estado: 'EN CURSO', archivo: '', filas: 0, actualizado: ahora_(),
            precarga: precarga.map(function (x) { return x.sku; }), faltan: precarga.length };
  var res = escribirPlanilla_(r, s, [], 'PARCIAL');
  r.archivo = res.archivoId;
  escribirSesion_(r);
  return { ok: true, control: 0, tipo: 'final', precarga: precarga, url: res.url, carpeta: res.carpeta };
}

/* Carpeta "Conciliacion" del depósito de la ubicación (null si no existe) */
function carpetaConciliacion_(ubicacion) {
  var deposito = UBICACIONES[ubicacion] || '';
  if (!deposito) return null;
  var it = DriveApp.getFolderById(CARPETAS[deposito]).getFoldersByName('Conciliacion');
  return it.hasNext() ? it.next() : null;
}
/* Carpeta "Correcciones" dentro de "Conciliacion" (se crea si falta) */
function carpetaCorrecciones_(ubicacion) {
  var conc = carpetaConciliacion_(ubicacion);
  if (!conc) {
    var deposito = UBICACIONES[ubicacion] || '';
    conc = DriveApp.getFolderById(deposito ? CARPETAS[deposito] : CARPETA_PRINCIPAL).createFolder('Conciliacion');
  }
  var it = conc.getFoldersByName('Correcciones');
  return it.hasNext() ? it.next() : conc.createFolder('Correcciones');
}

/* Archivo "Conc. <sector>" de la ubicación. La fila 1 dice "Conciliación <sector>, <ubicación>": se usa para no
   confundir sectores con el mismo nombre en dos ubicaciones del mismo depósito. */
function buscarConciliacion_(ubicacion, sector) {
  var carpeta = carpetaConciliacion_(ubicacion);
  if (!carpeta) return null;
  var buscado = sinTildes_(sector).trim().toLowerCase();
  var it = carpeta.getFilesByType(MimeType.GOOGLE_SHEETS), candidatos = [];
  while (it.hasNext()) {
    var f = it.next();
    var m = f.getName().match(/^\s*conc\.?\s*(.+?)\s*$/i);
    if (m && sinTildes_(m[1]).toLowerCase() === buscado) candidatos.push(f);
  }
  var ubi = sinTildes_(ubicacion).toLowerCase();
  for (var i = 0; i < candidatos.length; i++) {
    var ss = SpreadsheetApp.openById(candidatos[i].getId());
    var titulo = sinTildes_(ss.getSheets()[0].getRange(1, 1).getDisplayValue()).toLowerCase();
    var t = titulo.match(/,\s*(.+)$/);
    if (!t || t[1].trim() === ubi) return ss;   // sin ubicación en el título: se toma por el nombre
  }
  return null;
}

/* Artículos a recontar en el control final, en el orden de la conciliación:
   diferencia de cantidad (o "Recontar"), "Revisar serie" y los que figuran solo en un conteo parcial. */
function leerPrecarga_(ss) {
  var hoja = ss.getSheets()[0];
  var n = hoja.getLastRow();
  if (n < 2) return [];
  var v = hoja.getRange(1, 1, n, 10).getDisplayValues();
  var cab = -1;
  for (var i = 0; i < v.length; i++) { if (String(v[i][0]).trim().toUpperCase() === 'SKU') { cab = i; break; } }
  if (cab < 0) return [];
  var res = [], vistos = {};
  for (var j = cab + 1; j < v.length; j++) {
    var f = v[j], sku = String(f[0]).trim();
    if (!sku) continue;
    var orig = Number(String(f[2]).replace(',', '.')) || 0, ctrl = Number(String(f[3]).replace(',', '.')) || 0;
    var que = sinTildes_(f[8]).toLowerCase();
    var va = orig !== ctrl || que.indexOf('recontar') >= 0 || que.indexOf('revisar serie') >= 0 || que.indexOf('parcial') >= 0;
    if (!va) continue;
    var clave = sku.toUpperCase().replace(/\s+/g, '');
    if (vistos[clave]) continue;
    vistos[clave] = 1;
    res.push({ sku: clave, nombre: String(f[1]).trim(), pista: pistaCruce_(f[9]) });
  }
  return res;
}
/* De la nota "Posible código cambiado con X (original 5, control 1) y Y (...)" deja solo los códigos */
function pistaCruce_(nota) {
  var m = String(nota || '').match(/c[oó]digo cambiado con\s+([^:\n]+)/i);
  if (!m) return '';
  var codigos = m[1].replace(/\([^)]*\)/g, ' ').split(/\s+y\s+|,/).map(function (x) { return x.trim(); }).filter(function (x) { return x; });
  return codigos.length ? 'Puede estar cruzado con ' + codigos.join(' y ') : '';
}

/* Se llama con cada cambio (sincronización en línea). La planilla de la sesión se escribe sin bloquear a los
   demás equipos: el lock solo protege el registro. La app manda los cambios de una sesión de a uno. */
function guardar_(p) {
  var s = p.sesion || {};
  if (!idValido_(s.id)) return { ok: false, error: 'sesion' };
  // control común de un sector que ya tiene conciliación: se cierra con lo que tiene el Drive y no se sigue cargando
  if (s.tipo !== 'final') {
    var bloqueo = bloqueoPorConciliacion_(s.id);
    if (bloqueo) return bloqueo;
  }
  var estado = p.estado === 'PARCIAL' ? 'PARCIAL' : 'FINALIZADA';
  var regs = p.registros || [];
  var r = conLock_(function () {
    var x = leerSesion_(s.id);
    if (!x && PropertiesService.getScriptProperties().getProperty('D_' + s.id)) return { error: 'eliminado' };
    if (x && x.estado === 'FINALIZADA' && x.cerradoAdmin) return { error: 'cerrado', cierre: x.cierre || '' };
    if (!x) {   // sesión empezada antes de este registro: se agrega con el control que le toca
      x = s.tipo === 'final'
        ? { id: s.id, ubicacion: s.ubicacion, sector: s.sector, inicio: s.inicio || '', control: 0, tipo: 'final', archivo: '' }
        : { id: s.id, ubicacion: s.ubicacion, sector: s.sector, inicio: s.inicio || '', control: Number(s.control) || siguienteControl_(delMismoSector_(s)), archivo: '' };
    }
    x.personas = personasDe_(s);
    x.encargado = s.encargado || '';
    x.estado = estado === 'PARCIAL' ? 'EN CURSO' : 'FINALIZADA';
    if (estado !== 'PARCIAL') x.cierre = s.cierre || fechaHora_();
    x.filas = regs.length;
    if (x.tipo === 'final' && x.precarga) x.faltan = faltanCorregir_(x.precarga, regs.map(function (g) { return g.sku; }));
    x.actualizado = ahora_();
    escribirSesion_(x);
    return x;
  });
  if (r.error) return { ok: false, error: r.error, cierre: r.cierre || '' };
  var res = escribirPlanilla_(r, s, regs, estado);
  if (r.archivo !== res.archivoId) {
    conLock_(function () { var x = leerSesion_(s.id) || r; x.archivo = res.archivoId; escribirSesion_(x); });
  }
  return { ok: true, url: res.url, nombre: res.nombre, carpeta: res.carpeta, control: r.control, filas: regs.length };
}

/* ---------- Sectores con conciliación ----------
   Si el sector ya tiene su archivo "Conc." no se puede seguir, reabrir ni empezar un control común. */
function conciliado_(ubicacion, sector, fresco) {
  var cache = CacheService.getScriptCache(), k = 'conc|' + ubicacion + '|' + sector;
  if (!fresco) { var v = cache.get(k); if (v !== null) return v === '1'; }
  var si = !!buscarConciliacion_(ubicacion, sector);
  cache.put(k, si ? '1' : '0', 300);   // se vuelve a mirar el Drive cada 5 minutos como máximo
  return si;
}
/* Devuelve el error 'conciliado' (y cierra el control si seguía en curso) o null si se puede seguir */
function bloqueoPorConciliacion_(id) {
  var r = leerSesion_(id);
  if (!r || r.tipo === 'final') return null;
  if (r.cerradoConc) return { ok: false, error: 'conciliado', cierre: r.cierre || '' };
  if (r.estado !== 'EN CURSO' || !conciliado_(r.ubicacion, r.sector)) return null;
  var cierre = conLock_(function () {
    var x = leerSesion_(id);
    if (!x || x.estado !== 'EN CURSO') return x ? x.cierre || '' : '';
    x.estado = 'FINALIZADA'; x.cerradoConc = true; x.cierre = fechaHora_(); x.actualizado = ahora_();
    escribirSesion_(x);
    return x.cierre;
  });
  var x = leerSesion_(id);
  var ss = x ? abrirArchivo_(x) : null;
  if (ss) {
    var hoja = ss.getSheets()[0];
    hoja.getRange(7, 2).setValue(cierre);
    hoja.getRange(9, 2).setValue('FINALIZADA');
    hoja.getRange(9, 3).setValue('Cerrado: el sector ya tiene conciliación');
    ss.rename(ss.getName().replace(/^(PARCIAL|EnCurso)[_ ]/, ''));
  }
  return { ok: false, error: 'conciliado', cierre: cierre };
}
/* Antes de continuar un sector en curso desde el celular */
function verificar_(p) {
  if (!idValido_(p.id)) return { ok: false, error: 'sesion' };
  if (!leerSesion_(p.id) && PropertiesService.getScriptProperties().getProperty('D_' + p.id)) return { ok: false, error: 'eliminado' };
  return bloqueoPorConciliacion_(p.id) || { ok: true };
}

/* Cierre por el administrador (por ejemplo, si quien lo cargaba no vino). El celular que lo tenía abierto
   recibe "cerrado" en su próximo guardado y deja de cargar. */
function cerrar_(p) {
  var r = leerSesion_(p.id);
  if (!r) return { ok: false, error: 'no_existe' };
  if (r.estado === 'FINALIZADA') return { ok: true, yaCerrado: true };
  // un control final no se cierra mientras queden artículos de la conciliación sin cantidad en su planilla
  if (r.tipo === 'final') {
    var faltan = faltanEnPlanilla_(r);
    if (faltan > 0) {
      r.faltan = faltan; escribirSesion_(r);
      return { ok: false, error: 'faltan_corregir', faltan: faltan };
    }
  }
  r.estado = 'FINALIZADA';
  r.cerradoAdmin = true;
  r.cierre = fechaHora_();
  r.actualizado = ahora_();
  escribirSesion_(r);
  var ss = abrirArchivo_(r);
  if (ss) {
    var hoja = ss.getSheets()[0];
    hoja.getRange(7, 2).setValue(r.cierre);
    hoja.getRange(9, 2).setValue('FINALIZADA');
    hoja.getRange(9, 3).setValue('Cerrado por el administrador');
    ss.rename(ss.getName().replace(/^(PARCIAL|EnCurso)[_ ]/, ''));
  }
  return { ok: true };
}

/* Cuántos SKU de la conciliación todavía no tienen fila cargada */
function faltanCorregir_(precarga, skus) {
  var hay = {};
  skus.forEach(function (k) { hay[String(k || '').toUpperCase().replace(/\s+/g, '')] = 1; });
  return precarga.filter(function (k) { return !hay[k]; }).length;
}
function faltanEnPlanilla_(r) {
  var precarga = r.precarga;
  if (!precarga) {   // control final empezado antes de guardar la lista en el registro: se lee la conciliación
    var conc = buscarConciliacion_(r.ubicacion, r.sector);
    precarga = conc ? leerPrecarga_(conc).map(function (x) { return x.sku; }) : [];
  }
  if (!precarga.length) return 0;
  var skus = [], ss = abrirArchivo_(r);
  if (ss) {
    var hoja = ss.getSheets()[0], n = hoja.getLastRow() - 11;
    if (n > 0) skus = hoja.getRange(12, 1, n, 1).getDisplayValues().map(function (f) { return f[0]; });
  }
  return faltanCorregir_(precarga, skus);
}

/* Ver un sector (solo lectura): lo que tiene su planilla del Drive */
function ver_(p) {
  var r = leerSesion_(p.id);
  if (!r) return { ok: false, error: 'no_existe' };
  var filas = [];
  var ss = abrirArchivo_(r);
  if (ss) {
    var hoja = ss.getSheets()[0];
    var n = hoja.getLastRow() - 11;
    if (n > 0) {
      filas = hoja.getRange(12, 1, n, 6).getDisplayValues().filter(function (f) { return String(f[0]).trim(); }).map(function (f) {
        return { sku: f[0], nombre: f[1], cantidad: Number(f[2]) || 0, obs: f[3], venc: f[4], serie: f[5] };
      });
    }
  }
  return { ok: true, sesion: r, filas: filas };
}

function abrirArchivo_(r) {
  try {
    if (r.archivo && !DriveApp.getFileById(r.archivo).isTrashed()) return SpreadsheetApp.openById(r.archivo);
  } catch (e) { /* sigue buscando */ }
  var f = r.tipo === 'final' ? buscarCorreccion_(r) : buscarControl_(carpetaDe_(r.ubicacion), r);
  return f ? SpreadsheetApp.openById(f.getId()) : null;
}
/* Planilla de un control final por su nombre ("[EnCurso ]Correccion <sector> ..." o el formato viejo con "_") */
function buscarCorreccion_(r) {
  var conc = carpetaConciliacion_(r.ubicacion);
  if (!conc) return null;
  var fs = conc.getFoldersByName('Correcciones');
  if (!fs.hasNext()) return null;
  var nuevo = 'Correccion ' + nombreLimpio_(r.sector) + ' ', viejo = 'Correccion_' + limpiar_(r.sector) + '_';
  var it = fs.next().getFilesByType(MimeType.GOOGLE_SHEETS);
  while (it.hasNext()) {
    var f = it.next(), n = sinPrefijo_(f.getName());
    if (n.indexOf(nuevo) === 0 || n.indexOf(viejo) === 0) return f;
  }
  return null;
}
/* Planilla de un control común por su nombre ("[EnCurso ]<sector> control <n> ...") o, si es de antes, por su ID en el nombre */
function buscarControl_(carpeta, r) {
  var inicio = nombreLimpio_(r.sector) + ' control ' + (Number(r.control) || 1) + ' ';
  var it = carpeta.searchFiles("(title contains '" + r.id + "' or title contains '" + inicio.trim().replace(/'/g, "\\'") + "') and trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'");
  while (it.hasNext()) {
    var f = it.next(), n = f.getName();
    if (n.indexOf(r.id) >= 0 || sinPrefijo_(n).indexOf(inicio) === 0) return f;
  }
  return null;
}
function sinPrefijo_(n) { return String(n || '').replace(/^(EnCurso|PARCIAL)[_ ]/, ''); }
/* Texto para un nombre de archivo: con tildes y espacios, sin barras ni espacios dobles */
function nombreLimpio_(t) { return String(t || '').replace(/[\/\\]/g, '-').replace(/\s+/g, ' ').trim(); }
/* Nombre de la planilla de una sesión: "P2 control 1 Juan Pablo - Vanesa" · "Correccion M1 Juan Pablo - Vanesa" */
function nombreArchivo_(r, personas, estado) {
  var quienes = personas.map(nombreLimpio_).join(' - ');
  if (quienes.length > 80) quienes = quienes.slice(0, 80).trim();
  var base = r.tipo === 'final'
    ? 'Correccion ' + nombreLimpio_(r.sector) + ' ' + quienes
    : nombreLimpio_(r.sector) + ' control ' + (Number(r.control) || 1) + ' ' + quienes;
  return (estado === 'PARCIAL' ? 'EnCurso ' : '') + base.trim();
}

function reabrir_(p) {
  var r = leerSesion_(p.id);
  if (!r) return { ok: true };   // sesión vieja sin registro
  if (r.tipo !== 'final' && conciliado_(r.ubicacion, r.sector, true)) return { ok: false, error: 'conciliado' };
  var abierta = enCurso_(delMismoSector_(r));
  if (abierta) return { ok: false, error: 'en_curso', id: abierta.id, personas: abierta.personas, inicio: abierta.inicio };
  r.estado = 'EN CURSO';
  r.cerradoAdmin = false;
  r.cierre = '';
  r.actualizado = ahora_();
  escribirSesion_(r);
  return { ok: true };
}

/* Eliminar una sesión: borra su archivo del Drive (a la papelera) y su registro */
function eliminar_(p) {
  if (!idValido_(p.id)) return { ok: false, error: 'sesion' };
  var r = leerSesion_(p.id);
  var archivo = null;
  try { if (r && r.archivo) archivo = DriveApp.getFileById(r.archivo); } catch (e) { archivo = null; }
  if (!archivo && r && r.tipo === 'final') archivo = buscarCorreccion_(r);
  else if (!archivo && r) archivo = buscarControl_(carpetaDe_(r.ubicacion), r);
  if (archivo) archivo.setTrashed(true);
  PropertiesService.getScriptProperties().deleteProperty('S_' + p.id);
  // marca para que el celular que lo tenía abierto se entere y no lo vuelva a crear
  PropertiesService.getScriptProperties().setProperty('D_' + p.id, ahora_());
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
function textoControl_(n, tipo) { return tipo === 'final' ? 'Control final' : (Number(n) || 1) + '° control'; }

/* r: registro (control, archivo) · s: datos de la sesión que manda la app · regs: artículos */
function escribirPlanilla_(r, s, regs, estado) {
  var deposito = UBICACIONES[s.ubicacion] || '';
  var esFinal = r.tipo === 'final';
  var carpeta = esFinal ? carpetaCorrecciones_(s.ubicacion) : carpetaDe_(s.ubicacion);
  var personas = personasDe_(s);
  var nombre = nombreArchivo_({ tipo: r.tipo, sector: s.sector, control: r.control }, personas, estado);

  // Un solo archivo por sesión: si ya existe se actualiza
  var ss = null;
  try { if (r.archivo) { var f = DriveApp.getFileById(r.archivo); if (!f.isTrashed()) ss = SpreadsheetApp.openById(r.archivo); } } catch (e) { ss = null; }
  if (!ss && esFinal) {
    var fc = buscarCorreccion_(r);
    if (fc) ss = SpreadsheetApp.openById(fc.getId());
  } else if (!ss) {
    var fn = buscarControl_(carpeta, { id: s.id, sector: s.sector, control: r.control });
    if (fn) ss = SpreadsheetApp.openById(fn.getId());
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
    ['Control', textoControl_(r.control, r.tipo)],
    ['Encargado', s.encargado || ''],
    ['Fecha de inicio', s.inicio || ''],
    ['Fecha de cierre', estado === 'PARCIAL' ? '' : (s.cierre || '')],
    ['ID de sesión', s.id],
    ['Estado', estado]
  ];
  hoja.getRange(1, 1, cab.length, 2).setNumberFormat('@').setValues(cab);
  hoja.getRange(11, 1, 1, 6).setValues([['SKU', 'Nombre', 'Cantidad', 'Observaciones', 'Vencimiento', 'Nro. de serie']]);

  if (regs.length) {
    var filas = regs.map(function (x) {
      return [String(x.sku || ''), String(x.nombre || ''), Number(x.cantidad) || 0, String(x.obs || ''), String(x.venc || ''), String(x.serie || '')];
    });
    hoja.getRange(12, 1, filas.length, 2).setNumberFormat('@');   // SKU como texto (conserva ceros)
    hoja.getRange(12, 3, filas.length, 1).setNumberFormat('0');
    hoja.getRange(12, 4, filas.length, 3).setNumberFormat('@');
    hoja.getRange(12, 1, filas.length, 6).setValues(filas);
  }

  hoja.getRange(1, 1, cab.length, 1).setFontWeight('bold');
  hoja.getRange(11, 1, 1, 6).setFontWeight('bold');
  hoja.setFrozenRows(11);
  hoja.setColumnWidth(1, 130);
  hoja.setColumnWidth(2, 380);
  hoja.setColumnWidth(3, 80);
  hoja.setColumnWidth(4, 260);
  hoja.setColumnWidth(5, 220);
  hoja.setColumnWidth(6, 180);
  SpreadsheetApp.flush();

  return { archivoId: ss.getId(), url: ss.getUrl(), nombre: nombre,
           carpeta: esFinal ? (deposito || 'Diciembre 2026') + ' › Conciliacion › Correcciones' : (deposito || 'Diciembre 2026') };
}

// ---------- Fotos de los artículos ----------
/* Para la app: { base, mapa: { SKU: archivo } } solo con las fotos verdaderas (estado "ok") */
function leerImagenes_() {
  var hoja = SpreadsheetApp.openById(IMAGENES_ID).getSheets()[0];
  var n = hoja.getLastRow() - 1;
  var mapa = {};
  if (n > 0) {
    hoja.getRange(2, 1, n, 4).getDisplayValues().forEach(function (r) {
      var sku = String(r[0]).trim().toUpperCase().replace(/\s+/g, ''), img = String(r[2]).trim();
      if (!sku || !img || r[3] !== 'ok') return;
      mapa[sku] = img.indexOf(IMAGENES_BASE) === 0 ? img.slice(IMAGENES_BASE.length) : img;
    });
  }
  return { ok: true, base: IMAGENES_BASE, mapa: mapa };
}

/* ===== Leer el catálogo desde la web (recomendado) =====
   Recorre los listados de todas las categorías de https://dentalab.com.ar/productos.html y de TODAS sus
   subcategorías (a cualquier profundidad: el listado de una categoría no incluye los productos de sus
   subcategorías), 400 productos por página, y arma de nuevo la planilla "Imagenes (inventario)" con SKU, Link
   y la foto de cada producto publicado.
   Las fotos que ya estaban revisadas y no cambiaron conservan su estado y su huella (así la app las sigue
   mostrando mientras corre); solo se calcula la huella de las nuevas.
   Ejecutar leerCatalogoWeb una vez: sigue sola (en tandas) hasta terminar. */
var WEB = 'https://dentalab.com.ar';

function leerCatalogoWeb() {
  var inicio = Date.now();
  borrarDisparadores_('buscarImagenes');
  borrarDisparadores_('completarHuellas');
  var raiz = categoriasWeb_();
  Logger.log('Categorías principales: ' + raiz.length);
  var productos = {}, orden = [];
  var guardar = function (lista) {
    lista.forEach(function (x) { if (!productos[x.sku]) { productos[x.sku] = x; orden.push(x.sku); } });
  };
  // cola de páginas: { url, nivel0 } · vistas: rutas ya encoladas
  var vistas = {}, cola = [], categorias = 0, paginasExtra = 0, errores = 0;
  raiz.forEach(function (u) { var k = rutaWeb_(u); if (!vistas[k]) { vistas[k] = 1; cola.push({ url: u, nivel0: true }); } });
  while (cola.length) {
    if (Date.now() - inicio > 5 * 60 * 1000) {
      Logger.log('Se cortó por tiempo antes de terminar: la planilla NO se modificó. Volver a ejecutar leerCatalogoWeb.');
      return;
    }
    var lote = cola.splice(0, 15);
    var resps = UrlFetchApp.fetchAll(lote.map(function (x) {
      return { url: urlSegura_(x.url + (x.url.indexOf('?') < 0 ? '?' : '&') + 'limit=400'), muteHttpExceptions: true };
    }));
    resps.forEach(function (resp, i) {
      var pag = lote[i];
      if (resp.getResponseCode() !== 200) { errores++; Logger.log('No se pudo leer ' + pag.url + ' (' + resp.getResponseCode() + ')'); return; }
      var html = resp.getContentText();
      var tot = html.match(/Resultados\s+\d+\s*-\s*\d+\s+de\s+(\d+)/i);
      var lista = (tot || pag.nivel0) ? productosDeListado_(html) : [];
      guardar(lista);
      if (pag.pagina) return;   // las páginas 2, 3... no agregan subcategorías nuevas
      categorias++;
      // páginas siguientes de esta categoría
      var total = tot ? Number(tot[1]) : 0;
      for (var desde = 401; desde <= total; desde += 400) {
        paginasExtra++;
        cola.push({ url: pag.url.replace(/\.html$/, '') + '/results,' + desde + '-' + (desde + 399) + '.html', pagina: true });
      }
      // subcategorías: links "hijos directos" de esta categoría que no son productos de su listado
      var deProductos = {};
      lista.forEach(function (x) { deProductos[rutaWeb_(x.link)] = 1; });
      subcategoriasWeb_(html, pag.url).forEach(function (u) {
        var k = rutaWeb_(u);
        if (vistas[k] || deProductos[k]) return;
        vistas[k] = 1;
        cola.push({ url: u });
      });
    });
  }
  Logger.log('Categorías y subcategorías leídas: ' + categorias + ' · páginas extra: ' + paginasExtra + ' · errores: ' + errores);
  Logger.log('Productos publicados encontrados: ' + orden.length);
  if (!orden.length) { Logger.log('No se encontró ningún producto: la planilla no se modifica.'); return; }

  // se conserva lo ya revisado de las fotos que no cambiaron
  var hoja = SpreadsheetApp.openById(IMAGENES_ID).getSheets()[0];
  var previo = {}, n = hoja.getLastRow() - 1;
  if (n > 0) {
    hoja.getRange(2, 1, n, 5).getDisplayValues().forEach(function (r) {
      previo[String(r[0]).trim().toUpperCase()] = { imagen: r[2], estado: r[3], huella: r[4] };
    });
  }
  var nuevos = 0;
  var filas = orden.map(function (sku) {
    var x = productos[sku], v = previo[sku];
    if (!x.imagen) return [sku, x.link, '', 'sin imagen', ''];
    if (v && v.imagen === x.imagen && v.huella && (v.estado === 'ok' || v.estado === 'sin imagen')) return [sku, x.link, x.imagen, 'ok', v.huella];   // marcarGenerica_ vuelve a decidir al final
    nuevos++;
    return [sku, x.link, x.imagen, '', ''];
  });
  Logger.log('Fotos ya revisadas que se conservan: ' + (orden.length - nuevos) + ' · fotos nuevas a revisar: ' + nuevos);
  hoja.clearContents();
  hoja.getRange(1, 1, 1, 5).setValues([['SKU', 'Link', 'Imagen', 'Estado', 'Huella']]);
  hoja.getRange(2, 1, filas.length, 1).setNumberFormat('@');
  hoja.getRange(2, 1, filas.length, 5).setValues(filas);
  SpreadsheetApp.flush();
  completarHuellas();
}

/* Ruta de una URL de la web, para comparar (sin dominio, sin "www", sin parámetros) */
function rutaWeb_(u) {
  var r = String(u || '').replace(/&amp;/g, '&').replace(/^https?:\/\/(www\.)?dentalab\.com\.ar/i, '').replace(/[?#].*$/, '');
  try { r = decodeURI(r); } catch (e) { /* queda como está */ }
  return r.toLowerCase();
}

/* Links a subcategorías: los que cuelgan directamente de la categoría actual (categoria/xxx.html) */
function subcategoriasWeb_(html, urlCategoria) {
  var base = rutaWeb_(urlCategoria).replace(/\.html$/, '') + '/';
  var res = [], vistos = {};
  var re = /href=["']([^"']+\.html)(?:[?#][^"']*)?["']/gi, m;
  while ((m = re.exec(html))) {
    var u = m[1].replace(/&amp;/g, '&');
    var ruta = rutaWeb_(u);
    if (ruta.indexOf(base) !== 0) continue;
    var resto = ruta.slice(base.length);
    if (!resto || resto.indexOf('/') >= 0) continue;                 // solo un nivel más abajo
    if (/^(dirDesc|dirAsc|por,|results,)/i.test(resto)) continue;     // orden y paginación
    if (vistos[ruta]) continue;
    vistos[ruta] = 1;
    res.push(/^https?:/i.test(u) ? u : WEB + (u.charAt(0) === '/' ? '' : '/') + u);
  }
  return res;
}

/* Lista de categorías principales, leída de productos.html */
function categoriasWeb_() {
  var html = UrlFetchApp.fetch(WEB + '/productos.html', { muteHttpExceptions: true }).getContentText();
  var vistas = {}, lista = [];
  var re = /href=["']((?:https?:\/\/dentalab\.com\.ar)?\/productos\/([^\/"'?#]+)\.html)["']/gi, m;
  while ((m = re.exec(html))) {
    var nombre = m[2];
    if (/^(dirDesc|dirAsc|por,|results,)/i.test(nombre)) continue;
    var url = m[1].indexOf('http') === 0 ? m[1] : WEB + m[1];
    if (!vistas[url]) { vistas[url] = 1; lista.push(url); }
  }
  return lista;
}

/* Saca SKU, link y foto de cada producto de una página de listado.
   El HTML se pasa a una secuencia de marcas [[A:link]] [[I:imagen]] y texto; cada "SKU xxx" se asocia
   con el último link de producto y la primera foto de producto de su bloque (la principal). */
function productosDeListado_(html) {
  var cuerpo = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  var t = cuerpo
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi, ' [[A:$1]] ')
    .replace(/<img\b[^>]*?(?:data-src|src)=["']([^"']+)["'][^>]*>/gi, ' [[I:$1]] ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  var res = [];
  var re = /\bSKU\s*:?\s*([A-Za-z0-9][^\s\[<]*)/g, m, desde = 0;
  while ((m = re.exec(t))) {
    if (!/\d/.test(m[1])) continue;   // todos los SKU tienen números (descarta "Ordenar por SKU")
    var bloque = t.slice(desde, m.index);
    desde = re.lastIndex;
    var links = bloque.match(/\[\[A:[^\]]+\]\]/g) || [];
    var link = '';
    for (var i = links.length - 1; i >= 0; i--) {
      var u = links[i].slice(4, -2);
      if (/\/productos\/.+\/.+\.html$/i.test(u) && !/(dirDesc|dirAsc|\/por,|\/results,)/i.test(u)) { link = u; break; }
    }
    if (!link) continue;
    if (link.charAt(0) === '/') link = WEB + link;
    var imgs = bloque.match(/\[\[I:[^\]]+\]\]/g) || [];
    // la primera foto del bloque es la principal (la segunda es la que aparece al pasar el mouse)
    var imagen = '';
    for (var j = 0; j < imgs.length; j++) {
      var src = imgs[j].slice(4, -2);
      if (/virtuemart\/product\//i.test(src) && !/sin-imagen|noimage|no-image/i.test(src)) { imagen = src; break; }
    }
    if (imagen && imagen.charAt(0) === '/') imagen = WEB + imagen;
    res.push({ sku: m[1].trim().toUpperCase(), link: link, imagen: imagen });
  }
  return res;
}

/* Calcula la huella de cada foto (en tandas, se reprograma sola) y al final marca la foto genérica */
function completarHuellas() {
  var inicio = Date.now();
  borrarDisparadores_('completarHuellas');
  var hoja = SpreadsheetApp.openById(IMAGENES_ID).getSheets()[0];
  var n = hoja.getLastRow() - 1;
  if (n < 1) return;
  var datos = hoja.getRange(2, 1, n, 5).getDisplayValues();
  var pend = [];
  datos.forEach(function (r, i) { if (!r[3] && r[2]) pend.push(i); });
  while (pend.length && Date.now() - inicio < 4 * 60 * 1000) {
    var lote = pend.splice(0, 40);
    UrlFetchApp.fetchAll(lote.map(function (i) { return { url: urlSegura_(datos[i][2]), muteHttpExceptions: true }; }))
      .forEach(function (resp, j) {
        var i = lote[j];
        if (resp.getResponseCode() !== 200) { datos[i][3] = 'sin imagen'; return; }
        datos[i][4] = huella_(resp.getContent());
        datos[i][3] = 'ok';
      });
  }
  if (!pend.length) marcarGenerica_(datos);
  hoja.getRange(2, 4, n, 2).setValues(datos.map(function (r) { return [r[3], r[4]]; }));
  SpreadsheetApp.flush();
  var cuenta = {};
  datos.forEach(function (r) { var e = r[3] || 'pendiente'; cuenta[e] = (cuenta[e] || 0) + 1; });
  Logger.log(JSON.stringify(cuenta));
  if (pend.length) {
    ScriptApp.newTrigger('completarHuellas').timeBased().after(60 * 1000).create();
    Logger.log('Faltan ' + pend.length + ' fotos: sigue sola en 1 minuto.');
  } else {
    Logger.log('Terminado.');
  }
}

/* La foto genérica "Imagen en preparación" se reconoce por el nombre del archivo (se descarta al leer la web).
   Por si alguna vez se sube una copia con otro nombre, también se marca como genérica una foto que se repite en
   20 familias de productos distintas o más (familia = SKU sin la variante: 33799-A1 y 33799-A2 son la misma).
   Una foto compartida por las variantes de unos pocos productos (colores, medidas) es una foto real y se muestra. */
function marcarGenerica_(datos) {
  var porHuella = {}, familias = {};
  datos.forEach(function (r) {
    if (r[3] !== 'ok' || !r[4]) return;
    porHuella[r[4]] = (porHuella[r[4]] || 0) + 1;
    familias[r[4]] = familias[r[4]] || {};
    familias[r[4]][String(r[0]).split('-')[0]] = 1;
  });
  var top = Object.keys(porHuella).sort(function (a, b) { return porHuella[b] - porHuella[a]; });
  top.slice(0, 5).forEach(function (h) {
    var ej = datos.filter(function (r) { return r[4] === h; }).slice(0, 3).map(function (r) { return r[0]; });
    Logger.log('Foto repetida ' + porHuella[h] + ' veces en ' + Object.keys(familias[h]).length + ' familias (ej.: ' + ej.join(', ') + ')');
  });
  top.forEach(function (h) {
    if (Object.keys(familias[h]).length < 20) return;
    datos.forEach(function (r) { if (r[4] === h) r[3] = 'sin imagen'; });
    Logger.log('Marcada como genérica la foto repetida ' + porHuella[h] + ' veces en ' + Object.keys(familias[h]).length + ' familias.');
  });
}

/* Recorre los links de "Imagenes (inventario)" y busca la foto de cada producto.
   Ejecutarla una vez desde el editor: trabaja en tandas de ~4 minutos y se vuelve a programar sola hasta terminar.
   Estados: ok · despublicado (la página dice "El producto no existe") · sin imagen (la página no tiene foto, o tiene
   la foto genérica "Imagen en preparación") · sin link · error (se reintenta con reintentarErroresImagenes). */
function buscarImagenes() {
  var inicio = Date.now();
  borrarDisparadores_('buscarImagenes');
  var hoja = SpreadsheetApp.openById(IMAGENES_ID).getSheets()[0];
  var n = hoja.getLastRow() - 1;
  if (n < 1) return;
  var datos = hoja.getRange(2, 1, n, 5).getDisplayValues();
  var pendientes = [];
  datos.forEach(function (r, i) { if (!r[3]) pendientes.push(i); });
  var TANDA = 25;
  while (pendientes.length && Date.now() - inicio < 4 * 60 * 1000) {
    var lote = pendientes.splice(0, TANDA);
    var conLink = lote.filter(function (i) { if (!datos[i][1]) { datos[i][3] = 'sin link'; return false; } return true; });
    var paginas = UrlFetchApp.fetchAll(conLink.map(function (i) {
      return { url: urlSegura_(datos[i][1]), muteHttpExceptions: true, followRedirects: true };
    }));
    var conFoto = [];
    paginas.forEach(function (resp, j) {
      var i = conLink[j], code = resp.getResponseCode();
      if (code === 404) { datos[i][3] = 'despublicado'; return; }
      if (code !== 200) { datos[i][3] = 'error'; return; }
      var html = resp.getContentText();
      if (html.indexOf('El producto no existe') >= 0) { datos[i][3] = 'despublicado'; return; }
      var og = ogImage_(html);
      if (!og) { datos[i][3] = 'sin imagen'; return; }
      datos[i][2] = og;
      conFoto.push(i);
    });
    if (conFoto.length) {
      var fotos = UrlFetchApp.fetchAll(conFoto.map(function (i) { return { url: urlSegura_(datos[i][2]), muteHttpExceptions: true }; }));
      fotos.forEach(function (resp, j) {
        var i = conFoto[j];
        if (resp.getResponseCode() !== 200) { datos[i][3] = 'sin imagen'; return; }
        datos[i][4] = huella_(resp.getContent());
        datos[i][3] = 'ok';
      });
    }
  }
  if (!pendientes.length) marcarGenericas_(datos);
  hoja.getRange(2, 3, n, 3).setValues(datos.map(function (r) { return [r[2], r[3], r[4]]; }));
  SpreadsheetApp.flush();
  var cuenta = {};
  datos.forEach(function (r) { var e = r[3] || 'pendiente'; cuenta[e] = (cuenta[e] || 0) + 1; });
  Logger.log(JSON.stringify(cuenta));
  if (pendientes.length) {
    ScriptApp.newTrigger('buscarImagenes').timeBased().after(60 * 1000).create();
    Logger.log('Faltan ' + pendientes.length + ' productos: sigue sola en 1 minuto.');
  } else {
    Logger.log('Terminado.');
  }
}

/* La foto genérica ("Imagen en preparación") es el mismo archivo en muchos productos: se reconoce por su huella */
function marcarGenericas_(datos) {
  var porHuella = {}, porUrl = {};
  datos.forEach(function (r) {
    if (r[3] !== 'ok') return;
    if (r[4]) porHuella[r[4]] = (porHuella[r[4]] || 0) + 1;
    porUrl[r[2]] = (porUrl[r[2]] || 0) + 1;
  });
  datos.forEach(function (r) {
    if (r[3] === 'ok' && ((r[4] && porHuella[r[4]] >= 5) || porUrl[r[2]] >= 5)) r[3] = 'sin imagen';
  });
}

/* Vuelve a intentar los que dieron error (por ejemplo, si la web no respondió) */
function reintentarErroresImagenes() {
  var hoja = SpreadsheetApp.openById(IMAGENES_ID).getSheets()[0];
  var n = hoja.getLastRow() - 1;
  var est = hoja.getRange(2, 4, n, 1).getDisplayValues().map(function (r) { return [r[0] === 'error' ? '' : r[0]]; });
  hoja.getRange(2, 4, n, 1).setValues(est);
  buscarImagenes();
}

function ogImage_(html) {
  var m = html.match(/<meta[^>]+property=["']og:image["'][^>]*>/i);
  if (!m) return '';
  var c = m[0].match(/content=["']([^"']+)["']/i);
  if (!c) return '';
  var u = c[1].trim();
  if (u.indexOf('//') === 0) u = 'https:' + u;
  else if (u.charAt(0) === '/') u = 'https://dentalab.com.ar' + u;
  return u;
}
function urlSegura_(u) {
  var t = String(u || '').trim();
  try { t = decodeURI(t); } catch (e) { /* ya estaba bien */ }
  return encodeURI(t);
}
function huella_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes).map(function (b) {
    var h = (b & 0xff).toString(16); return h.length === 1 ? '0' + h : h;
  }).join('');
}
function borrarDisparadores_(nombre) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === nombre) ScriptApp.deleteTrigger(t); });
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
  Logger.log('Clave configurada: ' + (PropertiesService.getScriptProperties().getProperty('CLAVE') ? 'sí' : 'NO') +
    ' · Clave de administrador configurada: ' + (PropertiesService.getScriptProperties().getProperty('CLAVE_ADMIN') ? 'sí' : 'NO'));
  var reg = leerRegistro_();
  Logger.log('Sesiones registradas: ' + reg.length + ' · en curso: ' + reg.filter(function (r) { return r.estado === 'EN CURSO'; }).length);
}

// Pone el nombre nuevo a las planillas que ya existen ("P2 control 1 Juan Pablo - Vanesa", "Correccion M1 ...").
// Ejecutar una vez desde el editor. Solo cambia nombres; las que se sigan guardando ya toman el nombre nuevo solas.
function renombrarArchivos() {
  var cambiados = 0, iguales = 0, sinArchivo = [];
  leerRegistro_().forEach(function (r) {
    var ss = abrirArchivo_(r);
    if (!ss) { sinArchivo.push(r.sector + ' (' + r.ubicacion + ')'); return; }
    var nombre = nombreArchivo_(r, personasDe_(r), r.estado === 'EN CURSO' ? 'PARCIAL' : 'FINALIZADA');
    if (ss.getName() === nombre) { iguales++; return; }
    Logger.log(ss.getName() + '  →  ' + nombre);
    ss.rename(nombre);
    cambiados++;
  });
  Logger.log('Renombrados: ' + cambiados + ' · ya estaban bien: ' + iguales + (sinArchivo.length ? ' · sin archivo en el Drive: ' + sinArchivo.join(', ') : ''));
}

// Borra el registro de sesiones (por ejemplo, después de las pruebas). No borra archivos del Drive.
function borrarRegistroDePruebas() {
  var pr = PropertiesService.getScriptProperties();
  Object.keys(pr.getProperties()).forEach(function (k) { if (k.indexOf('S_') === 0 || k.indexOf('D_') === 0) pr.deleteProperty(k); });
  Logger.log('Registro de sesiones borrado.');
}
