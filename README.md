# Ponlo en venta — Deskathon 2026

**Toma una foto, di qué vendes, y recibe un video listo para publicar.**

Para quien quiere vender algo que ya tiene en casa (unas raquetas, una bici, una licuadora)
en Facebook Marketplace o WhatsApp y no sabe de diseño, edición ni prompts.

## Los agentes y cómo se pasan el trabajo
**Pruébalo desde el celular:** https://www.ponloenventa.com (pide un código de acceso, que va en la entrega del Deskathon; el video tarda de 3 a 5 minutos).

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
Última corrida versionada: [docs/lote-r2/reporte.md](docs/lote-r2/reporte.md) — pasan 10 de 10 las comprobaciones automáticas (la anterior, 8 de 10: [comparación](docs/lote-r2/compara-r1-vs-r2.md)); un agente juez calificó los videos en 26.2/30 y sus hallazgos están en `docs/proceso-ia.md`. Ojo: en esa corrida el caso `guitarra` publicó una marca que el vendedor no dijo; el juez lo detectó y ya está corregido (lo no dicho no se publica), pero la hoja guardada es la de antes del arreglo.

`node --env-file=.env scripts/eval.mjs --tag nombre` corre los casos de `samples/` y deja en `out/eval/<tag>/` una hoja de cuadros por caso y un reporte (entregable, hechos, fidelidad, precio correcto, tiempo y costo estimado). `--compare A B` compara dos corridas. Las fotos nuevas son de Wikimedia Commons (CC0 o dominio público; autor en cada `caso.json`) y los textos son ficticios.

## Dentro de Deska
Dos community panels en `deska/` (el producto y sus acciones para otros agentes). Instalación y pruebas: `deska/README.md`. Validación local: `node scripts/check-deska.mjs`.
