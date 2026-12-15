# Estado — Ponlo en venta (Deskathon 2026)

Entrega: sábado 12-dic-2026, 12:00 p. m. hora de Guadalajara (UTC−6), desde «Mi equipo».
Requisitos: repo público, video ≤ 2 min visible sin cuenta, descripción. Panel Deska opcional (+7 panel, +3 acciones MCP; debe verse en el video y el README debe decir cómo instalarlo).

## Hecho (10-dic)
- Flujo mínimo de punta a punta en CLI: foto + texto → análisis (visión) → sugerencias (sin preguntas) → plan creativo → guardia de hechos → recorte local → render FFmpeg → MP4 1080×1920 + texto de publicación.
- Caso raquetas reproducible: `npm run demo`. ~45–50 s en total con `claude -p` (análisis ~14 s, plan ~10–15 s, recorte ~5 s, render ~12–18 s). Costo de imagen: $0.

## Decisiones (10-dic, tarde)
- Nombre: **Ponlo en venta** · dominio ponloenventa.com (registrado por Saúl) · repo Saulloes/ponloenventa (público).
- Enfoque: VIDEO para gente mayor que no usa herramientas de IA. Imagen sola no es el producto.
- Modelos: cerebro Gemini en Vertex (créditos de Google; no hay créditos de Anthropic). Video generativo Veo 3.1.
  Prueba: base FFmpeg ($0) vs Veo 3.1 Lite vs Veo 3.1 Fast. Standard solo si Lite/Fast fallan en fidelidad.
- Veo (actualizado 10-dic 19:05): genera SOLO el fondo; el artículo real se compone encima. Se descartó «Veo anima nuestra composición»: 4 de 4 clips deformaron el artículo.
- Precios tentativos: videos base gratis; paquete 5 videos con toma premium $49 MXN; negocios $149–199 MXN/mes.
  Costos aprox.: base < $0.20 MXN; + Veo Lite 4 s ≈ $2–4 MXN; + Veo Fast 4 s ≈ $6–9 MXN.
- Licencia AGPL aceptada (código abierto no preocupa: el valor es la distribución).
- Fotos de velas: vendedora real, autorizó su uso (samples/velas/). Primera prueba: vela-3.
- Llave Vertex propia del proyecto, nombre «Ponlo en venta», guardada en 1Password.

## Enfoque (Saúl, 10-dic noche)
- Orden de trabajo: HOY el cerebro/harness del producto (análisis, dirección creativa, revisiones, calidad del anuncio). MAÑANA video pulido y web. Al final: video demo, descripción y panel Deska.
- El score del juez (44/110) se lee por partes: hoy solo cuentan «punta a punta» y «agentes hacen el trabajo». No perseguir todavía los puntos de consumidor, video/descripción ni Deska. `vendedor-real` vuelve a correr cuando haya algo que ella pueda usar.
- Producto final: web app (escritorio y celular) instalable en el teléfono (PWA) primero; app formal después. Un solo backend/cerebro para ambas.

## Cerebro (10-dic noche)
- [x] Plan creativo con plantilla de anuncio (artículo + qué es + precio en 0–2 s → detalle → datos → cierre; legible sin sonido).
- [x] El agente decide el lugar (`plan.scene`: descripción para el vendedor + prompt del escenario vacío + ángulo). Con la vela eligió otoño sobre navidad y lo explicó. `scripts/veo-bg-test.mjs` ya usa ese prompt.
- [x] Voz del vendedor: la publicación conserva sus palabras («calabacitas y hojitas», «huele bien rico») y las decisiones se explican sin jerga.
- [x] Agentes con rol a la vista (10-dic): oído → analista → director → verificador de hechos → render → verificador de fidelidad. Cada uno escribe en `out/<caso>/bitacora.md` qué hizo y por qué. Diagrama en README.
- [x] Verificador de fidelidad dentro del pipeline (`src/fidelity.mjs`): (1) ¿el recorte salió completo?; (2) mide la proporción del artículo en el video terminado contra la foto (tolerancia ±8%). Vela 3: 0.905 → 0.900 (pasa). Prueba negativa con video estirado 20%: lo detecta (+19.2%). Tarda ~3–4 s, $0.
  - Si un verificador falla, el resultado se marca `entregable: false` (el archivo queda solo para diagnóstico). El precio dicho por el vendedor se garantiza en la publicación.
  - Límite: mide proporción, no detecta todavía un borde mal recortado (la base «mocha» del vaso) ni cambios de color o texto inventado.
- [x] Dictado (`src/transcribe.mjs`, `scripts/dictado-test.mjs`): Gemini 4 Hydrogen con audio directo, «pensar poco». 3 audios de 7–10 s con ruido y frases cortadas: 3 de 3 correctos, cifras en número. **Tiempo 4.7–10.8 s; costo US$0.002–0.004 por audio** (≈ 4–7 centavos MXN; precio público US$1.50/7.50 por millón de tokens).
  - Los audios son voces sintéticas del sistema con ruido agregado, NO voz real. Falta probar con 2+ notas de voz reales de Saúl: `node --env-file=.env scripts/dictado-test.mjs nota1.m4a nota2.m4a`.
  - Gemini Transcribe 1 (salió 10-dic, sí está en Vertex, solo regiones `us`/`eu`): 4.7 s pero en el audio más ruidoso transcribió «mi Ford ahora» en vez de «mi licuadora, es Oster». Una sola muestra; nos quedamos con Gemini 4 Hydrogen. Precio de Transcribe 1 en Vertex: sin fuente.
  - Falta el botón en la web (mañana, con la app): grabar, ver el texto y corregirlo antes de enviar.
- [ ] El plan tardó 43.9 s en la última corrida (antes 6–18 s): medir si es el esquema más largo o un reintento.
- [ ] `camera_angle` salió «slightly_above» y la foto está a ~45°: el plan no ve la foto, solo la descripción. Pasarle la imagen o que el análisis reporte el ángulo.
- Panel Deska (reglas nuevas): un panel con permiso `agent` (acciones, +3) no puede declarar `network`, y el nuestro necesita red para el backend. Ir por el +7 del panel; el +3 solo con un segundo panel y previa pregunta en el canal de dudas.

## Visión y decisiones recientes (ver «Visión del producto» en AGENTS.md)
- [x] Dictado con voz REAL de Saúl (10-dic 20:16): 4 notas de 8–33 s grabadas en la Mac, 4 de 4 bien transcritas, incluida una corrección a media frase («rodada 26, no, perdón, 29») y dos precios («400 o lo menos 350»). **Tiempo 4.9–26.3 s; costo US$0.002–0.005 por nota.** Las notas quedan solo en local (`out/dictado/mios/`, no se suben).
  - Es lento para sentirse inmediato (hasta 26 s en la nota de 33 s). Opciones: transcripción en vivo (`gemini-transcribe-live-1`) o dictado del propio teléfono. Como la voz es un extra, no es prioridad.
- [ ] Probar el cerebro con esos encargos reales: que el analista se quede con «29» y no «26», y decidir qué hace con dos precios. Falta la foto de la Mac para correr la nota libre de punta a punta.
- [x] Investigación (10-dic 20:30): `docs/investigacion-anuncios.md`. Propone 3 plantillas: oferta directa (lo que ya hacemos), demostración/antes-después, y presentador con avatar para servicios. UGC estimado US$0.20–0.70 por clip de 12 s con personajes ya hechos + lip-sync (precios publicados, sin probar). Cifras sin verificar a mano. Decisión de Saúl pendiente.
- Ideas SIN decidir: sonido (sugerir música de la red social), tipos de anuncio (3 formatos), UGC con avatares ya hechos, servicios sin foto.

## 10-dic 20:35
- [x] Sugerencia de música al entregar (decisión de Saúl): el video sale sin sonido y la publicación trae «Ponle música al subirlo», con el dato de Meta (2.1× de probabilidad de quedar en el 20 % superior de intención de compra con voz + música; estudio exploratorio de Toluna, verificado en la página de Meta). Va en `result.sugerencias` y en `publicacion.txt`.
- [x] Caso `samples/mac/` corrido de punta a punta desde la nota de voz real (20:45): ~70 s en total (oído 10.5 · analista 7.9 · recorte 2.5 · director 19.9 · escenógrafo 16.6 · render 10.0 · fidelidad 2.2), 5 escenas, hechos OK, fidelidad 1.138 → 1.139. Ojo: el director agregó «Teclado en inglés / teclas limpias y sin desgaste», que sale de la foto y no de lo que dijo el vendedor: decidir si se permite.
- Voz (decisión): no se construye botón de grabar con IA. En la web se usa el dictado del teclado del teléfono (gratis e inmediato). `src/transcribe.mjs` se queda como extra ya hecho (US$0.002–0.005 por nota), sin más trabajo.
- [x] UGC con avatar, primera prueba (20:50, `scripts/avatar-test.mjs`): Veo 3.1 Fast, texto → video con voz, 8 s a 720×1280, 74 s de espera. Personaje ficticio (abogada) dice la frase exacta en español (transcrita de vuelta con Gemini: idéntica). Falta: que Saúl la escuche (acento y labios), costo real en Billing, mantener el MISMO personaje entre videos (imagen de referencia → video) y frases de más de 8 s.
- Budget: Saúl lo crea en la consola.

## Avatar UGC: personaje primero (10-dic 20:55, `scripts/avatar-flow-test.mjs`)
- Flujo probado (el que recomendó un conocido de Saúl y confirma `docs/investigacion-anuncios.md` §6): 1) imagen del personaje ficticio con Nano Banana Pro (`gemini-3-pro-image` en Vertex, 15–23 s por imagen); 2) Veo 3.1 Fast anima ESA imagen con voz (8 s, 61 s de espera). La cara, la ropa y el fondo se conservan a simple vista.
- «Molde» híbrido (idea de Saúl): funciona. Un mismo texto fija encuadre, luz y pose; solo cambia la descripción de la persona y del lugar. Salieron 3 personajes distintos (abogada, contador, estilista) con el mismo estilo. Así cada cliente puede tener su propio personaje sin repetir caras.
- Detalle: una imagen salió con botones de cámara dibujados encima (hay que prohibir «interfaz de teléfono» en el molde).
- Falta: que Saúl escuche acento y labios; costo real en Billing; guiones de más de 8 s (unir clips); probar HappyHorse 1.1 (voz nativa, hasta 15 s; requiere cuenta en fal) solo si Veo no convence.

## Integración del artículo real al video (10-dic 21:10, `src/render.mjs`)
- Saúl: el artículo se ve «mal recortado / pegado»; hay que llevar la foto casera a que se sienta de estudio.
- [x] Hecho (determinista, sin IA, $0): borde del recorte limpio (sin halo), sombra en el piso con franja de contacto, tinte suave hacia el color del lugar, artículo apoyado en una línea de piso y más chico en la primera escena, y el velo del título ya no empaña el artículo. Fidelidad: Mac +1.5 %, vela −0.6 % (tolerancia ±8 %).
- [ ] Sigue mal: (1) el ángulo de la foto no coincide con el de la mesa (la Mac tomada de frente/arriba parece «parada»): el director debe ver la foto y pedir un lugar con el mismo ángulo, o usar fondo de estudio sin piso en perspectiva; (2) la base de la vela sale mordida por la máscara (`src/cutout.mjs`); (3) en las escenas de datos el artículo flota sobre un fondo sin piso.
- [ ] El verificador de fidelidad solo mide proporción: un render de prueba con el artículo rayado pasó con −6.8 %. Hace falta una segunda medida (comparar píxeles del artículo contra el recorte).

## Experimento «imagen de estudio primero» (10-dic 21:25, `scripts/estudio-test.mjs`)
Saúl: el recorte + composición se sigue viendo mal; propone tratar el producto como el avatar (imagen primero, luego video). Esto contradice la regla de fidelidad actual (ningún modelo redibuja el artículo), así que se probó como experimento y se revisó contra la foto original.
- Nano Banana Pro con la foto como referencia → foto de estudio (15–23 s): la vela sale prácticamente idéntica a simple vista (forma, calabazas, hojas, marca del vaso) y ya no hay recorte. La Mac también se reconoce igual, con el ángulo algo más cenital.
- Veo anima esa imagen de estudio (4 s, 50 s de espera): la vela se mantiene rígida y consistente entre cuadros. Mucho mejor que cuando Veo animaba nuestra composición.
- Avatar sosteniendo la vela + voz (8 s, 58 s): se ve creíble, pero el vaso CAMBIÓ (más alto y recto que el real). No pasa fidelidad.
- Solo revisión visual del coordinador: falta medirlo (proporción + comparación de detalles) antes de adoptarlo.
- DECIDIDO por Saúl (21:40): se cambia la regla (ver AGENTS.md) a «el modelo puede rehacer la foto como foto de estudio SI el verificador confirma que es el mismo artículo; si no, se usa la composición con píxeles reales».
- Personajes: únicos por cliente (decisión de Saúl). El molde solo fija estructura (encuadre, formalidad, lugar).
- Gasto real: no se pudo leer Billing desde esta sesión (sin `gcloud`; Chrome no conectado).

## Noche del 11-dic (detalle hora por hora en docs/bitacora-noche.md)
- [x] `src/job.mjs`: `runJob` es el único punto de entrada (web, lote y scripts).
- [x] Imagen de estudio integrada (`src/studio.mjs`) con verificador «mismo artículo» (`checkSameItem`: proporción ±8 % + silueta ≥ 80 % + juez Gemini), un reintento y respaldo a recorte + composición. `PEV_STUDIO=off` fuerza el respaldo. Primeras pruebas: vela con clip de Veo verificado; Mac con foto de estudio fija (el clip giraba la laptop y se descartó); raquetas en respaldo (la foto de estudio se rechazó dos veces). ~150 s y US$0.55–0.75 por video (estimado, `src/costs.mjs`).
- [x] Dos precios → se publica el primero (`secondPrices` en `src/agent.mjs`). Sin probar de punta a punta hasta el lote.
- [x] Servidor + web de celular (`server/`, `web/`): 3 pantallas, cola con consulta de estado, «Mandar por WhatsApp», «Cambiar algo», código de acceso y tope diario opcionales, modo simulado `npm run start:fake`. Una prueba real: listo en 73 s. Sin probar en teléfono real ni la instalación como app. `Dockerfile` y `railway.json` sin construir (no hay Docker aquí).
- [x] Paneles de Deska (`deska/`): producto (con red) y acciones (5 acciones locales). Pasan el validador local `scripts/check-deska.mjs`; SIN probar dentro de Deska.
- [x] Lote: `scripts/eval.mjs` + 10 casos en `samples/`. Primera corrida real: ver bitácora.
- [x] Lote `r1`: 8/10 pasan; el juez del lote dio 23.1/30 (foto de estudio 28.3, respaldo 19.7) y tres problemas repetidos. Arreglos generales: silueta alineada + reintentos ante 429 (`vfetch`), revisión del recorte con tercer camino «foto original a cuadro completo», verificador de afirmaciones de estado/calidad, números con letra (`src/numbers.mjs`).
- [x] Lote `r2`: 10/10 pasan las comprobaciones automáticas; tiempo mediano 212 s; ~US$0.48 por video (estimado). Calificación visual del juez: ver bitácora.
- [x] Enlace público: https://www.ponloenventa.com (Railway, tope de 25 videos al día; desde el 11-dic a mediodía con código de acceso y en https://www.ponloenventa.com). Prueba real de punta a punta: listo en 322 s. Desde el 11-dic noche con volumen persistente en `/app/data` (ver «Noche del 11-dic, cierre»). El panel de Deska apunta a `www.ponloenventa.com`.
- [x] Juez del lote sobre `r2`: 26.2/30 (antes 23.1). Falla grave corregida: marca, modelo o especificación que el vendedor no dijo ya no se publica (`unstated_specifics`, `checkUnstated` en `src/agent.mjs`); se sugiere como tip. Probado en texto con los 10 casos (`scripts/texto-check.mjs`) y de punta a punta con guitarra (`r3`). Sigue flojo: camino «foto original» (artículo chico, cuarto alrededor) y recorte que aún se ve pegado en 4 casos.
- [x] deskathon-judge: 59/110 (antes 49). Lo que más suma depende de Saúl: grabar el demo y cargar los paneles en Deska.
- [x] vendedor-real leyó la web: textos corregidos (3 a 5 minutos, «tu equipo», «mismo artículo con mejor luz»).
- En pausa (decisión de Saúl): plantilla de presentador / servicios sin foto.
- Dev: la llave vive en memoria de `scripts/dev-key-agent.mjs` (una huella); la instancia que corre con el código anterior solo acepta el host global de Vertex, por eso `.env` local lleva `PEV_VEO_LOC=global`. Desde el 11-dic (bloque 2) el archivo ya no provisiona Railway ni lanza procesos: solo reenvía POST de inferencia a `aiplatform.googleapis.com` del proyecto de `VERTEX_PROJECT`, sin redirecciones. La instancia que esté corriendo sigue con el código anterior hasta que Saúl la reinicie.

## 11-dic mediodía (Saúl de regreso)
- [x] Código de acceso activo en producción (`PEV_ACCESS_CODE`, solo en variables de Railway; `/api/health` → `requiere_codigo: true`). El código va en la descripción del formulario de entrega, para el jurado (guardado en 1Password). Crear video y «Cambiar algo» lo exigen en el servidor, no solo la pantalla; tope diario 25.
- [x] Dominio propio `ponloenventa.com` y `www.ponloenventa.com` registrados en Railway y con DNS en Namecheap. Pendiente: certificado HTTPS en emisión y quitar en Namecheap la «URL Redirect» de estacionamiento del dominio raíz (solo se puede desde su panel).
- [x] Falla que vio Saúl en su prueba (vela navideña, 262 s): el anuncio decía «Hago envíos» sin que él lo dijera. El verificador de afirmaciones ahora también revisa compromisos (envíos, entrega, zona, pago, garantía, ofertas). Lote de solo texto `texto-envios`: 10 de 10, lo dicho se conserva («entrego en el centro», «acepto ofertas»). No se pudo reproducir el caso exacto porque el servidor no guarda el texto del vendedor.
- [x] Diseño nuevo de la web (blanco y negro, tipografía ancha, videos reales del lote en la portada), desplegado. Calificador en 3 rondas: 7.7 → 9.0/10. Sin probar en teléfono real.
- [x] Hallazgos de Codex, bloque 1 (`npm test`, 27 pruebas sin llaves ni llamadas cobradas): la salida de cada modelo se valida contra su schema; una revisión incompleta no cuenta como «sin objeciones»; precio y cantidad no se confunden («3 piezas por $500» no permite $3); los cambios del vendedor se acumulan; si los hechos impiden entregar se sale antes de imagen/Veo/FFmpeg; `/files` solo sirve la versión aprobada; llave de dueño opcional para «Cambiar algo» (`PEV_OWNER_TOKEN=required` la vuelve obligatoria; los clientes aún no la mandan); respuestas públicas sin errores crudos ni texto del vendedor. Pendiente de medir con video real: falsos rechazos del papel de las cifras.
- [x] Hallazgos de Codex, bloques 2 y 3 (11-dic tarde; commit 7f3a16a; sin desplegar hasta medir la regla de piezas): cancelación real al vencer el tiempo (señal hasta peticiones, esperas y FFmpeg; el cupo no se suelta mientras el trabajo siga vivo; carpeta por intento y publicación por renombrado), Veo sin reintento a ciegas y con «posible cobro» anotado, `job.json` atómico, cuota diaria en `DATA_DIR/cuota.json`, límites de píxeles y de subidas, agente de llave con lista blanca, fidelidad por piezas del conjunto y foto original si no hay recorte, evaluación con código de salida, contrato de progreso y llave del dueño en web y panel de Deska, encargos de Deska sin pisarse, `npm run demo:fake`, CI. Detalle y limitaciones: README → «Qué se comprueba y cómo».
- [ ] Antes de desplegar lo anterior: lote con modelos (`npm run eval -- --tag r3`) para medir cuántos casos manda al respaldo la regla nueva de «número de piezas»; probar en producción un trabajo que venza; reiniciar el agente de llave local.
- [ ] Producción sin disco persistente: la cuota diaria y los trabajos se pierden en cada despliegue. Decidir volumen en Railway o aceptar (el límite duro es el presupuesto del proveedor).
- [ ] `npm audit --omit=dev`: 5 avisos altos, todos por `@imgly/background-removal-node` (tar, zod, lodash, su copia de sharp); sin versión corregida. No se forzó nada.
- [x] Desplegado todo (11-dic 13:50) y prueba real en producción: licuadora lista en 191 s (respaldo). CI en GitHub: primera corrida falló por dos carreras de tiempo en las pruebas; corregidas.
- [ ] Pendiente menor: el servidor responde «listo» unos ms antes de que `job.json` quede en disco.
- [x] Escritorio (11-dic tarde): portada con navegación, antes/después con el encargo, «cómo funciona» y cierre; código, encargo y espera en dos columnas. Certificado del dominio sin www reemitido.
- [x] Vela en la portada: Saúl confirmó (11-dic) que la autorización de la vendedora cubre la portada pública y la imagen de compartir. Se queda.
- [ ] Cobro (Stripe): idea de Saúl; no entra antes de la entrega. Ver recomendación en la conversación del 11-dic.

## Siguiente (10-dic 21:45, acordado con Saúl) — puntos 1 a 3 ya arrancados, ver arriba
1. **Lote de pruebas** (`scripts/eval.mjs`, por hacer): 8–10 casos variados en `samples/` (productos distintos, foto mala, servicio sin foto, encargo con dos precios) → tabla de cuántos pasan, tiempo y costo. Es la forma de no enfrascarnos en un video.
2. **Verificador de «mismo artículo»** para la imagen de estudio (proporción + comparación de detalles con Gemini + reintento) y entonces integrar la imagen de estudio al pipeline, con la composición como respaldo.
3. **Nube**: hoy todo corre en la Mac de Saúl (se estaba probando el cerebro). Revisión de portabilidad: fuentes y ffmpeg vienen en `node_modules`; la llave ya acepta `VERTEX_API_KEY`; lo único local es `op`. Riesgos sin probar: memoria del recorte local en un contenedor chico y trabajos de 70 s o más (hace falta cola + consulta de estado, no una función corta). Plan: servidor en Railway (CLI ya instalado y con sesión) + almacenamiento de los videos. No hay Docker en esta Mac: la prueba real es desplegar.
4. Diseño de la plantilla de texto (a Saúl no le convence; el UGC se ve más profesional).
- Gasto de hoy, ESTIMADO por conteo de llamadas (no leído de Billing): ~36 s de Veo Fast (24 con voz), ~24 s de Veo Lite, 6 imágenes y decenas de llamadas de texto → orden de US$6–10. Precios de Veo de fuente secundaria.

## Pendiente
- [x] Autor de commits corregido en todo el historial (10-dic, autorizado por Saúl; force push hecho). Hashes nuevos: 79381f8, 534ea3d, 71b7332.
- **Score del juez: 44/110 (19:06) → 49/110 (20:55).** Subió por agentes con rol, bitácora y verificación numérica. Lo que el juez NO contó y hay que cerrar: el render no usa el lugar que elige el director; Veo solo-fondo es script suelto; no hay caso con audio; `out/` no se versiona (el jurado no ve bitácora ni video: versionar un ejemplo).
- Vendedora (20:52): video beige y mudo; vaso flotando con base mordida; bitácora con jerga; si dicta dos precios («400 o lo menos 350»), ¿cuál se publica?
- Primera calificación: Prioridades que marcó: (1) app web para celular con enlace público, (2) video demo ≤ 2 min + descripción, (3) panel Deska o hacer visible la verificación del agente. Reglas con fuente: `docs/deskathon-reglas.md`. Proceso con agents: `docs/proceso-ia.md`.
- [x] «Mi equipo» sigue aceptando entregas (confirmado por Saúl 10-dic). Requisitos del panel ya tienen fuente en `docs/deskathon-reglas.md`.
- [ ] Preguntar en el canal de dudas del evento: ¿valen +7 y +3 con dos paneles? ¿basta «Load a folder» o hay que publicar el panel?
- Vendedora de prueba (10-dic): no hay página para ella; vaso «mocho» y flotando; fondo beige y sin música; texto tieso; explicaciones con jerga («warm_studio»).
- [x] 1Password CLI: desde la sesión de Claude Code en la app de escritorio `op` sí lee la cuenta (10-dic, 18:08).
- [x] Llave «Ponlo en venta» creada y en 1Password (restringida a Agent Platform API = antes Vertex AI API). Gemini y Veo responden (10-dic).
- [ ] Budget de $20 en Billing (sin contar créditos), alertas 50/90/100%.
- [x] Prueba con vela-3 (10-dic). `scripts/demo.mjs samples/velas` y `scripts/veo-test.mjs samples/velas`. Resultados en `out/vela-3/`.
  - Caso: texto FICTICIO estilo audio dictado (Saúl autorizó inventarlo). Fotos reales autorizadas.
  - Base (Gemini + recorte + FFmpeg): 11.8 s de video, fact-check OK, ~58 s de proceso (análisis 23.5 · recorte 10.8 · plan 6.2 · render 17.9). Costo ≈ centavos.
  - Veo 4 s, ~40–45 s por clip. «Nuestro» = Veo anima nuestra composición; «directo» = foto + texto crudos del vendedor.
    - nuestro Lite (2 intentos): NO PASA. Inventa texto en el vaso y lo hace más alto (proporción 0.90 → 1.10–1.15).
    - nuestro Fast (2 intentos): NO PASA. Mejor luz y sin texto grande, pero también alarga el vaso (0.90 → 1.04–1.12).
    - directo Lite: conserva el artículo (0.90 → 0.88) pero es la misma foto con un zoom leve: mesa, silla y piso de fondo. No parece anuncio.
  - Aprendizajes: (1) el juez Gemini solo NO basta: dio 5/5 a un clip con el vaso deformado; la revisión numérica de proporción sí lo detectó. (2) Sobre fondo de estudio Veo «re-imagina» el artículo; con la foto completa lo respeta.
- [x] Veo SOLO fondo (10-dic 19:05, `scripts/veo-bg-test.mjs`): Veo Lite genera el escenario vacío (mesa de madera + luces de otoño, 4 s, ~80 s de espera) y encima va la vela real con sombra y acercamiento nuestro (composición 4 s). Fidelidad por construcción: el artículo nunca pasa por el modelo. Se ve mucho más anuncio que el fondo beige. `out/vela-3/veo-bg/`.
  - Falta para que no se vea «pegada»: base del vaso bien recortada, sombra de contacto más firme, igualar luz/color del artículo con la escena, y que el plan creativo escriba el prompt del fondo según lo que pidió el vendedor.
- Investigación de herramientas similares (10-dic): `docs/investigacion-herramientas.md`. Adoptar: plantilla 0–2 s artículo + qué es / hechos / precio + CTA, legible sin sonido; verificación numérica en 3 cuadros; probar BiRefNet para la máscara.
- [x] Lugar generado integrado al pipeline (10-dic 21:20): agente «escenógrafo». Veo Lite hace el lugar vacío que eligió el director (27 s en esta corrida; antes 80 s), la primera escena lo muestra nítido y en movimiento, y las demás usan el mismo ambiente desenfocado para que el texto se lea. Si Veo falla o `PEV_SCENE=off`, fondo liso. Vela 3: fidelidad 0.905 → 0.900.
  - Falta: base del vaso (recorte chueco), ángulo del lugar igual al de la foto, sonido, y medir costo real de Veo en Billing.
- [ ] Arreglar en el video base: recorte del borde inferior del vaso (queda chueco), escena 2 repite casi el mismo encuadre que la 1.
- [ ] `op` pide autorización en cada corrida y un prompt sin atender tumba la corrida (pasó una vez). Leer la llave una vez por sesión o reintentar.
- [x] Cero preguntas (decisión de Saúl 10-dic): fuera `questions`; entran `seller_wishes` (lo que pidió) y `tips` (sugerencias tipo LinkedIn, sin porcentajes inventados).
- [ ] Diferenciador (Saúl, 10-dic): no ser un wrapper de Veo. Misma foto + mismo texto → nuestro resultado debe ser claramente mejor que Veo directo. Harness: revisiones fuertes, dirección de anuncios basada en lo que mejor funciona (no genérica), y facilidad total para quien no usa IA. Comparación lado a lado para el video demo.
- [ ] Sugerencias con cifras («agrega precio y sube X%»): solo con dato real y fuente; mientras, sin porcentaje. «Excelente» cuando ya está completo.
- [ ] Idea (10-dic): dos modos de entrada. **Libre** (habla o escribe como quiera) y **Guiado** (casillas/opciones: para qué es —Marketplace, estado de WhatsApp—, estilo —temporada, elegante, alegre—, qué resaltar). Opciones en vez de libertad total = mejores resultados para quien no sabe pedirle a la IA. Las opciones se pueden proponer a partir de la foto.
- [ ] App web para celular: guía de foto, voz (dictado), progreso, aprobación («Sí, me gusta» / «Cambiar algo»), sugerencias, descarga.
- [ ] Encuadre de detalles: las cajas del modelo son aproximadas; agregar paso de verificación (el agente revisa su recorte).
- [ ] Música o sonido (hoy: pista silenciosa).
- [ ] Panel Deska. Restricciones leídas en docs: sin micrófono/cámara en panel; un panel con acciones MCP (`agent`) no puede declarar `network`. Definir diseño.
- [ ] Foto de prueba propia de Saúl (artículo usado con desgaste real) para probar el caso del raspón.
- [ ] Video demo ≤ 2 min y descripción.

## Giro del 11-dic (tarde)
- Cliente ideal: negocios chicos y emprendedores (ver AGENTS.md). Precio opcional en el anuncio.
- Plantillas: `ugc` (default con foto), `presentador` (sin foto), `producto` (respaldo). Veo 3.1 Lite; ~US$0.62 y ~2–2.5 min por video (6 de 6 en fila; en paralelo la cuota de imagen falla).
- Web: pantalla de espera con el equipo y sus piezas, «sin foto» encendido, bloque «Tu negocio» (nombre y logo). 108/108 pruebas.
- Hecho 19:10: portada con 5 ejemplos de negocios y antes/después con la vela real. Pendiente: prueba real de «Cambiar algo» con UGC; decisión «tenemos/nuestro» cuando hay negocio; volumen en Railway; juez; descripción; panel Deska; video demo (se graba con la herramienta real).
- No verificado: recorrido con motor real por el servidor antes del despliegue de las 18:15 (se prueba en producción); Safari iOS para el logo.
- 21:10: «sin foto» y «Cambiar algo» probados en producción (151 s y 133 s). Revisor de la grabación: rechaza cifras/compromisos no dichos y palabras trabadas. Web: «Escuchar anuncio», precio opcional, la versión aprobada se conserva si un cambio falla. Docs al producto actual (`docs/descripcion-entrega.md`, `docs/demo-guion.md`).
- Falta: paneles en Deska Desktop y su grabación; juez; video demo; decidir qué negocio sale en el demo.

## Noche del 11-dic, cierre (22:45)
- Web tras la revisión de Saúl: «Cuéntanos» con ejemplos al azar, chips de datos (precio, horario, entrega, zona) que se quitan, tonos, sin micrófono ni enlace a WhatsApp; resultado con «Compartir mi video» (teléfono) o «Descargar el video»; «Tus videos» en el teléfono; pie de página; sonido en los ejemplos; botón atrás.
- Pantalla de espera: sin número de «ayudantes»; cada paso mostrado es un paso real. El modo simulado imita el camino real.
- Montaje: 3 variantes (`tarjeta`, `dividida`, `momento`), elección estable por negocio y foto (`PEV_UGC_VARIANT` la fuerza). Sin verificar: sincronía de la palabra resaltada en `momento` (tiempos estimados) y qué tapa la interfaz de Reels en `dividida`.
- Registro de uso: `server/registro.mjs` → Supabase (variables `SUPABASE_URL` y `SUPABASE_KEY`, llave publicable de solo-insertar). Guarda encargo, guion, publicación, tiempos, costo y errores; no guarda fotos, videos ni IP. Vista `resumen_diario` en el panel de Supabase.
- Deska Desktop 2.10.0: las dos carpetas cargan «Ready»; `verificar_anuncio` probado a mano. Falta: llamada desde otro agente y grabarlo. Duda para el staff: si dos paneles suman 7 + 3 y si basta «Load a folder».
- Pruebas: 141 de 141. Tres usuarios de prueba en modo simulado; sin prueba real del motor después de estos cambios.
- Pendiente: prueba real en producción de las variantes, video demo, descripción final, juez.


## Madrugada del 12-dic (00:10) — manda sobre lo anterior
- Producción ABIERTA sin código de acceso hasta el anuncio de ganadores (12-dic 14:00), por decisión de Saúl: tope de 40 videos al día,
  tope por conexión (`PEV_MAX_JOBS_IP`), llave de dueño obligatoria y volumen persistente. Después se vuelve a poner el código y el repo pasa a privado.
- Web: un solo botón «Hacer mi anuncio» → «Con foto» / «Sin foto»; «Tus videos» en `/videos`; los intentos descartados ya no se muestran al cliente.
- Texto de publicación por partes (gancho, cuerpo, dato práctico, llamada, hashtags). Prompt de video pide solo voz; falta oír un clip real.
- Deska: dos paneles v0.2.0 («Ponlo en venta» y «Ponlo en venta: acciones» con `plan_de_anuncio`), «Ready» en Deska Desktop; se envían a revisión.
- Demo: guion en `docs/pitch/guion-demo.md` (aún menciona el código y la toma del rechazo: corregir antes de grabar). Formulario: `docs/pitch/entrega-formulario.md`.


## Madrugada del 12-dic (05:00) — manda sobre lo anterior
- Video demo final: 1:29, público en YouTube (https://youtu.be/R5ynl3s2Di4), con narración de voz generada con un modelo abierto. No muestra rechazos entre agentes (decisión de Saúl). El guion de `docs/pitch/guion-demo.md` quedó como documento de trabajo.
- Deska: un agente llamó las acciones del panel por MCP y guardó el encargo; el panel del producto hizo un video real en producción. Ese tramo sale en el video. Los paneles siguen en revisión del Marketplace.
- Formulario de «Mi equipo»: lleno con los textos de `docs/pitch/entrega-formulario.md` (dentro de los límites reales: 400 y 500). Entregado por Saúl el 12-dic a las 5:02 a. m.
- Código: topes por IP con `X-Real-IP`, foto solo en formatos de foto, color validado antes del SVG; el reloj no corre en fila. Último despliegue: `ff4e1cd`. Pruebas: 159 de 159.
- Último score del juez: 85/110 (estimado), con mejoras solo de texto.
- Después del anuncio de ganadores (12-dic 14:00), cuando Saúl lo diga: volver a poner `PEV_ACCESS_CODE`, repo a privado (el video muestra la dirección del repo).
- Analítica (decisión de Saúl, 12-dic 05:10): Google Analytics en el sitio público (`web/analitica.js`, propiedad «Ponlo en venta»), sin señales publicitarias. Comprobado en producción: la página manda `page_view` y Google responde 204. La nota de datos avisa de las visitas y las cookies; falta un aviso de privacidad completo.

## Cierre del evento (12-dic, 14:30)
- Producción CERRADA con código de acceso otra vez (`requiere_codigo: true`; pedir un video sin código da 401). Tope de 40 videos al día sigue activo. Uso del 12-dic: 6 de 40.
- Repo en PRIVADO desde las 14:25. Antes de eso lo clonaron 78 usuarios (140 clones, 10 y 11-dic).
- Arreglo de la portada en Safari (ancho fijo de las tarjetas de video en `web/app.css`, caché `pev-v15`): desplegado poco después de las 12:00 y subido al repo a las 14:45 por indicación de Saúl (la autorización general de commits del evento terminó a las 12:00). Falta que Saúl confirme en Safari.
- Pendiente cuando Saúl retome: editar la descripción del video de YouTube (enlaza al repo, que ya no abre; la tarjeta final también lo muestra y no se puede editar), aviso de privacidad completo, y revisar si los paneles de Deska en revisión siguen sirviendo con el sitio cerrado.

## Limpieza después del evento (14-dic)
- Revisión: producción sana, pruebas en verde, gasto de Google del 1 al 14-dic cubierto por créditos ($0 pagado), Railway US$5 al mes fijos. Analytics del 12 al 14-dic: 17 visitantes, 25 vistas.
- Deska eliminado por decisión de Saúl (no se mantiene): carpeta `deska/`, `scripts/check-deska.mjs`, sus pruebas, el paso de CI y la sección del README. Los paneles enviados al Marketplace siguen allá en revisión; retirarlos es desde la cuenta de Deska.
- Supabase: el servidor ya no le manda nada (variables quitadas en Railway) y el proyecto `ponloenventa` se borró el 14-dic con autorización de Saúl (13 encargos y 101 eventos, sin respaldo).
- Código de acceso nuevo (1Password, mismo item); el anterior ya no sirve. Nota de datos corregida: ya no dice que guardamos el texto.
- Venta a pymes: en pausa por decisión de Saúl (puede que el proyecto no siga). No tocar cobro ni cuentas.
- Aviso de privacidad publicado en `/privacidad.html` (responsable Saúl López, saul@iaadomicilio.com), enlazado desde la nota de datos y el pie. La ley también pide domicilio del responsable: falta.
- YouTube: descripción sin el enlace al repo (14-dic).
- Pendiente: confirmar la portada en Safari; retirar los paneles del Marketplace de Deska desde la cuenta de Saúl.

## Repo público otra vez (14-dic, noche)
- Saúl comparte el repo y el video como muestra del trabajo. Historial revisado antes de abrirlo: sin llaves, IDs de Railway, Supabase o GCP, ni correos personales.
- La portada ya se ve sin código; el código se pide al tocar «Hacer mi anuncio» y la pantalla dice cómo pedirlo (saul@iaadomicilio.com).
- Aviso de privacidad sin domicilio, por decisión de Saúl (seguridad). La ley lo pide; riesgo aceptado mientras el servicio esté en pausa.

