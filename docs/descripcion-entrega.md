# Descripción para el formulario de entrega — Ponlo en venta

Escrita el 11-dic-2026 (noche) para el producto posterior al giro del 11-dic.

El organizador pide: «Qué problema resuelve, cómo se usa y cómo usaron agentes de IA». La longitud máxima del campo no es pública (`docs/deskathon-reglas.md`, FALTA). Los conteos de caracteres de abajo son aproximados: contarlos antes de pegar.

`[CÓDIGO]` = el código de acceso para el jurado. Saúl lo pega desde 1Password al llenar el formulario; no se escribe en el repo.

## Versión corta (~600 caracteres)

Ponlo en venta hace anuncios en video para negocios chicos (velas, café, repostería, clases, servicios) sin que el dueño sepa editar ni escribir prompts. Subes una foto de lo que vendes, cuentas qué es y, si quieres, pones nombre y logo. Un equipo de agentes escribe el guion, crea un personaje ficticio que lo presenta con voz y revisa el resultado: un revisor quita cifras y promesas que no dijiste y, si el personaje dice otra cifra, la toma se descarta. Recibes un video vertical de unos 10 segundos y el texto para publicar. Sin foto también funciona. Lo construimos con agents de Claude Code. Pendiente: música y más formatos.

## Versión larga (~1,500 caracteres)

**Qué problema resuelve.** Quien tiene un negocio chico (velas, café, repostería, clases, servicios) necesita anuncios en video para Facebook, Instagram y WhatsApp, y no sabe editar ni escribir prompts. Ponlo en venta le entrega el anuncio terminado y el texto para publicarlo.

**Cómo se usa.** En https://www.ponloenventa.com (código: [CÓDIGO]) subes una foto de lo que vendes, cuentas qué es y, si quieres, pones el nombre y el logo de tu negocio. No hay más preguntas. En unos 3 minutos recibes un video vertical de unos 10 segundos: un personaje ficticio, con voz en español de México, presenta tu producto; tu foto real aparece en una tarjeta, con subtítulos y tu marca. Para servicios funciona sin foto.

**Cómo usamos agentes.** En el producto trabajan analista, director, guionista, revisor de datos, casting, actor (Veo 3.1 Lite), revisor de la grabación y editor. El revisor de datos regresa el guion si trae una cifra o una promesa que no dijiste. El revisor de la grabación transcribe al personaje y descarta la toma si las cifras no son las del guion. La pantalla de espera lo muestra en vivo. Probamos que el personaje sostuviera el artículo: 0 de 9 intentos pasaron la revisión, así que está apagado. En un lote de 6 negocios, 4 salieron a la primera y 2 al repetirlos. Costo estimado de lista: US$0.60 a 0.65 por video.

Lo construimos con agents de Claude Code: coordinador, juez con la rúbrica del evento, usuaria de prueba y revisor antes de cada push (`docs/proceso-ia.md`).

**Respaldo y pendientes.** Si el personaje falla, se entrega un video hecho solo con tu foto. Pendiente: música, más formatos y cobro.

## Línea de Deska (agregar solo si se probó dentro de Deska)

«En Deska: dos community panels, el producto y cinco acciones para otros agentes; `verificar_anuncio` revisa las cifras de un anuncio contra los hechos. Instalación: `deska/README.md`.»

Si los paneles no se cargaron y probaron en Deska antes de la entrega, usar: «En Deska: dos community panels escritos y validados en local, sin probar dentro de Deska (`deska/README.md`).»

## Qué funciona hoy, qué es respaldo y qué es ruta

| Estado | Qué |
|---|---|
| Funciona hoy | Anuncio con personaje ficticio y voz a partir de una foto (plantilla `ugc`); anuncio sin foto para servicios (`presentador`); nombre y logo opcionales; precio opcional; pantalla de espera con las piezas del equipo; texto para publicar; enlace público con código de acceso |
| Respaldo | Plantilla `producto`: video hecho solo con la foto, sin personaje. Se usa si el camino con personaje falla o si el vendedor pide que no salga nadie |
| Apagado | El personaje sosteniendo el artículo: 0 de 9 pasaron la revisión de fidelidad |
| Sin probar o por confirmar | Paneles dentro de Deska; «Cambiar algo» con foto (sin foto sí se probó en producción); logo en Safari de iOS; instalación como app |
| Ruta | Música; más formatos de anuncio; plantillas basadas en anuncios con buen desempeño; cobro; disco persistente en producción |

## De dónde sale cada afirmación

| Afirmación | Fuente | Nota |
|---|---|---|
| Video de unos 10 segundos | `src/presenter.mjs` (clip de 8 s), `src/ugc-render.mjs` (cierre de ~2.5 s) | — |
| «En unos 3 minutos» | Texto de la web (`web/index.html`); lotes del 11-dic: 121–145 s y 144–203 s (`docs/proceso-ia.md`) | Una prueba en producción tardó 451 s por competir por cuota con un lote local. Si el jurado prueba a la vez que corre otra cosa, tardará más. |
| El revisor de datos regresa el guion | `src/presenter.mjs` → `writeScript` | Un reintento; si insiste, se recorta o se usa el respaldo. |
| El revisor de la grabación descarta la toma | `src/presenter.mjs` → `reviewClip`, `acting` | Compara cifras y palabras con el guion, rechaza palabras trabadas y cualquier cifra o compromiso (envíos, garantía, pagos) que el vendedor no dijo, y mira 3 cuadros. Límite: no detecta sin modelo una afirmación de calidad añadida («como nueva»). |
| 0 de 9 | `docs/proceso-ia.md`, fila 11-dic 16:20 | Pruebas propias del 11-dic. |
| 4 de 6 a la primera, 2 al repetir | `docs/proceso-ia.md`, fila 11-dic 19:00 | Fallos: uno por cuota (429) y uno por una palabra tartamudeada. |
| US$0.60 a 0.65 | `docs/proceso-ia.md`, filas 11-dic 16:45 y 17:10 | Estimado con precio de lista; no leído de Billing. Mantener «estimado». |
| Usuaria de prueba | `docs/proceso-ia.md` | Es un agente (`vendedor-real`), no una persona. La frase «agents de Claude Code: …» lo deja dicho; no quitar ese contexto. |
| Cinco acciones en Deska | `deska/README.md` | Sin probar dentro de Deska. |
