# Formulario de entrega — Ponlo en venta (Deskathon 2026)

Reescrito el 12-dic-2026. Sustituye a la versión del 11-dic (tenía «141 pruebas», `plantilla_anuncio`, `[CÓDIGO]` y «sin probar»).

- Límites: `docs/deskathon-reglas.md` no publica los campos ni sus límites (el formulario de «Mi equipo» pide sesión). Se usa 400/400/400/400/400/500, en el orden del formulario.
- Conteos: caracteres con espacios y signos, contados a mano palabra por palabra (este agente no puede ejecutar `wc -m`). Todos dejan 14 o más de margen. Manda el contador del formulario.
- Cada bloque «Final» se pega tal cual, en una sola línea.

## Enlaces

| Campo | Valor |
|---|---|
| Repositorio | https://github.com/Saulloes/ponloenventa |
| Video (1:41) | [ENLACE YOUTUBE] |
| Enlace para probarlo | https://www.ponloenventa.com |

## 1. Qué problema resuelve y para quién (383/400)

**Final**

Dueños de negocios chicos (velas, café, pan, clases, servicios) necesitan anuncios en video para sus redes y no saben editar ni escribir prompts. Ponlo en venta recibe una foto (opcional) y un texto libre, y devuelve un MP4 vertical de unos 10 s: un personaje ficticio lo presenta con voz, la foto real va sin redibujar, con subtítulos, nombre y logo. Incluye el texto para publicar.

**Alternativa corta, sin términos técnicos (224/400)**

Quien tiene un negocio chico necesita anuncios en video y no sabe editar ni usar IA. Cuenta qué vende, sube una foto si tiene, y en 2–3 minutos recibe un video vertical de unos 10 segundos con voz y el texto para publicarlo.

## 2. Cómo se usa (380/400)

**Final**

Web en www.ponloenventa.com, abierta sin código durante la evaluación (tope diario de videos). «Hacer mi anuncio» → «Con foto» o «Sin foto» → texto libre; nombre, logo, precio y tono son opcionales. No hay más preguntas. La pantalla de espera muestra cada paso del equipo. En 2–3 min: video y texto para publicar. «Cambiar algo» lo rehace. Sin llave: npm ci && npm run start:fake.

## 3. Cómo usaron agentes de IA (380/400)

**Final**

Producto: Gemini (Vertex) analiza, dirige y escribe el guion; un modelo de imagen crea al personaje; Veo 3.1 Lite lo anima con voz; FFmpeg monta. Revisores: checkFacts y checkClaims regresan el guion; reviewClip transcribe el clip y descarta la toma si no coincide. Construcción: Claude Code coordina seis subagentes (.claude/agents/); cada delegación queda en docs/proceso-ia.md.

**Alternativa, con más peso en cómo se construyó (357/400)**

Dos niveles. En el producto, un equipo hace el anuncio y tres revisores lo frenan si dice algo que el vendedor no dijo o si la grabación no coincide con el guion. Para construirlo, Claude Code coordinó seis subagentes: juez con la rúbrica, juez del lote, usuaria simulada, pipeline de video, pitch y revisor antes de cada push. Registro: docs/proceso-ia.md.

## 4. Qué lo hace distinto (373/400)

**Final**

La verificación es parte del producto, no del prompt. Reglas sin modelo: una cifra que el vendedor no dijo bloquea la entrega (npm test: 159 de 159). Revisores con modelo para compromisos y para la grabación; si fallan, se repite o no se entrega. El artículo no pasa por el modelo de video: probamos que el personaje lo sostuviera y 0 de 9 pasaron fidelidad. Va la foto real.

## 5. Qué falta (372/400)

**Final**

Sin música: solo se sugiere. Un formato con personaje, uno sin foto y uno de respaldo. Una sola instancia, fila en memoria: un reinicio tira los trabajos en curso. Costo estimado con precio de lista, no leído de Billing. Los revisores con modelo reducen errores, no los eliminan. Paneles de Deska en revisión, aún no instalables desde el Marketplace. Sin cobro ni cuentas.

## 6. Panel de Deska (486/500)

**Final**

Dos community panels, enviados al Marketplace y en espera de revisión. «Ponlo en venta»: el flujo completo contra www.ponloenventa.com. «Ponlo en venta: acciones»: 5 acciones MCP locales (plan_de_anuncio, verificar_anuncio, guardar_encargo, listar_encargos, leer_encargo). Son dos porque un panel con agent no puede declarar network. Probado: un agente de Deska llamó las acciones por MCP y el panel del producto hizo un video real. Instalar: «Load a folder»; pasos en deska/README.md.

Si el límite real fuera 400: quitar la lista entre paréntesis (queda en 401) y cambiar «Son dos porque» por «Dos porque» (queda en 397).

## De dónde sale cada afirmación

| Afirmación | Fuente | Estado |
|---|---|---|
| MP4 vertical 1080×1920, unos 10 s, voz, foto sin redibujar, subtítulos, nombre y logo | `README.md` («Qué entrega»), `src/presenter.mjs`, `src/ugc-render.mjs` | Verificado en el repo |
| Botones «Hacer mi anuncio», «Con foto», «Sin foto», «Cambiar algo»; chips de tono; precio opcional | `web/index.html`, `web/app.js` | Verificado |
| Abierta sin código, con tope diario | `PROJECT-STATE.md` (12-dic 00:10); `server/index.mjs` (`PEV_MAX_JOBS_PER_DAY`, 40 por defecto; `PEV_MAX_JOBS_IP`) | El valor configurado en producción no se lee desde el repo; por eso el campo no dice el número |
| «Cambiar algo» rehace el video | `docs/proceso-ia.md`, 11-dic 19:25 | Probado en producción sobre un video sin foto (133 s) |
| 2–3 min por video | Dato del coordinador (12-dic). En el repo: 121–145 s y 144–203 s en lotes; la web dice «unos 3 minutos» | Coherente |
| `checkFacts`, `checkClaims`, `reviewClip` | `src/agent.mjs`, `src/presenter.mjs`; tabla de agentes del README | Verificado |
| Cifras: regla sin modelo. Compromisos: revisor con modelo | `README.md` → «Qué se comprueba y cómo», secciones 1 y 2 | Verificado; por eso el campo 4 los separa |
| Seis subagentes | `.claude/agents/`: deskathon-judge, juez-lote, pitch-demo, release-reviewer, vendedor-real, video-pipeline | Verificado (6 archivos) |
| `npm test` 159 de 159 | Dato del coordinador (12-dic) | No ejecutado aquí. Ver «Falta que Saúl confirme» |
| 0 de 9 pasaron fidelidad | `docs/proceso-ia.md`, 11-dic 16:20 | Verificado |
| Una sola instancia, fila en memoria; costo no leído de Billing | `README.md` → «Limitaciones conocidas» | Verificado |
| 5 acciones y sus nombres; paneles v0.2.0; `agent` sin `network` | `deska/ponlo-en-venta-acciones/panel.json`, `deska/ponlo-en-venta/panel.json`, `docs/deskathon-reglas.md` | Verificado |
| Enviados al Marketplace, en espera de revisión | Dato del coordinador; `PROJECT-STATE.md` dice «se envían a revisión» | Sin constancia del envío en el repo |
| Un agente de Deska llamó las acciones por MCP y el panel hizo un video real | Dato del coordinador (12-dic) | Sin fila en `docs/proceso-ia.md` |

## Falta que Saúl confirme

1. **Campos y límites reales del formulario.** No son públicos. Si un campo se llama distinto o tiene otro límite, hay que ajustar.
2. **`npm test` 159 de 159.** No lo pude ejecutar. Un conteo estático de `test(` en `test/*.test.mjs` da 158; puede haber una prueba declarada de otra forma. Correr `npm test` y poner en el campo 4 el número que salga.
3. **Envío al Marketplace.** En el repo solo consta «se envían a revisión». Si el envío no se hizo, cambiar en los campos 5 y 6 la frase de la revisión por «se instalan con Load a folder».
4. **Llamada MCP desde un agente y video real desde el panel.** No está en `docs/proceso-ia.md` (la última fila es del 11-dic 23:20). Conviene agregar la fila: el jurado puede buscarla.
5. **README desfasado en tres puntos** (este agente solo escribe en `docs/pitch/`): el README raíz dice «Paneles de Deska: … falta la prueba real con Load a folder» y «el despliegue actual no tiene disco persistente» (contradice el volumen persistente de `PROJECT-STATE.md` y la sección de datos del propio README); `deska/README.md` dice que las capturas «no están en el repo» y `screenshots/` ya existe.
6. **Regla del +10: «se muestra en el video».** Confirmar que el corte final de 1:41 enseña el panel dentro de Deska y la llamada del agente.
7. **Enlace de YouTube**, y que se vea sin cuenta (público o no listado, no privado).
8. **Tope diario en producción.** El código usa 40 por defecto; no se leyó la variable del servidor. Los textos no dicen el número.
9. **Prueba con dueños de negocio fuera del equipo.** No consta en el repo y el campo 5 no lo menciona. Si se quiere decir como pendiente: «Sin probar con dueños de negocio fuera del equipo.» suma 51 y el campo 5 pasaría de 400; habría que quitar otra frase.
10. `docs/pitch/guion-demo.md` sigue con la toma 8 del rechazo y 1:54; no se tocó porque el video ya está montado.
