# Ponlo en venta — Deskathon 2026

**Toma una foto, di qué vendes, y recibe un video listo para publicar.**

Para quien quiere vender algo que ya tiene en casa (unas raquetas, una bici, una licuadora)
en Facebook Marketplace o WhatsApp y no sabe de diseño, edición ni prompts.

## Qué hace el agente
1. **Mira la foto** y separa lo que *ve* de lo que el vendedor *dijo*.
2. **No pregunta**: trabaja con la foto y lo que dijiste; si falta algo que vende (precio, zona), te lo sugiere.
3. **Dirige el video**: orden de escenas, acercamientos, ritmo, color, textos. Explica sus decisiones.
4. **Se revisa**: un guardia rechaza cualquier cifra que el vendedor no confirmó.
5. **Usa herramientas**: recorta el artículo (modelo abierto, local) y renderiza con FFmpeg.
6. **Entrega**: MP4 vertical 1080×1920 + título y descripción para Marketplace + mensaje de WhatsApp.

## Fidelidad
El artículo nunca se redibuja con IA. Sus píxeles se copian de la foto original; solo cambian
fondo, sombra, encuadre y movimiento. Color, marca, forma, cantidad y desgaste se conservan.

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
- `src/agent.mjs` — análisis, dirección creativa, guardia de hechos
- `src/cutout.mjs` — recorte local
- `src/render.mjs` — composición y video (sharp + FFmpeg)
- `src/pipeline.mjs` — flujo en dos pasos (`start` → sugerencias → `finish`; sin preguntas)
- `src/veo.mjs` — Veo en Vertex (fondo generado; el artículo real se compone encima)
- `scripts/demo.mjs` — caso reproducible
- `scripts/veo-test.mjs`, `scripts/veo-bg-test.mjs` — pruebas de Veo con verificación de fidelidad
- `.claude/agents/` y `docs/proceso-ia.md` — cómo usamos agents de IA para construir esto (juez, usuaria de prueba, revisor)
- `docs/deskathon-reglas.md`, `docs/investigacion-herramientas.md` — reglas del evento y estudio de herramientas similares

`samples/velas/`: fotos reales de una vendedora de velas, usadas con su autorización.
