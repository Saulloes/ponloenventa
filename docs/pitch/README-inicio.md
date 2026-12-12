# Propuesta para el README — inicio nuevo y etiquetas históricas

Escrita el 11-dic-2026 (noche). Este archivo es una propuesta: el agente de pitch solo escribe en `docs/pitch/`, así que el README no se tocó. Quien tenga permiso sobre `README.md` puede copiar la parte A sobre las líneas 1–56 actuales (desde el título hasta «Entrega: MP4 vertical…») y aplicar la parte B al resto.

---

## Parte A — bloque que reemplaza el inicio (líneas 1–56)

# Ponlo en venta — Deskathon 2026

**Sube una foto de lo que vendes, cuenta de tu negocio y recibe un anuncio en video con voz, listo para publicar.**

Para dueños de negocios chicos y emprendedores (velas, café, cerámica, repostería, clases, servicios) que quieren hacer sus propios anuncios para Facebook, Instagram y WhatsApp y no saben de diseño, edición ni prompts.

## Qué entrega

Un video vertical de unos 10 segundos (1080×1920) y el texto para publicarlo:

- Un **personaje ficticio** habla a cámara, con voz en español de México, y presenta el producto. El video lleva la etiqueta «Personaje creado con IA». El personaje presenta; no se hace pasar por el vendedor.
- La **foto real** del artículo aparece en una tarjeta y en el cierre, tal cual: ningún modelo la redibuja.
- Subtítulos con el guion ya revisado, y el **nombre y logo del negocio** (opcionales; se recuerdan en el teléfono). El precio también es opcional.
- **Sin foto** (servicios) funciona: plantilla `presentador`.
- Si el camino con personaje falla, se entrega la plantilla anterior (`producto`, hecha solo con la foto) como respaldo.

## Pruébalo

https://www.ponloenventa.com — pide un código de acceso, que va en la entrega del Deskathon. La página dice «unos 3 minutos» por video.

En tu computadora, sin llave ni llamadas a modelos: ver «Probar» más abajo (`npm test`, `npm run demo:fake`, `npm run start:fake`).

## Los agentes y cómo se pasan el trabajo

No es un chat: el vendedor da una foto y cuenta qué vende, y un equipo de agentes hace el trabajo completo. La pantalla de espera muestra al equipo en vivo: el guion, la cara del personaje, los veredictos de los revisores y sus rechazos. Cada agente deja además una línea en la bitácora (`out/<caso>/bitacora.md`) con qué hizo y por qué.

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
| Editor | Arma el video: clip, foto real en tarjeta, subtítulos, nombre y logo, cierre | `src/ugc-render.mjs` |
| Revisor de tu artículo | Confirma que el artículo en pantalla es la foto del vendedor sin modificar y repite la revisión de cifras sobre lo que se dibuja | `src/presenter.mjs`, `src/fidelity.mjs` |

Director y guionista trabajan al mismo tiempo; el clip con voz, que es lo que más cuesta, espera a que todo el texto esté revisado.

### Resultados del 11-dic (flujo actual)

| Prueba | Resultado | Fuente |
|---|---|---|
| Lote de 6 negocios con nombre y logo | 4 de 6 a la primera. Un fallo por cuota (429) y otro por una palabra tartamudeada que el revisor no detectó. Repetidos: 2 de 2 | `docs/proceso-ia.md`, 11-dic 19:00 |
| Lote de 6 ejemplos, en fila | 6 de 6, 121–145 s. Lanzados a la vez, 3 fallaron por cuota | `docs/proceso-ia.md`, 11-dic 17:10 |
| El personaje sostiene el artículo | 0 de 9 pasaron la revisión de fidelidad. Camino apagado | `docs/proceso-ia.md`, 11-dic 16:20 |
| Prueba real en producción | `listo`; 451 s porque competía por cuota con un lote local | `docs/proceso-ia.md`, 11-dic 18:40 |
| Costo | ~US$0.60–0.65 por video, estimado con precio de lista (no leído de Billing) | `docs/proceso-ia.md`, 11-dic 16:45 y 17:10 |

---

## Parte B — cambios en el resto del README

No se borra nada. La sección del panel de Deska («Dentro de Deska») y la de «Material de prueba» se conservan.

| Dónde (README actual) | Cambio |
|---|---|
| Sección «Fidelidad» (líneas 58–63) | Agregar al inicio: «Esta sección describe la plantilla `producto` (respaldo). En el anuncio con personaje el artículo es la foto del vendedor tal cual y el personaje no lo toca.» |
| «Probar», viñeta de `npm run demo:fake` | Agregar: «Es la plantilla `producto` (flujo anterior).» No está confirmado qué plantilla muestra `npm run start:fake`: revisar antes de afirmarlo. |
| «Qué se comprueba y cómo» → tabla 1 | Agregar filas: Guionista (Gemini, texto); Casting (modelo de imagen de Gemini) con su revisión (Gemini, imagen); Actor (Veo 3.1 Lite con voz); Revisor de la grabación (transcripción con Gemini + comparación sin modelo). |
| «Limitaciones conocidas» | Agregar: «**Revisor de la grabación**: compara cifras y coincidencia de palabras con el guion y mira 3 cuadros. No detecta todavía una palabra tartamudeada (visto en el lote del 11-dic).» Quitar esta línea cuando la detección esté conectada y probada. Agregar también: «**Cuota**: varios videos a la vez fallan por cuota de imagen (429); el servidor procesa de uno en uno.» |
| «Material de prueba» | La línea de `web/ejemplos/neg-*` quedó en medio de la atribución de la foto de las raquetas («…por Jjanhone,» / «CC BY-SA 4.0…»). Moverla debajo para que la atribución vuelva a leerse completa. No se cambia el contenido. |
| «Estructura» | Agregar: `src/presenter.mjs` (plantillas con personaje: guionista, casting, actor, revisor de la grabación), `src/ugc-render.mjs` (editor del anuncio con personaje), `src/negocio.mjs` (nombre y logo), `scripts/ugc.mjs`. |
| «Usarlo como producto» | La frase «Toma la foto» → «Cuéntanos qué vendes» → «Tu video está listo» sigue siendo cierta; agregar «con el bloque opcional "Tu negocio" (nombre y logo)». |
| «Lote de pruebas» (línea 156) | Anteponer: «**Resultado histórico del flujo anterior (plantilla `producto`, 10–11 dic).**» a la frase de «pasan 10 de 10… 26.2/30». Los resultados del flujo actual están en la tabla del inicio. |
| «Lote de pruebas» (línea 158) | Agregar al final: «Este lote evalúa la plantilla `producto`; los lotes del anuncio con personaje se corrieron con `scripts/ugc.mjs` y están anotados en `docs/proceso-ia.md`.» Confirmar con el coordinador que esa es la forma en que se corrieron. |
| «Limitaciones» → «Piezas de un conjunto» y «Cuadro final en la evaluación» | Anteponer «(plantilla `producto`)». |
