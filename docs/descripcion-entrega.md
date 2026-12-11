# Descripción para el formulario de entrega — Ponlo en venta

Escrita el 11-dic-2026. El organizador pide: «Qué problema resuelve, cómo se usa y cómo usaron agentes de IA». La longitud máxima no es pública (ver `docs/deskathon-reglas.md`, FALTA); esta versión tiene unas 235 palabras.

## Versión completa (≤ 250 palabras)

**Qué problema resuelve.** Quien vende algo por Marketplace o WhatsApp (una vela, una guitarra, una licuadora) tiene una foto tomada en su mesa y no sabe editar video ni escribir prompts. Ponlo en venta le entrega un video vertical de anuncio y el texto para publicarlo.

**Cómo se usa.** Desde el celular, en tres pantallas: tomas la foto, cuentas qué es y cuánto cuesta (escrito o con el dictado del teléfono) y tocas «Hacer mi video». No hay más preguntas. Recibes el video, el texto para Marketplace y el mensaje de WhatsApp. Si algo no te gusta, tocas «Cambiar algo». [SI YA HAY ENLACE: Pruébalo en ___.]

**Cómo usamos agentes de IA.** Dentro del producto trabaja un equipo: el analista separa lo que se ve de lo que dijiste; el director decide escenas, lugar y textos, y lo explica; el fotógrafo de estudio rehace la foto casera; un verificador la mide contra la original y, si el artículo cambió, pide repetirla o usa el recorte de la foto real; otro verificador revisa cada cifra contra lo que dijo el vendedor. Si no pasa, el video no se entrega. Todo queda en una bitácora que el usuario puede leer. En un lote de 10 casos pasan 8; tiempo mediano 171.3 s y costo promedio estimado US$0.57 por video.

Para construirlo usamos agents de Claude Code: un coordinador, un juez con la rúbrica del evento, una vendedora de prueba de 60 años y un revisor antes de cada push (`docs/proceso-ia.md`).

En Deska: dos community panels, el producto y cinco acciones para otros agentes (`deska/README.md`).

## Versión de 2 líneas

Toma una foto de lo que vendes, di qué es y cuánto cuesta, y un equipo de agentes te entrega un video listo para Marketplace y WhatsApp, con su texto.
Los agentes se revisan entre sí: si el artículo del video no es el de tu foto, se repite o no se entrega.

## De dónde sale cada cifra

| Cifra | Fuente | Nota |
|---|---|---|
| Pasan 8 de 10 | `out/eval/r1/reporte.md` | Lote `r1`, 11-dic. Fallan bicicleta (fidelidad, no entregable) y raquetas (cifras no permitidas). |
| Tiempo mediano 171.3 s | `out/eval/r1/reporte.md` | Medido en la Mac de desarrollo, no en servidor. |
| US$0.57 por video | `out/eval/r1/reporte.md`: «costo promedio $0.5686 USD por video» | ESTIMADO por `src/costs.mjs`; no leído de Billing. Mantener la palabra «estimado». |
| Tres pantallas | `README.md`, `web/index.html` | Foto, texto, resultado (más la de espera). |
| Cinco acciones | `deska/README.md` | Sin probar dentro de Deska al escribir esto. |
| Vendedora de prueba de 60 años | `docs/proceso-ia.md` | Es un agente (`vendedor-real`), no una persona. La frase «agents de Claude Code: … una vendedora de prueba» lo deja dicho; no quitar ese contexto. |

## Antes de pegarla en el formulario

- Si el panel de Deska no se pudo cargar y probar en Deska, cambiar la última línea a «En Deska: dos community panels escritos (`deska/README.md`)» o quitarla.
- Si hay enlace público, llenar el marcador; si no, borrar la frase entre corchetes.
- `out/` no se versiona: el jurado no puede abrir `out/eval/r1/reporte.md`. Si se quiere que la cifra «8 de 10» sea comprobable en el repo, hay que versionar ese reporte (decisión de Saúl).
- El `README.md` todavía dice «El artículo nunca se redibuja con IA», y la regla actual (AGENTS.md) permite la foto de estudio verificada. La descripción sigue la regla actual; conviene alinear el README antes de entregar.
