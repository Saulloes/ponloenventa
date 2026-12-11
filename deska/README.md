# Ponlo en venta dentro de Deska

Dos community panels, cada uno en su carpeta. No llevan build ni dependencias: la carpeta es el panel.

| Carpeta | `id` | Qué es | Internet |
|---|---|---|---|
| `ponlo-en-venta/` | `ponlo-en-venta` | El producto dentro de Deska: foto o servicio → video + texto para publicar | Sí, solo al servidor del producto |
| `ponlo-en-venta-acciones/` | `ponlo-en-venta-acciones` | Acciones que otros agentes de Deska pueden usar (el MCP del panel) | No, todo es local |

**Por qué son dos.** Deska no deja que un panel con acciones (`agent`) declare `network`: lo que un agente le entrega
al panel no puede salir a ningún sitio. El producto necesita su servidor, así que el panel del producto y el de las
acciones van con `id` distintos, como piden los docs («To reach a site of your own, submit the panel under a new id»).

## Instalar (sin publicar)

Hace falta Deska 1.26.0 o posterior; para las acciones, una versión con MCP de paneles (escrito contra desktop 2.9.0).

1. En Deska abre **Marketplace › Yours › My panels › Create a panel** («Build a panel»).
2. Pulsa **Load a folder** y elige `deska/ponlo-en-venta` (la carpeta que contiene `panel.json`).
3. Repite con `deska/ponlo-en-venta-acciones`.
4. Cada carpeta queda en «Loaded folders» marcada **Ready**, o con la lista de lo que hay que corregir. Deska agrega el
   panel al escritorio y lo recarga cada vez que se guarda un archivo.

Antes de cargarlas se pueden revisar con el validador local (mismas reglas, leídas de los docs de Deska):

```sh
node scripts/check-deska.mjs
```

## El dato que hay que cambiar tras el despliegue

El panel del producto solo puede hablar con el host declarado. Hoy apunta al despliegue de prueba: `web-production-20793921.up.railway.app`.
Cuando el servidor esté desplegado, se cambia **el mismo host en dos líneas**:

- `deska/ponlo-en-venta/panel.json` → `"network": ["TU-HOST"]`
- `deska/ponlo-en-venta/app.js` → `const HOST = 'TU-HOST'`

Solo el nombre del host (`ponlo.midominio.com`): sin `https://`, sin ruta, sin puerto. El validador falla si las dos
líneas no coinciden y avisa mientras siga el marcador. Mientras no se cambie, el panel lo dice en un aviso arriba.

El servidor debe cumplir lo que exige el sandbox de Deska:

- **https** en el puerto normal (http se rechaza aunque el host esté declarado).
- `Access-Control-Allow-Origin: *` en `/api/*` y en `/files/*` (el origen del panel es opaco: `Origin: null`).
- Contestar el **preflight** `OPTIONS` de los `POST` con `Access-Control-Allow-Headers: Content-Type`
  (el panel envía JSON).
- El host exacto: un subdominio distinto no queda cubierto.

## Panel 1: Ponlo en venta

Mismo flujo que la web, compacto:

1. Foto de lo que vendes (elegir, pegar o soltar) o «Es un servicio».
2. El encargo en texto, con ayudas para no olvidar precio, estado y entrega.
3. Progreso con las notas de los agentes mientras trabajan.
4. Resultado: el video (se reproduce desde el servidor), título, descripción y mensaje de WhatsApp con «Copiar»,
   «Guardar video» (Deska abre su ventana de guardar), sugerencias, las decisiones del agente y «Cambiar algo».

Permisos que pide: `clipboard-write` (los botones «Copiar») y el host del servidor. El código de acceso opcional y el
trabajo en curso se guardan con `deska.storage`, así que el panel retoma donde iba si Deska lo recarga.

## Panel 2: acciones para otros agentes

| Acción | Tipo | Entrada | Qué contesta |
|---|---|---|---|
| `verificar_anuncio` | read | `hechos` (lista de textos), `texto` | Veredicto y las cifras del texto que no están en los hechos |
| `plantilla_anuncio` | read | `tipo` (`producto` o `servicio`), `tiene_precio` | Escenas, duración, qué mostrar y decir, reglas de honestidad |
| `guardar_encargo` | write | `texto`, `hechos` (opcional) | `{ ok, revision }` |
| `listar_encargos` | read | — | Los encargos guardados (id, resumen, cuántos hechos, fecha) |
| `leer_encargo` | read | `id` | El encargo completo: texto y hechos |

`verificar_anuncio` usa la misma regla que el guardia del producto (`checkFacts` en `src/agent.mjs`); el validador
compara ambos en cada corrida. `plantilla_anuncio` sale de las reglas del director creativo y de
`docs/investigacion-anuncios.md`; no trae estadísticas. Los encargos viven en `deska.storage`, en esa computadora
(máximo 50). `leer_encargo` existe porque los esquemas de Deska anidan 4 niveles como máximo y una lista de encargos
con su lista de hechos sería el quinto.

La página del panel muestra los encargos guardados (copiar, borrar) y un probador manual de `verificar_anuncio`.

### Probar cada acción

**A. «Try an action».** En Build a panel, debajo de la carpeta cargada `ponlo-en-venta-acciones`, aparece
**Try an action**: elige la acción, llena el formulario y pulsa **Run**. Deska muestra la respuesta tal como la recibe
un agente. Hazlo una vez con el panel abierto y otra con el panel cerrado (Deska arranca la página oculta).

- `verificar_anuncio`: en `hechos`, una línea por hecho (`2 raquetas de tenis`, `$3,500 las dos`); en `texto`,
  `2 raquetas por $3,500. Garantía de 6 meses.` → `rechazado`, con la cifra `6`.
- `plantilla_anuncio`: `servicio`, `tiene_precio` apagado.
- `guardar_encargo`: cualquier texto → `{ "ok": true, "revision": "r1.0123456789" }` (contador del índice + ID del encargo) y el encargo aparece en el panel. Dos guardados a la vez dan dos encargos y dos revisiones distintas; solo contesta `ok` cuando el encargo ya está en el índice.
- `listar_encargos` y luego `leer_encargo` con el `id` que devolvió la lista (`e` + dígitos al azar, uno por encargo).

**B. Con un agente.** Abre una tarea **local y supervisada** en esa computadora y pídele, por ejemplo:

> Lista los paneles que puedes usar. Con el panel «Ponlo en venta: acciones» haz esto: 1) pide la plantilla de anuncio
> para un producto con precio; 2) escribe un anuncio corto para «2 raquetas de tenis usadas, $3,500 las dos, entrego en
> Zapopan» siguiendo esa plantilla; 3) verifica tu anuncio contra esos hechos y corrígelo si sale rechazado;
> 4) guarda el encargo con sus hechos y dime qué encargos quedaron guardados.

Con la carpeta cargada (no instalada) el agente usa `panels_connected` y luego `panel_action`; instalado desde el
Marketplace tendría además una herramienta por acción (`ponlo_en_venta_acciones__verificar_anuncio`, etc.). Las
acciones `read` pausan el turno para aprobación: es el comportamiento normal de Deska. En Codex y Cursor la respuesta
de un `read` llega en el mensaje siguiente.

## Para publicar en el Marketplace (no hace falta para «Load a folder»)

- Agregar a cada carpeta `screenshots/` con 1 a 5 capturas del panel en Deska (PNG, JPEG o WebP, máximo 2 MB,
  de 320 a 4,096 px por lado). No están en el repo: hay que tomarlas dentro de Deska.
- Poner el host real (arriba) y subir `version` en cada envío.
- Toda versión con acciones pasa por revisión de una persona en Deska; no hay plazo publicado.
- `agent.summary` (una línea que describe el MCP) quedó fuera a propósito: exige `"sdk": 8` (desktop 2.9.0) y un
  Deska anterior rechazaría el panel completo. Si se confirma que el jurado usa 2.9.0 o posterior, se puede agregar.

## Archivos

```
deska/
  ponlo-en-venta/            panel.json  index.html  app.css  app.js  icon.svg
  ponlo-en-venta-acciones/   panel.json  index.html  app.css  app.js  acciones.js  icon.svg
scripts/check-deska.mjs      validador local; termina con código 1 si algo falla
```
