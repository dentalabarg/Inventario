/* Almacenamiento local en IndexedDB: meta, sesiones, registros */
var DB = (function () {
  var NOMBRE = 'inventario-dentalab';
  var promesa = null;

  function abrir() {
    if (promesa) return promesa;
    promesa = new Promise(function (ok, mal) {
      var r = indexedDB.open(NOMBRE, 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
        if (!d.objectStoreNames.contains('sesiones')) d.createObjectStore('sesiones', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('registros')) {
          var s = d.createObjectStore('registros', { keyPath: 'id' });
          s.createIndex('sesion', 'sesionId', { unique: false });
        }
      };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { mal(r.error); };
    });
    return promesa;
  }

  function pedido(r) {
    return new Promise(function (ok, mal) {
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { mal(r.error); };
    });
  }
  function fin(t) {
    return new Promise(function (ok, mal) {
      t.oncomplete = function () { ok(); };
      t.onerror = function () { mal(t.error); };
      t.onabort = function () { mal(t.error); };
    });
  }

  return {
    get: function (store, clave) {
      return abrir().then(function (d) { return pedido(d.transaction(store).objectStore(store).get(clave)); });
    },
    put: function (store, valor, clave) {
      return abrir().then(function (d) {
        var t = d.transaction(store, 'readwrite');
        var os = t.objectStore(store);
        if (clave === undefined) os.put(valor); else os.put(valor, clave);
        return fin(t);
      });
    },
    del: function (store, clave) {
      return abrir().then(function (d) {
        var t = d.transaction(store, 'readwrite');
        t.objectStore(store).delete(clave);
        return fin(t);
      });
    },
    todos: function (store) {
      return abrir().then(function (d) { return pedido(d.transaction(store).objectStore(store).getAll()); });
    },
    registrosDe: function (sesionId) {
      return abrir().then(function (d) {
        return pedido(d.transaction('registros').objectStore('registros').index('sesion').getAll(sesionId));
      });
    }
  };
})();
