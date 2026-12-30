/* Inventario 2026 · Dentalab — lógica de la app */
(function () {
  'use strict';

  /* ================= Estado ================= */
  var CFG = { version: '1.8.0', api_url: '', PULSACION_LARGA_MS: 420, MAX_OBSERVACIONES: 250, MAX_SUGERENCIAS: 30 };
  var CLAVE = '';
  var DATOS = null;            // listas y catálogo
  var IMAGENES = { base: '', mapa: {} };   // fotos de los artículos (solo para reconocerlos)
  var CATALOGO = {};           // SKU normalizado -> {sku, nombre}
  var INDICE = [];             // [{k: sku normalizado, t: texto normalizado, sku, nombre}]
  var SESION = null;           // sesión abierta
  var REGISTROS = [];          // registros de la sesión abierta
  var form = { sel: null, textoElegido: null, editId: null };
  var guardando = false;

  var $ = function (id) { return document.getElementById(id); };

  /* ================= Utilidades ================= */
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function fechaHora(d) {
    d = d || new Date();
    return dos(d.getDate()) + '-' + dos(d.getMonth() + 1) + '-' + d.getFullYear() + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes());
  }
  function sinTildes(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function normTexto(s) { return sinTildes(s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function normSku(s) { return String(s || '').toUpperCase().replace(/\s+/g, ''); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function limpiarNombreArchivo(s) {
    return sinTildes(s).replace(/\s+/g, '-').replace(/[^A-Za-z0-9_.-]/g, '').replace(/-+/g, '-');
  }
  function hex(n) {
    var b = new Uint8Array(n);
    (window.crypto || window.msCrypto).getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('').slice(0, n * 2);
  }
  function nuevoIdSesion() {
    var d = new Date();
    return d.getFullYear() + dos(d.getMonth() + 1) + dos(d.getDate()) + '-' + dos(d.getHours()) + dos(d.getMinutes()) + '-' + hex(3);
  }
  function vibrar(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  var toastTimer = null;
  function toast(texto, accion, ms) {
    var t = $('toast');
    t.innerHTML = '<span>' + esc(texto) + '</span>';
    if (accion) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = accion.texto;
      b.addEventListener('click', function () { t.hidden = true; accion.fn(); });
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    if (ms !== 0) toastTimer = setTimeout(function () { t.hidden = true; }, ms || 2600);
  }

  function iconosEstaticos(raiz) {
    (raiz || document).querySelectorAll('[data-icono]').forEach(function (el) {
      if (!el.querySelector('svg')) el.insertAdjacentHTML('afterbegin', ICONOS.svg(el.getAttribute('data-icono')));
    });
  }

  function mostrar(id) {
    ['cargando', 'p-clave', 'p1', 'p2', 'p-ver', 'p-admin'].forEach(function (p) { $(p).hidden = p !== id; });
    cerrarMenu();
    window.scrollTo(0, 0);
  }

  /* ================= Tema ================= */
  function temaGuardado() { try { return localStorage.getItem('inv-tema') || 'auto'; } catch (e) { return 'auto'; } }
  function aplicarTema() {
    var t = temaGuardado();
    var oscuro = t === 'oscuro' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = oscuro ? 'dark' : 'light';
    $('meta-theme').content = oscuro ? '#0E141C' : '#F4F6F9';
  }
  function fijarTema(t) {
    try { localStorage.setItem('inv-tema', t); } catch (e) {}
    aplicarTema();
  }
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var alCambiar = function () { if (temaGuardado() === 'auto') aplicarTema(); };
    if (mq.addEventListener) mq.addEventListener('change', alCambiar); else if (mq.addListener) mq.addListener(alCambiar);
  }

  /* ================= Modal ================= */
  var modalResolver = null;
  var focoPrevio = null;

  function abrirModal(op) {
    cerrarMenu();
    return new Promise(function (resolver) {
      if (modalResolver) modalResolver(null);
      modalResolver = resolver;
      focoPrevio = document.activeElement;
      renderModal(op);
      $('modal-fondo').hidden = false;
      var primero = $('modal-botones').querySelector('button');
      setTimeout(function () { if (primero) primero.focus(); }, 30);
    });
  }
  function renderModal(op) {
    $('modal-titulo').textContent = op.titulo || '';
    var cuerpo = $('modal-cuerpo');
    cuerpo.innerHTML = '';
    if (op.html) cuerpo.innerHTML = op.html;
    else if (op.texto) cuerpo.innerHTML = '<p>' + esc(op.texto) + '</p>';
    var cont = $('modal-botones');
    cont.innerHTML = '';
    cont.className = 'modal-botones' + (op.enFila ? ' fila-2' : '');
    (op.botones || []).forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-full ' + (b.clase || 'btn-fantasma');
      btn.innerHTML = (b.icono ? ICONOS.svg(b.icono) : '') + '<span>' + esc(b.texto) + '</span>';
      btn.addEventListener('click', function () {
        if (b.alPulsar) { b.alPulsar(); return; }
        cerrarModal(b.valor);
      });
      cont.appendChild(btn);
    });
  }
  function cerrarModal(valor) {
    $('modal-fondo').hidden = true;
    var r = modalResolver; modalResolver = null;
    if (r) r(valor === undefined ? null : valor);
    if (focoPrevio && focoPrevio.focus && document.body.contains(focoPrevio)) { try { focoPrevio.focus({ preventScroll: true }); } catch (e) {} }
  }
  function aviso(titulo, texto) {
    return abrirModal({ titulo: titulo, texto: texto, botones: [{ texto: 'Aceptar', clase: 'btn-marino', valor: true }] });
  }
  function confirmar(titulo, texto, si, no, claseSi) {
    return abrirModal({
      titulo: titulo, texto: texto, enFila: true,
      botones: [{ texto: no || 'Cancelar', valor: false }, { texto: si || 'Aceptar', clase: claseSi || 'btn-marino', valor: true }]
    });
  }
  function modalEspera(titulo, texto) {
    $('modal-titulo').textContent = titulo;
    $('modal-cuerpo').innerHTML = '<div class="spinner" aria-hidden="true"></div><p class="texto-sec">' + esc(texto || '') + '</p>';
    $('modal-botones').innerHTML = '';
    $('modal-fondo').hidden = false;
  }
  $('modal-fondo').addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalResolver) cerrarModal(null);
  });

  /* ================= Menú ================= */
  function abrirMenu(items, boton) {
    var m = $('menu');
    if (!m.hidden && m.dataset.origen === boton.id) { cerrarMenu(); return; }
    m.innerHTML = '';
    m.dataset.origen = boton.id;
    items.forEach(function (it) {
      if (it.sep) { m.insertAdjacentHTML('beforeend', '<div class="menu-sep" role="separator"></div>'); return; }
      if (it.tema) {
        m.insertAdjacentHTML('beforeend', '<div class="menu-etiqueta">Tema</div>');
        var g = document.createElement('div');
        g.className = 'tema-toggle'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Tema');
        [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']].forEach(function (o) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'tema-opt' + (temaGuardado() === o[0] ? ' activa' : '');
          b.textContent = o[1]; b.setAttribute('aria-pressed', temaGuardado() === o[0] ? 'true' : 'false');
          b.addEventListener('click', function () {
            fijarTema(o[0]);
            g.querySelectorAll('.tema-opt').forEach(function (x) { x.classList.remove('activa'); x.setAttribute('aria-pressed', 'false'); });
            b.classList.add('activa'); b.setAttribute('aria-pressed', 'true');
          });
          g.appendChild(b);
        });
        m.appendChild(g);
        return;
      }
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'menu-item'; b.setAttribute('role', 'menuitem');
      b.innerHTML = ICONOS.svg(it.icono) + '<span>' + esc(it.texto) + '</span>';
      b.addEventListener('click', function () { cerrarMenu(); it.fn(); });
      m.appendChild(b);
    });
    m.hidden = false;
    boton.setAttribute('aria-expanded', 'true');
    var primero = m.querySelector('button');
    if (primero) primero.focus({ preventScroll: true });
  }
  function cerrarMenu() {
    var m = $('menu');
    if (m.hidden) return;
    m.hidden = true;
    var b = m.dataset.origen && $(m.dataset.origen);
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('pointerdown', function (e) {
    var m = $('menu');
    if (!m.hidden && !m.contains(e.target) && !(e.target.closest && e.target.closest('[aria-haspopup="menu"]'))) cerrarMenu();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarMenu(); });

  /* ================= Configuración y datos ================= */
  function cargarConfig() {
    return fetch('config.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('config'); return r.json(); })
      .then(function (c) { Object.assign(CFG, c); return DB.put('meta', CFG, 'config'); })
      .catch(function () {
        return DB.get('meta', 'config').then(function (c) { if (c) Object.assign(CFG, c); });
      });
  }

  function prepararCatalogo() {
    CATALOGO = {}; INDICE = [];
    (DATOS.articulos || []).forEach(function (a) {
      var sku = String(a[0] || '').trim(), nombre = String(a[1] || '').trim(), marca = String(a[2] || '').trim();
      if (!sku || !nombre) return;
      var k = normSku(sku);
      if (CATALOGO[k]) return;
      CATALOGO[k] = { sku: k, nombre: nombre, marca: marca, ident: Number(a[3]) === 1 };
      INDICE.push({ k: k, t: normTexto(nombre + ' ' + marca) + ' ' + k.toLowerCase(), nombre: nombre, marca: marca });
    });
  }

  function opcionesVenc() {
    return (DATOS && DATOS.vencimientos || []).filter(function (v) { return v && v.charAt(0) !== '('; });
  }

  /* Fotos: se piden aparte (no frenan la carga de las listas) y se guardan en el celular */
  function traerImagenes() {
    return API.imagenes(CFG.api_url, CLAVE).then(function (r) {
      IMAGENES = { base: r.base || '', mapa: r.mapa || {} };
      return DB.put('meta', IMAGENES, 'imagenes');
    }).catch(function () {});
  }
  function urlImagen(sku) {
    var m = IMAGENES.mapa[normSku(sku)];
    if (!m) return '';
    return /^https?:\/\//.test(m) ? m : IMAGENES.base + m;
  }
  function miniHtml(sku, clase) {
    if (!IMAGENES.base) return '';   // todavía no hay fotos cargadas: no se muestra nada
    var u = urlImagen(sku);
    if (!u) return '<span class="mini mini-vacia ' + (clase || '') + '" aria-hidden="true">' + ICONOS.svg('foto') + '</span>';
    return '<img class="mini ' + (clase || '') + '" src="' + esc(u) + '" alt="" loading="lazy" decoding="async" draggable="false"' +
      ' onerror="fotoFallida(this)">';
  }
  /* Si la foto no carga, queda el mismo ícono gris que un artículo sin foto */
  window.fotoFallida = function (img) {
    var sp = document.createElement('span');
    sp.className = img.className.replace('mini', 'mini mini-vacia');
    sp.setAttribute('aria-hidden', 'true');
    sp.innerHTML = ICONOS.svg('foto');
    img.replaceWith(sp);
  };
  /* La miniatura del listado de la web es la versión chica (…/product/resized/5910_0x200.jpg); la grande es …/product/5910.jpg */
  function urlImagenGrande(u) { return u.replace('/product/resized/', '/product/').replace(/_\d+x\d+(\.\w+)$/, '$1'); }
  function ampliarFoto(sku, titulo) {
    var u = urlImagen(sku);
    if (!u) return;
    var g = urlImagenGrande(u);
    abrirModal({
      titulo: titulo || '',
      html: '<img class="foto-grande" src="' + esc(g) + '" alt="' + esc(titulo || '') + '"' +
        (g !== u ? ' onerror="this.onerror=null;this.src=\'' + esc(u) + '\'"' : '') + '><p class="texto-sec mono" style="text-align:center">' + esc(sku) + '</p>',
      botones: [{ texto: 'Cerrar', clase: 'btn-marino', valor: null }]
    });
  }

  function traerDatos() {
    return API.datos(CFG.api_url, CLAVE).then(function (d) {
      delete d.ok;
      DATOS = d;
      prepararCatalogo();
      return DB.put('meta', d, 'datos').then(function () { return d; });
    });
  }

  /* ================= Arranque ================= */
  function arrancar() {
    iconosEstaticos();
    aplicarTema();
    if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }
    registrarSW();

    cargarConfig()
      .then(function () { return DB.get('meta', 'clave'); })
      .then(function (c) {
        CLAVE = c || '';
        // Configuración por link: ...#clave=XXXX
        var m = /(?:^|[#&])clave=([^&]+)/.exec(location.hash || '');
        if (m) {
          CLAVE = decodeURIComponent(m[1]);
          history.replaceState(null, '', location.pathname + location.search);
          return DB.put('meta', CLAVE, 'clave');
        }
      })
      .then(function () { return DB.get('meta', 'imagenes'); })
      .then(function (im) { if (im && im.mapa) IMAGENES = im; })
      .then(function () { return DB.get('meta', 'datos'); })
      .then(function (d) {
        if (d) { DATOS = d; prepararCatalogo(); }
        if (!CLAVE) { pantallaClave(); return; }
        if (DATOS) {
          continuarInicio();
          traerDatos().then(function () { refrescarListasVisibles(); traerImagenes(); }).catch(manejarErrorFondo);
          return;
        }
        $('cargando-texto').textContent = 'Cargando listas y catálogo...';
        return traerDatos().then(function () { traerImagenes(); return continuarInicio(); }).catch(function (e) {
          if (e.codigo === 'clave') { pantallaClave('La clave guardada no es válida. Ingresarla de nuevo.'); return; }
          errorInicial(API.mensaje(e));
        });
      })
      .catch(function (e) { errorInicial('No se pudo iniciar la app: ' + (e && e.message || e)); });

    window.addEventListener('online', reintentarPendientes);
  }

  function manejarErrorFondo(e) {
    if (e && e.codigo === 'clave') {
      CLAVE = '';
      DB.del('meta', 'clave');
      toast('La clave del inventario cambió. Ingresarla de nuevo.', { texto: 'Ingresar', fn: function () { pantallaClave(); } }, 0);
    }
  }

  function errorInicial(texto) {
    mostrar('cargando');
    $('cargando').innerHTML = '<div class="bloque-central"><h1 class="titulo">No se pudieron cargar las listas</h1>' +
      '<p class="texto-sec">' + esc(texto) + '</p>' +
      '<button class="btn btn-marino btn-full" type="button" id="btn-reintentar">Reintentar</button>' +
      '<button class="btn btn-fantasma btn-full" type="button" id="btn-otra-clave">Cambiar clave</button></div>';
    $('btn-reintentar').addEventListener('click', function () { location.reload(); });
    $('btn-otra-clave').addEventListener('click', function () { pantallaClave(); });
  }

  function continuarInicio() {
    return DB.get('meta', 'sesionAbierta').then(function (id) {
      if (!id) return null;
      return DB.get('sesiones', id);
    }).then(function (s) {
      if (s && s.estado === 'abierta') return abrirSesion(s);
      return irPantalla1();
    }).then(function () { reintentarPendientes(); });
  }

  /* ================= Pantalla clave ================= */
  function pantallaClave(msg) {
    mostrar('p-clave');
    $('clave-error').textContent = msg || '';
    $('f-clave').value = '';
    setTimeout(function () { $('f-clave').focus(); }, 50);
  }
  function guardarClave() {
    var v = $('f-clave').value.trim();
    var err = $('clave-error');
    if (!v) { err.textContent = 'Ingresar la clave.'; $('f-clave').classList.add('err'); $('f-clave').focus(); return; }
    $('f-clave').classList.remove('err');
    var b = $('btn-clave');
    b.disabled = true; b.textContent = 'Verificando...';
    API.ping(CFG.api_url, v).then(function () {
      CLAVE = v;
      return DB.put('meta', v, 'clave');
    }).then(function () {
      mostrar('cargando');
      $('cargando-texto').textContent = 'Cargando listas y catálogo...';
      return traerDatos().then(function () { traerImagenes(); return continuarInicio(); }).catch(function (e) { errorInicial(API.mensaje(e)); });
    }).catch(function (e) {
      err.textContent = API.mensaje(e);
      if (e.codigo === 'clave') { $('f-clave').classList.add('err'); $('f-clave').select(); }
    }).finally(function () { b.disabled = false; b.textContent = 'Guardar'; });
  }
  $('btn-clave').addEventListener('click', guardarClave);
  $('f-clave').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guardarClave(); } });

  /* ================= Pantalla 1 ================= */
  function llenarSelect(sel, valores, actual) {
    var html = '<option value="">Seleccionar...</option>';
    valores.forEach(function (v) {
      var val = typeof v === 'object' ? v.valor : v;
      var txt = typeof v === 'object' ? v.texto : v;
      html += '<option value="' + esc(val) + '">' + esc(txt) + '</option>';
    });
    sel.innerHTML = html;
    if (actual && valores.some(function (v) { return (typeof v === 'object' ? v.valor : v) === actual; })) sel.value = actual;
    else sel.value = '';
    sel.classList.toggle('vacio', !sel.value);
  }

  function ubicacionActual() {
    var n = $('sel-ubicacion').value;
    return (DATOS.ubicaciones || []).filter(function (u) { return u.nombre === n; })[0] || null;
  }

  function etiquetaSector(cod, desc) {
    var corto = String(desc || '');
    var i = corto.indexOf(':');
    if (i > 0 && i <= 40) corto = corto.slice(0, i);
    if (corto.length > 42) corto = corto.slice(0, 40).trim() + '…';
    return corto ? cod + ' · ' + corto : cod;
  }

  /* ---- Personas (selección múltiple) ---- */
  var PERSONAS_SEL = [];
  function personasDe(s) {
    if (s.personas && s.personas.length) return s.personas.slice();
    return String(s.persona || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function mostrarPersonasSel() {
    var b = $('sel-persona');
    b.textContent = PERSONAS_SEL.length ? PERSONAS_SEL.join(', ') : 'Seleccionar...';
    b.classList.toggle('vacio', !PERSONAS_SEL.length);
    if (PERSONAS_SEL.length) b.classList.remove('err');
  }
  /* Modal con casillas; devuelve la lista elegida o null si se cancela */
  function elegirPersonas(actuales, titulo) {
    var lista = (DATOS.nombres || []).slice();
    actuales.forEach(function (n) { if (lista.indexOf(n) < 0) lista.push(n); });
    var html = '<p class="texto-sec" style="text-align:left">Se pueden elegir varias personas.</p><div class="checklist">' +
      lista.map(function (n, i) {
        return '<label class="check"><input type="checkbox" value="' + esc(n) + '"' + (actuales.indexOf(n) >= 0 ? ' checked' : '') + '><span>' + esc(n) + '</span></label>';
      }).join('') + '</div><p id="personas-error" class="msg-error"></p>';
    return abrirModal({
      titulo: titulo || 'Personas que controlan',
      html: html,
      enFila: true,
      botones: [
        { texto: 'Cancelar', valor: null },
        { texto: 'Aceptar', clase: 'btn-marino', alPulsar: function () {
          var el = Array.prototype.filter.call($('modal-cuerpo').querySelectorAll('input[type=checkbox]'), function (c) { return c.checked; })
            .map(function (c) { return c.value; });
          if (!el.length) { $('personas-error').textContent = 'Elegir al menos una persona.'; return; }
          cerrarModal(el);
        } }
      ]
    });
  }
  $('sel-persona').addEventListener('click', function () {
    elegirPersonas(PERSONAS_SEL).then(function (el) {
      if (el) { PERSONAS_SEL = el; mostrarPersonasSel(); }
      $('sel-persona').focus();
    });
  });

  /* ---- Estado de los sectores en el servidor (en curso / controlados) ---- */
  var ESTADO_SECTORES = [];
  function traerEstado() {
    return API.estado(CFG.api_url, CLAVE).then(function (r) { ESTADO_SECTORES = r.sesiones || []; return revisarRemotos(r); })
      .catch(function () { ESTADO_SECTORES = []; });
  }
  function estadoSector(ubicacion, sector) {
    var del = ESTADO_SECTORES.filter(function (r) { return r.ubicacion === ubicacion && r.sector === sector; });
    return {
      enCurso: del.filter(function (r) { return r.estado === 'EN CURSO'; })[0] || null,
      controles: del.filter(function (r) { return r.estado === 'FINALIZADA' && r.tipo !== 'final'; }).length,
      final: del.filter(function (r) { return r.tipo === 'final' && r.estado === 'FINALIZADA'; })[0] || null
    };
  }

  function actualizarSectores() {
    var sel = $('sel-sector'), desc = $('sector-desc');
    var u = ubicacionActual();
    var previo = sel.value;
    if (!u) {
      llenarSelect(sel, [], '');
      sel.disabled = true;
      desc.hidden = true;
      return Promise.resolve();
    }
    llenarSelect(sel, (u.sectores || []).map(function (s) {
      var e = estadoSector(u.nombre, s[0]);
      var extra = e.enCurso ? (esFinal(e.enCurso) ? ' — control final en curso' : ' — en curso')
        : e.final ? ' — control final hecho'
        : (e.controles ? ' — controlado' + (e.controles > 1 ? ' ' + e.controles + ' veces' : '') : '');
      return { valor: s[0], texto: etiquetaSector(s[0], s[1]) + extra };
    }), previo);
    sel.disabled = !(u.sectores || []).length;
    if (!(u.sectores || []).length) { desc.textContent = 'Esta ubicación todavía no tiene sectores cargados.'; desc.hidden = false; }
    else mostrarDescSector();
    return Promise.resolve();
  }

  function mostrarDescSector() {
    var u = ubicacionActual(), cod = $('sel-sector').value, desc = $('sector-desc');
    var s = u && (u.sectores || []).filter(function (x) { return x[0] === cod; })[0];
    if (s && s[1]) { desc.textContent = s[1]; desc.hidden = false; }
    else desc.hidden = true;
  }

  function refrescarListasVisibles() {
    if (!$('p1').hidden) llenarPantalla1(true);
  }

  function llenarPantalla1(conservar) {
    var u = conservar ? $('sel-ubicacion').value : '';
    var e = conservar ? $('sel-encargado').value : '';
    if (!conservar) PERSONAS_SEL = [];
    mostrarPersonasSel();
    llenarSelect($('sel-ubicacion'), (DATOS.ubicaciones || []).map(function (x) { return x.nombre; }), u);
    llenarSelect($('sel-encargado'), (DATOS.encargados && DATOS.encargados.length ? DATOS.encargados : DATOS.nombres) || [], e);
    if (!conservar) llenarSelect($('sel-sector'), [], '');
    return actualizarSectores();
  }

  function irPantalla1() {
    SESION = null; REGISTROS = [];
    $('p1-error').textContent = '';
    ['sel-persona', 'sel-ubicacion', 'sel-sector', 'sel-encargado'].forEach(function (id) { $(id).classList.remove('err'); });
    mostrar('p1');
    var p = llenarPantalla1(false).then(renderFinalizados);
    traerEstado().then(function () { if (!$('p1').hidden) actualizarSectores(); });
    return p;
  }

  ['sel-ubicacion', 'sel-sector', 'sel-encargado'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      var s = $(id);
      s.classList.toggle('vacio', !s.value);
      if (s.value) s.classList.remove('err');
      if (id === 'sel-ubicacion') actualizarSectores();
      if (id === 'sel-sector') mostrarDescSector();
    });
  });

  function textoControl(n) { return (n || 1) + '° control'; }
  /* Control final: recuento de los artículos con diferencias de la conciliación (no lleva número) */
  function esFinal(s) { return !!s && s.tipo === 'final'; }
  function textoControlDe(s) { return esFinal(s) ? 'Control final' : textoControl(s.control); }
  function sufijoControl(s) { return esFinal(s) ? ' · Control final' : ((s.control || 1) > 1 ? ' · ' + textoControl(s.control) : ''); }
  function lineasTexto(n) { n = n || 0; return n === 1 ? '1 línea' : n + ' líneas'; }
  function vecesTexto(n) { return n === 1 ? '1 vez' : n + ' veces'; }

  function avisoEnCurso(sector, d) {
    var quien = d && d.personas && d.personas.length ? ' por ' + d.personas.join(', ') : '';
    var desde = d && d.inicio ? ' desde el ' + d.inicio : '';
    var botones = [{ texto: 'Aceptar', clase: 'btn-marino', valor: null }];
    if (d && d.id) botones.unshift({ texto: 'Ver lo cargado', icono: 'ojo', valor: 'ver' });
    return abrirModal({
      titulo: 'Sector en curso',
      texto: 'El sector ' + sector + ' ya se está controlando' + quien + desde + '. No se puede empezar otro control hasta que ese se finalice. Se puede ver lo cargado, sin modificar nada.',
      botones: botones
    }).then(function (v) { if (v === 'ver') verRemoto(d.id, 'p1'); });
  }
  function avisoFinalExiste(sector, d) {
    var quien = d && d.personas && d.personas.length ? ' por ' + d.personas.join(', ') : '';
    var texto = d && d.estado === 'EN CURSO'
      ? 'El control final del sector ' + sector + ' ya se está haciendo' + quien + (d.inicio ? ' desde el ' + d.inicio : '') + '.'
      : 'El control final del sector ' + sector + ' ya se hizo' + quien + (d && d.cierre ? ' (finalizado el ' + d.cierre + ')' : '') + '.';
    var botones = [{ texto: 'Aceptar', clase: 'btn-marino', valor: null }];
    if (d && d.id) botones.unshift({ texto: 'Ver lo cargado', icono: 'ojo', valor: 'ver' });
    return abrirModal({
      titulo: 'Ya existe el control final',
      texto: texto + ' No puede haber dos controles finales del mismo sector.',
      botones: botones
    }).then(function (v) { if (v === 'ver') verRemoto(d.id, 'p1'); });
  }
  function avisoSinConexion(que) {
    return aviso('Se necesita conexión', 'Para ' + que + ' se necesita conexión a internet, porque se verifica que nadie más esté controlando el sector. Después se puede cargar sin conexión.');
  }

  $('btn-continuar').addEventListener('click', function () {
    var campos = [['sel-ubicacion', 'Ubicación'], ['sel-sector', 'Sector'], ['sel-encargado', 'Encargado del sector']];
    var faltan = [];
    $('sel-persona').classList.toggle('err', !PERSONAS_SEL.length);
    if (!PERSONAS_SEL.length) faltan.push(['sel-persona', 'Nombre']);
    campos.forEach(function (c) { $(c[0]).classList.toggle('err', !$(c[0]).value); if (!$(c[0]).value) faltan.push(c); });
    if (faltan.length) {
      $('p1-error').textContent = 'Falta seleccionar: ' + faltan.map(function (c) { return c[1]; }).join(', ') + '.';
      $(faltan[0][0]).focus();
      return;
    }
    $('p1-error').textContent = '';
    var u = ubicacionActual();
    var cod = $('sel-sector').value;
    var sec = (u.sectores || []).filter(function (x) { return x[0] === cod; })[0] || [cod, ''];
    var s = {
      id: nuevoIdSesion(),
      personas: PERSONAS_SEL.slice(),
      persona: PERSONAS_SEL.join(', '),
      ubicacion: u.nombre,
      deposito: u.deposito || '',
      sector: cod,
      sectorDesc: sec[1] || '',
      encargado: $('sel-encargado').value,
      inicio: fechaHora(),
      cierre: '',
      estado: 'abierta',
      control: 1,
      seq: 0,
      drive: null
    };
    function intentar(confirmado) {
      modalEspera('Verificando el sector...', 'Comprobando que nadie más lo esté controlando.');
      return API.iniciar(CFG.api_url, CLAVE, datosSesionParaDrive(s), confirmado).then(function (res) {
        cerrarModal(null);
        s.control = res.control || 1;
        s.drive = { estado: 'parcial', url: res.url || '', carpeta: res.carpeta || '', fecha: fechaHora() };
        return DB.put('sesiones', s).then(function () { return DB.put('meta', s.id, 'sesionAbierta'); }).then(function () { abrirSesion(s); });
      }).catch(function (e) {
        cerrarModal(null);
        if (e.codigo === 'en_curso') { traerEstado().then(actualizarSectores); return avisoEnCurso(s.sector, e.datos); }
        if (e.codigo === 'ya_controlado') {
          var n = e.datos.controles || 1;
          var conConc = !!e.datos.conciliacion;
          // con conciliación ya no se hacen controles comunes: solo el control final
          var botones = conConc
            ? [{ texto: 'Control final', clase: 'btn-violeta', icono: 'bandera', valor: 'final' }, { texto: 'No', valor: null }]
            : [{ texto: 'No', valor: null }, { texto: 'Sí, hacer el ' + textoControl(n + 1), clase: 'btn-marino', valor: 'control' }];
          return abrirModal({
            titulo: 'Sector ya controlado',
            texto: conConc
              ? 'El sector ' + s.sector + ' (' + s.ubicacion + ') ya se controló ' + vecesTexto(n) + ' y ya tiene conciliación, así que no se pueden hacer más controles comunes. ¿Desea hacer el control final?'
              : 'El sector ' + s.sector + ' (' + s.ubicacion + ') ya se controló ' + vecesTexto(n) + '. ¿Desea hacer el ' + textoControl(n + 1) + '?',
            enFila: true,
            botones: botones
          }).then(function (v) {
            if (v === 'control') return intentar(true);
            if (v === 'final') return elegirFinal(e.datos.final);
          });
        }
        if (e.codigo === 'clave') { manejarErrorFondo(e); return; }
        if (e.codigo === 'conciliado') return aviso('Sector con conciliación', 'El sector ' + s.sector + ' ya tiene conciliación: no se pueden hacer más controles comunes. Solo se puede hacer el control final.');
        if (e.codigo === 'red' || e.codigo === 'sin_url') return avisoSinConexion('empezar un sector');
        return aviso('No se pudo empezar el sector', API.mensaje(e));
      });
    }
    function elegirFinal(fin) {
      if (fin) return avisoFinalExiste(s.sector, fin);
      return abrirModal({
        titulo: 'Control final del sector ' + s.sector,
        html: '<p class="aviso-final">' + ICONOS.svg('alerta') + '<span><b>Este es el control final</b>, para corregir definitivamente las diferencias que aparecieron después de revisar la conciliación del sector.</span></p>' +
          '<p>La lista empieza con los artículos a recontar, en violeta. Hay que cargar la cantidad de cada uno (puede ser 0) para poder finalizar. También se pueden agregar artículos nuevos.</p>' +
          '<p>Solo puede haber un control final por sector.</p>',
        enFila: true,
        botones: [{ texto: 'Cancelar', valor: false }, { texto: 'Aceptar', clase: 'btn-violeta', valor: true }]
      }).then(function (si) { if (si) return intentarFinal(); });
    }
    function intentarFinal() {
      modalEspera('Preparando el control final...', 'Leyendo la conciliación del sector.');
      s.tipo = 'final'; s.control = 0;
      return API.iniciar(CFG.api_url, CLAVE, datosSesionParaDrive(s), false, true).then(function (res) {
        cerrarModal(null);
        s.precarga = res.precarga || [];
        s.drive = { estado: 'parcial', url: res.url || '', carpeta: res.carpeta || '', fecha: fechaHora() };
        return DB.put('sesiones', s).then(function () { return DB.put('meta', s.id, 'sesionAbierta'); }).then(function () { abrirSesion(s); });
      }).catch(function (e) {
        cerrarModal(null);
        delete s.tipo; s.control = 1;
        if (e.codigo === 'final_existe') { traerEstado().then(actualizarSectores); return avisoFinalExiste(s.sector, e.datos); }
        if (e.codigo === 'en_curso') { traerEstado().then(actualizarSectores); return avisoEnCurso(s.sector, e.datos); }
        if (e.codigo === 'clave') { manejarErrorFondo(e); return; }
        if (e.codigo === 'red' || e.codigo === 'sin_url') return avisoSinConexion('empezar el control final');
        return aviso('No se pudo empezar el control final', API.mensaje(e));
      });
    }
    intentar(false);
  });

  function eliminarSesion(id) {
    DB.get('sesiones', id).then(function (s) {
      if (!s) return;
      return abrirModal({
        titulo: '¿Eliminar el sector ' + s.sector + '?',
        texto: 'Se borra todo lo cargado en este celular para el sector ' + s.sector + ' (' + s.ubicacion + ') y también su archivo del Drive, si se creó. No se puede deshacer.',
        enFila: true,
        botones: [{ texto: 'Cancelar', valor: false }, { texto: 'Eliminar', clase: 'btn-borrar', valor: true }]
      }).then(function (si) {
        if (!si) return;
        modalEspera('Eliminando...', 'Borrando el registro y el archivo del Drive.');
        return API.eliminar(CFG.api_url, CLAVE, id).then(function () {
          return DB.registrosDe(id);
        }).then(function (regs) {
          return regs.reduce(function (p, r) { return p.then(function () { return DB.del('registros', r.id); }); }, Promise.resolve());
        }).then(function () { return DB.del('sesiones', id); })
          .then(function () { return DB.get('meta', 'sesionAbierta'); })
          .then(function (ab) { if (ab === id) return DB.del('meta', 'sesionAbierta'); })
          .then(function () {
            cerrarModal(null);
            toast('Sector eliminado', null, 2000);
            traerEstado().then(actualizarSectores);
            return renderFinalizados();
          }).catch(function (e) {
            cerrarModal(null);
            if (e.codigo === 'red' || e.codigo === 'sin_url') return avisoSinConexion('eliminar un sector');
            return aviso('No se pudo eliminar', API.mensaje(e));
          });
      });
    });
  }

  function renderFinalizados() {
    return DB.todos('sesiones').then(function (ss) {
      var curso = ss.filter(function (s) { return s.estado === 'abierta'; })
        .sort(function (a, b) { return String(b.id).localeCompare(String(a.id)); });
      var fin = ss.filter(function (s) { return s.estado === 'finalizada'; })
        .sort(function (a, b) { return (b.cierreTs || 0) - (a.cierreTs || 0); });
      var total = curso.length + fin.length;
      var ul = $('lista-finalizados');
      $('finalizados').hidden = !total;
      var link = $('link-finalizados');
      link.hidden = !total;
      link.classList.toggle('con-curso', curso.length > 0);
      var titulo = curso.length
        ? (curso.length === 1 ? '1 sector en curso' : curso.length + ' sectores en curso') + ' en este teléfono'
        : (fin.length === 1 ? '1 sector finalizado' : fin.length + ' sectores finalizados') + ' en este teléfono';
      var detalle = curso.length && fin.length
        ? 'y ' + (fin.length === 1 ? '1 finalizado' : fin.length + ' finalizados') + ' · Tocar para ver'
        : 'Tocar para ver';
      link.innerHTML = '<span class="aviso-sect-ico">' + ICONOS.svg(curso.length ? 'lapiz' : 'nubeOk') + '</span>' +
        '<span class="aviso-sect-txt"><b>' + esc(titulo) + '</b><span>' + esc(detalle) + '</span></span>' +
        '<span class="aviso-sect-flecha">' + ICONOS.svg('flechaAbajo') + '</span>';
      ul.innerHTML = '';
      curso.concat(fin).forEach(function (s) {
        var li = document.createElement('li');
        var enCurso = s.estado === 'abierta';
        li.className = 'fin-item' + (s.eliminadoAdmin ? '' : (enCurso ? ' en-curso' : ' cerrado'));
        var estado;
        if (s.eliminadoAdmin) {
          estado = '<span class="fin-estado pend">' + ICONOS.svg('alerta') + 'Eliminado por el administrador</span>';
        } else if (s.cerradoConc) {
          estado = '<span class="fin-estado ok">' + ICONOS.svg('nubeOk') + 'Cerrado: el sector ya tiene conciliación</span>';
        } else if (s.cerradoAdmin) {
          estado = '<span class="fin-estado ok">' + ICONOS.svg('nubeOk') + 'Cerrado por el administrador</span>';
        } else if (enCurso) {
          estado = '<span class="fin-estado curso">' + ICONOS.svg('lapiz') + 'En curso</span>';
        } else if (s.drive && s.drive.estado === 'ok') {
          estado = '<span class="fin-estado ok">' + ICONOS.svg('nubeOk') + (s.drive.url ? '<a href="' + esc(s.drive.url) + '" target="_blank" rel="noopener">Guardado en Drive</a>' : 'Guardado en Drive') + '</span>';
        } else {
          estado = '<span class="fin-estado pend">' + ICONOS.svg('alerta') + 'Pendiente de guardar en Drive</span>';
        }
        li.innerHTML =
          '<div class="fin-cabeza"><div class="fin-titulo">' + esc(s.sector) + ' · ' + esc(s.ubicacion) + sufijoControl(s) + '</div></div>' +
          '<div class="fin-dato">' + esc(personasDe(s).join(', ')) + ' · Encargado: ' + esc(s.encargado) + '</div>' +
          '<div class="fin-dato">' + lineasTexto(s.lineas) + ' · ' + (enCurso ? 'Inicio: ' + esc(s.inicio) : esc(s.cierre)) + '</div>' + estado +
          '<div class="fin-botones"></div>';
        var bot = li.querySelector('.fin-botones');
        if (enCurso) {
          var x = document.createElement('button');
          x.type = 'button'; x.className = 'btn-icono fin-eliminar';
          x.setAttribute('aria-label', 'Eliminar el sector ' + s.sector);
          x.innerHTML = ICONOS.svg('x');
          x.addEventListener('click', function () { eliminarSesion(s.id); });
          li.querySelector('.fin-cabeza').appendChild(x);
          bot.appendChild(botonChico('Continuar', 'lapiz', 'btn-marino', function () { continuarSesion(s.id); }));
        } else if (s.eliminadoAdmin) {
          var q = document.createElement('button');
          q.type = 'button'; q.className = 'btn-icono fin-eliminar';
          q.setAttribute('aria-label', 'Quitar de este celular');
          q.innerHTML = ICONOS.svg('x');
          q.addEventListener('click', function () { quitarLocal(s.id); });
          li.querySelector('.fin-cabeza').appendChild(q);
        } else if (!s.cerradoAdmin && !s.cerradoConc && !(s.drive && s.drive.estado === 'ok')) {
          bot.appendChild(botonChico('Reintentar', 'nubeSubir', 'btn-marino', function () { subirFinal(s.id, true); }));
        }
        if (!enCurso) bot.appendChild(botonChico('Ver', 'ojo', 'btn-fantasma', function () { verLocal(s.id); }));
        bot.appendChild(botonChico('Descargar Excel', 'descargar', 'btn-fantasma', function () { descargarExcel(s.id); }));
        if (!enCurso && !s.eliminadoAdmin && !s.cerradoConc) bot.appendChild(botonChico('Reabrir', 'reabrir', 'btn-fantasma', function () { reabrir(s.id); }));
        ul.appendChild(li);
      });
    });
  }

  $('link-finalizados').addEventListener('click', function (e) {
    e.preventDefault();
    $('finalizados').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function continuarSesion(id) {
    DB.get('sesiones', id).then(function (s) {
      if (!s || s.estado !== 'abierta') return;
      var abrir = function () { return DB.put('meta', s.id, 'sesionAbierta').then(function () { abrirSesion(s); }); };
      if (esFinal(s) || !navigator.onLine || !CLAVE) return abrir();
      // un control común no se puede seguir si el sector ya tiene conciliación (sin conexión se deja seguir)
      modalEspera('Abriendo el sector...', 'Verificando el sector.');
      return API.verificar(CFG.api_url, CLAVE, s.id).then(function () { cerrarModal(null); return abrir(); }, function (e) {
        cerrarModal(null);
        if (e.codigo === 'conciliado' || e.codigo === 'eliminado' || e.codigo === 'cerrado') return cierreRemoto(s.id, e.codigo, e.datos && e.datos.cierre);
        if (e.codigo === 'clave') { manejarErrorFondo(e); return; }
        return abrir();
      });
    });
  }

  function volverInicio() {
    if (!SESION) return;
    if (pendienteSync(SESION)) sincronizar();
    SESION.lineas = REGISTROS.length;
    DB.put('sesiones', SESION).then(function () { return DB.del('meta', 'sesionAbierta'); }).then(function () {
      return irPantalla1();
    }).then(function () {
      toast('El sector quedó en curso. Se puede continuar desde "Sectores en este teléfono".', null, 3200);
    });
  }

  function botonChico(texto, icono, clase, fn) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-chico ' + clase;
    b.innerHTML = ICONOS.svg(icono) + '<span>' + esc(texto) + '</span>';
    b.addEventListener('click', fn);
    return b;
  }

  /* Pide la clave de administrador (no se guarda: la verifica el Apps Script cada vez) */
  function pedirClaveAdmin(titulo, texto) {
    var p = abrirModal({
      titulo: titulo,
      html: '<p>' + esc(texto) + '</p><div class="campo"><label for="f-clave-admin">Clave de administrador</label>' +
        '<div class="input-wrap"><input id="f-clave-admin" class="control" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">' +
        '<button class="ver-clave" type="button" data-campo="f-clave-admin" aria-label="Mostrar la clave" aria-pressed="false">' + ICONOS.svg('ojo') + '</button></div></div>' +
        '<p id="clave-admin-error" class="msg-error"></p>',
      enFila: true,
      botones: [
        { texto: 'Cancelar', valor: null },
        { texto: 'Aceptar', clase: 'btn-marino', alPulsar: aceptar }
      ]
    });
    function aceptar() {
      var v = $('f-clave-admin').value;
      if (!v) { $('clave-admin-error').textContent = 'Ingresar la clave.'; $('f-clave-admin').focus(); return; }
      cerrarModal(v);
    }
    var inp = $('f-clave-admin');
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); aceptar(); } });
    setTimeout(function () { inp.focus(); }, 60);
    return p;
  }

  /* Reemplaza lo guardado en el celular por lo que tiene la planilla del Drive */
  function cargarDesdeSheet(s, filas) {
    return DB.registrosDe(s.id).then(function (locales) {
      return locales.reduce(function (p, r) { return p.then(function () { return DB.del('registros', r.id); }); }, Promise.resolve());
    }).then(function () {
      var ahora = fechaHora();
      var regs = filas.map(function (f, i) {
        return { id: s.id + '-' + (i + 1), sesionId: s.id, seq: i + 1, sku: normSku(f.sku), nombre: f.nombre, cantidad: Number(f.cantidad) || 0,
                 venc: f.venc || '', serie: f.serie || '', obs: f.obs || '', creado: ahora, actualizado: ahora, v: 0 };
      });
      s.seq = regs.length;
      s.versionSubida = s.version || 0;
      return regs.reduce(function (p, r) { return p.then(function () { return DB.put('registros', r); }); }, Promise.resolve());
    });
  }

  function reabrir(id) {
    DB.get('sesiones', id).then(function (s) {
      if (!s) return;
      return pedirClaveAdmin('Reabrir sector ' + s.sector,
        'Para reabrir un sector finalizado se necesita la clave de administrador. Se abre con todos los artículos que tiene su planilla del Drive.').then(function (ca) {
        if (!ca) return;
        modalEspera('Reabriendo el sector...', 'Verificando la clave y leyendo los artículos del Drive.');
        return API.reabrir(CFG.api_url, CLAVE, s.id, ca).then(function () {
          return DB.registrosDe(s.id).then(function (locales) {
            // si este celular tiene algo que no llegó al Drive, se conserva (es lo más nuevo) y se sube al reabrir
            if (locales.some(function (r) { return esPendiente(r, s); })) return;
            return API.ver(CFG.api_url, CLAVE, s.id).then(function (v) { return cargarDesdeSheet(s, v.filas || []); }, function () {});
          });
        }).then(function () {
          cerrarModal(null);
          s.estado = 'abierta'; s.cierre = ''; s.cierreTs = 0; s.cerradoAdmin = false;
          if (s.drive) s.drive.estado = 'parcial';
          return DB.put('sesiones', s).then(function () { return DB.put('meta', s.id, 'sesionAbierta'); }).then(function () { abrirSesion(s); });
        }).catch(function (e) {
          cerrarModal(null);
          if (e.codigo === 'clave_admin') return aviso('Clave incorrecta', 'La clave de administrador no es correcta. El sector sigue finalizado.');
          if (e.codigo === 'en_curso') return avisoEnCurso(s.sector, e.datos);
          if (e.codigo === 'conciliado') return aviso('No se puede reabrir', 'El sector ' + s.sector + ' ya tiene conciliación: no se puede reabrir un control común. Para corregir las diferencias se usa el control final.');
          if (e.codigo === 'red' || e.codigo === 'sin_url') return avisoSinConexion('reabrir un sector');
          return aviso('No se pudo reabrir', API.mensaje(e));
        });
      });
    });
  }

  /* ================= Cierre o eliminación por el administrador ================= */
  /* Marca la sesión local (sin avisar): se usa también para sesiones que no están abiertas en pantalla */
  function marcarRemoto(id, tipo, cierre) {
    return DB.get('sesiones', id).then(function (s) {
      if (!s) return null;
      s.estado = 'finalizada';
      s.cierre = cierre || s.cierre || fechaHora();
      s.cierreTs = s.cierreTs || Date.now();
      if (tipo === 'eliminado') { s.eliminadoAdmin = true; s.drive = { estado: 'eliminado' }; }
      else if (tipo === 'conciliado') { s.cerradoConc = true; s.drive = Object.assign({}, s.drive || {}, { estado: 'ok' }); }
      else { s.cerradoAdmin = true; s.drive = Object.assign({}, s.drive || {}, { estado: 'ok' }); }
      return DB.put('sesiones', s).then(function () { return DB.get('meta', 'sesionAbierta'); })
        .then(function (ab) { if (ab === id) return DB.del('meta', 'sesionAbierta'); })
        .then(function () { return s; });
    });
  }
  /* El celular que estaba cargando se entera: deja de cargar y avisa qué no llegó al Drive */
  var avisandoRemoto = false;
  function cierreRemoto(id, tipo, cierre, desdeFinalizar) {
    if (avisandoRemoto) return Promise.resolve();
    avisandoRemoto = true;
    clearTimeout(SYNC.timer);
    var enPantalla = SESION && SESION.id === id;
    return marcarRemoto(id, tipo, cierre).then(function (s) {
      if (!s) return;
      return DB.registrosDe(id).then(function (regs) {
        var pend = regs.filter(function (r) { return esPendiente(r, s); }).length;
        var eliminado = tipo === 'eliminado', conc = tipo === 'conciliado';
        var html = '<p>' + (eliminado
          ? 'El administrador eliminó el sector ' + esc(s.sector) + ' (' + esc(s.ubicacion) + ') y su planilla del Drive. Ya no se puede seguir cargando.'
          : conc ? 'El sector ' + esc(s.sector) + ' (' + esc(s.ubicacion) + ') ya tiene conciliación, así que este control quedó cerrado con lo que llegó al Drive. Ya no se puede seguir cargando.'
          : 'El administrador cerró el sector ' + esc(s.sector) + ' (' + esc(s.ubicacion) + '). Ya no se puede seguir cargando.') + '</p>';
        if (pend) html += '<p><b>' + pend + (pend === 1 ? ' artículo cargado en este celular no llegó' : ' artículos cargados en este celular no llegaron') + ' al Drive.</b> Se ven en color en "Ver lo cargado" y se pueden descargar en Excel.</p>';
        else if (!eliminado) html += '<p>Todo lo cargado en este celular está en la planilla del Drive.</p>';
        var botones = [];
        if (pend || eliminado) botones.push({ texto: 'Descargar Excel', icono: 'descargar', alPulsar: function () { descargarExcel(id); } });
        botones.push({ texto: 'Aceptar', clase: 'btn-marino', valor: true });
        return abrirModal({ titulo: eliminado ? 'El administrador eliminó este sector' : conc ? 'Este sector ya tiene conciliación' : 'El administrador cerró este sector', html: html, botones: botones });
      });
    }).then(function () {
      avisandoRemoto = false;
      if (enPantalla || desdeFinalizar) return irPantalla1();
      if (!$('p1').hidden) return renderFinalizados();
    });
  }
  /* Revisión periódica mientras se carga (por si el administrador cierra el sector y no hay cambios para guardar) */
  setInterval(function () {
    if (!SESION || $('p2').hidden || !navigator.onLine || !CLAVE) return;
    var id = SESION.id;
    API.estado(CFG.api_url, CLAVE).then(function (r) {
      if (!SESION || SESION.id !== id) return;
      if ((r.eliminadas || []).indexOf(id) >= 0) return cierreRemoto(id, 'eliminado');
      var x = (r.sesiones || []).filter(function (z) { return z.id === id; })[0];
      if (x && x.estado === 'FINALIZADA' && x.cerradoConc) return cierreRemoto(id, 'conciliado', x.cierre);
      if (x && x.estado === 'FINALIZADA' && x.cerradoAdmin) return cierreRemoto(id, 'cerrado', x.cierre);
    }).catch(function () {});
  }, 60000);
  /* En la pantalla principal: actualiza el estado de los sectores de este celular */
  function revisarRemotos(r) {
    return DB.todos('sesiones').then(function (ss) {
      var cambios = ss.filter(function (s) { return s.estado === 'abierta'; }).map(function (s) {
        if ((r.eliminadas || []).indexOf(s.id) >= 0) return marcarRemoto(s.id, 'eliminado');
        var x = (r.sesiones || []).filter(function (z) { return z.id === s.id; })[0];
        if (x && x.estado === 'FINALIZADA' && x.cerradoConc) return marcarRemoto(s.id, 'conciliado', x.cierre);
        if (x && x.estado === 'FINALIZADA' && x.cerradoAdmin) return marcarRemoto(s.id, 'cerrado', x.cierre);
        return null;
      }).filter(Boolean);
      if (cambios.length) return Promise.all(cambios).then(function () { if (!$('p1').hidden) renderFinalizados(); });
    });
  }
  function quitarLocal(id) {
    return confirmar('Quitar de este celular', 'Se borra de este celular lo cargado en este sector. En el Drive no cambia nada.', 'Quitar', 'Cancelar')
      .then(function (ok) {
        if (!ok) return;
        return DB.registrosDe(id).then(function (regs) {
          return regs.reduce(function (p, r) { return p.then(function () { return DB.del('registros', r.id); }); }, Promise.resolve());
        }).then(function () { return DB.del('sesiones', id); }).then(renderFinalizados);
      });
  }

  /* ================= Solo lectura ================= */
  var VISTA = { id: null, origen: 'p1', local: false };
  function pintarVista(info, filas, pendientes) {
    $('ver-titulo').textContent = info.sector + ' · ' + info.ubicacion + sufijoControl(info);
    $('ver-sub').textContent = (info.personas || []).join(', ') + (info.encargado ? ' · Enc.: ' + info.encargado : '');
    var estado = info.eliminado ? 'Eliminado por el administrador'
      : info.estado === 'EN CURSO' ? 'En curso'
      : (info.cerradoConc ? 'Cerrado: el sector ya tiene conciliación' : info.cerradoAdmin ? 'Cerrado por el administrador' : 'Finalizado');
    var datos = [['Estado', estado], ['Inicio', info.inicio || '—']];
    if (info.cierre) datos.push(['Cierre', info.cierre]);
    if (info.actualizado) datos.push(['Último cambio', hace(info.actualizado)]);
    datos.push(['Artículos', String(filas.length)]);
    $('ver-info').innerHTML = '<p class="ver-aviso">' + ICONOS.svg('ojo') + '<span>' + (VISTA.local ? 'Solo lectura: lo cargado en este celular.' : 'Solo lectura: lo que tiene la planilla del Drive.') + '</span></p>' +
      '<dl class="info-tabla">' + datos.map(function (d) { return '<dt>' + esc(d[0]) + '</dt><dd>' + esc(d[1]) + '</dd>'; }).join('') + '</dl>';
    $('ver-lista-titulo').textContent = 'Artículos cargados (' + filas.length + ')';
    var orden = filas.slice().reverse();   // el más reciente arriba, como en la carga
    $('ver-lista').innerHTML = orden.length
      ? orden.map(function (f) { return filaHtml(f, pendientes ? pendientes(f) : false, false); }).join('')
      : '<li class="lista-vacia">Todavía no hay artículos cargados.</li>';
    $('ver-ayuda').textContent = pendientes && filas.some(pendientes)
      ? 'Las filas en color no llegaron a la planilla del Drive.'
      : 'Solo lectura: no se puede agregar ni modificar nada.';
  }
  function verRemoto(id, origen) {
    VISTA = { id: id, origen: origen || 'p1', local: false };
    modalEspera('Cargando...', 'Leyendo los artículos del Drive.');
    return API.ver(CFG.api_url, CLAVE, id).then(function (v) {
      cerrarModal(null);
      mostrar('p-ver');
      pintarVista(v.sesion, v.filas || []);
    }).catch(function (e) {
      cerrarModal(null);
      if (e.codigo === 'red' || e.codigo === 'sin_url') return aviso('Se necesita conexión', 'Para ver un sector se necesita conexión a internet.');
      return aviso('No se pudo abrir', API.mensaje(e));
    });
  }
  function verLocal(id) {
    VISTA = { id: id, origen: 'p1', local: true };
    return DB.get('sesiones', id).then(function (s) {
      return DB.registrosDe(id).then(function (regs) {
        regs.sort(function (a, b) { return a.seq - b.seq; });
        mostrar('p-ver');
        pintarVista({ sector: s.sector, ubicacion: s.ubicacion, control: s.control, tipo: s.tipo, personas: personasDe(s), encargado: s.encargado,
          estado: s.estado === 'abierta' ? 'EN CURSO' : 'FINALIZADA', cerradoAdmin: s.cerradoAdmin, cerradoConc: s.cerradoConc, eliminado: s.eliminadoAdmin,
          inicio: s.inicio, cierre: s.cierre }, regs, function (r) { return esPendiente(r, s); });
      });
    });
  }
  $('ver-volver').addEventListener('click', function () {
    if (VISTA.origen === 'p-admin') { mostrar('p-admin'); return; }
    irPantalla1();
  });
  $('ver-actualizar').addEventListener('click', function () {
    if (VISTA.local) verLocal(VISTA.id); else verRemoto(VISTA.id, VISTA.origen);
  });

  function hace(iso) {
    var t = Date.parse(iso);
    if (!t) return '—';
    var min = Math.round((Date.now() - t) / 60000);
    if (min < 1) return 'hace menos de 1 minuto';
    if (min < 60) return 'hace ' + min + (min === 1 ? ' minuto' : ' minutos');
    var h = Math.floor(min / 60);
    if (h < 24) return 'hace ' + h + (h === 1 ? ' hora' : ' horas');
    var d = new Date(t);
    return dos(d.getDate()) + '-' + dos(d.getMonth() + 1) + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes());
  }

  /* ================= Panel de administrador ================= */
  var ADMIN = { clave: '', sesiones: [] };
  function entrarAdmin() {
    pedirClaveAdmin('Panel de administrador', 'Ingresar la clave de administrador.').then(function (ca) {
      if (!ca) return;
      modalEspera('Verificando...', '');
      API.admin(CFG.api_url, CLAVE, ca).then(function (r) {
        cerrarModal(null);
        ADMIN.clave = ca;
        ADMIN.sesiones = r.sesiones || [];
        llenarFiltrosAdmin();
        mostrar('p-admin');
        pintarAdmin();
      }).catch(function (e) {
        cerrarModal(null);
        if (e.codigo === 'red' || e.codigo === 'sin_url') return aviso('Se necesita conexión', 'El panel de administrador necesita conexión a internet.');
        return aviso(e.codigo === 'clave_admin' ? 'Clave incorrecta' : 'No se pudo entrar', API.mensaje(e));
      });
    });
  }
  function recargarAdmin() {
    return API.admin(CFG.api_url, CLAVE, ADMIN.clave).then(function (r) {
      ADMIN.sesiones = r.sesiones || [];
      pintarAdmin();
    }).catch(function (e) { aviso('No se pudo actualizar', API.mensaje(e)); });
  }
  function llenarFiltrosAdmin() {
    var ubis = (DATOS.ubicaciones || []).map(function (u) { return u.nombre; });
    ADMIN.sesiones.forEach(function (x) { if (ubis.indexOf(x.ubicacion) < 0) ubis.push(x.ubicacion); });
    var su = $('admin-ubicacion'), prev = su.value;
    su.innerHTML = '<option value="">Todas las ubicaciones</option>' + ubis.map(function (u) { return '<option>' + esc(u) + '</option>'; }).join('');
    su.value = ubis.indexOf(prev) >= 0 ? prev : '';
  }
  function estadoAdminDe(x) { return x.estado === 'EN CURSO' ? 'curso' : 'final'; }
  function pintarAdmin() {
    var fu = $('admin-ubicacion').value, fe = $('admin-estado').value;
    var lista = ADMIN.sesiones.filter(function (x) {
      return (!fu || x.ubicacion === fu) && (!fe || estadoAdminDe(x) === fe);
    }).sort(function (a, b) {
      if (estadoAdminDe(a) !== estadoAdminDe(b)) return estadoAdminDe(a) === 'curso' ? -1 : 1;
      return String(b.actualizado || b.id).localeCompare(String(a.actualizado || a.id));
    });
    var enCurso = ADMIN.sesiones.filter(function (x) { return x.estado === 'EN CURSO'; }).length;
    $('admin-sub').textContent = ADMIN.sesiones.length + ' sectores · ' + enCurso + ' en curso';
    var ul = $('admin-lista');
    ul.innerHTML = '';
    if (!lista.length) { ul.innerHTML = '<li class="lista-vacia">No hay sectores con ese filtro.</li>'; return; }
    lista.forEach(function (x) {
      var li = document.createElement('li');
      li.className = 'fin-item' + (x.estado === 'EN CURSO' ? ' en-curso' : ' cerrado');
      var estado = x.estado === 'EN CURSO'
        ? '<span class="fin-estado curso">' + ICONOS.svg('lapiz') + 'En curso</span>'
        : '<span class="fin-estado ok">' + ICONOS.svg('nubeOk') + (x.cerradoConc ? 'Cerrado: el sector ya tiene conciliación' : x.cerradoAdmin ? 'Cerrado por el administrador' : 'Finalizado') + '</span>';
      li.innerHTML =
        '<div class="fin-cabeza"><div class="fin-titulo">' + esc(x.sector) + ' · ' + esc(x.ubicacion) + sufijoControl(x) + '</div></div>' +
        '<div class="fin-dato">' + esc((x.personas || []).join(', ')) + (x.encargado ? ' · Encargado: ' + esc(x.encargado) : '') + '</div>' +
        '<div class="fin-dato">' + lineasTexto(x.filas) + ' · Inicio: ' + esc(x.inicio || '—') + (x.cierre ? ' · Cierre: ' + esc(x.cierre) : '') + '</div>' +
        '<div class="fin-dato">Último cambio: ' + esc(hace(x.actualizado)) + '</div>' +
        (esFinal(x) && x.estado === 'EN CURSO' && x.faltan > 0 ? '<div class="fin-dato fin-faltan">Faltan corregir ' + x.faltan + (x.faltan === 1 ? ' artículo' : ' artículos') + ' (en violeta)</div>' : '') + estado +
        '<div class="fin-botones"></div>';
      var bot = li.querySelector('.fin-botones');
      bot.appendChild(botonChico('Ver', 'ojo', 'btn-marino', function () { verRemoto(x.id, 'p-admin'); }));
      if (x.estado === 'EN CURSO') bot.appendChild(botonChico('Cerrar sector', 'bandera', 'btn-fantasma', function () { cerrarAdmin(x); }));
      bot.appendChild(botonChico('Eliminar', 'x', 'btn-borrar', function () { eliminarAdmin(x); }));
      ul.appendChild(li);
    });
  }
  function cerrarAdmin(x) {
    confirmar('¿Cerrar el sector ' + x.sector + ' (' + x.ubicacion + ')?',
      'Último cambio: ' + hace(x.actualizado) + ' · ' + lineasTexto(x.filas) + ' en la planilla. Si alguien lo está cargando, en su celular aparece que el administrador lo cerró y ya no puede cargar más. La planilla queda como FINALIZADA.',
      'Cerrar sector', 'Cancelar').then(function (ok) {
      if (!ok) return;
      modalEspera('Cerrando...', '');
      API.cerrar(CFG.api_url, CLAVE, x.id, ADMIN.clave).then(function () {
        cerrarModal(null); toast('Sector cerrado', null, 2000); return recargarAdmin();
      }).catch(function (e) {
        cerrarModal(null);
        if (e.codigo === 'faltan_corregir') {
          var n = (e.datos && e.datos.faltan) || 0;
          recargarAdmin();
          return aviso('No se puede cerrar el control final',
            'En la planilla del Drive todavía ' + (n === 1 ? 'falta corregir 1 artículo' : 'faltan corregir ' + n + ' artículos') +
            ' de la conciliación (los violetas). Se puede cerrar recién cuando todos tengan su cantidad cargada. Si no se va a terminar, se puede eliminar.');
        }
        aviso('No se pudo cerrar', API.mensaje(e));
      });
    });
  }
  function eliminarAdmin(x) {
    abrirModal({
      titulo: '¿Eliminar definitivamente el sector ' + x.sector + ' (' + x.ubicacion + ')?',
      html: '<p><b>Se borra el registro de este control y su planilla del Drive</b> (' + lineasTexto(x.filas) + '; va a la papelera del Drive).</p>' +
        '<p>Si alguien lo está cargando, en su celular aparece que el administrador lo eliminó y ya no puede seguir.</p>' +
        '<p><b>No se puede deshacer.</b></p>',
      enFila: true,
      botones: [{ texto: 'Cancelar', valor: false }, { texto: 'Eliminar definitivamente', clase: 'btn-borrar', valor: true }]
    }).then(function (ok) {
      if (!ok) return;
      modalEspera('Eliminando...', '');
      API.eliminarAdmin(CFG.api_url, CLAVE, x.id, ADMIN.clave).then(function () {
        cerrarModal(null); toast('Sector eliminado', null, 2000); return recargarAdmin();
      }).catch(function (e) { cerrarModal(null); aviso('No se pudo eliminar', API.mensaje(e)); });
    });
  }
  $('admin-ubicacion').addEventListener('change', pintarAdmin);
  $('admin-estado').addEventListener('change', pintarAdmin);
  $('admin-actualizar').addEventListener('click', function () {
    modalEspera('Actualizando...', '');
    recargarAdmin().then(function () { cerrarModal(null); });
  });
  $('admin-salir').addEventListener('click', function () { ADMIN.clave = ''; ADMIN.sesiones = []; irPantalla1(); });

  /* ================= Pantalla 2 ================= */
  function abrirSesion(s) {
    SESION = s;
    return DB.registrosDe(s.id).then(function (rs) {
      REGISTROS = rs.sort(function (a, b) { return a.seq - b.seq; });
      pintarBarra();
      SYNC.estado = 'ok'; SYNC.error = '';
      if (pendienteSync(s)) programarSync(800); else pintarSync();
      mostrar('p2');
      limpiarForm();
      renderRegistros();
      $('obs-contador').textContent = '0/' + CFG.MAX_OBSERVACIONES;
      $('f-obs').maxLength = CFG.MAX_OBSERVACIONES;
      document.documentElement.style.setProperty('--pulsacion', CFG.PULSACION_LARGA_MS + 'ms');
    });
  }

  function pintarBarra() {
    var s = SESION;
    $('barra-sector').textContent = s.sector + ' · ' + s.ubicacion + sufijoControl(s);
    document.body.classList.toggle('modo-final', esFinal(s));
    $('barra-personas').textContent = personasDe(s).join(', ') + ' · Enc.: ' + s.encargado;
  }
  function cambiarPersonas() {
    elegirPersonas(personasDe(SESION), 'Personas que controlan este sector').then(function (el) {
      if (!el) return;
      SESION.personas = el;
      SESION.persona = el.join(', ');
      DB.put('sesiones', SESION).then(function () { pintarBarra(); huboCambio(); toast('Personas actualizadas', null, 1600); });
    });
  }

  $('barra-info').addEventListener('click', function () {
    if (!SESION) return;
    aviso('Sector ' + SESION.sector + ' · ' + SESION.ubicacion, SESION.sectorDesc || 'Sin descripción.');
  });

  /* ---- Artículo: un solo campo para buscar por SKU o por nombre (o marca) ---- */
  var fArt = $('f-art'), fCant = $('f-cant'), fVenc = $('f-venc'), fObs = $('f-obs');
  var LISTA = { ul: $('sugerencias'), limite: 0, activa: -1 };

  /* Primero el SKU exacto, después los SKU que empiezan igual y después las coincidencias por palabras */
  function buscarArticulos(texto, limite) {
    var q = normSku(texto).toLowerCase();
    var toks = normTexto(String(texto).replace(/·/g, ' ')).split(' ').filter(Boolean);
    if (!toks.length) return { res: [], mas: false };
    var exacto = CATALOGO[q.toUpperCase()];
    var res = exacto ? [{ k: exacto.sku, nombre: exacto.nombre, marca: exacto.marca }] : [];
    var prefijo = [], porTexto = [];
    for (var i = 0; i < INDICE.length; i++) {
      var it = INDICE[i], k = it.k.toLowerCase();
      if (k === q) continue;
      if (q && k.indexOf(q) === 0) { if (prefijo.length <= limite) prefijo.push(it); continue; }
      if (porTexto.length > limite) continue;
      var ok = true;
      for (var j = 0; j < toks.length; j++) { if (it.t.indexOf(toks[j]) < 0) { ok = false; break; } }
      if (ok) porTexto.push(it);
    }
    var todo = res.concat(prefijo, porTexto);
    return { res: todo.slice(0, limite), mas: todo.length > limite };
  }

  function mostrarLista(conservarLimite) {
    var L = LISTA;
    var v = fArt.value;
    if (normTexto(v).length < 2 && !CATALOGO[normSku(v)]) { cerrarLista(); return; }
    if (!conservarLimite) L.limite = CFG.MAX_SUGERENCIAS;
    var scroll = L.ul.scrollTop;
    var r = buscarArticulos(v, L.limite);
    L.activa = -1;
    if (!r.res.length) {
      L.ul.innerHTML = '<li class="opcion-vacia">Sin coincidencias en el catálogo</li>';
    } else {
      L.ul.innerHTML = r.res.map(function (a, i) {
        var elegido = form.sel === a.k;
        return '<li class="opcion opcion-foto' + (elegido ? ' activa' : '') + '" role="option" id="sug-' + i + '" data-sku="' + esc(a.k) + '" aria-selected="' + elegido + '">' +
          miniHtml(a.k) + '<span class="opcion-texto">' +
          '<span class="opcion-nombre">' + esc(a.nombre) + '</span>' +
          '<span class="opcion-linea"><span class="opcion-sku">' + esc(a.k) + '</span>' +
          (a.marca ? '<span class="opcion-marca">' + esc(a.marca) + '</span>' : '') + '</span></span></li>';
      }).join('') +
      (r.mas
        ? '<li class="opcion-mas"><button type="button" class="btn btn-fantasma btn-chico btn-full" data-mas="1">Cargar más resultados</button></li>'
        : (r.res.length > 6 ? '<li class="opcion-total">' + r.res.length + ' resultados</li>' : ''));
    }
    L.ul.hidden = false;
    if (conservarLimite) L.ul.scrollTop = scroll;
    fArt.setAttribute('aria-expanded', 'true');
  }
  function cerrarLista() {
    LISTA.ul.hidden = true;
    fArt.setAttribute('aria-expanded', 'false');
    fArt.removeAttribute('aria-activedescendant');
  }
  function cerrarSugerencias() { cerrarLista(); }

  /* Debajo del campo se muestra el artículo elegido (SKU, nombre y marca) */
  function pintarElegido() {
    var el = $('art-elegido');
    var a = form.sel && CATALOGO[form.sel];
    if (!a) { el.hidden = true; el.innerHTML = ''; return; }
    el.innerHTML = (urlImagen(a.sku) ? miniHtml(a.sku, 'mini-grande') : ICONOS.svg('check')) +
      '<span><span class="mono elegido-sku">' + esc(a.sku) + '</span> · ' + esc(a.nombre) +
      (a.marca ? ' · <span class="elegido-marca">' + esc(a.marca) + '</span>' : '') + '</span>';
    el.dataset.sku = a.sku;
    el.hidden = false;
  }

  function elegirArticulo(k) {
    var a = CATALOGO[k];
    if (!a) return;
    form.sel = k;
    fArt.value = a.nombre;
    form.textoElegido = fArt.value;
    cerrarLista();
    quitarError(fArt);
    pintarElegido();
    ajustarCasillaSerie();
    fCant.focus();
  }

  // pointerdown + preventDefault: se elige antes de que el campo pierda el foco
  LISTA.ul.addEventListener('pointerdown', function (e) { e.preventDefault(); });
  LISTA.ul.addEventListener('click', function (e) {
    if (e.target.closest('[data-mas]')) {
      LISTA.limite += CFG.MAX_SUGERENCIAS;
      mostrarLista(true);
      fArt.focus({ preventScroll: true });
      return;
    }
    var li = e.target.closest('.opcion');
    if (li) elegirArticulo(li.getAttribute('data-sku'));
  });

  fArt.addEventListener('input', function () {
    var k = normSku(fArt.value);
    if (k && CATALOGO[k]) form.sel = k;                         // SKU exacto: queda elegido sin cambiar lo escrito
    else if (fArt.value !== form.textoElegido) form.sel = null;  // se cambió el texto del artículo elegido
    quitarError(fArt);
    pintarElegido();
    mostrarLista();   // con un SKU exacto igual muestra los parecidos (ej.: 32791 y 32791-F)
    ajustarCasillaSerie();
  });
  fArt.addEventListener('focus', function () { if (!form.sel && fArt.value && LISTA.ul.hidden) mostrarLista(); });
  fArt.addEventListener('keydown', function (e) {
    var items = LISTA.ul.querySelectorAll('.opcion');
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !LISTA.ul.hidden && items.length) {
      e.preventDefault();
      LISTA.activa = (LISTA.activa + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach(function (it, i) { it.setAttribute('aria-selected', i === LISTA.activa ? 'true' : 'false'); });
      fArt.setAttribute('aria-activedescendant', items[LISTA.activa].id);
      items[LISTA.activa].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Escape') {
      cerrarLista();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!LISTA.ul.hidden && items.length && (LISTA.activa >= 0 || !form.sel)) elegirArticulo(items[Math.max(LISTA.activa, 0)].getAttribute('data-sku'));
      else if (form.sel) { cerrarLista(); fCant.focus(); }
      else if (fArt.value.trim()) mostrarError('No hay ningún artículo con ese SKU o nombre.', fArt);
    }
  });

  /* ---- Botón X para borrar lo escrito en el artículo y la cantidad ---- */
  document.querySelectorAll('.limpiar-campo').forEach(function (b) {
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function () {
      var c = $(b.getAttribute('data-campo'));
      if (c.readOnly) return;
      c.value = '';
      c.dispatchEvent(new Event('input', { bubbles: true }));
      c.focus();
    });
  });
  document.addEventListener('focusin', function (e) {
    if (e.target !== fArt) cerrarLista();
  });

  /* ---- Ojito para mostrar u ocultar las claves ---- */
  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('.ver-clave')) e.preventDefault();
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.ver-clave');
    if (!b) return;
    var inp = $(b.getAttribute('data-campo'));
    var mostrarla = inp.type === 'password';
    inp.type = mostrarla ? 'text' : 'password';
    b.innerHTML = ICONOS.svg(mostrarla ? 'ojoTachado' : 'ojo');
    b.setAttribute('aria-pressed', mostrarla ? 'true' : 'false');
    b.setAttribute('aria-label', mostrarla ? 'Ocultar la clave' : 'Mostrar la clave');
    inp.focus();
  });

  /* ---- Cantidad ---- */
  var MAX_SERIES = 100;
  fCant.addEventListener('input', function () {
    var limpio = fCant.value.replace(/[^0-9]/g, '');
    if (limpio !== fCant.value) fCant.value = limpio;
    quitarError(fCant);
    if (chkSerie.checked) pintarSeries();
  });

  /* ---- "Tiene nro. de serie": una caja de número de serie por unidad ---- */
  var chkSerie = $('f-tiene-serie');
  var seriesVals = [];   // lo escrito en cada caja (se conserva al cambiar la cantidad)

  function articuloIdentificado() { return !!(form.sel && CATALOGO[form.sel] && CATALOGO[form.sel].ident); }

  /* Ajusta la casilla al artículo elegido: identificado = marcada y fija */
  function ajustarCasillaSerie() {
    var ident = articuloIdentificado();
    $('check-serie').classList.toggle('fija', ident);
    if (ident && !chkSerie.checked) { chkSerie.checked = true; alCambiarSerie(); }
    else if (!ident && form.casillaFijaAntes && chkSerie.checked) { chkSerie.checked = false; alCambiarSerie(); }
    form.casillaFijaAntes = ident;
  }
  chkSerie.addEventListener('click', function (e) {
    if (articuloIdentificado() && !chkSerie.checked) {
      e.preventDefault();   // no se puede destildar
      aviso('Artículo identificado', 'Este artículo es identificado: cada unidad se carga con su número de serie, que es obligatorio.');
    }
  });
  chkSerie.addEventListener('change', alCambiarSerie);

  function leerSeries() {
    $('lista-series').querySelectorAll('input').forEach(function (inp, i) { seriesVals[i] = inp.value; });
  }
  function alCambiarSerie() {
    var con = chkSerie.checked;
    $('bloque-venc').hidden = con;
    $('bloque-series').hidden = !con;
    if (!con && fCant.readOnly) { fCant.readOnly = false; $('cant-ayuda').hidden = true; }
    if (con) { cerrarOpcionesVenc(); pintarSeries(); }
    quitarError(null);
  }
  function pintarSeries() {
    leerSeries();
    var cont = $('lista-series');
    var n = parseInt(fCant.value, 10) || 0;
    var ayuda = $('series-ayuda');
    if (n < 1) {
      cont.innerHTML = '';
      ayuda.textContent = SESION && esFinal(SESION) && fCant.value.trim() === '0'
        ? 'Con cantidad 0 no se cargan números de serie.'
        : 'Ingresar la cantidad para cargar un número de serie por unidad.';
      ayuda.hidden = false;
      return;
    }
    if (n > MAX_SERIES) {
      cont.innerHTML = '';
      ayuda.textContent = 'Con número de serie se pueden cargar hasta ' + MAX_SERIES + ' unidades por vez.';
      ayuda.hidden = false;
      return;
    }
    ayuda.hidden = true;
    var html = '';
    for (var i = 0; i < n; i++) {
      html += '<div class="serie-item"><span class="serie-num" aria-hidden="true">' + (i + 1) + '</span>' +
        '<input class="control mono" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="' + (i < n - 1 ? 'next' : 'done') + '"' +
        ' aria-label="Número de serie ' + (i + 1) + ' de ' + n + '" placeholder="Nro. de serie ' + (i + 1) + '" value="' + esc(seriesVals[i] || '') + '"></div>';
    }
    cont.innerHTML = html;
  }
  $('lista-series').addEventListener('input', function (e) {
    if (e.target.tagName === 'INPUT') { e.target.classList.remove('err'); $('form-error').textContent = ''; }
  });
  $('lista-series').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    var todos = Array.prototype.slice.call($('lista-series').querySelectorAll('input'));
    var i = todos.indexOf(e.target);
    if (i < todos.length - 1) todos[i + 1].focus(); else fObs.focus();
  });

  /* ---- Vencimiento (combo propio) ---- */
  function esOpcionVenc(v) {
    var t = String(v || '').trim().toLowerCase();
    return opcionesVenc().filter(function (o) { return o.trim().toLowerCase() === t; })[0] || null;
  }
  function abrirOpcionesVenc() {
    var ul = $('opciones-venc');
    var ops = opcionesVenc();
    ul.innerHTML = ops.length
      ? ops.map(function (o, i) {
          var sel = esOpcionVenc(fVenc.value) === o;
          return '<li class="opcion' + (sel ? ' activa' : '') + '" role="option" aria-selected="' + sel + '" data-i="' + i + '"><span class="opcion-nombre">' + esc(o) + '</span></li>';
        }).join('')
      : '<li class="opcion-vacia">No hay opciones cargadas en la hoja Vencimientos</li>';
    ul.hidden = false;
    $('btn-venc').setAttribute('aria-expanded', 'true');
  }
  function cerrarOpcionesVenc() {
    $('opciones-venc').hidden = true;
    $('btn-venc').setAttribute('aria-expanded', 'false');
  }
  $('btn-venc').addEventListener('pointerdown', function (e) { e.preventDefault(); });
  $('btn-venc').addEventListener('click', function () {
    if ($('opciones-venc').hidden) abrirOpcionesVenc(); else cerrarOpcionesVenc();
  });
  $('opciones-venc').addEventListener('pointerdown', function (e) { e.preventDefault(); });
  $('opciones-venc').addEventListener('click', function (e) {
    var li = e.target.closest('.opcion');
    if (!li) return;
    fVenc.value = opcionesVenc()[Number(li.getAttribute('data-i'))];
    cerrarOpcionesVenc();
    fObs.focus({ preventScroll: true });
  });
  fVenc.addEventListener('input', function () { if (!$('opciones-venc').hidden) cerrarOpcionesVenc(); });
  fVenc.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarOpcionesVenc(); });

  document.addEventListener('pointerdown', function (e) {
    if (!e.target.closest) return;
    if (!e.target.closest('.campo-combo')) cerrarOpcionesVenc();
    if (!e.target.closest('.fila-sku')) cerrarLista();
  });

  /* ---- Observaciones ---- */
  fObs.addEventListener('input', function () {
    $('obs-contador').textContent = fObs.value.length + '/' + CFG.MAX_OBSERVACIONES;
  });

  /* ---- Que el teclado no tape el campo activo ---- */
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el.classList || !el.classList.contains('control') || $('p2').hidden) return;
    setTimeout(function () {
      var r = el.getBoundingClientRect();
      var alto = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      if (r.bottom > alto - 24 || r.top < 70) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 320);
  });

  /* ---- Errores de formulario ---- */
  function mostrarError(texto, campo) {
    $('form-error').textContent = texto;
    if (campo) { campo.classList.add('err'); campo.focus(); }
  }
  function quitarError(campo) {
    if (campo) campo.classList.remove('err');
    $('form-error').textContent = '';
  }

  function limpiarForm() {
    fArt.value = ''; fCant.value = ''; fVenc.value = ''; fObs.value = '';
    fCant.readOnly = false; $('cant-ayuda').hidden = true;
    form.sel = null; form.textoElegido = null; form.casillaFijaAntes = false;
    pintarElegido();
    chkSerie.checked = false; $('check-serie').classList.remove('fija');
    seriesVals = []; $('lista-series').innerHTML = '';
    $('bloque-venc').hidden = false; $('bloque-series').hidden = true;
    [fArt, fCant, fVenc, fObs].forEach(function (c) { c.classList.remove('err'); });
    $('form-error').textContent = '';
    $('obs-contador').textContent = '0/' + CFG.MAX_OBSERVACIONES;
    cerrarSugerencias(); cerrarOpcionesVenc();
    salirEdicion();
  }
  function salirEdicion() {
    form.editId = null;
    $('aviso-edicion').hidden = true;
    $('aviso-edicion').classList.remove('corrigiendo');
    $('btn-guardar').textContent = 'Guardar artículo';
    $('btn-cancelar-ed').hidden = true;
  }
  $('btn-limpiar').addEventListener('click', function () { limpiarForm(); fArt.focus(); });
  $('btn-cancelar-ed').addEventListener('click', function () { limpiarForm(); fArt.focus(); });

  /* ---- Guardar artículo ---- */
  function claveDup(sku, venc) { return normSku(sku) + '|' + String(venc || '').trim().toLowerCase(); }
  function normSerie(v) { return String(v || '').trim().toUpperCase(); }

  $('form-art').addEventListener('submit', function (e) {
    e.preventDefault();
    if (guardando || !SESION) return;
    guardarArticulo();
  });

  function guardarArticulo() {
    cerrarSugerencias(); cerrarOpcionesVenc();
    [fArt, fCant].forEach(function (c) { c.classList.remove('err'); });
    var cantTxt = fCant.value.trim();
    if (!fArt.value.trim()) return mostrarError('Falta el artículo: escribir el SKU o el nombre.', fArt);
    if (!form.sel || !CATALOGO[form.sel]) return mostrarError('Seleccionar un artículo de la lista.', fArt);
    var sku = form.sel;
    if (!cantTxt) return mostrarError('Falta la cantidad.', fCant);
    var cant = Number(cantTxt);
    var minimo = esFinal(SESION) ? 0 : 1;   // en el control final se puede cargar 0 (el artículo no está)
    if (!/^\d+$/.test(cantTxt) || cant < minimo) return mostrarError(minimo ? 'La cantidad debe ser un número entero mayor o igual a 1.' : 'La cantidad debe ser un número entero (0 o más).', fCant);
    var obs = fObs.value.trim().slice(0, CFG.MAX_OBSERVACIONES);
    var nombreCat = CATALOGO[sku].nombre;

    /* --- Con número de serie: una fila por unidad, cantidad 1 (con cantidad 0 no hay números de serie) --- */
    if (chkSerie.checked && cant > 0) {
      if (cant > MAX_SERIES) return mostrarError('Con número de serie se pueden cargar hasta ' + MAX_SERIES + ' unidades por vez.', fCant);
      var cajas = Array.prototype.slice.call($('lista-series').querySelectorAll('input'));
      var series = cajas.map(function (c) { return c.value.trim(); });
      var vacia = series.indexOf('');
      if (vacia >= 0) return mostrarError('Falta el número de serie ' + (vacia + 1) + ' de ' + series.length + '.', cajas[vacia]);
      for (var i = 0; i < series.length; i++) {
        for (var j = 0; j < i; j++) {
          if (normSerie(series[i]) === normSerie(series[j])) return mostrarError('El número de serie ' + series[i] + ' está repetido (cajas ' + (j + 1) + ' y ' + (i + 1) + ').', cajas[i]);
        }
      }
      var yaCargadas = REGISTROS.filter(function (r) {
        return r.id !== form.editId && r.sku === sku && r.serie && series.some(function (x) { return normSerie(x) === normSerie(r.serie); });
      }).map(function (r) { return r.serie; });
      if (yaCargadas.length) {
        return aviso('Número de serie repetido', (yaCargadas.length === 1 ? 'Este número de serie ya fue ingresado' : 'Estos números de serie ya fueron ingresados') +
          ' para este artículo: ' + yaCargadas.join(', ') + '.');
      }
      guardando = true;
      var editId = form.editId;
      var edit = REGISTROS.filter(function (r) { return r.id === editId; })[0];
      var p;
      if (edit && edit.serie && series.length === 1) {
        p = actualizarRegistro(editId, { sku: sku, nombre: nombreCat, cantidad: 1, venc: '', serie: series[0], obs: obs }).then(function (r) { return [r]; });
      } else {
        p = (editId ? borrarRegistro(editId) : Promise.resolve()).then(function () {
          return series.reduce(function (acc, sr) {
            return acc.then(function (lista) {
              return agregarRegistro({ sku: sku, nombre: nombreCat, cantidad: 1, venc: '', serie: sr, obs: obs }).then(function (r) { lista.push(r); return lista; });
            });
          }, Promise.resolve([]));
        });
      }
      return p.then(function (lista) {
        limpiarForm(); renderRegistros(lista[lista.length - 1].id);
        huboCambio();
        toast(editId ? 'Registro actualizado' : (lista.length === 1 ? 'Artículo guardado' : lista.length + ' unidades guardadas, una por número de serie'), null, 1800);
        fArt.focus();
      }).finally(function () { guardando = false; });
    }

    /* --- Sin número de serie --- */
    var vencTxt = fVenc.value.trim();
    var venc = esOpcionVenc(vencTxt) || vencTxt;
    var k = claveDup(sku, venc);
    var existente = REGISTROS.filter(function (r) { return r.id !== form.editId && !r.serie && claveDup(r.sku, r.venc) === k; })[0];

    if (!existente) {
      guardando = true;
      var datos = { sku: sku, nombre: nombreCat, cantidad: cant, venc: venc, serie: '', obs: obs };
      var p2 = form.editId ? actualizarRegistro(form.editId, datos) : agregarRegistro(datos);
      return p2.then(function (r) {
        var ed = !!form.editId;
        limpiarForm(); renderRegistros(r.id);
        huboCambio();
        toast(ed ? 'Registro actualizado' : 'Artículo guardado', null, 1400);
        fArt.focus();
      }).finally(function () { guardando = false; });
    }

    return abrirModal({
      titulo: 'Artículo ya ingresado',
      texto: 'Este artículo fue ingresado anteriormente, ¿desea sumar esta cantidad al artículo anterior?',
      enFila: true,
      botones: [{ texto: 'No', valor: false }, { texto: 'Sí', clase: 'btn-marino', valor: true }]
    }).then(function (si) {
      if (!si) { fCant.focus(); return; }
      guardando = true;
      existente.cantidad += cant;
      existente.actualizado = fechaHora();
      existente.v = (SESION.version || 0) + 1;
      if (obs) existente.obs = (existente.obs ? existente.obs + ' / ' + obs : obs).slice(0, CFG.MAX_OBSERVACIONES);
      var editId = form.editId;
      return DB.put('registros', existente).then(function () {
        if (editId) return borrarRegistro(editId);
      }).then(function () {
        limpiarForm(); renderRegistros(existente.id);
        huboCambio();
        toast('Cantidad sumada: ahora ' + existente.cantidad, null, 1800);
        fArt.focus();
      }).finally(function () { guardando = false; });
    });
  }

  function agregarRegistro(d) {
    SESION.seq = (SESION.seq || 0) + 1;
    var ahora = fechaHora();
    var r = { id: SESION.id + '-' + SESION.seq, sesionId: SESION.id, seq: SESION.seq, sku: d.sku, nombre: d.nombre, cantidad: d.cantidad, venc: d.venc || '', serie: d.serie || '', obs: d.obs, creado: ahora, actualizado: ahora, v: (SESION.version || 0) + 1 };
    return DB.put('sesiones', SESION).then(function () { return DB.put('registros', r); }).then(function () { REGISTROS.push(r); return r; });
  }
  function actualizarRegistro(id, d) {
    var r = REGISTROS.filter(function (x) { return x.id === id; })[0];
    if (!r) return Promise.reject(new Error('registro'));
    Object.assign(r, d, { actualizado: fechaHora(), v: (SESION.version || 0) + 1 });
    return DB.put('registros', r).then(function () { return r; });
  }
  function borrarRegistro(id) {
    return DB.del('registros', id).then(function () {
      REGISTROS = REGISTROS.filter(function (r) { return r.id !== id; });
    });
  }

  /* ---- Lista de registros ---- */
  function esPendiente(r, s) { return (r.v || 0) > ((s && s.versionSubida) || 0); }
  function filaHtml(r, pendiente, conFoco, corregida) {
    return '<li class="fila' + (pendiente ? ' sin-subir' : '') + (corregida ? ' corregida' : '') + '"' + (conFoco ? ' tabindex="0"' : '') + (r.id ? ' data-id="' + esc(r.id) + '"' : '') + ' data-sku="' + esc(r.sku) + '">' +
      miniHtml(r.sku) + '<div class="fila-texto">' +
      '<div class="fila-nombre">' + esc(r.nombre) + '</div>' +
      '<div class="fila-datos"><span class="mono">' + esc(r.sku) + '</span>' +
      '<span>Cant.: <span class="fila-cant">' + r.cantidad + '</span></span>' +
      (r.serie ? '<span>N.° serie: <span class="mono">' + esc(r.serie) + '</span></span>' : '') +
      (r.venc ? '<span>' + esc(r.venc) + '</span>' : '') +
      (r.obs ? '<span class="fila-obs">' + esc(r.obs) + '</span>' : '') +
      (pendiente ? '<span class="fila-pend">Sin guardar en el Drive</span>' : '') +
      '</div></div></li>';
  }
  /* Se ven 7 filas y media (la media fila avisa que hay más); después la lista desliza por dentro */
  var FILAS_VISIBLES = 7.5;
  function ajustarAltoLista(ul) {
    var filas = ul.querySelectorAll('.fila');
    if (filas.length <= FILAS_VISIBLES) { ul.style.maxHeight = 'none'; return; }
    var enteras = Math.floor(FILAS_VISIBLES);
    var base = filas[0].offsetTop;
    var alto = filas[enteras].offsetTop - base + filas[enteras].offsetHeight * (FILAS_VISIBLES - enteras);
    ul.style.maxHeight = Math.round(alto + 2) + 'px';
  }
  window.addEventListener('resize', function () { if (!$('p2').hidden) ajustarAltoLista($('lista-registros')); });
  ['art-elegido', 'lista-registros', 'ver-lista'].forEach(function (id) {
    $(id).addEventListener('click', function (e) {
      var img = e.target.closest && e.target.closest('img.mini');
      if (!img || this.dataset.ignorarClick) return;
      var cont = img.closest('[data-sku]');
      if (!cont) return;
      var sku = cont.getAttribute('data-sku');
      ampliarFoto(sku, CATALOGO[normSku(sku)] ? CATALOGO[normSku(sku)].nombre : '');
    });
  });
  /* Control final: artículos de la conciliación que todavía no tienen cantidad cargada (en violeta, arriba de todo) */
  function pendientesFinal() {
    if (!esFinal(SESION)) return [];
    var cargados = {};
    REGISTROS.forEach(function (r) { cargados[normSku(r.sku)] = 1; });
    return (SESION.precarga || []).filter(function (p) { return !cargados[normSku(p.sku)]; });
  }
  function filaCorregirHtml(p) {
    return '<li class="fila fila-corregir" tabindex="0" data-corregir="' + esc(p.sku) + '" data-sku="' + esc(p.sku) + '">' +
      miniHtml(p.sku) + '<div class="fila-texto">' +
      '<div class="fila-nombre">' + esc(p.nombre) + '</div>' +
      '<div class="fila-datos"><span class="mono">' + esc(p.sku) + '</span>' +
      '<span class="fila-tag-corregir">A corregir · tocar para cargar</span>' +
      (p.pista ? '<span class="fila-pista">' + esc(p.pista) + '</span>' : '') +
      '</div></div></li>';
  }
  function pintarPendientesFinal(pend) {
    var el = $('corr-pend');
    var ayuda = document.querySelector('.ayuda-lista');
    if (ayuda) ayuda.textContent = esFinal(SESION)
      ? 'Tocar un artículo en violeta para cargar su cantidad. Mantener pulsada una fila ya cargada para editarla o borrarla. Las filas en color ámbar todavía no llegaron al Drive.'
      : 'Mantener pulsada una fila para editar o borrar. Las filas en color ámbar todavía no llegaron al Drive.';
    if (!esFinal(SESION)) { el.hidden = true; return; }
    var total = (SESION.precarga || []).length;
    el.hidden = false;
    el.classList.toggle('listo', !pend.length);
    if (!total) el.innerHTML = ICONOS.svg('check') + '<span>La conciliación de este sector no tiene artículos para recontar. Se pueden agregar artículos nuevos.</span>';
    else if (pend.length) el.innerHTML = ICONOS.svg('alerta') + '<span><b>Faltan corregir ' + pend.length + ' de ' + total + (total === 1 ? ' artículo' : ' artículos') + '</b> (en violeta). Tocar cada uno y cargar la cantidad, aunque sea 0.</span>';
    else el.innerHTML = ICONOS.svg('check') + '<span><b>Todos los artículos a corregir están cargados</b> (' + total + ' de ' + total + '). Ya se puede finalizar.</span>';
  }
  function renderRegistros(resaltarId) {
    var ul = $('lista-registros');
    var pend = pendientesFinal();
    pintarPendientesFinal(pend);
    $('barra-cuenta').textContent = REGISTROS.length;
    $('lista-titulo').textContent = 'Artículos cargados (' + REGISTROS.length + ')';
    if (!REGISTROS.length && !pend.length) {
      ul.innerHTML = '<li class="lista-vacia">Todavía no hay artículos cargados en este sector.</li>';
      return;
    }
    var orden = REGISTROS.slice().sort(function (a, b) { return b.seq - a.seq; });
    var scroll = ul.scrollTop;
    var deConc = {};
    if (esFinal(SESION)) (SESION.precarga || []).forEach(function (p) { deConc[normSku(p.sku)] = 1; });
    ul.innerHTML = pend.map(filaCorregirHtml).join('') +
      orden.map(function (r) { return filaHtml(r, esPendiente(r, SESION), true, deConc[normSku(r.sku)]); }).join('');
    ajustarAltoLista(ul);
    ul.scrollTop = scroll;
    if (resaltarId) {
      var li = ul.querySelector('[data-id="' + resaltarId + '"]');
      if (li) { li.classList.add('resaltada'); li.scrollIntoView({ block: 'nearest' }); }
    }
  }
  /* Después de cada guardado en el Drive se quita el color de lo que ya llegó */
  function marcarSubidos() {
    if (!SESION || $('p2').hidden) return;
    $('lista-registros').querySelectorAll('.fila.sin-subir').forEach(function (li) {
      var r = REGISTROS.filter(function (x) { return x.id === li.getAttribute('data-id'); })[0];
      if (r && !esPendiente(r, SESION)) {
        li.classList.remove('sin-subir');
        var t = li.querySelector('.fila-pend'); if (t) t.remove();
      }
    });
  }

  /* Pulsación larga sobre una fila */
  (function () {
    var ul = $('lista-registros');
    var t = null, fila = null, x0 = 0, y0 = 0;
    function cancelar() {
      clearTimeout(t); t = null;
      if (fila) fila.classList.remove('presionando');
      fila = null;
    }
    ul.addEventListener('pointerdown', function (e) {
      var li = e.target.closest('.fila');
      if (!li || (e.pointerType === 'mouse' && e.button !== 0)) return;
      cancelar();
      fila = li; x0 = e.clientX; y0 = e.clientY;
      li.classList.add('presionando');
      t = setTimeout(function () {
        var id = li.getAttribute('data-id');
        ul.dataset.ignorarClick = '1';   // el click que sigue a la pulsación larga no agranda la foto
        setTimeout(function () { delete ul.dataset.ignorarClick; }, 600);
        cancelar();
        vibrar(35);
        if (li.hasAttribute('data-corregir')) corregirArticulo(li.getAttribute('data-corregir'));
        else menuRegistro(id);
      }, CFG.PULSACION_LARGA_MS);
    });
    ul.addEventListener('pointermove', function (e) {
      if (t && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) cancelar();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { ul.addEventListener(ev, cancelar); });
    ul.addEventListener('scroll', cancelar, { passive: true });
    ul.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ul.addEventListener('keydown', function (e) {
      var li = e.target.closest('.fila');
      if (!li || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      if (li.hasAttribute('data-corregir')) corregirArticulo(li.getAttribute('data-corregir'));
      else menuRegistro(li.getAttribute('data-id'));
    });
    // un toque sobre un artículo violeta (fuera de la foto) también lo carga
    ul.addEventListener('click', function (e) {
      var li = e.target.closest('.fila-corregir');
      if (!li || ul.dataset.ignorarClick || (e.target.closest && e.target.closest('img.mini'))) return;
      corregirArticulo(li.getAttribute('data-corregir'));
    });
  })();

  /* Carga un artículo de la conciliación en el formulario para ingresar su cantidad */
  function corregirArticulo(sku) {
    var k = normSku(sku);
    var p = (SESION && SESION.precarga || []).filter(function (x) { return normSku(x.sku) === k; })[0];
    if (!p) return;
    limpiarForm();
    if (!CATALOGO[k]) CATALOGO[k] = { sku: k, nombre: p.nombre, marca: '', ident: false };   // no está en "Datos"
    elegirArticulo(k);
    var av = $('aviso-edicion');
    av.textContent = 'Corrigiendo artículo de la conciliación' + (p.pista ? ' · ' + p.pista : '');
    av.classList.add('corrigiendo');
    av.hidden = false;
    $('btn-cancelar-ed').hidden = false;
    $('form-art').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function resumenHtml(r) {
    return '<div class="resumen"><b>' + esc(r.nombre) + '</b>' +
      '<span>SKU: <span class="mono">' + esc(r.sku) + '</span></span>' +
      '<span>Cantidad: <span class="mono">' + r.cantidad + '</span></span>' +
      (r.serie ? '<span>Nro. de serie: <span class="mono">' + esc(r.serie) + '</span></span>' : '') +
      (r.venc ? '<span>Vencimiento: ' + esc(r.venc) + '</span>' : '') +
      (r.obs ? '<span>Observaciones: ' + esc(r.obs) + '</span>' : '') +
      '<span class="texto-sec" style="text-align:left">Última modificación: ' + esc(r.actualizado) + '</span></div>';
  }

  function menuRegistro(id) {
    var r = REGISTROS.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    abrirModal({
      titulo: 'Registro',
      html: resumenHtml(r),
      botones: [
        { texto: 'Editar', clase: 'btn-marino', icono: 'lapiz', valor: 'editar' },
        { texto: 'Borrar', clase: 'btn-borrar', icono: 'x', alPulsar: function () { confirmarBorrado(r); } },
        { texto: 'Cancelar', valor: null }
      ]
    }).then(function (v) { if (v === 'editar') editarRegistro(r); });
  }

  function confirmarBorrado(r) {
    renderModal({
      titulo: '¿Borrar este registro?',
      html: resumenHtml(r),
      enFila: true,
      botones: [
        { texto: 'No', valor: null },
        { texto: 'Sí', clase: 'btn-borrar', alPulsar: function () {
          DB.del('registros', r.id).then(function () {
            REGISTROS = REGISTROS.filter(function (x) { return x.id !== r.id; });
            if (form.editId === r.id) limpiarForm();
            renderRegistros();
            huboCambio();
            cerrarModal(null);
            toast('Registro borrado', null, 1400);
          });
        } }
      ]
    });
    setTimeout(function () { var b = $('modal-botones').querySelector('button'); if (b) b.focus(); }, 30);
  }

  function editarRegistro(r) {
    limpiarForm();
    form.editId = r.id;
    form.sel = r.sku;
    fArt.value = r.nombre;
    form.textoElegido = fArt.value;
    pintarElegido();
    fVenc.value = r.venc || '';
    fCant.value = String(r.cantidad);
    fObs.value = r.obs || '';
    $('obs-contador').textContent = fObs.value.length + '/' + CFG.MAX_OBSERVACIONES;
    if (r.serie) {
      // una fila con número de serie es una unidad: se edita su número, la cantidad queda en 1
      fCant.value = '1'; fCant.readOnly = true;
      $('cant-ayuda').textContent = 'Cada unidad con número de serie es una fila: la cantidad queda en 1.';
      $('cant-ayuda').hidden = false;
      seriesVals = [r.serie];
      chkSerie.checked = true;
      alCambiarSerie();
    }
    ajustarCasillaSerie();
    $('aviso-edicion').textContent = 'Editando registro';
    $('aviso-edicion').classList.remove('corrigiendo');
    $('aviso-edicion').hidden = false;
    $('btn-guardar').textContent = 'Guardar cambios';
    $('btn-cancelar-ed').hidden = false;
    $('form-art').scrollIntoView({ block: 'start', behavior: 'smooth' });
    setTimeout(function () {
      var destino = r.serie ? $('lista-series').querySelector('input') : fCant;
      if (destino) destino.focus({ preventScroll: true });
    }, 250);
  }

  /* ================= Planilla (filas comunes para Drive y Excel) ================= */
  function filasPlanilla(s, regs, estado) {
    var filas = [
      [{ v: 'Personas', negrita: true }, personasDe(s).join(', ')],
      [{ v: 'Ubicación', negrita: true }, s.ubicacion],
      [{ v: 'Sector', negrita: true }, s.sector],
      [{ v: 'Control', negrita: true }, textoControlDe(s)],
      [{ v: 'Encargado', negrita: true }, s.encargado],
      [{ v: 'Fecha de inicio', negrita: true }, s.inicio],
      [{ v: 'Fecha de cierre', negrita: true }, estado === 'PARCIAL' ? '' : s.cierre],
      [{ v: 'ID de sesión', negrita: true }, s.id],
      [{ v: 'Estado', negrita: true }, estado],
      [],
      ['SKU', 'Nombre', 'Cantidad', 'Observaciones', 'Vencimiento', 'Nro. de serie'].map(function (t) { return { v: t, negrita: true }; })
    ];
    regs.forEach(function (r) { filas.push([r.sku, r.nombre, { v: r.cantidad, tipo: 'n' }, r.obs || '', r.venc || '', r.serie || '']); });
    return filas;
  }
  function nombreBase(s) {
    var quienes = personasDe(s).join(' - ').slice(0, 80).trim();
    var base = esFinal(s) ? 'Correccion ' + s.sector + ' ' + quienes : s.sector + ' control ' + (s.control || 1) + ' ' + quienes;
    return base.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  }

  function descargarExcel(sesionId) {
    return DB.get('sesiones', sesionId).then(function (s) {
      return DB.registrosDe(sesionId).then(function (regs) {
        regs.sort(function (a, b) { return a.seq - b.seq; });
        var estado = s.estado === 'finalizada' ? 'FINALIZADA' : 'PARCIAL';
        var blob = XLSX_MINI.libro('Inventario', filasPlanilla(s, regs, estado), { fijarFilas: 11, anchos: [16, 48, 11, 36, 28, 22] });
        var nombre = (estado === 'PARCIAL' ? 'EnCurso ' : '') + nombreBase(s) + '.xlsx';
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = nombre; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        toast('Excel descargado', null, 1800);
      });
    });
  }

  /* ================= Drive ================= */
  function datosSesionParaDrive(s) {
    var d = { id: s.id, personas: personasDe(s), persona: personasDe(s).join(', '), ubicacion: s.ubicacion, sector: s.sector, encargado: s.encargado, inicio: s.inicio, cierre: s.cierre, control: esFinal(s) ? 0 : (s.control || 1) };
    if (esFinal(s)) d.tipo = 'final';
    return d;
  }
  function subir(sesionId, estado) {
    return DB.get('sesiones', sesionId).then(function (s) {
      var version = (SESION && SESION.id === sesionId ? SESION.version : s.version) || 0;
      return DB.registrosDe(sesionId).then(function (regs) {
        regs.sort(function (a, b) { return a.seq - b.seq; });
        var lista = regs.map(function (r) { return { sku: r.sku, nombre: r.nombre, cantidad: r.cantidad, obs: r.obs || '', venc: r.venc || '', serie: r.serie || '' }; });
        return API.guardar(CFG.api_url, CLAVE, datosSesionParaDrive(s), lista, estado).then(function (res) {
          var destino = (SESION && SESION.id === sesionId) ? Promise.resolve(SESION) : DB.get('sesiones', sesionId);
          return destino.then(function (s2) {
            if (!s2) return res;   // eliminada mientras se guardaba
            if (res.control) s2.control = res.control;
            s2.drive = { estado: estado === 'PARCIAL' ? 'parcial' : 'ok', url: res.url || '', carpeta: res.carpeta || '', fecha: fechaHora() };
            s2.versionSubida = Math.max(s2.versionSubida || 0, version);
            if (estado !== 'PARCIAL') s2.lineas = regs.length;
            return DB.put('sesiones', s2).then(function () { return res; });
          });
        });
      });
    });
  }

  /* ================= Sincronización en línea con el Sheets =================
     Cada cambio (agregar, sumar, editar, borrar, personas) sube la sesión completa al Drive.
     Los cambios seguidos se juntan en un solo envío y nunca hay dos envíos a la vez de la misma sesión. */
  var SYNC = { timer: null, enVuelo: null, estado: 'ok', error: '' };
  var ESPERA_SYNC = 1200;

  function pendienteSync(s) { return !!s && (s.version || 0) > (s.versionSubida || 0); }
  function huboCambio() {
    if (!SESION) return;
    SESION.version = (SESION.version || 0) + 1;
    SESION.lineas = REGISTROS.length;
    DB.put('sesiones', SESION);
    programarSync(ESPERA_SYNC);
  }
  function programarSync(ms) {
    clearTimeout(SYNC.timer);
    SYNC.timer = setTimeout(sincronizar, ms);
    pintarSync();
  }
  function sincronizar() {
    clearTimeout(SYNC.timer);
    if (SYNC.enVuelo) return SYNC.enVuelo.then(function () { return sincronizar(); });
    if (!SESION || !pendienteSync(SESION)) { pintarSync(); return Promise.resolve(true); }
    var id = SESION.id;
    SYNC.estado = 'guardando'; pintarSync();
    SYNC.enVuelo = subir(id, 'PARCIAL').then(function () {
      SYNC.estado = 'ok'; SYNC.error = '';
      marcarSubidos();
      return true;
    }, function (e) {
      SYNC.estado = 'error'; SYNC.error = API.mensaje(e);
      if (e.codigo === 'clave') manejarErrorFondo(e);
      if (e.codigo === 'cerrado' || e.codigo === 'eliminado' || e.codigo === 'conciliado') { SYNC.estado = 'ok'; cierreRemoto(id, e.codigo, e.datos && e.datos.cierre); }
      return false;
    }).then(function (ok) {
      SYNC.enVuelo = null;
      if (SESION && SESION.id === id && pendienteSync(SESION)) programarSync(ok ? 200 : 20000);   // más cambios, o reintento
      pintarSync();
      return ok;
    });
    return SYNC.enVuelo;
  }
  function pintarSync() {
    var b = $('btn-sync');
    if (!b) return;
    if (!SESION) { b.hidden = true; return; }
    b.hidden = false;
    var pend = pendienteSync(SESION), est, txt, ico;
    if (SYNC.estado === 'guardando') { est = 'guardando'; txt = 'Guardando en el Drive...'; ico = 'nubeSubir'; }
    else if (pend && SYNC.estado === 'error') { est = 'error'; txt = 'Hay cambios sin guardar en el Drive'; ico = 'alerta'; }
    else if (pend) { est = 'guardando'; txt = 'Cambios por guardar en el Drive'; ico = 'nubeSubir'; }
    else { est = 'ok'; txt = 'Todo guardado en el Drive'; ico = 'nubeOk'; }
    if (b.dataset.estado !== est || b.dataset.ico !== ico) {
      b.dataset.estado = est; b.dataset.ico = ico;
      b.innerHTML = ICONOS.svg(ico);
    }
    b.setAttribute('aria-label', txt);
    b.title = txt;
  }
  window.addEventListener('online', function () { if (SESION && pendienteSync(SESION)) programarSync(300); });
  $('btn-sync').addEventListener('click', estadoSync);

  function estadoSync() {
    var pend = SESION && pendienteSync(SESION);
    var texto = !pend
      ? 'Todo lo cargado está guardado en la planilla del Drive.'
      : (SYNC.estado === 'error'
        ? 'Hay cambios que todavía no llegaron al Drive (' + SYNC.error + ') Siguen guardados en este celular y se reintenta solo.'
        : 'Se están guardando los últimos cambios en el Drive.');
    abrirModal({
      titulo: 'Guardado en línea',
      texto: texto,
      botones: pend ? [{ texto: 'Guardar ahora', clase: 'btn-marino', icono: 'nubeSubir', valor: 'ya' }, { texto: 'Cerrar', valor: null }]
                    : [{ texto: 'Cerrar', clase: 'btn-marino', valor: null }]
    }).then(function (v) { if (v === 'ya') guardarAhora(); });
  }

  function guardarAhora() {
    if (!SESION) return;
    if (!pendienteSync(SESION) && !SYNC.enVuelo) { toast('Todo está guardado en el Drive', null, 2000); return; }
    modalEspera('Guardando...', 'Enviando los cambios al Drive.');
    sincronizar().then(function (ok) {
      cerrarModal(null);
      if (ok !== false && !pendienteSync(SESION)) toast('Guardado en el Drive', null, 2000);
      else aviso('No se pudo guardar', (SYNC.error || 'Sin conexión.') + ' Los artículos siguen guardados en este celular y se reintenta solo.');
    });
  }

  function finalizar() {
    var faltan = pendientesFinal().length;
    if (faltan) {
      aviso('Faltan artículos por corregir', 'Todavía ' + (faltan === 1 ? 'falta corregir 1 artículo' : 'faltan corregir ' + faltan + ' artículos') +
        ' (los que están en violeta). Hay que cargar la cantidad de cada uno, aunque sea 0, antes de finalizar el control final.');
      return;
    }
    if (!REGISTROS.length) { aviso('No se puede finalizar', 'No se puede finalizar un sector sin artículos cargados.'); return; }
    confirmar('Finalizar inventario del sector ' + SESION.sector,
      'Se guardará el inventario en el Drive y ya no se podrá cargar más en esta sesión.', 'Finalizar', 'Cancelar')
      .then(function (ok) {
        if (!ok) return;
        var ahora = new Date();
        SESION.estado = 'finalizada';
        SESION.cierre = fechaHora(ahora);
        SESION.cierreTs = ahora.getTime();
        SESION.lineas = REGISTROS.length;
        if (!SESION.drive || SESION.drive.estado !== 'ok') SESION.drive = { estado: 'pendiente' };
        else SESION.drive.estado = 'pendiente';
        var id = SESION.id;
        clearTimeout(SYNC.timer);
        var enVuelo = SYNC.enVuelo || Promise.resolve();
        return DB.put('sesiones', SESION).then(function () { return DB.del('meta', 'sesionAbierta'); })
          .then(function () { return enVuelo; })
          .then(function () { return subirFinal(id, false); });
      });
  }

  function subirFinal(id, desdeLista) {
    modalEspera('Guardando en el Drive...', 'No cerrar la app.');
    return subir(id, 'FINALIZADA').then(function (res) {
      return abrirModal({
        titulo: 'Inventario guardado',
        html: '<p>El archivo quedó guardado en la carpeta <b>' + esc(res.carpeta || '') + '</b> del Drive.</p>',
        botones: [{ texto: 'Aceptar', clase: 'btn-marino', valor: true }]
      });
    }).catch(function (e) {
      if (e.codigo === 'cerrado' || e.codigo === 'eliminado' || e.codigo === 'conciliado') return cierreRemoto(id, e.codigo, e.datos && e.datos.cierre, true);
      return abrirModal({
        titulo: 'No se pudo guardar en el Drive',
        html: '<p>' + esc(API.mensaje(e)) + '</p><p>El inventario quedó guardado en este celular. Se puede reintentar ahora o más tarde desde "Sectores finalizados". También se puede descargar el Excel.</p>',
        botones: [
          { texto: 'Reintentar', clase: 'btn-marino', valor: 'reintentar' },
          { texto: 'Descargar Excel', valor: 'excel' },
          { texto: 'Cerrar', valor: null }
        ]
      }).then(function (v) {
        if (v === 'reintentar') return subirFinal(id, desdeLista);
        if (v === 'excel') return descargarExcel(id);
      });
    }).then(function () { return irPantalla1(); });
  }

  var reintentando = false;
  function reintentarPendientes() {
    if (reintentando || !CLAVE || !navigator.onLine) return;
    reintentando = true;
    DB.todos('sesiones').then(function (ss) {
      var pend = ss.filter(function (s) { return s.estado === 'finalizada' && !s.eliminadoAdmin && !s.cerradoAdmin && (!s.drive || s.drive.estado !== 'ok'); });
      var parciales = ss.filter(function (s) { return s.estado === 'abierta' && pendienteSync(s) && !(SESION && SESION.id === s.id); });
      return parciales.reduce(function (p, s) {
        return p.then(function () { return subir(s.id, 'PARCIAL').catch(function (e) { if (e.codigo === 'cerrado' || e.codigo === 'eliminado' || e.codigo === 'conciliado') return marcarRemoto(s.id, e.codigo, e.datos && e.datos.cierre); }); });
      }, Promise.resolve()).then(function () { return pend.reduce(function (p, s) {
        return p.then(function () { return subir(s.id, 'FINALIZADA').catch(function (e) { if (e.codigo === 'cerrado' || e.codigo === 'eliminado' || e.codigo === 'conciliado') return marcarRemoto(s.id, e.codigo, e.datos && e.datos.cierre); }); });
      }, Promise.resolve()); }).then(function () { if ((pend.length || parciales.length) && !$('p1').hidden) renderFinalizados(); });
    }).finally(function () { reintentando = false; });
  }

  /* ================= Menús ================= */
  function actualizarListas() {
    modalEspera('Actualizando...', 'Leyendo listas y catálogo del Drive.');
    traerDatos().then(function () {
      return traerImagenes();
    }).then(function () {
      cerrarModal(null);
      refrescarListasVisibles();
      if (SESION && !$('p2').hidden) renderRegistros();
      toast('Listas actualizadas (' + INDICE.length + ' artículos, ' + Object.keys(IMAGENES.mapa).length + ' con foto)', null, 2400);
    }).catch(function (e) {
      cerrarModal(null);
      if (e.codigo === 'clave') { manejarErrorFondo(e); return; }
      aviso('No se pudieron actualizar', API.mensaje(e) + ' Se siguen usando las listas guardadas en el celular.');
    });
  }

  function informacion() {
    var filas = [
      ['Versión de la app', CFG.version],
      ['Listas y catálogo', DATOS && DATOS.generado ? DATOS.generado : '—'],
      ['Artículos en catálogo', String(INDICE.length)],
      ['ID de sesión', SESION ? SESION.id : '—'],
      ['Apps Script', CFG.api_url ? 'Configurado' : 'Sin configurar']
    ];
    abrirModal({
      titulo: 'Información',
      html: '<dl class="info-tabla">' + filas.map(function (f) { return '<dt>' + esc(f[0]) + '</dt><dd' + (f[0] === 'ID de sesión' ? ' class="mono"' : '') + '>' + esc(f[1]) + '</dd>'; }).join('') + '</dl>',
      botones: [{ texto: 'Cerrar', clase: 'btn-marino', valor: null }]
    });
  }

  function cambiarClave() {
    confirmar('Cambiar clave', 'Se va a pedir la clave del inventario de nuevo en este celular. Lo cargado no se pierde.', 'Cambiar', 'Cancelar')
      .then(function (ok) {
        if (!ok) return;
        CLAVE = '';
        DB.del('meta', 'clave').then(function () { pantallaClave(); });
      });
  }

  $('btn-menu-p1').addEventListener('click', function () {
    abrirMenu([
      { tema: true },
      { sep: true },
      { texto: 'Actualizar listas y catálogo', icono: 'actualizar', fn: actualizarListas },
      { texto: 'Cambiar clave', icono: 'llave', fn: cambiarClave },
      { texto: 'Panel de administrador', icono: 'escudo', fn: entrarAdmin },
      { texto: 'Información', icono: 'info', fn: informacion }
    ], $('btn-menu-p1'));
  });
  $('btn-menu-p2').addEventListener('click', function () {
    abrirMenu([
      { texto: 'Volver a la pantalla principal', icono: 'casa', fn: volverInicio },
      { texto: 'Agregar o quitar personas', icono: 'personas', fn: cambiarPersonas },
      { texto: 'Finalizar inventario del sector', icono: 'bandera', fn: finalizar },
      { texto: 'Guardar ahora en el Drive', icono: 'nubeSubir', fn: guardarAhora },
      { texto: 'Descargar respaldo en Excel', icono: 'descargar', fn: function () { descargarExcel(SESION.id); } },
      { sep: true },
      { tema: true },
      { sep: true },
      { texto: 'Actualizar listas y catálogo', icono: 'actualizar', fn: actualizarListas },
      { texto: 'Información', icono: 'info', fn: informacion }
    ], $('btn-menu-p2'));
  });

  /* ================= Service worker ================= */
  function registrarSW() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    var recargando = false, pidioActualizar = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      // Solo se recarga cuando la persona tocó "Actualizar" (no en la primera instalación)
      if (recargando || !pidioActualizar) return;
      recargando = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      function avisar(w) {
        toast('Hay una versión nueva de la app', { texto: 'Actualizar', fn: function () { pidioActualizar = true; w.postMessage('activar'); } }, 0);
      }
      if (reg.waiting && navigator.serviceWorker.controller) avisar(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' && navigator.serviceWorker.controller) avisar(w);
        });
      });
      setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
    }).catch(function () {});
  }

  arrancar();
})();
