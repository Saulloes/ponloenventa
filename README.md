# Ponlo en venta — Deskathon 2026

**Toma una foto, di qué vendes, y recibe un video listo para publicar.**

Para dueños de negocios chicos y emprendedores (velas, café, repostería, clases, servicios)
que quieren hacer sus propios anuncios para Facebook o WhatsApp y no saben de diseño, edición ni prompts.

**Desde el 11-dic** el anuncio por defecto es un video con un personaje ficticio que presenta el producto a cámara
(plantilla `ugc`: guionista → revisor de datos → casting → actor → revisor de la grabación → editor), con la foto real
del artículo en pantalla y el nombre y logo del negocio. Sin foto (servicios) se usa la plantilla `presentador`.
La plantilla anterior (`producto`, descrita abajo) queda como respaldo si el personaje falla. El revisor de la grabación
transcribe lo que dijo el personaje y lo compara con el guion: si una cifra cambió, el clip se descarta.

## Los agentes y cómo se pasan el trabajo
**Pruébalo desde el celular:** https://www.ponloenventa.com (pide un código de acceso, que va en la entrega del Deskathon; el video tarda unos 3 minutos).

No es un chat: el vendedor da una foto y cuenta qué vende, y un equipo de agentes hace el trabajo completo.
Cada uno deja una línea en la bitácora (`out/<caso>/bitacora.md`) con qué hizo y por qué.

```mermaid
flowchart LR
  V([Vendedor:<br/>foto + lo que cuenta]) --> A[Analista<br/>separa lo que SE VE<br/>de lo que se DIJO]
  A --> D[Director<br/>escenas, textos<br/>y explica por qué]
  D --> H{Verificadores de hechos<br/>y de afirmaciones<br/>¿lo dijo el vendedor?}
  H -- no: se regresa<br/>(un reintento) --> D
  H -- sí --> F[Fotógrafo de estudio<br/>rehace la foto casera]
  F --> M{Verificador<br/>¿es el MISMO artículo?<br/>proporción + silueta + juez}
  M -- no: otro intento --> F
  M -- sí --> C[Camarógrafo<br/>le da movimiento con Veo]
  C --> M2{¿El movimiento<br/>lo cambió?}
  M2 -- no --> R[Editor<br/>arma el video]
  M2 -- sí: foto fija --> R
  M -- no, dos veces --> K{Revisor del recorte<br/>¿limpio y entero?}
  K -- sí --> S[Escenógrafo + recorte<br/>píxeles reales sobre<br/>un lugar generado]
  K -- no --> O[Foto original<br/>a cuadro completo]
  S --> R
  O --> R
  R --> F2{Verificador<br/>de fidelidad final}
  F2 -- igual --> E([Video + publicación<br/>+ sugerencias])
  F2 -- cambió --> X([No se entrega])
```

| Agente | Qué decide | Código |
|---|---|---|
| Oído (extra) | Transcribe una nota de voz tal como se dijo; en la web se usa el dictado del teléfono | `src/transcribe.mjs` |
| Analista | Qué se ve, qué dijo el vendedor, qué pidió y qué le conviene agregar (sugerencias, sin preguntas) | `src/agent.mjs` → `analyze` |
| Director | Orden de escenas, textos con la voz del vendedor; explica sus decisiones | `src/agent.mjs` → `plan` |
| Verificador de hechos | Rechaza cifras que el vendedor no dijo (con dos precios, vale el primero) y regresa el plan | `src/agent.mjs` → `checkFacts` |
| Verificador de afirmaciones | Quita juicios de estado o calidad que el vendedor no dijo («impecable», «sin desgaste») | `src/agent.mjs` |
| Fotógrafo de estudio | Rehace la foto casera como foto de estudio, con la original como referencia | `src/studio.mjs` |
| Verificador «mismo artículo» | Compara la foto de estudio y el clip contra la original; si cambió, se descarta | `src/fidelity.mjs` → `checkSameItem` |
| Camarógrafo | Anima la foto de estudio con Veo; se mide en varios instantes | `src/pipeline.mjs` + `src/veo.mjs` |
| Revisor del recorte / Escenógrafo | Respaldo: recorte real sobre un lugar generado, o la foto original completa | `src/cutout.mjs`, `src/pipeline.mjs` |
| Editor | Arma el video vertical con rótulos (FFmpeg) | `src/render.mjs` |

Entrega: MP4 vertical 1080×1920 + título y descripción para Marketplace + mensaje de WhatsApp.

## Fidelidad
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
- `npm run start:fake`: recorre la interfaz completa; el video que entrega es un ejemplo del repo (`web/ejemplos/velas.mp4`), no uno hecho con tu foto, y el resultado lo dice.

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
| Ninguna cifra sale si el vendedor no la dijo; marca/modelo vistos pero no dichos no se publican; respuesta de modelo que no cumple el schema no se usa | `src/agent.mjs`, `src/llm.mjs` | `test/hechos.test.mjs`, `test/llm.test.mjs` |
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
- **Tope diario de videos**: se guarda en `DATA_DIR/cuota.json` y sobrevive a un reinicio del proceso, pero el despliegue actual no tiene disco persistente: en cada despliegue la cuenta vuelve a cero (y los trabajos guardados se pierden). El límite duro de gasto es el presupuesto del proveedor, no este contador. `/api/health` lo dice.
- **Cancelación**: es cooperativa. Se cortan peticiones, esperas y procesos de FFmpeg; el recorte local (ONNX) y cada paso de `sharp` terminan su paso antes de parar. Si un trabajo vencido no para en `PEV_ABORT_GRACE_MS`, su cupo se suelta y queda en la bitácora del servidor.
- **Veo**: una generación ya aceptada no se cancela en el proveedor (no tenemos un método verificado); se deja de esperar y se anota como posible cobro, con el nombre de la operación.
- **Una sola instancia**: la fila de trabajos vive en memoria; un reinicio deja los trabajos en curso como error («vuelve a intentarlo»).
- **Verificadores con modelo** (afirmaciones, juez visual, revisor del recorte): son un modelo revisando a otro. Reducen errores; no los eliminan. Lo determinista (cifras, proporción, silueta, piezas) es lo que sí se puede probar aquí.
- **Piezas de un conjunto**: una pieza separada cuenta si mide al menos 3 % del área de la mayor. Dos piezas que se tocan en una imagen y no en la otra se cuentan distinto y mandan el video a un camino de respaldo (más seguro, menos vistoso). Aún no está medido en un lote con modelos cuántos casos caen ahí.
- **Cuadro final en la evaluación**: comprueba tamaño y que hay un rótulo en la zona del precio; no lee el texto (no hay OCR). Lo que dice el rótulo se comprueba contra los textos que el renderer dibuja.
- **Dependencias**: `npm audit --omit=dev` reporta avisos altos en dependencias transitivas del recortador (`@imgly/background-removal-node`: `tar`, `zod`, `lodash` y su copia de `sharp`); no hay versión corregida del paquete y no se forzaron actualizaciones. El recortador solo procesa la foto ya normalizada por el servidor.
- **Paneles de Deska**: `check-deska` valida reglas locales; falta la prueba real con «Load a folder».

## Material de prueba
`samples/raquetas/foto.jpg`: «Wilson tennis rackets Clash 100 and Blade 98», por Jjanhone,
- `web/ejemplos/neg-*`: ejemplos de la portada. La vela es de un negocio real (Espíritu Creative Art) que autorizó usar su foto, nombre y logo. Los demás negocios (Café Tres Cumbres, Barro Lento, Horno Nube, Miss Karla, Estudio Violeta) son ficticios: foto y logo generados con `gemini-3-pro-image`; los videos salieron del pipeline (`scripts/ugc.mjs`).
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0), vía Wikimedia Commons.
El vendedor y el precio del caso son ficticios.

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
Última corrida versionada: [docs/lote-r2/reporte.md](docs/lote-r2/reporte.md) — pasan 10 de 10 las comprobaciones automáticas (la anterior, 8 de 10: [comparación](docs/lote-r2/compara-r1-vs-r2.md)); un agente juez calificó los videos en 26.2/30 y sus hallazgos están en `docs/proceso-ia.md`. Ojo: en esa corrida el caso `guitarra` publicó una marca que el vendedor no dijo; el juez lo detectó y ya está corregido (lo no dicho no se publica), pero la hoja guardada es la de antes del arreglo.

`npm run eval -- --tag nombre` (con modelos: cuesta y necesita llave) corre los casos de `samples/` y deja en `out/eval/<tag>/` una hoja de cuadros por caso y un reporte (entregable, dictamen de hechos y de fidelidad, precio en los textos que el video dibuja, cuadro final, tiempo y costo estimado). Termina con código 1 si algún caso no pasa. `--compare A B` compara dos corridas. `npm run eval:fake` no llama al motor: copia a todos los casos un resultado ya hecho (`PEV_EVAL_FAKE_DIR`, por ejemplo `out/raquetas-simulado` después de `npm run demo:fake`) y solo valida hojas, reporte y reglas. Los reportes versionados (r1, r2) son anteriores a estas reglas más estrictas. Las fotos nuevas son de Wikimedia Commons (CC0 o dominio público; autor en cada `caso.json`) y los textos son ficticios.

## Dentro de Deska
Dos community panels en `deska/` (el producto y sus acciones para otros agentes). Instalación y pruebas: `deska/README.md`. Validación local: `node scripts/check-deska.mjs`.
