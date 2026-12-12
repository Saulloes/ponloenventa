# Ponlo en venta — Deskathon 2026

**Sube una foto de lo que vendes, cuenta de tu negocio y recibe un anuncio en video con voz, listo para publicar.**

Para dueños de negocios chicos y emprendedores (velas, café, cerámica, repostería, clases, servicios) que quieren hacer sus propios anuncios para Facebook, Instagram y WhatsApp y no saben de diseño, edición ni prompts.

## Qué entrega

Un video vertical de unos 10 segundos (1080×1920) y el texto para publicarlo:

- Un **personaje ficticio** habla a cámara, con voz en español de México, y presenta el producto. El video lleva la etiqueta «Personaje creado con IA». El personaje presenta; no se hace pasar por el vendedor.
- La **foto real** del artículo aparece tal cual (en tarjeta, en una franja o entrando cuando se nombra, según la variante): ningún modelo la redibuja.
- Subtítulos con el guion ya revisado, y el **nombre y logo del negocio** (opcionales; se recuerdan en el teléfono). El precio también es opcional.
- **Sin foto** (servicios) funciona: plantilla `presentador`.
- Si el camino con personaje falla, se entrega la plantilla anterior (`producto`, hecha solo con la foto) como respaldo.

## Pruébalo

Video demo (1:29): https://youtu.be/R5ynl3s2Di4

https://www.ponloenventa.com — abierto durante la evaluación del Deskathon (con tope diario de videos); después volverá a pedir código de acceso. La página dice «unos 3 minutos» por video.

En tu computadora, sin llave ni llamadas a modelos: ver «Probar» más abajo (`npm test`, `npm run demo:fake`, `npm run start:fake`).

## Los agentes y cómo se pasan el trabajo

No es un chat: el vendedor da una foto y cuenta qué vende, y un equipo de agentes hace el trabajo completo. La pantalla de espera muestra al equipo en vivo: el guion, la cara del personaje, y los veredictos de los revisores. Cuando un revisor rechaza un plan o una toma, el equipo lo rehace por dentro; el intento descartado no se le muestra al cliente. Cada agente deja además una línea en la bitácora (`out/<caso>/bitacora.md`) con qué hizo y por qué.

```mermaid
flowchart LR
  V([Vendedor:<br/>foto + lo que cuenta<br/>+ nombre y logo]) --> A[Analista<br/>separa lo que SE VE<br/>de lo que se DIJO]
  A --> D[Director<br/>título, precio, cierre<br/>y publicación]
  A --> G[Guionista<br/>lo que dice el personaje]
  G --> H{Revisor de datos<br/>¿cifras y compromisos<br/>los dijo el vendedor?}
  H -- no: se regresa<br/>un reintento --> G
  D --> H
  H -- sí --> C[Casting<br/>imagen del personaje,<br/>revisada]
  C --> AC[Actor<br/>Veo 3.1 Lite anima<br/>la imagen con voz]
  AC --> R{Revisor de la grabación<br/>transcribe el clip:<br/>¿cifras = guion?}
  R -- no: toma descartada,<br/>se repite --> AC
  R -- sí --> E[Editor<br/>clip + foto real<br/>+ subtítulos + marca]
  E --> F{Revisor de tu artículo<br/>y de lo que se dibuja}
  F -- pasa --> OUT([Video + publicación<br/>+ sugerencias])
  F -- no --> X([No se entrega])
  R -- falla dos veces --> P[Respaldo:<br/>plantilla producto]
  P --> OUT
```

| Agente | Qué decide o revisa | Código |
|---|---|---|
| Analista | Qué se ve, qué dijo el vendedor, qué pidió y qué le conviene agregar (sugerencias, sin preguntas). Sin foto, solo lee el encargo | `src/agent.mjs` → `analyze`; `src/presenter.mjs` → `startService` |
| Director | Título, precio, cierre y texto de la publicación; explica sus decisiones | `src/pipeline.mjs` → `direct` |
| Guionista | Lo que dice el personaje (máximo 22 palabras) y quién es el personaje | `src/presenter.mjs` → `writeScript` |
| Revisor de datos | Regresa el guion si trae cifras, marca, estado o compromisos (envíos, garantía, pago) que el vendedor no dijo, o si el personaje habla como si fuera el vendedor | `src/agent.mjs` → `checkFacts`, `checkClaims`; `src/presenter.mjs` → `personaClaims` |
| Casting | Crea la imagen del personaje con un molde fijo (encuadre, luz, pose) y la revisa: una persona adulta, manos vacías, sin texto | `src/presenter.mjs` → `casting` |
| Actor | Veo 3.1 Lite anima esa imagen con voz (8 s) | `src/presenter.mjs` → `acting`; `src/veo.mjs` |
| Revisor de la grabación | Transcribe lo que dijo el personaje y lo compara con el guion; mira 3 cuadros. Si una cifra cambió, la toma se descarta | `src/presenter.mjs` → `reviewClip` |
| Editor | Arma el video en una de 3 variantes de montaje (`tarjeta`, `dividida`, `momento`): clip, foto real, subtítulos, nombre y logo, cierre | `src/ugc-render.mjs` |
| Revisor de tu artículo | Confirma que el artículo en pantalla es la foto del vendedor sin modificar y repite la revisión de cifras sobre lo que se dibuja | `src/presenter.mjs`, `src/fidelity.mjs` |

Director y guionista trabajan al mismo tiempo; el clip con voz, que es lo que más cuesta, espera a que todo el texto esté revisado.

### Resultados del 11-dic (flujo actual)

| Prueba | Resultado | Fuente |
|---|---|---|
| Lote de 6 negocios con nombre y logo | 4 de 6 a la primera. Un fallo por cuota (429) y otro por una palabra tartamudeada que el revisor no detectó entonces (desde las 21 h sí la rechaza). Repetidos: 2 de 2 | `docs/proceso-ia.md`, 11-dic 19:00 |
| Lote de 6 ejemplos, en fila | 6 de 6, 121–145 s. Lanzados a la vez, 3 fallaron por cuota | `docs/proceso-ia.md`, 11-dic 17:10 |
| El personaje sostiene el artículo | 0 de 9 pasaron la revisión de fidelidad. Camino apagado | `docs/proceso-ia.md`, 11-dic 16:20 |
| Pruebas reales en producción | Con foto y logo: `listo`, 451 s porque competía por cuota con un lote local. Sin foto: `listo` en 151 s; «Cambiar algo» sobre ese video: `listo` en 133 s | `docs/proceso-ia.md`, 11-dic 18:40 y 19:25 |
| Costo | ~US$0.60–0.65 por video, estimado con precio de lista (no leído de Billing) | `docs/proceso-ia.md`, 11-dic 16:45 y 17:10 |

## Fidelidad
Esta sección describe la plantilla `producto` (respaldo). En el anuncio con personaje el artículo es la foto del vendedor tal cual y el personaje no lo toca.

El anuncio muestra EL artículo del vendedor, no uno parecido. Hay tres caminos, del más vistoso al más seguro:
1. **Foto de estudio**: un modelo de imagen rehace la foto casera (fondo, luz, encuadre) y un verificador la compara contra la original (proporción, silueta y un juez visual). Solo se usa si es el mismo artículo; se reintenta una vez.
2. **Recorte + composición**: los píxeles reales del artículo sobre un fondo generado, si un revisor confirma que el recorte está limpio y entero.
3. **Foto original a cuadro completo** con los rótulos encima: no redibuja nada.
Además, un verificador de afirmaciones quita lo que el vendedor no dijo («sin desgaste», «impecable»).

## Probar
Nada de esto necesita llave, archivos fuera del repo ni llamadas a modelos:
```bash
npm ci
npm test             # pruebas deterministas (proveedores simulados; incluye un render real con FFmpeg, ~1–2 min)
npm run demo:fake    # → out/raquetas-simulado/video.mp4 (~2 min)
npm run start:fake   # la web en http://localhost:8787 con un resultado de ejemplo
```
- `npm run demo:fake`: el analista y el director están **grabados** (`samples/raquetas/simulado.json`, escrito a mano, lo dice el propio archivo); el recorte local, el verificador de cifras, el render y la medición de fidelidad son los de verdad. No muestra la foto de estudio ni Veo: eso solo existe con modelos.
- `npm run start:fake`: recorre la interfaz completa; el video que entrega es un ejemplo del repo (`web/ejemplos/neg-vela.mp4` con foto, `neg-ingles.mp4` sin foto), no uno hecho con tu foto, y el resultado lo dice.

Con modelos (cuesta y necesita llave; ver `.env.example`):
```bash
npm run demo         # → out/raquetas/video.mp4
```
Requiere Node 22 o más reciente (probado con 24). El cerebro usa Gemini en Vertex AI (`VERTEX_API_KEY` o referencia de 1Password en `VERTEX_KEY_REF`).

## Qué se comprueba y cómo
Tres cosas distintas, que no hay que confundir:

### 1. Decisiones de modelos (pueden equivocarse; por eso no se entregan sin revisión)
| Quién | Qué decide | Modelo |
|---|---|---|
| Analista, Director | Qué se ve, qué se dijo, escenas y textos | Gemini (texto + imagen) |
| Verificador de afirmaciones | Si un estado, calidad o compromiso lo dijo el vendedor | Gemini (texto). Si falla o contesta incompleto, no se entrega |
| Fotógrafo de estudio, Camarógrafo, Escenógrafo | Imagen de estudio, movimiento, lugar vacío | Modelo de imagen de Gemini y Veo |
| Juez «mismo artículo», Revisor del recorte | Diferencias de detalle (logo, texto, piezas) | Gemini (imagen) |

Estas decisiones se evalúan con el lote (`npm run eval -- --tag nombre`, cuesta) y con un agente juez que mira los videos; ninguna prueba de `npm test` las ejecuta.

### 2. Verificaciones deterministas (sin modelo; son las que cubre `npm test`)
| Regla | Dónde | Prueba |
|---|---|---|
| Una cifra que el vendedor no dijo bloquea la entrega (regla sin modelo, sobre dígitos y números escritos); marca/modelo vistos pero no dichos no se publican; respuesta de modelo que no cumple el schema no se usa | `src/agent.mjs`, `src/llm.mjs` | `test/hechos.test.mjs`, `test/llm.test.mjs` |
| Solo se sirve la versión aprobada vigente; «Cambiar algo» rechaza una llave de dueño equivocada (obligatoria solo con `PEV_OWNER_TOKEN=required`); las respuestas no llevan diagnósticos | `server/index.mjs` | `test/servidor.test.mjs` |
| Tiempo máximo: el trabajo se cancela (peticiones, esperas, FFmpeg), no suelta su cupo mientras siga vivo y no escribe sobre uno nuevo; cada intento trabaja en su carpeta y se publica al terminar | `src/cancel.mjs`, `server/index.mjs` | `test/cancelacion.test.mjs`, `test/fiabilidad.test.mjs` |
| Veo: un inicio con respuesta ambigua no se repite; una operación aceptada que se cancela aquí se anota como «puede seguir cobrándose» | `src/veo.mjs`, `src/vertex.mjs` | `test/cancelacion.test.mjs` |
| `job.json` se guarda atómico y en orden; un fallo de escritura se informa; la cuota diaria se lee del disco al arrancar; foto limitada en píxeles; subidas simultáneas acotadas | `server/almacen.mjs`, `server/index.mjs` | `test/fiabilidad.test.mjs` |
| El proceso local con la llave solo reenvía inferencias a Vertex (lista blanca, sin redirecciones) | `scripts/dev-key-agent.mjs` | `test/agente-llave.test.mjs` |
| Mismo artículo, parte medible: proporción, silueta y número de piezas del conjunto; sin recorte se usa la foto original | `src/fidelity.mjs`, `src/cutout.mjs`, `src/pipeline.mjs` | `test/fidelidad.test.mjs` |
| La evaluación juzga los textos que el video DIBUJA, pide el dictamen de los dos verificadores, mira un cuadro final y sale con código 1 si algo falla | `scripts/eval.mjs`, `src/render.mjs` | `test/evaluacion.test.mjs`, `test/fidelidad.test.mjs` |
| Los dos paneles leen los campos que el servidor manda, no pierden el trabajo por un fallo temporal y mandan la llave del dueño | `web/app.js`, `deska/ponlo-en-venta/app.js` | `test/paneles.test.mjs` |
| Encargos de Deska: dos guardados a la vez no se pisan | `deska/ponlo-en-venta-acciones/acciones.js` | `test/acciones.test.mjs`, `node scripts/check-deska.mjs` |

CI (`.github/workflows/ci.yml`): `npm ci`, `npm test`, `check-deska` y `check-secrets` en cada push a `main`.

### 3. Limitaciones conocidas
- **Tope diario de videos**: se guarda en `DATA_DIR/cuota.json`, en el volumen persistente del despliegue, y sobrevive a reinicios y despliegues. El límite duro de gasto es el presupuesto del proveedor, no este contador. `/api/health` lo dice.
- **Cancelación**: es cooperativa. Se cortan peticiones, esperas y procesos de FFmpeg; el recorte local (ONNX) y cada paso de `sharp` terminan su paso antes de parar. Si un trabajo vencido no para en `PEV_ABORT_GRACE_MS`, su cupo se suelta y queda en la bitácora del servidor.
- **Veo**: una generación ya aceptada no se cancela en el proveedor (no tenemos un método verificado); se deja de esperar y se anota como posible cobro, con el nombre de la operación.
- **Una sola instancia**: la fila de trabajos vive en memoria; un reinicio deja los trabajos en curso como error («vuelve a intentarlo»).
- **Verificadores con modelo** (afirmaciones, juez visual, revisor del recorte): son un modelo revisando a otro. Reducen errores; no los eliminan. Lo determinista (cifras, proporción, silueta, piezas) es lo que sí se puede probar aquí.
- **Piezas de un conjunto**: una pieza separada cuenta si mide al menos 3 % del área de la mayor. Dos piezas que se tocan en una imagen y no en la otra se cuentan distinto y mandan el video a un camino de respaldo (más seguro, menos vistoso). Aún no está medido en un lote con modelos cuántos casos caen ahí.
- **Cuadro final en la evaluación**: comprueba tamaño y que hay un rótulo en la zona del precio; no lee el texto (no hay OCR). Lo que dice el rótulo se comprueba contra los textos que el renderer dibuja.
- **Dependencias**: `npm audit --omit=dev` reporta avisos altos en dependencias transitivas del recortador (`@imgly/background-removal-node`: `tar`, `zod`, `lodash` y su copia de `sharp`); no hay versión corregida del paquete y no se forzaron actualizaciones. El recortador solo procesa la foto ya normalizada por el servidor.
- **Paneles de Deska**: cargados con «Load a folder» en Deska Desktop 2.10.0; un agente (Claude Code, Sonnet) llamó `panel_action` y guardó un encargo, y el panel del producto hizo un video contra producción (123 s). Enviados al Marketplace (v0.2.0), en revisión: todavía no se instalan desde ahí. Sin probar en versiones anteriores ni con Codex o Cursor.
- **`verificar_anuncio` (panel de acciones)**: solo compara dígitos. Un número del texto pasa si ese mismo número aparece en algún hecho; no lee números escritos con letra, ni a qué se refiere la cifra, ni compromisos (envíos, garantía). Esos los revisa el servidor al hacer el video.

## Material de prueba
`samples/raquetas/foto.jpg`: «Wilson tennis rackets Clash 100 and Blade 98», por Jjanhone,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0), vía Wikimedia Commons.
El vendedor y el precio del caso son ficticios.
- `web/ejemplos/neg-*`: ejemplos de la portada. La vela es de un negocio real (Espíritu Creative Art) que autorizó usar su foto, nombre y logo. Los demás negocios (Café Tres Cumbres, Barro Lento, Horno Nube, Miss Karla, Estudio Violeta) son ficticios: foto y logo generados con `gemini-3-pro-image`; los videos salieron del pipeline (`scripts/ugc.mjs`).

## Estructura
- `src/agent.mjs` — analista, director y verificador de hechos
- `src/transcribe.mjs` — oído (dictado)
- `src/fidelity.mjs` — verificador de fidelidad
- `src/cutout.mjs` — recorte local
- `src/render.mjs` — composición y video (sharp + FFmpeg)
- `src/pipeline.mjs` — orquesta a los agentes y escribe la bitácora (`start` → `finish`; sin preguntas)
- `src/veo.mjs` — escenógrafo: Veo genera solo el lugar; el artículo real se compone encima
- `src/job.mjs` — punto de entrada único (`runJob`), con señal de cancelación
- `src/cancel.mjs` — cancelación de un trabajo: señal, esperas y procesos hijos
- `server/index.mjs`, `server/almacen.mjs` — servidor, fila de trabajos, guardado atómico y cuota diaria
- `scripts/demo.mjs` — caso reproducible (`--simulado`: sin llave ni modelos)
- `scripts/eval.mjs` — lote de evaluación
- `test/` — pruebas deterministas (`npm test`)
- `scripts/dictado-test.mjs` — prueba del dictado con audios con ruido
- `scripts/veo-test.mjs`, `scripts/veo-bg-test.mjs` — pruebas de Veo con verificación de fidelidad
- `.claude/agents/` y `docs/proceso-ia.md` — cómo usamos agents de IA para construir esto (juez, usuaria de prueba, revisor)
- `docs/deskathon-reglas.md`, `docs/investigacion-herramientas.md` — reglas del evento y estudio de herramientas similares

`samples/velas/`: fotos reales de una vendedora de velas, usadas con su autorización.

## Usarlo como producto (web para celular)
- `npm start` levanta el servidor (`server/index.mjs`) y la web (`web/`): «Toma la foto» → «Cuéntanos qué vendes» → «Tu video está listo».
- `npm run start:fake` hace lo mismo sin llamar a ningún modelo, para ver la interfaz (reproduce un ejemplo del repo con piezas simuladas).
- Variables en `.env.example`. En un servidor la llave llega por `VERTEX_API_KEY`; hay `Dockerfile` y `railway.json`.
- Todo pasa por `runJob` (`src/job.mjs`): la web, el lote de pruebas y los scripts usan el mismo motor.

## Lote de pruebas
Última corrida versionada: [docs/lote-r2/reporte.md](docs/lote-r2/reporte.md) — **resultado histórico del flujo anterior (plantilla `producto`, 10–11 dic)**: pasan 10 de 10 las comprobaciones automáticas (la anterior, 8 de 10: [comparación](docs/lote-r2/compara-r1-vs-r2.md)); un agente juez calificó los videos en 26.2/30 y sus hallazgos están en `docs/proceso-ia.md`. Ojo: en esa corrida el caso `guitarra` publicó una marca que el vendedor no dijo; el juez lo detectó y ya está corregido (lo no dicho no se publica), pero la hoja guardada es la de antes del arreglo.

`npm run eval -- --tag nombre` (con modelos: cuesta y necesita llave) corre los casos de `samples/` y deja en `out/eval/<tag>/` una hoja de cuadros por caso y un reporte (entregable, dictamen de hechos y de fidelidad, precio en los textos que el video dibuja, cuadro final, tiempo y costo estimado). Termina con código 1 si algún caso no pasa. `--compare A B` compara dos corridas. `npm run eval:fake` no llama al motor: copia a todos los casos un resultado ya hecho (`PEV_EVAL_FAKE_DIR`, por ejemplo `out/raquetas-simulado` después de `npm run demo:fake`) y solo valida hojas, reporte y reglas. Los reportes versionados (r1, r2) son anteriores a estas reglas más estrictas. Las fotos nuevas son de Wikimedia Commons (CC0 o dominio público; autor en cada `caso.json`) y los textos son ficticios.

## Dentro de Deska
Dos community panels en `deska/`, sin build ni dependencias (la carpeta es el panel):

- **`deska/ponlo-en-venta/`** — el producto como panel. Envía tu texto y tu foto a `www.ponloenventa.com`; el video se genera ahí (Gemini y Veo en Vertex) y el panel lo muestra y lo descarga. Nada corre en local.
- **`deska/ponlo-en-venta-acciones/`** — cinco acciones para los agentes de Deska (`plan_de_anuncio`, `verificar_anuncio`, `guardar_encargo`, `listar_encargos`, `leer_encargo`). El agente pide el plan, revisa las cifras del encargo contra lo que dijo el vendedor y lo guarda en el panel; la persona lo copia al panel del producto. Todo local, sin red. Probado con Claude Code; Codex y Cursor sin probar.

Cargarlos (probado en Deska Desktop 2.10.0):

1. **Marketplace › Yours › My panels › Create a panel**.
2. **Load a folder** y elige `deska/ponlo-en-venta-acciones` (la carpeta que contiene `panel.json`). Repite con `deska/ponlo-en-venta`.
3. Cada carpeta queda en «Loaded folders» marcada **Ready**. Ábrelos desde **Add panel**.
4. En una tarea local y supervisada, pídele a tu agente: «Prepárame un anuncio con Ponlo en venta…». Deska pide aprobar las llamadas a `panel_action`.

Detalle, límites y pruebas de cada acción: `deska/README.md`. Validación local: `node scripts/check-deska.mjs`. El servicio está abierto sin código durante la evaluación, con tope de 40 videos al día.

## Datos, registro de uso y seguridad

- **Videos y fotos**: viven en el disco del servidor (`DATA_DIR`, volumen persistente en producción) y se borran al día. Cada video tiene una llave de dueño que solo conoce el navegador que lo pidió; «Tus videos» la guarda en ese navegador.
- **Registro de uso (opcional)**: con `SUPABASE_URL` y `SUPABASE_KEY`, `server/registro.mjs` anota en Supabase el encargo escrito, el guion, el texto de la publicación, tiempos, costo estimado y errores. No guarda fotos, logos, videos ni IP. La llave es la publicable y las tablas solo permiten insertar (no leer, cambiar ni borrar). La página lo avisa antes de enviar.
- **Señales anónimas** (`POST /api/evento`): visita, descarga, copia, compartir. Sin texto ni datos personales, con tope por minuto.
- **Topes**: código de acceso opcional con límite de intentos, tope diario de videos y tope por conexión, una subida a la vez por cupo, cinco cambios por video.
- **Variantes de montaje**: se eligen de forma estable por negocio y foto; `PEV_UGC_VARIANT` fuerza una.

