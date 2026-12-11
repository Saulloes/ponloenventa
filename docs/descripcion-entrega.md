# Descripción para el formulario de entrega — Ponlo en venta

Escrita el 11-dic-2026. El organizador pide: «Qué problema resuelve, cómo se usa y cómo usaron agentes de IA». La longitud máxima no es pública (ver `docs/deskathon-reglas.md`, FALTA); esta versión tiene unas 235 palabras.

## Versión completa (≤ 250 palabras)

**Qué problema resuelve.** Quien vende algo por Marketplace o WhatsApp (una vela, una guitarra, una licuadora) tiene una foto tomada en su mesa y no sabe editar video ni escribir prompts. Ponlo en venta le entrega un video vertical de anuncio y el texto para publicarlo.

**Cómo se usa.** Desde el celular, en tres pantallas: tomas la foto, cuentas qué es y cuánto cuesta (escrito o con el dictado del teléfono) y tocas «Hacer mi video». No hay más preguntas. Recibes el video, el texto para Marketplace y el mensaje de WhatsApp. Si algo no te gusta, tocas «Cambiar algo». Pruébalo en https://web-production-20793921.up.railway.app (tarda de 3 a 5 minutos).

**Cómo usamos agentes de IA.** Dentro del producto trabaja un equipo: el analista separa lo que se ve de lo que dijiste; el director decide escenas, lugar y textos, y lo explica; el fotógrafo de estudio rehace la foto casera; un verificador la mide contra la original y, si el artículo cambió, pide repetirla o usa el recorte de la foto real; otro verificador revisa cada cifra contra lo que dijo el vendedor. Si no pasa, el video no se entrega. Todo queda en una bitácora que el usuario puede leer. En un lote de 10 casos variados pasan los 10 (en la corrida anterior, 8); un agente juez calificó los videos y de sus hallazgos salieron los arreglos. Tiempo mediano 212 s y costo promedio estimado US$0.48 por video.

Para construirlo usamos agents de Claude Code: un coordinador, un juez con la rúbrica del evento, una vendedora de prueba de 60 años y un revisor antes de cada push (`docs/proceso-ia.md`).

En Deska: dos community panels, el producto y cinco acciones para otros agentes (`deska/README.md`).

## Versión de 2 líneas

Toma una foto de lo que vendes, di qué es y cuánto cuesta, y un equipo de agentes te entrega un video listo para Marketplace y WhatsApp, con su texto.
Los agentes se revisan entre sí: si el artículo del video no es el de tu foto, se repite o no se entrega.

## De dónde sale cada cifra

| Cifra | Fuente | Nota |
|---|---|---|
| Pasan 10 de 10 (antes 8 de 10) | `docs/lote-r2/reporte.md` y `docs/lote-r2/compara-r1-vs-r2.md` | Lote `r2`, 11-dic, tras los arreglos que pidió el juez del lote. Calificación visual del juez: 26.2/30 (antes 23.1). |
| Tiempo mediano 212 s | `docs/lote-r2/reporte.md` | Medido en la Mac de desarrollo; en el servidor una prueba tardó 322 s. |
| US$0.48 por video | `docs/lote-r2/reporte.md` | ESTIMADO por `src/costs.mjs`; no leído de Billing. Mantener la palabra «estimado». |
| Tres pantallas | `README.md`, `web/index.html` | Foto, texto, resultado (más la de espera). |
| Cinco acciones | `deska/README.md` | Sin probar dentro de Deska al escribir esto. |
| Vendedora de prueba de 60 años | `docs/proceso-ia.md` | Es un agente (`vendedor-real`), no una persona. La frase «agents de Claude Code: … una vendedora de prueba» lo deja dicho; no quitar ese contexto. |

## Antes de pegarla en el formulario

- Si el panel de Deska no se pudo cargar y probar en Deska, cambiar la última línea a «En Deska: dos community panels escritos (`deska/README.md`)» o quitarla.
- El reporte del lote y sus hojas de cuadros están versionados en `docs/lote-r2/`; los videos no (pesan).
