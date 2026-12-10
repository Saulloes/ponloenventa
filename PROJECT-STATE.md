# Estado — Ponlo en venta (Deskathon 2026)

Entrega: sábado 12-dic-2026, 12:00 p. m. hora de Guadalajara (UTC−6), desde «Mi equipo».
Requisitos: repo público, video ≤ 2 min visible sin cuenta, descripción. Panel Deska opcional (+7 panel, +3 acciones MCP; debe verse en el video y el README debe decir cómo instalarlo).

## Hecho (10-dic)
- Flujo mínimo de punta a punta en CLI: foto + texto → análisis (visión) → preguntas → plan creativo → guardia de hechos → recorte local → render FFmpeg → MP4 1080×1920 + texto de publicación.
- Caso raquetas reproducible: `npm run demo`. ~45–50 s en total con `claude -p` (análisis ~14 s, plan ~10–15 s, recorte ~5 s, render ~12–18 s). Costo de imagen: $0.

## Pendiente
- [ ] Llaves: 1Password CLI sin cuenta configurada en esta máquina. Falta ANTHROPIC_API_KEY (servidor) y GEMINI_API_KEY (prueba Nano Banana).
- [ ] Prueba comparativa de imagen sobre la misma foto (fidelidad/costo/tiempo): recorte local (hecho) vs Nano Banana vs otra alternativa. Sin llave no se pudo correr.
- [ ] Licencia: `@imgly/background-removal-node` es AGPL-3.0. Decidir si el repo va AGPL o se cambia por rembg (MIT).
- [ ] App web para celular: guía de foto, voz (dictado), preguntas, progreso, descarga.
- [ ] Encuadre de detalles: las cajas del modelo son aproximadas; agregar paso de verificación (el agente revisa su recorte).
- [ ] Música o sonido (hoy: pista silenciosa).
- [ ] Panel Deska. Restricciones leídas en docs: sin micrófono/cámara en panel; un panel con acciones MCP (`agent`) no puede declarar `network`. Definir diseño.
- [ ] Foto de prueba propia de Saúl (artículo usado con desgaste real) para probar el caso del raspón.
- [ ] Video demo ≤ 2 min y descripción.
