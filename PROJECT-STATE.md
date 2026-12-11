# Estado — Ponlo en venta (Deskathon 2026)

Entrega: sábado 12-dic-2026, 12:00 p. m. hora de Guadalajara (UTC−6), desde «Mi equipo».
Requisitos: repo público, video ≤ 2 min visible sin cuenta, descripción. Panel Deska opcional (+7 panel, +3 acciones MCP; debe verse en el video y el README debe decir cómo instalarlo).

## Hecho (10-dic)
- Flujo mínimo de punta a punta en CLI: foto + texto → análisis (visión) → preguntas → plan creativo → guardia de hechos → recorte local → render FFmpeg → MP4 1080×1920 + texto de publicación.
- Caso raquetas reproducible: `npm run demo`. ~45–50 s en total con `claude -p` (análisis ~14 s, plan ~10–15 s, recorte ~5 s, render ~12–18 s). Costo de imagen: $0.

## Decisiones (10-dic, tarde)
- Nombre: **Ponlo en venta** · dominio ponloenventa.com (registrado por Saúl) · repo Saulloes/ponloenventa (público).
- Enfoque: VIDEO para gente mayor que no usa herramientas de IA. Imagen sola no es el producto.
- Modelos: cerebro Gemini en Vertex (créditos de Google; no hay créditos de Anthropic). Video generativo Veo 3.1.
  Prueba: base FFmpeg ($0) vs Veo 3.1 Lite vs Veo 3.1 Fast. Standard solo si Lite/Fast fallan en fidelidad.
- Híbrido: Veo anima NUESTRA composición (píxeles reales); el agente verifica que el artículo no cambió; si cambió, usa la base.
- Precios tentativos: videos base gratis; paquete 5 videos con toma premium $49 MXN; negocios $149–199 MXN/mes.
  Costos aprox.: base < $0.20 MXN; + Veo Lite 4 s ≈ $2–4 MXN; + Veo Fast 4 s ≈ $6–9 MXN.
- Licencia AGPL aceptada (código abierto no preocupa: el valor es la distribución).
- Fotos de velas: vendedora real, autorizó su uso (samples/velas/). Primera prueba: vela-3.
- Llave Vertex nueva separada del bot de IA a Domicilio, nombre «Ponlo en venta» (pendiente guardarla en 1Password).

## Pendiente
- [ ] 1Password CLI: integración activada en la app, pero `op` desde la sesión de Claude por remote-control dice «No accounts configured». Probar desde sesión de Claude Code en la app de escritorio.
- [ ] Terminar llave «Ponlo en venta» (service account iaad-gemini, restringida a Vertex AI API), guardarla en 1Password y ajustar VERTEX_KEY_REF en .env.
- [ ] Budget de $20 en Billing (sin contar créditos), alertas 50/90/100%.
- [ ] Prueba con vela-3: análisis Gemini + video base + clip Veo Lite y Fast, con verificación de fidelidad, costo y tiempo.
- [ ] App web para celular: guía de foto, voz (dictado), preguntas, progreso, descarga.
- [ ] Encuadre de detalles: las cajas del modelo son aproximadas; agregar paso de verificación (el agente revisa su recorte).
- [ ] Música o sonido (hoy: pista silenciosa).
- [ ] Panel Deska. Restricciones leídas en docs: sin micrófono/cámara en panel; un panel con acciones MCP (`agent`) no puede declarar `network`. Definir diseño.
- [ ] Foto de prueba propia de Saúl (artículo usado con desgaste real) para probar el caso del raspón.
- [ ] Video demo ≤ 2 min y descripción.
