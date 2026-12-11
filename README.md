# Ponlo en venta — Deskathon 2026

**Toma una foto, di qué vendes, y recibe un video listo para publicar.**

Para quien quiere vender algo que ya tiene en casa (unas raquetas, una bici, una licuadora)
en Facebook Marketplace o WhatsApp y no sabe de diseño, edición ni prompts.

## Los agentes y cómo se pasan el trabajo
No es un chat: el vendedor da una foto y cuenta qué vende (hablando o escribiendo), y un equipo de agentes hace el trabajo completo.
Cada uno deja una línea en la bitácora (`out/<caso>/bitacora.md`) con qué hizo y por qué.

```mermaid
flowchart LR
  V([Vendedor:<br/>foto + audio o texto]) --> O[Oído<br/>audio → texto literal]
  O --> A[Analista<br/>separa lo que SE VE<br/>de lo que se DIJO]
  V --> A
  A --> F1{Verificador<br/>de fidelidad<br/>¿recorte completo?}
  F1 --> D[Director<br/>escenas, lugar, textos<br/>y explica por qué]
  D --> H{Verificador<br/>de hechos<br/>¿cifras confirmadas?}
  H -- no: se regresa<br/>(un reintento) --> D
  H -- sí --> S[Escenógrafo<br/>genera el lugar VACÍO<br/>nunca toca el artículo]
  S --> R[Render<br/>píxeles reales + movimiento]
  R --> F2{Verificador<br/>de fidelidad<br/>mide proporción<br/>foto vs. video}
  F2 -- igual --> E([Video + publicación<br/>+ sugerencias])
  F2 -- cambió --> X([Se marca como<br/>no entregable])
```

| Agente | Qué decide | Código |
|---|---|---|
| Oído | Transcribe el audio tal como se dijo; lo que no se entiende no se inventa | `src/transcribe.mjs` |
| Analista | Qué se ve, qué dijo el vendedor, qué pidió y qué le conviene agregar (sugerencias, sin preguntas) | `src/agent.mjs` → `analyze` |
| Director | Orden de escenas, acercamientos, lugar, textos con la voz del vendedor; explica sus decisiones | `src/agent.mjs` → `plan` |
| Verificador de hechos | Rechaza cualquier cifra que el vendedor no dijo y regresa el plan al director | `src/agent.mjs` → `checkFacts` |
| Escenógrafo | Genera con Veo el lugar que eligió el director, vacío; si falla, fondo liso | `src/pipeline.mjs` + `src/veo.mjs` |
| Render | Recorta el artículo de la foto real y arma el video (FFmpeg) | `src/cutout.mjs`, `src/render.mjs` |
| Verificador de fidelidad | Mide con números (no con opinión) que el artículo del video sea el de la foto | `src/fidelity.mjs` |

Entrega: MP4 vertical 1080×1920 + título y descripción para Marketplace + mensaje de WhatsApp.

## Fidelidad
El anuncio muestra EL artículo del vendedor, no uno parecido. Hay tres caminos, del más vistoso al más seguro:
1. **Foto de estudio**: un modelo de imagen rehace la foto casera (fondo, luz, encuadre) y un verificador la compara contra la original (proporción, silueta y un juez visual). Solo se usa si es el mismo artículo; se reintenta una vez.
2. **Recorte + composición**: los píxeles reales del artículo sobre un fondo generado, si un revisor confirma que el recorte está limpio y entero.
3. **Foto original a cuadro completo** con los rótulos encima: no redibuja nada.
Además, un verificador de afirmaciones quita lo que el vendedor no dijo («sin desgaste», «impecable»).

## Probar
```bash
npm install
npm run demo        # → out/raquetas/video.mp4
```
Requiere Node 20+. El cerebro usa Gemini en Vertex AI (`VERTEX_API_KEY` o referencia de 1Password en `VERTEX_KEY_REF`).

## Material de prueba
`samples/raquetas/foto.jpg`: «Wilson tennis rackets Clash 100 and Blade 98», por Jjanhone,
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
- `scripts/demo.mjs` — caso reproducible
- `scripts/dictado-test.mjs` — prueba del dictado con audios con ruido
- `scripts/veo-test.mjs`, `scripts/veo-bg-test.mjs` — pruebas de Veo con verificación de fidelidad
- `.claude/agents/` y `docs/proceso-ia.md` — cómo usamos agents de IA para construir esto (juez, usuaria de prueba, revisor)
- `docs/deskathon-reglas.md`, `docs/investigacion-herramientas.md` — reglas del evento y estudio de herramientas similares

`samples/velas/`: fotos reales de una vendedora de velas, usadas con su autorización.

## Usarlo como producto (web para celular)
- `npm start` levanta el servidor (`server/index.mjs`) y la web (`web/`): «Toma la foto» → «Cuéntame qué vendes» → «Tu video está listo».
- `npm run start:fake` hace lo mismo sin llamar a ningún modelo (reproduce un resultado guardado), para ver la interfaz.
- Variables en `.env.example`. En un servidor la llave llega por `VERTEX_API_KEY`; hay `Dockerfile` y `railway.json`.
- Todo pasa por `runJob` (`src/job.mjs`): la web, el lote de pruebas y los scripts usan el mismo motor.

## Lote de pruebas
`node --env-file=.env scripts/eval.mjs --tag nombre` corre los casos de `samples/` y deja en `out/eval/<tag>/` una hoja de cuadros por caso y un reporte (entregable, hechos, fidelidad, precio correcto, tiempo y costo estimado). `--compare A B` compara dos corridas. Las fotos nuevas son de Wikimedia Commons (CC0 o dominio público; autor en cada `caso.json`) y los textos son ficticios.

## Dentro de Deska
Dos community panels en `deska/` (el producto y sus acciones para otros agentes). Instalación y pruebas: `deska/README.md`. Validación local: `node scripts/check-deska.mjs`.
