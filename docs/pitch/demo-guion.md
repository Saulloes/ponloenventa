# Guion del video demo — Ponlo en venta (máximo 2:00)

Escrito el 11-dic-2026 (noche) para el producto posterior al giro del 11-dic. Sustituye a `docs/demo-guion.md`, que describe el flujo anterior (plantilla `producto`, video sin voz).

Meta de edición: **1:56** (4 s de margen; el límite del organizador es 2:00 y «nadie presenta en vivo»: el jurado solo ve este video y el repo).

Enfoque pedido por Saúl: video de lanzamiento, técnico. Los primeros 10 s dicen para quién es; el resto enseña qué hace la IA. No se repite el nicho después del segundo 10.

Cada toma lleva una marca:
- **pantalla real**: grabación de pantalla del producto corriendo con modelos (no `start:fake`).
- **resultado real**: archivo que entregó el producto (video, imagen del personaje, comparación del revisor).
- **ambiente**: toma de apoyo que no es resultado del producto. Nunca se presenta como tal.

## A qué criterio responde cada bloque

| Bloque | Criterio de la rúbrica (`docs/deskathon-reglas.md`) |
|---|---|
| 0:10–1:02 | Resultado de punta a punta (30): «una persona pide algo y recibe el resultado terminado» |
| 0:26–0:50 y 1:02–1:30 | Los agentes hacen el trabajo (25): «se nota cómo se reparten el trabajo y cómo se coordinan» |
| 0:00–0:26 | Para el consumidor (20): «se entiende sin explicación» |
| 1:02–1:17 | Originalidad (15): los agentes se revisan y un rechazo cambia el producto |
| 1:17–1:30 y 1:43–1:52 | Video y descripción (10): «para quién es y cómo funciona por dentro» |
| 1:30–1:43 | Extra Deska (+10): «se muestra en el video» |

## Guion segundo a segundo

Voz en off: español de México, unas 225 palabras. Entre 0:50 y 1:00 la voz en off calla: se oye al personaje del anuncio.

| Tiempo | Marca | Qué se ve | Qué dice la voz en off |
|---|---|---|---|
| 0:00–0:05 | ambiente (opcional) o resultado real | Una mesa de trabajo de un negocio chico, o directamente la foto casera del producto del caso a pantalla completa. Rótulo: «Ponlo en venta». | «Tienes un negocio chico: velas, café, clases.» |
| 0:05–0:10 | pantalla real | Portada de `www.ponloenventa.com` con los ejemplos de negocios. | «Necesitas anuncios en video y no sabes editar ni escribir prompts. Esto es Ponlo en venta.» |
| 0:10–0:18 | pantalla real | Toque en «Hacer mi video» → se elige la foto del producto → pantalla del encargo: se escribe (o dicta con el teclado) qué es y cuánto cuesta. | «Subes una foto y cuentas qué vendes, con tus palabras.» |
| 0:18–0:26 | pantalla real | Bloque «Tu negocio (opcional)»: nombre y logo. Toque en «Hacer mi video». | «Pones el nombre y el logo de tu negocio. Y ya. No hay más preguntas.» |
| 0:26–0:34 | pantalla real | Pantalla de espera, «Tu equipo trabajando». Aparece el guion escrito y el veredicto del revisor de datos. Rótulo fijo: «Espera real: [tiempo real de la generación grabada] · acelerado». | «Ahora trabaja un equipo de agentes. El guionista escribe lo que se va a decir. Un revisor compara cada cifra y cada promesa con lo que tú dijiste.» |
| 0:34–0:42 | pantalla real | Misma toma: aparece la cara del personaje (pieza de casting) y luego el paso del actor. | «Casting crea a un personaje ficticio. Un modelo de video lo anima con voz.» |
| 0:42–0:50 | pantalla real | Misma toma: veredicto del revisor de la grabación («pasa»). | «Otro revisor transcribe lo que dijo el personaje y lo compara con el guion. Si cambió una cifra, la toma se descarta.» |
| 0:50–1:00 | resultado real | «Tu video está listo». El anuncio se reproduce completo, **con su sonido**: personaje hablando, foto real en la tarjeta, subtítulos, nombre y logo, cierre. | (Silencio. Se oye el anuncio.) |
| 1:00–1:02 | pantalla real | Scroll corto al texto para publicar y al botón «Mandar por WhatsApp» (sin abrir la hoja de compartir). | «Video y texto, listos para publicar.» |
| 1:02–1:10 | resultado real | Comparación lado a lado que guardó el revisor de fidelidad: foto original contra el primer cuadro con el personaje sosteniendo el artículo, marcada «rechazado» (archivos `ugc/cuadro_N_lado_a_lado.jpg` de las pruebas del 11-dic). Rótulo: «De nuestras pruebas: 0 de 9 pasaron». | «Quisimos que el personaje sostuviera el producto. El revisor comparó contra la foto original y rechazó nueve de nueve intentos: el modelo cambiaba el artículo.» |
| 1:10–1:17 | resultado real | Cuadro del anuncio entregado con la foto real en su tarjeta. | «Por eso ese camino está apagado. Lo que ves del producto es tu foto, tal cual.» |
| 1:17–1:27 | pantalla real | **Cómo funciona por dentro.** Diagrama de agentes del README (captura del render en GitHub), resaltando en orden: analista, director y guionista, revisor de datos, casting, actor, revisor de la grabación, editor. | «Por dentro: analista, director y guionista. Un revisor de datos. Casting y actor, con Gemini y Veo. Un revisor de la grabación. Y un editor que dibuja los textos ya revisados.» |
| 1:27–1:30 | pantalla real | Renglón de `docs/proceso-ia.md` del lote de 6 negocios (11-dic 19:00). Rótulo: «4 de 6 a la primera · 2 de 2 al repetir · costo estimado de lista ~US$0.60–0.65». | «En un lote de seis negocios, cuatro salieron a la primera.» |
| 1:30–1:36 | pantalla real · **por confirmar en Deska** | Deska: el panel «Ponlo en venta» abierto con un resultado. | «También vive dentro de Deska, como panel.» |
| 1:36–1:43 | pantalla real · **por confirmar en Deska** | Deska: una tarea supervisada donde otro agente llama `verificar_anuncio` y recibe `rechazado` con la cifra `6` (la «garantía de 6 meses» que no está en los hechos). | «Y otros agentes usan sus acciones: aquí un agente verifica las cifras de su anuncio y el panel le rechaza una que nadie confirmó.» |
| 1:43–1:52 | pantalla real | Diagrama de `docs/proceso-ia.md` (coordinador, juez, usuaria de prueba, revisor) y la tabla «Score del juez». | «Lo construimos igual: un coordinador reparte el trabajo entre agentes; un juez con la rúbrica del evento nos calificó en cada ronda, y un revisor aprobó cada push.» |
| 1:52–1:56 | — | Rótulo final: «Ponlo en venta · ponloenventa.com · github.com/Saulloes/ponloenventa». Rótulo chico: «Pendiente: música, más formatos de anuncio, cobro». | «Falta la música y más formatos. Ponlo en venta.» |

## Decisiones que Saúl debe tomar antes de grabar

1. **Qué negocio sale en la toma principal.** La autorización de Espíritu Creative Art está confirmada para la portada pública y la imagen de compartir (PROJECT-STATE.md). El video demo en YouTube o Loom es otro uso: confirmar con ella o grabar con un negocio ficticio de la portada (por ejemplo Café Tres Cumbres), diciendo en un rótulo que es ficticio.
2. **El rechazo en pantalla (1:02–1:17).** El guion usa material guardado de las pruebas del camino «el personaje sostiene el artículo». Hay que confirmar que esas comparaciones siguen en `out/` y elegir una donde el cambio se note a simple vista. Alternativa: si en la generación grabada un revisor rechaza algo en vivo (un guion regresado o una toma descartada), usar ese momento en lugar del material guardado; no se puede provocar a voluntad.
3. **Servicios sin foto.** Funciona (plantilla `presentador`), pero no cabe en 2:00 sin quitar otra cosa. Si se quiere mencionar, cambiar el rótulo de 0:18–0:26 a «¿Vendes un servicio? También, sin foto» (es el texto del botón de la portada) sin agregar voz.

## Reglas de honestidad para la edición

- La toma 0:10–1:02 es **una sola grabación continua** contra el servidor real. Se acelera la espera con el rótulo de tiempo real a la vista. El criterio de 30 puntos dice «no una maqueta ni pasos a mano».
- Todo tiempo de generación que aparezca es el de la toma grabada: «[tiempo real de la generación grabada]». No usar un número del lote en su lugar.
- Las pruebas reales se corren de una en una: el 11-dic una prueba en producción tardó 451 s porque competía por cuota con un lote local. Antes de grabar, no dejar lotes corriendo.
- El material de 1:02–1:10 es de otra corrida, no de la toma principal: lleva el rótulo «De nuestras pruebas».
- «0 de 9» se dice como resultado de nuestras pruebas del 11-dic, no como propiedad del modelo de video.
- «4 de 6 a la primera» se dice completo: los dos fallos fueron uno por cuota (429) y otro por una palabra tartamudeada. No decir que el revisor ya detecta el tartamudeo (ver «Qué no decir»).
- Costo: siempre «estimado de lista»; no se ha leído de Billing.
- El personaje es ficticio y el video lo dice con la etiqueta «Personaje creado con IA». No recortar esa etiqueta en la edición.
- «Mandar por WhatsApp»: la hoja de compartir puede mostrar contactos personales. No abrirla en la toma.
- No mostrar el código de acceso ni ninguna llave en pantalla.
- Las tomas de ambiente pueden hacerse con otros modelos; nunca se muestran como resultado del producto.
- Bloque de Deska: solo entra si se grabó dentro de Deska. Si no se pudo, se quita y esos 13 s se reparten entre 0:26–0:50 (menos acelerado) y un ejemplo de servicio sin foto.

## Tomas que Saúl debe grabar

| # | Toma | Cómo | Depende de |
|---|---|---|---|
| G1 | Flujo completo: portada → foto → encargo → nombre y logo → «Hacer mi video» → espera → «Tu video está listo» → reproducir con sonido → scroll al texto | Grabación de pantalla con audio del sistema, una sola toma. Anotar el tiempo real de la espera. | Producción arriba (`www.ponloenventa.com`), sin lotes en paralelo. El logo en Safari de iOS no está verificado: probar antes o grabar en escritorio o Android. |
| G2 | Deska: panel del producto con un resultado | «Load a folder» con `deska/ponlo-en-venta` | **Por confirmar en Deska.** Los paneles pasan el validador local; no se han probado dentro de Deska. Tampoco está confirmado que el panel muestre el anuncio con personaje igual que la web. |
| G3 | Deska: otro agente llama `verificar_anuncio` | «Load a folder» con `deska/ponlo-en-venta-acciones`; tarea local y supervisada con el encargo de `deska/README.md` («B. Con un agente») | **Por confirmar en Deska.** Plan B: «Try an action», y el rótulo lo dice tal cual. |
| G4 | Voz en off | Leer la columna de voz, por bloques | — |
| G5 | Ambiente (opcional), 0:00–0:05 | Toma de apoyo | Marcarla como ambiente en la edición; no es resultado del producto. |

## Material ya generado que se usa

| Bloque | Qué | Dónde | Estado |
|---|---|---|---|
| 1:02–1:10 | Comparaciones rechazadas del camino «sostiene el artículo» | `out/**/ugc/cuadro_*_lado_a_lado.jpg` (el código las guarda con ese nombre, `src/presenter.mjs`) | Sin verificar que sigan en disco: `out/` no se versiona. |
| 1:17–1:27 | Diagrama de agentes | README (el diagrama actual es del flujo anterior; el nuevo está propuesto en `docs/pitch/README-inicio.md`) | Depende de que el README se actualice antes de grabar. |
| 1:27–1:30 | Renglón del lote de 6 negocios | `docs/proceso-ia.md`, fila «11-dic 19:00» | En el repo. |
| 1:43–1:52 | Diagrama del proceso y score del juez | `docs/proceso-ia.md` | En el repo. El último score anotado es 59/110 (11-dic 03:15), anterior al giro. |

## Qué no decir (no existe, no está probado o está pendiente)

- **Que el revisor de la grabación detecta tartamudeos.** En `src/presenter.mjs` la detección se calcula (`compareSpoken` → `stutter`), pero `reviewClip` decide con cifras, coincidencia de palabras y cuadros, y no consulta ese resultado. Hasta que se conecte y se pruebe, el revisor «compara las cifras y el texto con el guion» y nada más.
- **«Ninguna cifra sale si no la dijiste» como garantía.** Es la regla del revisor; se dice «un revisor compara cada cifra», no «garantizamos».
- **Plantillas basadas en los anuncios con mejor desempeño.** Es la visión del producto; hoy hay una plantilla con personaje, una sin foto y una de respaldo. No afirmar resultados de venta.
- **Chat con opciones como entrada.** La web es foto + texto libre + nombre y logo.
- **«Cambiar algo» con el anuncio de personaje.** Existe el botón; la prueba real con esta plantilla está pendiente. No mostrarlo en el demo.
- **Instalable como app.** Sin probar.
- **Música.** El video trae la voz del personaje; no trae música. Es sugerencia al vendedor.
- **Panel publicado en el Marketplace de Deska.** No. Se instala con «Load a folder».
- **El personaje sostiene el producto.** Está apagado; se cuenta como lo que el revisor rechazó.
- **Tiempos fijos.** La web dice «unos 3 minutos»; en el demo se muestra el tiempo de la toma.

## De dónde sale cada cifra

| Cifra | Fuente |
|---|---|
| 0 de 9 en «sostiene el artículo» | `docs/proceso-ia.md`, fila 11-dic 16:20; comentario en `src/presenter.mjs` (8 primeros cuadros de 3 artículos y 1 clip con referencia) |
| 4 de 6 a la primera; 2 de 2 al repetir | `docs/proceso-ia.md`, fila 11-dic 19:00 |
| ~US$0.60–0.65 por video, estimado de lista | `docs/proceso-ia.md`, filas 11-dic 16:45 y 17:10; AGENTS.md |
| Clip de 8 s con voz + cierre de ~2.5 s (≈10 s) | `src/presenter.mjs` (`CLIP_SECONDS`), `src/ugc-render.mjs` |
| Score del juez 44 → 49 → 59 de 110 | `docs/proceso-ia.md`, tabla «Score del juez» |
