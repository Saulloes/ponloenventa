# Ponlo en venta — Deskathon 2026

Producto: una persona común sube una foto de algo que quiere vender, cuenta qué es,
estado y precio, y un agente le entrega un video vertical corto listo para
Marketplace/WhatsApp, más el texto de la publicación.

## Reglas del proyecto
- Repo PÚBLICO del concurso: solo código escrito durante el evento (10–12 dic 2026)
  y material de prueba autorizado o ficticio. Nada de otros proyectos ni datos de clientes.
- Commits y push solo cuando Saúl lo pida. Secretos fuera del repo (1Password / env).
- Fidelidad: los píxeles del artículo salen de la foto real (recorte + composición).
  Ningún modelo generativo redibuja el artículo. Fondo, luz, encuadre y movimiento sí se pueden mejorar.
- Datos: el video y la publicación usan solo hechos confirmados por el vendedor.
  `checkFacts` rechaza cualquier cifra que no esté en los hechos.
- El vendedor aporta hechos; el agente toma las decisiones creativas y las explica (`decisions`).
- Máximo 3 preguntas, solo si afectan la venta.
- Estado vivo: PROJECT-STATE.md (único archivo de estado).

## Cómo correr
- `npm install` y `npm run demo` → `out/raquetas/video.mp4`.
- `node scripts/demo.mjs --reuse --replay` re-renderiza con el análisis y plan guardados (determinista).
- Cerebro: Gemini en Vertex (créditos de Google). Llave leída de 1Password en tiempo de ejecución (`VERTEX_KEY_REF`). Alternativas: `PEV_LLM=claude-cli` o `anthropic`.
- Video generativo: Veo 3.1 en Vertex (src/veo.mjs). Solo anima nuestra composición; el agente verifica que el artículo no cambie.
