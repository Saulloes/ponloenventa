# Formulario de entrega — Ponlo en venta (Deskathon 2026)

Textos tal como se pusieron en «Mi equipo» el 12-dic-2026. Límites reales del formulario: 400 caracteres en los campos 1–5 y 500 en el 6. Los conteos son los del contador del formulario.

## Enlaces

| Campo | Valor |
|---|---|
| Repositorio | https://github.com/Saulloes/ponloenventa |
| Video (1:29) | https://youtu.be/R5ynl3s2Di4 |
| Demo | https://www.ponloenventa.com |

## 1. Qué problema resuelve y para quién (395/400)

Dueños de negocios chicos (velas, café, pan, clases, servicios) que necesitan anuncios en video y no saben editar ni usar IA. Qué cambia: escriben qué venden, suben una foto si tienen y en 2–3 minutos reciben el anuncio terminado: un video vertical de unos 10 s donde un personaje ficticio lo presenta con voz, con su foto real sin retocar, subtítulos, nombre y logo, y el texto para publicarlo.

## 2. Cómo se usa (390/400)

www.ponloenventa.com, abierta sin código durante la evaluación (tope de 40 videos al día). «Hacer mi anuncio» → «Con foto» o «Sin foto» → cuenta qué vendes; nombre, logo y precio son opcionales. Sin más preguntas: en 2–3 min llegan el video y el texto. El video muestra una corrida real (unas velas), el anuncio que salió y el flujo dentro de Deska. Sin llave: npm ci && npm run start:fake.

## 3. Cómo usaron agentes de IA (395/400)

Los dos. Producto: analista, director y guionista (Gemini) deciden qué decir; un revisor regresa el guion si trae datos que el vendedor no dijo; casting crea al personaje; Veo lo anima con voz; otro revisor transcribe la grabación y descarta la toma si no coincide. Construcción: Claude Code coordinó seis subagentes (juez con la rúbrica, usuaria simulada, revisor de push…): docs/proceso-ia.md.

## 4. Qué lo hace distinto (382/400)

Cero preguntas y sale un anuncio terminado. Los agentes se revisan antes de gastar en video: una cifra que el vendedor no dijo frena la entrega con una regla sin modelo (159 pruebas, en CI); otro agente escucha la grabación y descarta la toma si no dice el guion. El artículo no pasa por el modelo de video: con el personaje sosteniéndolo, 0 de 9 pasaron fidelidad. Va la foto real.

## 5. Qué falta (398/400)

Sin música: solo se sugiere. Si la grabación falla dos veces, se entrega un formato de respaldo sin personaje. Una sola instancia con fila en memoria: un reinicio tira los trabajos en curso. Costo estimado con precio de lista. Los revisores con modelo reducen errores, no los eliminan. En Deska el encargo pasa de un panel al otro con copiar y pegar; los paneles siguen en revisión del Marketplace.

## 6. Panel de Deska (494/500)

Dos community panels, en revisión del Marketplace; hoy se instalan con «Load a folder» (pasos en deska/README.md). «Ponlo en venta»: el producto dentro de Deska; hace el video contra www.ponloenventa.com. «Ponlo en venta: acciones»: 5 acciones MCP que otros agentes pueden llamar: dan el plan del anuncio, revisan sus cifras y guardan el encargo; la persona lo copia al otro panel. Son dos porque un panel con acciones no puede usar red. Probado: Claude Code llamó las acciones en Deska 2.10.0.
