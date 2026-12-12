# Textos para el formulario de entrega — Ponlo en venta

Escrito el 11-dic-2026 (noche). Sustituye a `docs/pitch/descripcion-entrega.md` para llenar el formulario.

- Cada campo trae dos opciones: **A, directa-llana** y **B, directa-técnica**. Se pega una.
- Los conteos incluyen espacios y signos. Están hechos a mano, palabra por palabra, porque este agente no puede correr comandos: el contador del formulario manda. Todos dejan margen.
- `[CÓDIGO]` es el código de acceso para el jurado. Saúl lo pega desde 1Password; no se escribe en el repo. Está contado como 8 caracteres: si el código real mide otra cosa, ajustar el conteo.
- Los nombres y límites de los campos vienen del encargo del coordinador; el formulario de «Mi equipo» no es público. [VERIFICAR] contra el formulario real.

## 1. Qué problema resuelve y para quién (≤400)

**A, llana — 316 caracteres**

Quien tiene un negocio chico (velas, café, pan, clases, servicios) necesita anuncios en video para sus redes y no sabe editar ni usar IA. Ponlo en venta se lo entrega hecho: cuenta qué vende, sube una foto si tiene, y en unos 3 minutos recibe un video vertical de unos 10 segundos con voz y el texto para publicarlo.

**B, técnica — 372 caracteres**

Dueños de negocios chicos necesitan anuncios en video y no saben editar ni escribir prompts. Ponlo en venta recibe una foto (opcional) y un texto libre, y devuelve un MP4 vertical 1080×1920 de unos 10 s con personaje ficticio con voz, la foto real sin redibujar, subtítulos, nombre y logo, y el texto para publicar. Unos 2 min y US$0.60–0.65 por video (estimado de lista).

## 2. Cómo se usa (≤400)

**A, llana — 352 caracteres** (con `[CÓDIGO]` de 8)

1. Entra a www.ponloenventa.com y escribe el código: [CÓDIGO]. 2. Toca «Hacer mi anuncio» y elige «Con foto» o «Sin foto». 3. Cuenta qué vendes; si quieres, pon nombre y logo. 4. Espera unos 3 minutos viendo trabajar al equipo. 5. Descarga o comparte tu video y copia el texto. En el video demo se ve todo ese recorrido con una vela de un negocio real.

**B, técnica — 364 caracteres** (con `[CÓDIGO]` de 8)

Web (móvil o escritorio): www.ponloenventa.com, código [CÓDIGO]. «Hacer mi anuncio» → «Con foto» o «Sin foto» → texto libre + chips (precio, horario, entrega, zona, tono), nombre y logo opcionales → pantalla con cada paso real del equipo → MP4 + texto; «Cambiar algo» rehace el video. Sin llave: npm ci && npm run start:fake. El demo graba ese flujo en producción.

## 3. Cómo usaron agentes de IA (≤400)

**A, llana — 364 caracteres**

Dentro del producto trabaja un equipo: analista, director, guionista, casting y actor hacen el anuncio, y tres revisores lo frenan si dice algo que el vendedor no dijo o si la grabación no coincide con el guion. Lo construimos con Claude Code y subagentes: un juez con la rúbrica, una usuaria simulada y un revisor antes de cada push. Registro: docs/proceso-ia.md.

**B, técnica — 378 caracteres**

Producto: Gemini (Vertex) analiza, dirige y escribe; un modelo de imagen crea al personaje; Veo 3.1 Lite lo anima con voz; FFmpeg monta. Revisores entre pasos: checkFacts/checkClaims regresan el guion; reviewClip transcribe el clip y descarta la toma si no coincide. Construcción: Claude Code coordina 6 subagentes (.claude/agents/); cada delegación queda en docs/proceso-ia.md.

## 4. Qué lo hace distinto (≤400)

**A, llana — 347 caracteres**

No es un chat ni un generador de video suelto. Es un equipo que se revisa solo: lo que el vendedor no dijo (precio, envíos, garantía) se detiene antes de salir, y la pantalla de espera enseña cada paso y cada corrección. El producto que aparece es la foto real, sin redibujar. Y el personaje es ficticio y lo dice: presenta, no finge ser el dueño.

**B, técnica — 376 caracteres**

Verificación como parte del producto, no del prompt: reglas deterministas (ninguna cifra fuera de los hechos del vendedor; 141 pruebas sin modelos) más revisores con modelo; si fallan, se repite o no se entrega. El artículo no pasa por el modelo de video: probamos que el personaje lo sostuviera y 0 de 9 pasaron fidelidad, así que se usa la foto real. 3 variantes de montaje.

[VERIFICAR] «141 pruebas»: es el número de PROJECT-STATE.md (11-dic 22:45). Hay cambios sin commit después; correr `npm test` y poner el número que salga.

## 5. Qué falta (≤400)

**A, llana — 372 caracteres**

Música: el video trae voz, no música; solo la sugerimos. Solo hay un formato de anuncio con personaje (más uno sin foto y uno de respaldo). No hay cobro. Un video tarda unos 2 minutos y a veces más. Los revisores son IA revisando IA: reducen errores, no los eliminan. No lo hemos probado con dueños de negocio reales fuera del equipo, ni instalado como app en el teléfono.

[VERIFICAR] «No lo hemos probado con dueños de negocio reales fuera del equipo»: en el repo solo constan pruebas de Saúl y de agentes. Si la dueña de las velas u otra persona ya lo usó, quitar esa frase.

**B, técnica — 374 caracteres**

Sin música (solo se sugiere). Una sola instancia con fila en memoria: un reinicio tira los trabajos en curso. Costo estimado con precio de lista, no leído de Billing. Sincronía de la palabra resaltada en la variante «momento», sin verificar. Llamada a verificar_anuncio desde otro agente, sin probar. Paneles sin publicar en el Marketplace. Sin cobro ni cuentas de usuario.

[VERIFICAR] «Llamada a verificar_anuncio desde otro agente, sin probar»: era cierto el 11-dic a las 22:45. Si se prueba y se graba para el video, borrar esa frase (y entonces el campo 6 puede decirlo como hecho).

## 6. Panel de Deska (≤500)

**A, llana — 462 caracteres**

Son dos paneles. «Ponlo en venta» es el producto dentro de Deska: subes la foto o dices que es un servicio, escribes el encargo y recibes el video y el texto. «Ponlo en venta: acciones» le da a otros agentes cinco acciones; la principal, verificar_anuncio, revisa si un anuncio trae cifras que el vendedor no confirmó. Van separados porque Deska no deja que un panel con acciones use internet. Se instalan con «Load a folder»; los pasos están en deska/README.md.

**B, técnica — 475 caracteres**

Dos community panels en deska/. ponlo-en-venta: el flujo completo contra www.ponloenventa.com (network declarado, sin build). ponlo-en-venta-acciones: 5 acciones MCP locales con permiso agent y sin red: verificar_anuncio, plantilla_anuncio, guardar_encargo, listar_encargos, leer_encargo. verificar_anuncio usa la misma regla que checkFacts del producto. Otros agentes las llaman con panels_connected + panel_action. Instalación («Load a folder») y pruebas: deska/README.md.

[VERIFICAR] «Otros agentes las llaman con panels_connected + panel_action»: sale de los docs de Deska y de `deska/README.md`. Probado hasta hoy: las dos carpetas cargan «Ready» en Deska Desktop 2.10.0 y `verificar_anuncio` respondió `rechazado` con «Try an action». La llamada desde un agente no está probada.

[VERIFICAR] La regla del evento pide que «el README diga cómo instalarlo». El README raíz remite a `deska/README.md` en la sección «Dentro de Deska»; ahí están los pasos. Confirmar que esa sección siga en el README al entregar.

## De dónde sale cada afirmación

| Afirmación | Fuente | Nota |
|---|---|---|
| «Unos 3 minutos» (opciones llanas) | `web/index.html` | Es lo que promete la página. |
| «Unos 2 min» (opciones técnicas) | `docs/proceso-ia.md`, 11-dic 17:10: 121–145 s en fila | En producción hubo 133, 151 y 451 s (esta última compitiendo por cuota). |
| US$0.60–0.65 | `docs/proceso-ia.md`, 11-dic 16:45 y 17:10 | Estimado con precio de lista. |
| MP4 1080×1920, unos 10 s, voz, foto sin redibujar, subtítulos, nombre y logo | README, `src/presenter.mjs`, `src/ugc-render.mjs` | — |
| Botones «Hacer mi anuncio», «Con foto», «Sin foto», «Cambiar algo» y chips | `web/index.html`, `web/app.js` | — |
| «Cambiar algo» rehace el video | `docs/proceso-ia.md`, 11-dic 19:25 | Probado en producción sobre un video sin foto. |
| Tres revisores | `server/index.mjs` (`EQUIPOS.ugc`): Revisor de datos, Revisor de la grabación, Revisor de tu artículo | En el anuncio con personaje, el tercero confirma que la foto va tal cual y repite la revisión de cifras sobre lo dibujado; no compara con modelo. |
| `checkFacts`, `checkClaims`, `reviewClip` | `src/agent.mjs`, `src/presenter.mjs` | — |
| 6 subagentes | `.claude/agents/`: deskathon-judge, vendedor-real, video-pipeline, pitch-demo, release-reviewer, juez-lote | — |
| 0 de 9 | `docs/proceso-ia.md`, 11-dic 16:20 | Pruebas propias. |
| 3 variantes de montaje | `src/ugc-render.mjs`, README | `tarjeta`, `dividida`, `momento`. |
| Una sola instancia, fila en memoria | README, «Limitaciones conocidas» | — |
| 5 acciones y sus nombres | `deska/ponlo-en-venta-acciones/panel.json` | — |
| Misma regla que `checkFacts` | `deska/README.md` | El validador `scripts/check-deska.mjs` compara ambos. |
| Panel con `agent` no puede declarar `network` | `docs/deskathon-reglas.md` | — |
