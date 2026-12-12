# Guion del video demo — Ponlo en venta (máximo 2:00)

Escrito el 11-dic-2026 con lo que existe en el repo. Meta de edición: **1:55** (5 s de margen; el límite del organizador es 2:00 y «nadie presenta en vivo»: este video y el repo son todo lo que ve el jurado).

Orden = orden de la rúbrica: punta a punta (30) → agentes (25) → consumidor (20) → originalidad (15) → Deska (+10) → cómo lo construimos y qué sigue (parte de «video y descripción», 10).

Voz en off: español de México, frases cortas, ~255 palabras (ritmo tranquilo, ~2.3 palabras por segundo). El video que entrega el producto no tiene sonido: la voz en off y, si acaso, música baja, las pone Saúl.

## Guion

| Tiempo | Qué se ve en pantalla | Qué dice la voz en off |
|---|---|---|
| 0:00–0:08 | La foto casera de la vela a pantalla completa (`samples/velas/vela-3.jpg`). Rótulo: «Ponlo en venta». | «Quieres vender algo por Marketplace o por WhatsApp. Tienes una foto tomada en tu mesa. No sabes editar video ni escribir prompts.» |
| 0:08–0:22 | **Grabación de pantalla del celular, una sola toma.** Pantalla «Toma la foto» → eliges la foto de la vela → «Cuéntanos qué vendes» → el texto dictado con el micrófono del teclado → se ve la frase «No te voy a hacer más preguntas. Lo que no me digas, no lo invento.» → toque en «Hacer mi video». | «Esto es Ponlo en venta. Tomas la foto. Cuentas qué es y cuánto cuesta, como se lo dirías a una amiga. Y tocas "Hacer mi video". No hay más preguntas.» |
| 0:22–0:30 | Misma toma: «Ya estamos haciendo tu video» con la lista «Tu equipo, paso a paso» llenándose. **Acelerado, con rótulo visible** «Espera real: X min · acelerado» (X = lo que marque la grabación). | «Un equipo de agentes hace el trabajo. Tarda unos tres minutos; aquí va acelerado.» |
| 0:30–0:40 | Misma toma: «Tu video está listo». Se reproduce el video de la vela completo o casi (dura 10 s; puede ir a 1.25×). Scroll corto: «Texto para Marketplace», «Mensaje para WhatsApp». Toque en «Mandar por WhatsApp». | «Y recibes el video terminado, con el texto para Marketplace y el mensaje de WhatsApp. Lo mandas con un botón.» |
| 0:40–0:52 | En el celular se abre «Cómo lo hicieron los agentes». Scroll lento. Resaltar en edición tres renglones: Director («Elegí el estilo de otoño en lugar del navideño porque tu vela ya tiene calabacitas y hojitas»), Fotógrafo de estudio, Verificador de fidelidad («proporción 0.897 → …, tolerancia ±8 %»). | «¿Quién lo hizo? Cada agente deja escrito qué hizo y por qué. El director eligió otoño. El fotógrafo rehízo la foto como foto de anuncio. Y un verificador la midió contra la original.» |
| 0:52–1:04 | Caso guitarra, material del lote. Lado a lado original vs. foto de estudio rechazada (`out/eval/r1/guitarra/estudio/revision_1_lado_a_lado.jpg` y `revision_2_lado_a_lado.jpg`), con acercamiento al clavijero. Encima, los renglones de `out/eval/r1/guitarra/bitacora.md`: «NO pasa: pedí repetirla.» → «NO pasa otra vez: se usa el respaldo (recorte de la foto real).» Cierra con 2 s de `out/eval/r1/guitarra/video.mp4`. | «Con esta guitarra, el verificador rechazó la foto dos veces: el modelo había cambiado la marca. Entonces usó el respaldo, con los pixeles de la foto real. Y entregó.» |
| 1:04–1:10 | Renglón del Verificador de hechos en la bitácora («Regla: ningún número sale si el vendedor no lo dijo.»). Luego el renglón del caso bicicleta: «Detuve la entrega: el video no pasó la revisión.» (`out/eval/r1/bicicleta/bitacora.md`). | «Otro agente revisa cada cifra contra lo que dijo el vendedor. Y si el artículo cambió, el video no se entrega.» |
| 1:10–1:20 | Celular otra vez: toque en «Cambiar algo», se escribe «que el precio se vea más grande», «Rehacer mi video». Corte. Rótulo: «3 pantallas · sin cuenta de IA · sin prompts». | «No hay que saber nada. Tres pantallas y el dictado del teléfono. Si algo no te gusta, lo dices con tus palabras.» |
| 1:20–1:35 | Pantalla dividida, misma vela. Izquierda: `out/vela-3/veo/directo-lite.mp4` (rótulo «Foto + texto directo a un modelo de video»). Luego `out/vela-3/veo/nuestro-lite_sheet.jpg` o `nuestro-fast-r2_sheet.jpg` (rótulo «El modelo anima el artículo: 4 de 4 clips lo deformaron»). Derecha: `out/vela-3/video.mp4`. Al final, la tabla de `out/eval/r1/reporte.md` con «Pasan 8 de 10». | «¿Por qué no pedírselo directo a un modelo de video? Lo probamos. Devolvió la misma foto con un zoom. Y cuando lo dejamos animar el artículo, lo deformó en cuatro de cuatro clips. Aquí sale tu artículo, no uno parecido. En nuestro lote de diez casos pasan ocho; los dos que fallan están a la vista.» |
| 1:35–1:48 | **Grabación de Deska.** (a) 5 s: el panel «Ponlo en venta» abierto dentro de Deska con el resultado [SOLO SI YA HAY SERVIDOR DESPLEGADO; si no, mostrar el panel de acciones]. (b) 8 s: una tarea supervisada donde un agente de Deska llama `verificar_anuncio` y recibe `rechazado` con la cifra `6` (la «garantía de 6 meses» que nadie confirmó). | «También vive dentro de Deska, como panel. Y otros agentes de Deska usan sus acciones: aquí un agente revisa su anuncio y el panel le rechaza una garantía que nadie confirmó.» |
| 1:48–1:55 | El diagrama de `docs/proceso-ia.md` (coordinador, juez, vendedora de prueba, revisor) 3 s. Luego rótulo final: «Ponlo en venta · github.com/Saulloes/ponloenventa» y, [SI YA HAY ENLACE], la dirección para probarlo. Rótulo chico: «Pendiente: música, publicar el panel». | «Lo construimos igual: con un equipo de agentes, un juez con la rúbrica y una vendedora de prueba. Falta la música. Ponlo en venta.» |

## Reglas de honestidad para la edición

- La toma del celular (0:08–0:40) es **una sola grabación continua**. Se puede acelerar la espera, pero con el rótulo de tiempo real a la vista. El criterio de 30 puntos dice «no una maqueta ni pasos a mano».
- Se graba contra el servidor real (`npm start`), **no** con `npm run start:fake`.
- Tiempo: el lote `r1` dio tiempo mediano de 171.3 s por video (de 132.4 s a 315.4 s). La web dice «Tarda como 2 minutos». Por eso la voz dice «unos tres minutos». Si la toma real tarda otra cosa, se ajusta la frase al número de la toma.
- El video entregado no tiene sonido. No decir ni sugerir que trae música o voz.
- Texto del caso de la vela: las fotos son reales y autorizadas; el texto, el precio y el aroma son ficticios (`samples/velas/caso.json`). No presentarla como venta real.
- No mostrar «Es un servicio» / «No tengo foto, o es un servicio» ni nada de avatares: están en pausa. En el panel de Deska esa opción está visible: no tocarla y, si se puede, dejarla fuera de cuadro.
- «Ningún número sale si el vendedor no lo dijo» se muestra como la regla del agente (es su texto en la bitácora), no como garantía: en `r1` el caso raquetas se entregó y el lote le encontró cifras no permitidas («2 (video), 2 (pub.)»). Por eso la voz dice «revisa cada cifra», no «garantiza».
- «Mandar por WhatsApp»: la hoja de compartir del teléfono puede mostrar contactos personales. Cortar antes o difuminar.
- No mostrar el código de acceso ni ninguna llave en pantalla.

## Tomas que Saúl debe grabar

| # | Toma | Cómo | Depende de |
|---|---|---|---|
| G1 | Celular, flujo completo con la vela: foto → texto → «Hacer mi video» → espera → «Tu video está listo» → reproducir → scroll a textos → «Mandar por WhatsApp» | Grabación de pantalla del teléfono, vertical, una sola toma. Texto dictado con el micrófono del teclado (se puede usar el de `samples/velas/caso.json`, más corto). Anotar cuánto tardó la espera. | Servidor corriendo en modo real y el teléfono llegando a él (misma red o [SI YA HAY ENLACE]). **Sin probar en teléfono real hasta hoy** (PROJECT-STATE.md): probar antes de grabar. |
| G2 | Celular, «Cómo lo hicieron los agentes» abierto, scroll lento de arriba abajo | Misma sesión que G1, sin recargar | G1 |
| G3 | Celular, «Cambiar algo» → escribir el cambio → «Rehacer mi video» | Misma sesión. Basta hasta el toque del botón; si se quiere mostrar el video rehecho, es otra espera completa | G1. «Cambiar algo» solo tiene una prueba local; confirmar que rehace bien antes de enseñarlo |
| G4 | Deska: panel «Ponlo en venta» con un resultado | «Load a folder» con `deska/ponlo-en-venta` | Servidor desplegado con https y el host puesto en `panel.json` y `app.js` (ya puesto: `web-production-20793921.up.railway.app`). **Los paneles no se han probado dentro de Deska.** Si no hay despliegue, esta toma no existe: no simularla |
| G5 | Deska: panel de acciones + un agente usándolo | «Load a folder» con `deska/ponlo-en-venta-acciones`; tarea local y supervisada con el encargo de `deska/README.md` (sección «B. Con un agente»). Que se vea la llamada a `verificar_anuncio` y la respuesta `rechazado` | No necesita red. Sin probar en Deska: si falla, usar «Try an action» como plan B y decirlo tal cual en el rótulo |
| G6 | Voz en off | Leer la columna de voz; grabar por bloque para poder recortar | — |

Si G4 no se puede grabar, el bloque 1:35–1:48 se hace solo con G5 y la voz cambia a: «Sus acciones ya funcionan dentro de Deska: aquí un agente revisa su anuncio y el panel le rechaza una garantía que nadie confirmó.» (solo si G5 sí funcionó).

## Tomas que se arman con material ya generado

Todo está en `out/`, que **no se versiona** (`.gitignore`): sirve para editar el video, pero el jurado no lo ve en el repo.

| Para el bloque | Archivo |
|---|---|
| 0:00 foto casera | `samples/velas/vela-3.jpg` |
| Respaldo de 0:30 si la toma del celular no deja ver bien el video | `out/vela-3/video.mp4` (10 s, 1080×1920), `out/vela-3/video.jpg` |
| 0:40 bitácora de la vela (si el scroll del celular no se lee) | `out/vela-3/bitacora.md`, `out/eval/r1/velas/bitacora.md` |
| 0:40 foto original vs. foto de estudio aprobada | `out/vela-3/estudio/revision_1_lado_a_lado.jpg`, `out/vela-3/estudio/revision_clip_lado_a_lado.jpg` |
| 0:52 guitarra: foto original | `samples/guitarra/foto.jpg` |
| 0:52 guitarra: dos fotos de estudio rechazadas | `out/eval/r1/guitarra/estudio/revision_1_lado_a_lado.jpg`, `out/eval/r1/guitarra/estudio/revision_2_lado_a_lado.jpg` |
| 0:52 guitarra: bitácora con rechazo, reintento y respaldo | `out/eval/r1/guitarra/bitacora.md` (o `result.json` → `bitacora`) |
| 0:52 guitarra: video entregado | `out/eval/r1/guitarra/video.mp4`, `out/eval/r1/guitarra/sheet.jpg` |
| 1:04 bicicleta: entrega detenida | `out/eval/r1/bicicleta/bitacora.md` |
| 1:20 modelo directo (misma foto con zoom) | `out/vela-3/veo/directo-lite.mp4`, `out/vela-3/veo/directo-lite_sheet.jpg` |
| 1:20 modelo animando el artículo (vaso alargado, texto inventado) | `out/vela-3/veo/nuestro-lite.mp4`, `nuestro-lite-r2.mp4`, `nuestro-fast.mp4`, `nuestro-fast-r2.mp4` y sus `_sheet.jpg` en la misma carpeta |
| 1:20 lote | `out/eval/r1/reporte.md` (encabezado «Pasan 8 de 10» y tabla) |
| 1:48 cómo lo construimos | diagrama de `docs/proceso-ia.md` (captura del render en GitHub) |

Antes de usar los clips de `out/vela-3/veo/`, verlos: los números de PROJECT-STATE.md son «proporción 0.90 → 1.10–1.15» (Lite) y «0.90 → 1.04–1.12» (Fast); elegir el clip donde la deformación se note a simple vista.

## Qué NO decir (no existe o no está probado)

- Enlace público: existe desde el 11-dic (`https://www.ponloenventa.com`, con código de acceso), con una prueba real de punta a punta (~5 min). Es un despliegue de prueba con tope diario; confirmar que sigue arriba antes de grabar.
- Instalable como app en el teléfono: hay `manifest` y `sw.js`, sin probar. No decirlo.
- Música o voz en el video entregado: no hay; es una sugerencia al vendedor.
- Servicios sin foto y presentador con avatar: en pausa.
- «Plantillas basadas en los anuncios con mejor desempeño»: hay una plantilla (oferta directa) y una investigación; no afirmar resultados de venta.
- Panel publicado en el Marketplace de Deska: no. Se instala con «Load a folder».
- Costo y tiempo: son estimados del lote (`src/costs.mjs`), no leídos de Billing.
