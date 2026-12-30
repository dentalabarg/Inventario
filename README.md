# Inventario 2026 · Dentalab

App web para celulares (PWA) con la que cada equipo carga el inventario físico de un sector.
Al finalizar, la app crea una planilla de Google en el Drive, en la carpeta del depósito que corresponde.

- **App:** https://dentalabarg.github.io/Inventario/
- **Datos de entrada:** archivo "Datos" en *Gestion > Inventario > Diciembre 2026* (lo completa la empresa; la app solo lo lee).
- **Archivos que genera:** una planilla por sesión en *Depósito 1* (Local 2085 y Local 2087) o *Depósito Central* (Dep Central y Subsuelo Dep Central).
- La consolidación de las planillas la hace la empresa a mano. La app no consolida.

## Cómo funciona

```
Celular (app en GitHub Pages)  ──►  Apps Script (con clave)  ──►  Drive
  · guarda todo en el celular         · lee "Datos"                  · Datos (solo lectura)
    (IndexedDB) y funciona sin        · crea / actualiza la          · Depósito 1 / Depósito Central
    conexión una vez abierta            planilla de cada sesión
```

- El código del repositorio no tiene datos sensibles: artículos, nombres y archivos pasan por el Apps Script, que pide la **clave del inventario**.
- La clave se guarda en el Apps Script (Propiedades de la secuencia de comandos → `CLAVE`), nunca en este repositorio.
- Cada celular pide la clave una sola vez. También se puede configurar con un link: `https://dentalabarg.github.io/Inventario/#clave=LA_CLAVE` (la app la guarda y la borra de la barra de direcciones).
- **Control de sectores entre celulares:** el Apps Script lleva un registro de las sesiones (en las propiedades del script, con el prefijo `S_`). Al tocar *Continuar* se verifica el sector: si alguien lo está controlando, no se puede empezar otro control; si ya se finalizó, se avisa y se ofrece hacer el 2.° (3.°, ...) control, que queda indicado en la planilla. Por eso **empezar, reabrir o eliminar un sector necesita conexión**; cargar artículos no.
- La planilla se crea en el Drive apenas se empieza el sector (estado PARCIAL) y **se actualiza en línea con cada cambio** (agregar, sumar, editar, borrar, personas). Los cambios seguidos se juntan en un envío y nunca hay dos envíos a la vez de la misma sesión. Sin conexión, todo queda en el celular y se reintenta solo; el ícono de la nube en la barra superior muestra el estado (verde: todo guardado; azul: guardando; ámbar: cambios sin guardar).
- **Números de serie:** al lado de la cantidad está la casilla "Tiene nro. de serie". Si el artículo es *Identificado* en "Datos", sale marcada y no se puede destildar. Con la casilla marcada aparece una caja de número de serie por unidad (hasta 100 por carga), todas obligatorias y sin repetir. Cada unidad se guarda como una fila con cantidad 1 y su número de serie.
- **Reabrir** un sector finalizado (en "Sectores en este teléfono" del celular que lo hizo) pide la **clave de administrador** y abre con los artículos que tiene su planilla del Drive.
- **Ver (solo lectura):** si alguien elige un sector que otro está controlando, el aviso ofrece *Ver lo cargado*: muestra la lista de artículos de la planilla, sin formulario ni opciones para modificar.
- **Panel de administrador** (⚙ → Panel de administrador, con la clave de administrador): lista todos los sectores con su estado, personas, último cambio y cantidad de líneas, con filtros por ubicación y estado. Permite **Ver**, **Cerrar sector** (por ejemplo, si quien lo cargaba no vino) y **Eliminar** (borra el registro y la planilla). Si alguien tenía ese sector abierto, su celular avisa que el administrador lo cerró o eliminó y deja de cargar; lo que no llegó al Drive queda en el celular, marcado en color, y se puede descargar en Excel.
- Las filas en color **ámbar** en la lista de carga todavía no llegaron al Drive.
- Un sector en curso se puede **eliminar** desde la pantalla principal (X de su tarjeta): se borra lo cargado en el celular, su registro y su archivo del Drive (va a la papelera).
- **Un solo campo para buscar el artículo** ("SKU / Nombre del artículo"): primero el SKU exacto, después los SKU que empiezan igual y después las coincidencias por palabras del nombre o la marca. En la planilla SKU y nombre siguen en columnas separadas.
- Las claves se escriben ocultas, con un **ojito** para mostrarlas.
- Se pueden elegir **varias personas** por sector y agregar o quitar personas durante el control (menú ☰).
- Hay **un solo archivo por sesión**: el respaldo parcial y la versión final escriben sobre el mismo archivo (se busca por el ID de sesión). Reabrir un sector y volver a finalizar actualiza ese mismo archivo.
- Si al finalizar no hay conexión, la sesión queda "Pendiente de guardar en Drive" y se reintenta sola al volver la conexión (o con el botón "Reintentar").
- Como copia de emergencia, cada sesión se puede descargar como Excel en el celular.
- Desde el menú ☰ se puede **volver a la pantalla principal** sin finalizar: el sector queda "En curso" y se retoma con *Continuar*.
- Si un Android abre la página en modo "versión para computadoras" (o con zoom reducido), la app se escala sola para ocupar toda la pantalla.

## Puesta en marcha (una sola vez)

### 1. Crear el Apps Script

Hacerlo con una cuenta de Google que tenga acceso de **Editor** a la carpeta *Inventario* del Drive (los archivos se crean con esa cuenta).

1. Entrar a https://script.google.com y tocar **Nuevo proyecto**. Ponerle de nombre *Inventario 2026*.
2. Borrar lo que aparece en el editor y pegar todo el contenido de [`apps-script/Codigo.gs`](apps-script/Codigo.gs). Guardar (ícono de disquete).
3. Ir a **Configuración del proyecto** (engranaje, a la izquierda) → **Propiedades de la secuencia de comandos** → **Agregar propiedad**:
   - Propiedad: `CLAVE`
   - Valor: la clave que se elija para el inventario
   - **Guardar propiedades de la secuencia de comandos**
4. Volver al **Editor**, elegir la función `probar` en la lista de arriba y tocar **Ejecutar**.
   - Google pide permisos: **Revisar permisos** → elegir la cuenta → **Configuración avanzada** → **Ir a Inventario 2026 (no seguro)** → **Permitir**.
   - En el registro de ejecución tiene que aparecer la cantidad de artículos, las ubicaciones con su carpeta y "Clave configurada: sí".
5. **Implementar** → **Nueva implementación** → engranaje junto a "Seleccionar tipo" → **Aplicación web**:
   - Descripción: *Inventario 2026*
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier persona**
   - **Implementar** y copiar la **URL de la aplicación web** (termina en `/exec`).

### 2. Conectar la app con el Apps Script

En este repositorio, editar [`config.json`](config.json) y pegar la URL en `api_url`:

```json
"api_url": "https://script.google.com/macros/s/XXXXXXXX/exec"
```

### 3. Publicar en GitHub Pages

Repositorio → **Settings** → **Pages** → Source: *Deploy from a branch* → Branch: `main` / `(root)` → **Save**.
A los pocos minutos queda en https://dentalabarg.github.io/Inventario/.

## Fotos de los artículos

Solo sirven para reconocer los artículos en la app (lista de búsqueda, artículo elegido y lista de cargados); no van a las planillas del inventario.

- La lista de SKU y links de la web está en **Imagenes (inventario)** (carpeta Diciembre 2026): SKU · Link · Imagen · Estado · Huella.
- **Recomendado:** la función **leerCatalogoWeb** lee los listados de todas las categorías de la web (400 productos por página), y arma de nuevo la planilla con SKU, Link y la foto chica de cada producto publicado (los despublicados no aparecen en los listados). Después calcula las huellas en tandas (**completarHuellas**, se reprograma sola) y marca como "sin imagen" la foto genérica, que es la huella más repetida (si aparece 20 veces o más); el registro muestra las 5 fotos más repetidas para revisar.
- Alternativa (desde una lista de links): la función **buscarImagenes** recorre los links, toma la foto principal de cada página (`og:image`) y completa Imagen y Estado. Trabaja en tandas de ~4 minutos y se vuelve a programar sola hasta terminar.
- Estados: **ok** · **despublicado** (la página dice "El producto no existe") · **sin imagen** (no tiene foto, o tiene la genérica "Imagen en preparación", que se reconoce porque el mismo archivo se repite en muchos productos) · **sin link** · **error** (se reintenta con **reintentarErroresImagenes**).
- Para corregir una foto a mano: pegar el link de la imagen en la columna Imagen y poner `ok` en Estado. En la app: menú → *Actualizar listas y catálogo*.
- Para agregar productos nuevos: agregar filas con SKU y Link (Estado vacío) y volver a ejecutar buscarImagenes; solo procesa las filas con Estado vacío.

## Mantenimiento

**Cambiar listas, sectores o artículos:** editar el archivo "Datos". En la app: menú → *Actualizar listas y catálogo* (también se actualiza sola cada vez que se abre con conexión).

**Agregar una ubicación nueva:** crear la hoja en "Datos" (columna A: código del sector, columna B: descripción) y agregarla en `UBICACIONES` dentro del Apps Script, indicando a qué carpeta va. Si no se agrega, sus archivos se guardan en la carpeta *Diciembre 2026*. Las hojas ocultas no se muestran como ubicación.

**Cambiar el Apps Script:** después de editar el código, **Implementar** → **Gestionar implementaciones** → lápiz → Versión: *Nueva versión* → **Implementar**. La URL no cambia.

**Borrar el registro después de las pruebas:** en el Apps Script, ejecutar la función `borrarRegistroDePruebas` (no borra archivos del Drive; esos se borran a mano). Conviene hacerlo antes del inventario real, junto con borrar los datos de la app en los celulares de prueba.

**Clave de administrador:** propiedad `CLAVE_ADMIN` del Apps Script (no va en este repositorio). Para cambiarla, editar esa propiedad.

**Cambiar la clave:** editar la propiedad `CLAVE` en el Apps Script. Los celulares van a pedir la clave nueva.

**Publicar una versión nueva de la app:** subir el número en `VERSION` de `sw.js` y en `version` de `config.json`. Los celulares muestran "Hay una versión nueva de la app" con el botón *Actualizar*.

## Hojas del archivo "Datos"

| Hoja | Contenido |
|---|---|
| Articulos | Encabezados en la fila 1: **SKU**, **Nombre**, **Marca** y **Nro de Serie** (en cualquier orden; Marca y Nro de Serie son opcionales). Nro de Serie dice *Identificado* (número de serie obligatorio) o *No Identificado*. Sin encabezados: A = SKU, B = Nombre, C = Marca, D = Nro de Serie |
| Nombres | Columna A: personas que inventarían |
| Encargados | Columna A: encargados de sector (si está vacía se usa "Nombres") |
| Vencimientos | Columna A: opciones del campo Vencimiento. Las filas que empiezan con "(" son aclaraciones y no se muestran |
| Cualquier otra hoja | Es una ubicación. Columna A: código del sector · Columna B: descripción |

## Planilla que genera cada sesión

Hoja **Inventario**, con posiciones fijas para poder consolidar con un script:

| Fila | A | B |
|---|---|---|
| 1 | Personas | nombres separados por coma |
| 2 | Ubicación | valor |
| 3 | Sector | código del sector |
| 4 | Control | 1° control, 2° control, ... |
| 5 | Encargado | valor |
| 6 | Fecha de inicio | DD-MM-AAAA HH:MM |
| 7 | Fecha de cierre | DD-MM-AAAA HH:MM (vacía si es PARCIAL) |
| 8 | ID de sesión | AAAAMMDD-HHMM-xxxxxx |
| 9 | Estado | FINALIZADA o PARCIAL (C9: "Cerrado por el administrador" si lo cerró el panel) |
| 10 | (vacía) | |
| 11 | SKU · Nombre · Cantidad · Observaciones · Vencimiento · Nro. de serie (con número de serie: una fila por unidad, cantidad 1) | |
| 12+ | un registro por fila, en orden de carga | |

Nombre del archivo: `<Sector> control <N> <Persona 1> - <Persona 2>` (por ejemplo `P2 control 1 Juan Pablo - Vanesa`). Mientras el sector está en curso lleva adelante `EnCurso `. El archivo se reconoce por su ID de Drive, guardado en el registro de sesiones. Para pasar al formato nuevo los archivos que ya existían: ejecutar `renombrarArchivos` una vez desde el editor.

## Control final (correcciones de la conciliación)

Cuando un sector ya fue controlado y existe su archivo `Conc. <sector>` en `<depósito> > Conciliacion`, el aviso
"Sector ya controlado" muestra un tercer botón, **Control final** (violeta).

- Solo puede haber un control final por sector (en curso o finalizado). Si se elimina, se puede volver a crear.
- No cuenta como control numerado: el próximo control común sigue con su número.
- La lista empieza con los artículos a recontar de la conciliación, en violeta y en el mismo orden (A a Z):
  diferencia de cantidad o "Recontar", "Revisar serie" y los que figuran solo en un conteo parcial. Si la nota dice
  "Posible código cambiado con…", se muestra el código cruzado (sin cantidades).
- Los artículos en violeta no tienen cantidad y no van a la planilla hasta que se les carga una (se permite 0).
  Se pueden agregar artículos nuevos. No se puede finalizar mientras quede alguno en violeta.
- La planilla tiene el mismo formato que las demás ("Control: Control final") y se guarda en
  `<depósito> > Conciliacion > Correcciones` como `EnCurso Correccion <sector> <personas>` (sin `EnCurso ` al finalizar).
- Cuando un sector ya tiene conciliación no se pueden empezar, seguir ni reabrir controles comunes: el aviso solo ofrece
  el control final, y un control común que seguía en curso se cierra con lo que tiene el Drive
  ("Cerrado: el sector ya tiene conciliación"). El Apps Script revisa la carpeta Conciliacion cada 5 minutos como máximo.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `css/`, `js/` | La app |
| `js/app.js` | Pantallas, reglas de carga, sesiones |
| `js/db.js` | Almacenamiento en el celular (IndexedDB) |
| `js/api.js` | Comunicación con el Apps Script |
| `js/xlsx.js` | Generador de Excel sin librerías (copia de emergencia) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Instalación en la pantalla de inicio y uso sin conexión |
| `config.json` | URL del Apps Script y constantes (pulsación larga, largo de observaciones, sugerencias) |
| `apps-script/Codigo.gs` | Código del Apps Script |
| `GUIA-DE-USO.md` | Guía de una página para quienes inventarían |

## Pruebas realizadas

Con Chrome automatizado (Playwright) en 360×800, 390×844, 412×915, 428×926 y 768×1024, en tema claro y oscuro, con un Apps Script simulado: clave, selectores, carga por SKU y por nombre, duplicados (sumar, "No", número de serie repetido), validaciones, editar y borrar con pulsación larga, recarga a mitad de sesión, respaldo, finalizar con el Drive caído y reintento, Excel verificado con openpyxl, sector finalizado oculto para esa persona, reabrir, tema recordado, uso sin conexión, sin errores de consola y sin desborde horizontal.

**No probado:** iPhone (Safari) y Android reales, y el Apps Script real contra el Drive (se probó con un Drive simulado).
