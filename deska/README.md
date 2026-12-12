# Ponlo en venta dentro de Deska

**El agente prepara el encargo; el servidor hace el video.** Le dices a tu agente «prepárame un anuncio de mis velas» y, con nuestras
acciones, deja un encargo listo: escrito con el método de Ponlo en venta (gancho, lo que lo hace especial, llamada a la
acción), solo con lo que dijiste; el panel marca si alguna cifra no aparece en los hechos que le pasó el agente. Tú lo copias al
panel del producto, que envía tu texto y tu foto a `www.ponloenventa.com`: el video se genera ahí (Gemini y Veo en
Vertex) y el panel lo muestra y lo descarga. Nada del video corre en local.

Son dos community panels, cada uno en su carpeta. No llevan build ni dependencias: la carpeta es el panel.

| Carpeta | `id` | Qué es | Internet |
|---|---|---|---|
| `ponlo-en-venta-acciones/` | `ponlo-en-venta-acciones` | Lo que usa tu agente: el plan de anuncio, la revisión de cifras y los encargos guardados | No, todo es local |
| `ponlo-en-venta/` | `ponlo-en-venta` | El producto: encargo (con foto o sin foto) → video con voz + texto para publicar | Sí, solo a `www.ponloenventa.com` |

**Por qué son dos.** Deska no deja que un panel con acciones (`agent`) declare `network`: lo que un agente le entrega
al panel no puede salir a ningún sitio. El producto necesita su servidor, así que van con `id` distintos, como piden los
docs («To reach a site of your own, submit the panel under a new id»).

**Cómo pasa el encargo de un panel al otro: copiar y pegar.** El sandbox de Deska aísla cada panel (su `deska.storage`
es solo suyo y no hay mensajes ni enlaces entre paneles), y un panel con acciones tampoco puede abrir enlaces. Por eso
cada encargo guardado tiene su botón **Copiar encargo** (`clipboard-write`) y el panel del producto lo recibe pegado en
«Tu encargo». Es un toque y un pegado, y la persona ve lo que se va a enviar antes de que salga de su computadora.

## Instalar con «Load a folder»

Probado en Deska Desktop 2.10.0. Las acciones piden `sdk` 4 (MCP de paneles); sin probar en versiones anteriores ni con
Codex o Cursor. El flujo del agente pide dos aprobaciones (las acciones de lectura), y `listar_encargos` devuelve el
contenido guardado a cualquier tarea local supervisada. El servicio está abierto sin código durante la evaluación del
Deskathon, con tope de 40 videos al día; después volverá a pedir código.

1. En Deska abre **Marketplace › Yours › My panels › Create a panel** («Build a panel»).
2. Pulsa **Load a folder** y elige `deska/ponlo-en-venta-acciones` (la carpeta que contiene `panel.json`).
3. Repite con `deska/ponlo-en-venta`.
4. Cada carpeta queda en «Loaded folders» marcada **Ready**, o con la lista de lo que hay que corregir. Deska agrega el
   panel al escritorio y lo recarga cada vez que se guarda un archivo.

Antes de cargarlas se pueden revisar con el validador local (mismas reglas, leídas de los docs de Deska):

```sh
node scripts/check-deska.mjs
```

## Usarlo con un agente

Abre una tarea **local y supervisada** en esa computadora y escríbele a su agente (el mismo texto está en el panel de
acciones, con su botón «Copiar ejemplo»):

> Prepárame un anuncio con Ponlo en venta. Vendo velas de soya hechas a mano, con aroma a canela, a 220 pesos cada una.
> Entrego en el centro de Guadalajara. Mi negocio se llama Velas Luna y tengo foto. Usa el panel «Ponlo en venta:
> acciones»: pide el plan de anuncio, escribe el encargo solo con lo que te dije, verifícalo contra mis hechos y guárdalo.

Lo que hace el agente, en orden:

1. `plan_de_anuncio` con `{ "tipo": "producto", "tiene_foto": true, "tiene_precio": true }`: recibe la estructura del
   anuncio, qué datos pedir, las reglas y cómo se escribe el encargo.
2. Escribe el encargo con tus palabras y arma la lista de hechos (una frase por hecho).
3. `verificar_anuncio` con `{ hechos, texto }`: si alguna cifra del encargo no está en tus hechos, sale `rechazado` con
   la cifra y la frase, y el agente lo corrige.
4. `guardar_encargo` con `{ texto, hechos, con_foto: true }`: el encargo aparece en el panel de acciones.

Lo que haces tú:

5. En **Ponlo en venta: acciones**, revisa el encargo y sus hechos y toca **Copiar encargo**.
6. En **Ponlo en venta**, elige **Con foto** (y pon tu foto) o **Sin foto**, pega el encargo y toca **Hacer mi anuncio**.
   En unos 3 minutos tienes el video y el texto para publicar.

Con la carpeta cargada (no instalada) el agente usa `panels_connected` y luego `panel_action`; instalado desde el
Marketplace tendría además una herramienta por acción (`ponlo_en_venta_acciones__plan_de_anuncio`, etc.). Las acciones
`read` pausan el turno para aprobación: es el comportamiento normal de Deska. En Codex y Cursor la respuesta de un `read`
llega en el mensaje siguiente.

## Qué hace cada acción

| Acción | Tipo | Entrada | Qué contesta |
|---|---|---|---|
| `plan_de_anuncio` | read | `tipo` (`producto` o `servicio`), `tiene_foto`, `tiene_precio`, `tono` (opcional) | El método: partes del anuncio, montajes, datos a pedir, reglas y cómo escribir el encargo |
| `verificar_anuncio` | read | `hechos` (lista de textos), `texto` | Veredicto y las cifras del texto que no están en los hechos |
| `guardar_encargo` | write | `texto`, `hechos` (opcional), `con_foto` (opcional) | `{ ok, revision }` |
| `listar_encargos` | read | — | Los encargos guardados: id, resumen, cuántos hechos, si es con foto, estado de sus cifras, fecha |
| `leer_encargo` | read | `id` | El encargo completo: texto, hechos, si es con foto y estado de sus cifras |

- **`plan_de_anuncio`** devuelve la estructura del anuncio de unos 10 segundos que hace el producto real: un personaje
  ficticio habla a cámara 8 segundos (máximo 22 palabras) en tres partes, **gancho**, **lo que lo hace especial** (con el
  precio si lo hay) y **llamada a la acción**, y un **cierre** de texto de 2 a 3 segundos. Trae los tres montajes
  (`tarjeta`, `dividida`, `momento`; el producto elige uno), los datos que conviene pedir al vendedor, las reglas (solo
  hechos dichos; sin cifras ni compromisos inventados; el personaje presenta y no se hace pasar por el vendedor) y el
  formato del encargo. Sale de `src/presenter.mjs`, `src/ugc-render.mjs` y `web/app.js`; el validador compara montajes,
  tonos y tope de palabras con esos archivos en cada corrida. No trae estadísticas.
- **`verificar_anuncio`** usa la misma regla que el guardia del producto (`checkFacts` en `src/agent.mjs`); el validador
  compara ambos en cada corrida. Solo compara dígitos: un número del texto pasa si ese mismo número aparece en algún
  hecho. No lee números escritos con letra («seis meses»), ni a qué se refiere la cifra, ni compromisos (envíos,
  garantía…): esos los revisa el servidor al hacer el video. Un fallo interno contesta `rechazado` con el motivo en `resumen`.
- **`guardar_encargo`** guarda el texto, los hechos y si hay foto, en `deska.storage` de esa computadora (máximo 50).
  Solo contesta `ok` cuando el encargo ya quedó en el índice; dos guardados a la vez dan dos encargos distintos.
- **`listar_encargos`** y **`leer_encargo`** dicen además el estado de las cifras de cada encargo: `verificadas`,
  `sin_respaldo` (alguna cifra no está en sus hechos) o `sin_hechos`. `leer_encargo` existe porque los esquemas de Deska
  anidan 4 niveles como máximo y una lista de encargos con su lista de hechos sería el quinto.

La página del panel de acciones explica en dos líneas qué es, trae el ejemplo de qué pedirle al agente y muestra cada
encargo guardado con su texto, sus hechos, si es con foto, el estado de sus cifras, **Copiar encargo** y «Borrar».

### Probar las acciones sin agente: «Try an action»

En Build a panel, debajo de la carpeta cargada `ponlo-en-venta-acciones`, aparece **Try an action**: elige la acción,
llena el formulario y pulsa **Run**. Deska muestra la respuesta tal como la recibe un agente. Hazlo una vez con el panel
abierto y otra con el panel cerrado (Deska arranca la página oculta).

- `plan_de_anuncio`: `producto`, `tiene_foto` y `tiene_precio` encendidos, `tono` `cercano`.
- `verificar_anuncio`: en `hechos`, una línea por hecho (`2 raquetas de tenis`, `$3,500 las dos`); en `texto`,
  `2 raquetas por $3,500. Garantía de 6 meses.` → `rechazado`, con la cifra `6`.
- `guardar_encargo`: cualquier texto → `{ "ok": true, "revision": "r1.<dígitos>" }` y el encargo aparece en el panel.
- `listar_encargos` y luego `leer_encargo` con el `id` que devolvió la lista (`e` + dígitos al azar, uno por encargo).

## El panel del producto

Mismo flujo que la web, compacto:

1. **Con foto** (elegir, pegar o soltar) o **Sin foto** (negocios y servicios).
2. El encargo en texto, escrito a mano o pegado desde el panel de acciones, con las mismas ayudas que la web (precio,
   horario, entrega o envíos, zona; sin foto, también cita o contacto). Botón **Hacer mi anuncio**.
3. «Tu equipo de IA trabajando»: las notas de los agentes mientras trabajan. Un intento que un revisor rechaza se rehace
   por dentro y no se muestra: la persona ve que el equipo sigue trabajando.
4. Resultado: el video (se reproduce desde el servidor), el título y la descripción en un solo texto con «Copiar»,
   «Descargar el video» (Deska abre su ventana de guardar), sugerencias, las decisiones del agente y «Cambiar algo».

Permisos que pide: `clipboard-write` (los botones «Copiar») y el host del servidor. Guardamos tu texto y el resultado
para mejorar el servicio; tu foto y tu video se borran en un día (el panel lo dice junto al botón). El código de acceso
opcional viaja en la cabecera `X-Access-Code` y en el cuerpo; el código, la elección con foto o sin foto y el trabajo en
curso se guardan con `deska.storage`, así que el panel retoma donde iba si Deska lo recarga.

### El host del servidor

El panel solo puede hablar con el host declarado, que es producción: `www.ponloenventa.com`. Está escrito **en dos
líneas que deben decir lo mismo** (el validador falla si no coinciden):

- `deska/ponlo-en-venta/panel.json` → `"network": ["www.ponloenventa.com"]`
- `deska/ponlo-en-venta/app.js` → `const HOST = 'www.ponloenventa.com'`

Solo el nombre del host: sin `https://`, sin ruta, sin puerto. Lo que el sandbox de Deska exige al servidor, y el
servidor ya cumple:

- **https** en el puerto normal (http se rechaza aunque el host esté declarado).
- `Access-Control-Allow-Origin: *` en `/api/*` y en `/files/*` (el origen del panel es opaco: `Origin: null`).
- Contestar el **preflight** `OPTIONS` de los `POST` con `Access-Control-Allow-Headers` que incluya `Content-Type` y
  `X-Access-Code` (el panel envía JSON y, si hay código, esa cabecera).
- El host exacto: un subdominio distinto no queda cubierto.

## Para publicar en el Marketplace (no hace falta para «Load a folder»)

- Estado: los dos paneles están enviados (v0.2.0) y en revisión.
- Cada carpeta lleva `screenshots/` con 1 a 5 capturas del panel en Deska (PNG, JPEG o WebP, máximo 2 MB,
  de 320 a 4,096 px por lado).
- Subir `version` en cada envío.
- Toda versión con acciones pasa por revisión de una persona en Deska; no hay plazo publicado.
- `agent.summary` (una línea que describe el MCP) quedó fuera a propósito: exige `"sdk": 8` (desktop 2.9.0) y un
  Deska anterior rechazaría el panel completo. Si se confirma que el jurado usa 2.9.0 o posterior, se puede agregar.

## Archivos

```
deska/
  ponlo-en-venta/            panel.json  index.html  app.css  app.js  icon.svg  screenshots/
  ponlo-en-venta-acciones/   panel.json  index.html  app.css  app.js  acciones.js  icon.svg  screenshots/
scripts/check-deska.mjs      validador local; termina con código 1 si algo falla
```
