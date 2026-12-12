# Descripción para YouTube — Ponlo en venta (Deskathon 2026)

Reescrita el 12-dic-2026. Los textos del formulario de «Mi equipo» están en `docs/pitch/entrega-formulario.md`.

- YouTube no interpreta Markdown: el bloque de abajo es texto plano y se pega tal cual.
- Visibilidad: «Público» o «No listado». La regla pide que el video se vea sin cuenta.
- Longitud: unos 1,900 caracteres (YouTube admite 5,000).

## Título

Ponlo en venta — anuncios en video para negocios chicos (Deskathon 2026)

## Descripción (pegar tal cual)

```
Ponlo en venta hace anuncios en video para negocios chicos (velas, café, pan, clases, servicios). Subes una foto (opcional), cuentas qué vendes y recibes un video vertical de unos 10 segundos con voz y el texto para publicarlo.

Probar: https://www.ponloenventa.com (abierto sin código durante la evaluación del Deskathon 2026, con tope diario de videos)
Código: https://github.com/Saulloes/ponloenventa

CÓMO FUNCIONA
- Gemini en Vertex analiza el encargo, dirige y escribe el guion.
- Un modelo de imagen crea un personaje ficticio y Veo 3.1 Lite lo anima con voz. El video lleva la etiqueta «Personaje creado con IA».
- Revisores entre pasos: una regla sin modelo detiene cualquier cifra que el vendedor no dijo; un revisor transcribe la grabación y descarta la toma si no coincide con el guion.
- FFmpeg monta el clip con la foto real del artículo (ningún modelo la redibuja), subtítulos, nombre y logo.
- Cada video tarda 2 a 3 minutos y cuesta unos US$0.65 (estimado con precio de lista, no leído de facturación).

SOBRE ESTE VIDEO
- Las tomas de interfaz son una repetición acelerada de una corrida real, que tardó 129 segundos.
- Incluye 23 segundos de grabación real en iPhone.

DENTRO DE DESKA
Dos community panels: «Ponlo en venta» (el producto) y «Ponlo en venta: acciones» (5 acciones que otros agentes llaman por MCP). Versión 0.2.0, enviados al Marketplace y en espera de revisión. Se instalan con «Load a folder»; los pasos están en deska/README.md del repositorio.

CÓMO SE CONSTRUYÓ
Con Claude Code como coordinador y seis subagentes definidos en .claude/agents/. Cada delegación está registrada en docs/proceso-ia.md.

PENDIENTE
Música (hoy solo se sugiere), más formatos de anuncio, cobro y cuentas de usuario. Los revisores con modelo reducen errores; no los eliminan.
```

## De dónde sale cada dato

| Dato | Fuente | Estado |
|---|---|---|
| Video de unos 10 s, voz, etiqueta «Personaje creado con IA», foto sin redibujar | `README.md`, `src/presenter.mjs`, `src/ugc-render.mjs`, `web/app.js` | Verificado en el repo |
| Regla sin modelo para cifras; revisor de la grabación | `src/agent.mjs` (`checkFacts`), `src/presenter.mjs` (`reviewClip`) | Verificado |
| 2–3 min, ~US$0.65, 129 s, 1:41, 23 s en iPhone | Dato del coordinador (12-dic) | En el repo constan 121–203 s y US$0.60–0.65 estimados (`docs/proceso-ia.md`, 11-dic); los datos del video no son verificables en el repo |
| Tomas de interfaz = repetición acelerada de una corrida real | Dato del coordinador (12-dic) | Se dice tal cual |
| Dos paneles v0.2.0, 5 acciones | `deska/*/panel.json`, `deska/README.md` | Verificado |
| Enviados al Marketplace; llamadas por MCP desde un agente | Dato del coordinador | Sin constancia en `docs/proceso-ia.md` |
| Seis subagentes | `.claude/agents/` (6 archivos) | Verificado |

## Qué no se dice

- Que los paneles estén publicados o instalables desde el Marketplace: están en revisión.
- Que las plantillas salgan de anuncios con mejor desempeño: es ruta.
- Que trae música, que el personaje sostiene el producto o que se instala como app.
- Que las tomas de interfaz sean grabación en tiempo real: son repetición acelerada, y el bloque «Sobre este video» lo dice.
