# Ponlo en venta — Deskathon 2026

Producto: una persona común sube una foto de algo que quiere vender, cuenta qué es,
estado y precio, y un agente le entrega un video vertical corto listo para
Marketplace/WhatsApp, más el texto de la publicación.

## Visión del producto (decisiones de Saúl, 10-dic)
- La entrada principal es un CHAT con ayudas (opciones múltiples, sugerencias). La voz (nota de voz / dictado) es un extra, no la única forma ni la principal.
- El vendedor le EXPLICA un encargo al creador de contenido («vendo esto, cuesta tanto, quiero que el video haga esto»). El agente es el creador, no el comprador.
- Gancho: no hacemos «el video más bonito» ni solo lo que el cliente pide, sino el que RINDE: plantillas basadas en los anuncios con mejor desempeño real. Lo que el cliente no sabe que quiere, pero necesita.
- No solo productos físicos: también servicios (abogado, consultoría), donde puede no haber foto de producto.
- Varios tipos de anuncio (meta: 3 formatos populares con variaciones). UGC con avatar (Saúl lo quiere, 10-dic noche): primero se crea la IMAGEN del personaje ficticio con un «molde» fijo (encuadre, luz, pose) y rasgos distintos por cliente, y luego un modelo de video anima esa imagen con el guion. Desde el 11-dic es la plantilla por defecto (`src/presenter.mjs`).
- Sonido: los videos con personaje traen voz; la música se sugiere, no se añade.
- Cliente ideal (decisión de Saúl, 11-dic tarde): dueños de negocios chicos y emprendedores que quieren hacer sus propios anuncios (velas, café, manualidades, comida un poco más premium, clases, servicios), no quien vende un artículo usado suelto ni gente de marketing. Sigue siendo para personas sin conocimiento técnico. Los ejemplos de la portada y del demo deben ser de ese tipo de negocio, con nombre (y logo si lo hay) del negocio.
- Plantillas (11-dic tarde): `ugc` (personaje ficticio habla a cámara + foto real del artículo; default con foto), `presentador` (sin foto, servicios) y `producto` (la anterior, solo respaldo). Modelo de video: Veo 3.1 Lite (~US$0.60 por video, estimado de lista).
- El video demo se graba con la herramienta real (pantalla real y resultados reales del producto); otros modelos solo para tomas de ambiente, nunca para lo que se muestre como resultado del producto.
- Para la entrega del Deskathon manda lo que ya funciona de punta a punta; lo demás es ruta.

## Reglas del proyecto
- El repo volvió a ser PÚBLICO el 14-dic-2026 (Saúl lo comparte como muestra del trabajo). Commits y push solo cuando Saúl lo pida. Todo lo de abajo sobre repo público aplica: nada de secretos, IDs, correos personales ni datos de clientes. El único correo publicable es saul@iaadomicilio.com (contacto del aviso de privacidad). No publicar domicilio.
- Repo PÚBLICO del concurso: solo código escrito durante el evento (10–12 dic 2026)
  y material de prueba autorizado o ficticio. Nada de otros proyectos ni datos de clientes.
- Commits y push: Saúl autorizó (10-dic-2026) commits frecuentes y push a `main` durante todo el
  Deskathon (hasta el 12-dic 12:00), para que se vea el avance. Antes de cada push corre
  `sh scripts/check-secrets.sh --all` (también hay hook local pre-push). Fuera del evento vuelve la regla general: solo cuando Saúl lo pida.
- Autor de commits: SIEMPRE `Saúl López <Saulloes@users.noreply.github.com>` (config local del repo). Nunca un correo personal.
  Antes de cada commit verifica `git config user.email`. No reescribir historial ni hacer force push sin que Saúl lo autorice.
- El repo es público y lo revisan developers: nada de llaves, IDs de proyectos de otros negocios,
  correos personales ni datos de clientes. Config local en `.env` (ignorado); ejemplo en `.env.example`.
- Secretos: solo 1Password / variables del proveedor. Nunca en archivos, logs ni commits.
- Fidelidad (regla cambiada por Saúl el 10-dic noche): el anuncio muestra EL artículo del vendedor, no uno parecido.
  Un modelo de imagen puede rehacer la foto casera como foto de estudio (fondo, luz, encuadre) solo si el verificador
  confirma contra la foto original que es el mismo artículo. Si no pasa, se usa el respaldo: recorte + composición con los píxeles reales.
  Un avatar no sostiene ni manipula el artículo mientras eso lo deforme.
- Honestidad del avatar: el personaje es ficticio y no se hace pasar por el vendedor, por quien hizo el producto ni por un cliente,
  salvo que el vendedor lo pida de forma explícita. Por defecto presenta («mira esta vela…»), no afirma («yo la hice», «yo la compré»).
- Escala: nada se da por bueno por un solo video. Cada cambio del pipeline se prueba en lote con casos variados (productos, fotos malas,
  servicios, encargos raros) y se reporta cuántos pasan, tiempo y costo por video.
- Nube: el producto no depende de la Mac de Saúl. Todo lo que corre en producción debe funcionar en un servidor Linux con la llave en
  variable de entorno (`VERTEX_API_KEY`); `op` es solo para desarrollo local.
- Datos: el video y la publicación usan solo hechos confirmados por el vendedor.
  `checkFacts` rechaza cualquier cifra que no esté en los hechos.
  Lo mismo para compromisos (envíos, entrega, zona, formas de pago, garantía, «acepto ofertas»): solo se publican si el vendedor los dijo
  con sus palabras. Que quiera el anuncio para Facebook o WhatsApp no implica que haga envíos (falla vista por Saúl el 11-dic).
- El vendedor aporta hechos; el agente toma las decisiones creativas y las explica (`decisions`).
- Cero preguntas (decisión de Saúl, 10-dic): el agente trabaja con la foto y lo dicho; al final el vendedor solo aprueba
  («Sí, me gusta» / «Cambiar algo»). Lo que falta no se inventa: se omite y se sugiere como mejora (`tips`, sin estadísticas inventadas).
- Estado vivo: PROJECT-STATE.md (único archivo de estado).

## Cómo trabajan los agents
Definidos en `.claude/agents/` (formato nativo de Claude Code). Registro de cada delegación: `docs/proceso-ia.md`.
- **Coordinador**: la sesión principal. Delega al subagent que corresponde sin esperar a que Saúl lo pida, revisa el resultado
  (un reporte no es prueba: se verifica) y lo integra.
- **deskathon-judge**: después de cada avance importante. Sus 3 mejoras son la siguiente prioridad. Reglas del evento en `docs/deskathon-reglas.md`.
- **vendedor-real**: antes de cambios de UX y cada vez que cambie el video que recibe el usuario.
- **video-pipeline**: experimentos y arreglos de foto → video. Siempre verifica fidelidad contra la foto original; si cambió, video base.
- **pitch-demo**: guion del demo y presentación, solo con lo que existe.
- **release-reviewer**: antes de cada push. Reporta; no corrige.
- Las decisiones las toma Saúl; los subagents recomiendan.
- Cada delegación agrega una línea a `docs/proceso-ia.md` (fecha y hora, agente, tarea, resultado, decisión) y la evolución del score del juez.

## Cómo correr
- `npm install` y `npm run demo` → `out/raquetas/video.mp4`.
- `node scripts/demo.mjs --reuse --replay` re-renderiza con el análisis, plan y lugar guardados (determinista; si falta `lugar.mp4` vuelve a llamar a Veo).
- Cerebro: Gemini en Vertex (créditos de Google). Llave leída de 1Password en tiempo de ejecución (`VERTEX_KEY_REF`). Alternativas: `PEV_LLM=claude-cli` o `anthropic`.
- Video generativo: Veo 3.1 en Vertex (src/veo.mjs). Enfoque adoptado: Veo genera SOLO el fondo y el artículo real se compone encima (integrado al pipeline como «escenógrafo»; `PEV_SCENE=off` lo apaga y usa fondo liso). Si Veo llegara a tocar el artículo, se verifica contra la foto original (`scripts/veo-test.mjs`) y, si cambió, se usa el video base.
