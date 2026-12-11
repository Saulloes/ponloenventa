# Cómo usamos IA para construir «Ponlo en venta»

Este proyecto se construye con un equipo de agents de Claude Code, no con un solo chat.

- **Coordinador** (sesión principal): entiende lo que pide Saúl, reparte el trabajo, verifica e integra.
- **Subagents** (`.claude/agents/`): cada uno con un papel y permisos acotados.
- **Juez** (`deskathon-judge`): califica con la rúbrica pública del evento; sus 3 mejoras marcan la siguiente prioridad.
- **Usuaria de prueba** (`vendedor-real`): una vendedora de 60 años que nunca ha usado IA revisa lo que recibe.
- **Revisor** (`release-reviewer`): antes de cada push revisa secretos, calidad y estado.
- **Saúl decide.** Los agents recomiendan.

```mermaid
flowchart TD
  S[Saúl: decide] --> C[Coordinador]
  C --> VP[video-pipeline<br/>foto → video, fidelidad]
  C --> VR[vendedor-real<br/>usuaria de 60 años]
  C --> J[deskathon-judge<br/>rúbrica del evento]
  C --> PD[pitch-demo<br/>guion y presentación]
  C --> RR[release-reviewer<br/>antes de cada push]
  J -- 3 mejoras = siguiente prioridad --> C
  VR -- 3 problemas más graves --> C
  RR -- aprobado / bloqueado --> C
  C -- resultado verificado --> S
```

## Score del juez

| Fecha y hora | Score | Nota |
|---|---|---|
| 10-dic 19:06 | 44/110 | Score inicial. Punta a punta 15/30 · agentes 14/25 · consumidor 5/20 · originalidad 9/15 · video y descripción 1/10 · extra Deska 0/10. Los pesos tienen fuente; el reparto dentro de cada criterio es provisional (la escala interna no es pública). |
| 10-dic 20:55 | 49/110 | +5. Punta a punta 16 (+1) · agentes 17 (+3) · consumidor 5 · originalidad 10 (+1) · video y descripción 1 · Deska 0. No dio puntos por: lugar decidido por el director (el render aún no lo usa), Veo solo-fondo (script suelto), dictado (sin caso con audio), ni documentación del proceso. |
| 11-dic 03:15 | 59/110 | +10. Punta a punta 20 (+4) · agentes 18 (+1) · consumidor 11 (+6) · originalidad 9 (−1) · video y descripción 1 · Deska 0. Sube por el enlace público, la web de 3 pantallas y el lote 10/10. No da puntos por Deska (sin probar dentro de Deska) ni por video (no existe). |

## Registro de delegaciones
El orden de las filas es el orden real del trabajo. Las horas anteriores a las 20:16 del 10-dic se anotaron a mano y pueden estar desfasadas (algunas quedaron adelantadas); desde esa fila se toman del reloj.

| Fecha y hora (GDL) | Agente | Tarea | Resultado | Decisión |
|---|---|---|---|---|
| 10-dic 19:03 | vendedor-real | Revisar lo que recibe la vendedora de la vela 3 (video base, texto, sugerencias) | 3 problemas: (1) no hay página ni botón, solo terminal; (2) el vaso sale «mocho» y flotando, el sello casi no se ve; (3) pidió otoño/navidad y salió fondo beige, sin música, texto tieso y explicaciones con jerga | Prioridad: fondo con ambiente + vaso bien asentado (prueba Veo solo-fondo), y app web para celular. Quitar jerga de `decisions`. |
| 10-dic 19:05 | coordinador (papel de video-pipeline) | Probar Veo solo para el fondo y componer la vela real encima | Funciona: escena de otoño, artículo intacto por construcción. Aún se ve algo «pegada» (base del vaso, sombra, luz) | Adoptar este enfoque para la escena principal; pulir recorte y sombra. Abandonar «Veo anima el artículo» (4 de 4 clips lo deformaron). |
| 10-dic 19:06 | deskathon-judge | Juntar reglas públicas del evento (`docs/deskathon-reglas.md`) y dar score inicial | 44/110. Mejoras: (1) app web para celular con enlace público; (2) video demo ≤ 2 min y descripción; (3) panel Deska con acciones o, si no da tiempo, meter la verificación de fidelidad al pipeline y arreglar el borde del vaso | Siguiente prioridad: app web para celular. En paralelo, arreglar el video (borde del vaso, fondo con ambiente). Confirmar con Saúl que «Mi equipo» sigue aceptando entregas y los requisitos del panel. |
| 10-dic 19:08 | investigador (general) | Estudiar herramientas que ya hacen foto/link → video anuncio y cómo conservan el producto (`docs/investigacion-herramientas.md`) | Coincide con nuestra prueba: nadie logra fidelidad pidiéndosela al modelo; se genera solo el entorno y se compone el producto encima. Datos con fuente: producto en los primeros 2 s y diseño para verse sin sonido. La herramienta «Flow…» no quedó identificada | Adoptar: Veo solo-fondo, plantilla 0–2 s artículo / hechos / precio + CTA, verificación numérica en 3 cuadros, mejor máscara (BiRefNet) |
| 10-dic 19:12 | release-reviewer | Revisar cambios antes del push | APROBADO con 8 observaciones (documentos que contradecían el código, registro incompleto, mención de otro negocio) | Se corrigieron 7 antes del push. Pendiente: verificar a mano cifras y enlaces de la investigación antes de citarlos en el pitch. |
| 10-dic 19:40 | coordinador | Saúl detectó correo personal como autor en commits | Confirmado en 2 commits. Autor fijado en el repo; regla en AGENTS.md; release-reviewer ahora revisa autor y bloquea | Historial no se reescribe sin autorización de Saúl |
| 10-dic 19:50 | deskathon-judge | Actualizar `docs/deskathon-reglas.md` con lo nuevo del organizador (sin calificar) | Ya hay fuente para requisitos de panel y acciones. Hallazgo: permiso `agent` y `network` no pueden ir en el mismo panel | Ir por +7 (panel); +3 solo si un segundo panel es válido. Preguntar en el canal de dudas |
| 10-dic 20:05 | coordinador | Cerebro: plantilla de anuncio, lugar decidido por el agente, voz del vendedor (problemas 2 y 3 de `vendedor-real` + investigación) | Con la vela: eligió otoño y lo explicó sin jerga; texto con sus palabras; fact-check OK | Falta meter las revisiones al pipeline. Juez y vendedora vuelven a correr cuando eso y el fondo generado estén integrados |
| 10-dic 20:00 | coordinador | Reescribir autor de 2 commits y force push (autorizado por Saúl) | Los 5 commits del repo tienen autor y committer noreply | — |
| 10-dic 20:10 | release-reviewer | Revisar cambios del cerebro antes del push | APROBADO con 3 observaciones menores de documentación | Corregidas antes del push |
| 10-dic 20:25 | investigador (general) | ¿Gemini Transcribe 1 está en Vertex? Precios de audio | Sí está (regiones us/eu). Gemini 4 Hydrogen: US$1.50 entrada / 7.50 salida por millón, 25 tokens por segundo de audio. Precio de Transcribe 1 en Vertex sin fuente | Compararlo en una muestra y no bloquear el avance |
| 10-dic 20:45 | coordinador | Agentes con rol y bitácora; verificador de fidelidad en el pipeline; dictado | Bitácora por corrida; fidelidad mide proporción (pasa en la vela, detecta un video estirado 20%); dictado 3/3 correcto en 5–11 s por ~US$0.003 | Gemini 4 Hydrogen para dictado. Probar con voz real antes de darlo por bueno |
| 10-dic 20:52 | vendedor-real | Revisar video, texto, bitácora, prueba de otoño y dictado | Mejoró: texto con su voz, dictado. Sigue: video beige y mudo; vaso flotando con base mordida (y la bitácora decía «recorte completo»); bitácora con jerga; a Marketplace le faltaba el precio; con dos precios dictados, ¿cuál se publica? | Corregido ya: precio garantizado en la publicación y bitácora honesta sobre el recorte. Pendiente: fondo de otoño en el render, sombra/base, bitácora en lenguaje de vendedora, confirmar precio cuando haya dos |
| 10-dic 20:55 | deskathon-judge | Segunda calificación | 49/110. Señaló que el verificador de fidelidad no bloqueaba la entrega y que `plan.scene` no llega al video | Corregido ya: si un verificador falla, el video no se entrega. Siguiente del cerebro: integrar el fondo generado al render y un caso con audio |
| 10-dic 21:20 | coordinador (papel de video-pipeline) | Integrar el lugar generado al video (mejora 3 del juez, problema 1 de la vendedora) | Agente «escenógrafo» en el pipeline; el video de la vela ya sale en mesa de madera con luces de otoño; fidelidad pasa | Siguiente: base del vaso y sonido. Volver a correr juez y vendedora con este video |
| 10-dic 20:16 | coordinador | Dictado con 4 notas de voz reales de Saúl | 4 de 4 correctas; 5–26 s y US$0.002–0.005 por nota | La voz queda como extra; la entrada principal es chat con opciones (decisión de Saúl) |
| 10-dic 20:30 | investigador (general) | Anuncios con mejor rendimiento, formatos, sonido y UGC con avatar (`docs/investigacion-anuncios.md`) | Fuente con gasto real: Motion (oferta primero y demostración entre los formatos con más aciertos). Música de Meta no se puede incrustar en nuestro MP4. UGC más barato: personajes ya hechos + lip-sync, ~US$0.20–0.70 por clip de 12 s. Nadie elige la plantilla por el usuario | Propuesta a Saúl: 3 plantillas (oferta directa, demostración, presentador con avatar para servicios). Sin decidir |
| 10-dic 20:33 | web-fetch | Verificar en la página de Meta el dato de voz + música | Confirmado: 2.1× de probabilidad de quedar en el 20 % superior de intención de compra; estudio exploratorio de Toluna | Se usa en la sugerencia de música, con la fuente |
| 10-dic 20:50 | coordinador (papel de video-pipeline) | Caso de la Mac desde nota de voz real y primera prueba de presentador con Veo 3.1 | Mac: ~70 s de punta a punta, verificadores OK. Presentador: clip de 8 s con voz en español, frase exacta, 74 s de espera | Saúl revisa el clip; siguiente: personaje fijo y costo real |
| 10-dic 20:55 | investigador (general) + coordinador | Flujo de avatar UGC «personaje primero» | Investigación: imagen con Nano Banana Pro → imagen→video con voz; el modelo que usa el conocido de Saúl sería HappyHorse (Alibaba). Prueba propia: 3 personajes con el mismo molde y la abogada animada con Veo conservando su cara | Seguir con Veo; HappyHorse solo si el español de Veo no convence |
| 10-dic 21:10 | video-pipeline | Que el artículo real no se vea «pegado» (pedido de Saúl al ver la Mac) | Borde limpio, sombra de piso, tinte hacia el lugar, apoyo y escala en la primera escena; fidelidad pasa en Mac y vela. Detectó que la proporción sola no ve un artículo dañado | Integrado. Siguiente: ángulo del lugar según la foto, máscara de la base, segunda medida de fidelidad |
| 10-dic 21:25 | coordinador | Experimento: producto como imagen de estudio (Nano Banana Pro) y avatar sosteniendo la vela | Imagen de estudio: vela y Mac se conservan a simple vista y desaparece el problema del recorte; Veo la anima sin deformarla. Avatar con la vela: creíble pero el vaso cambia de forma | Decisión de Saúl pendiente sobre la regla de fidelidad; antes de adoptar, medir con verificador |
| 10-dic 21:30 | video-pipeline | Temblor del artículo en la primera y última escena (reporte de Saúl) | Causa medida: el zoom redondeaba tamaño y posición a pixeles pares (saltos de ±2 px con retrocesos). Ahora un solo movimiento subpíxel; 0 retrocesos; zoom de 10 % a 6 % | Integrado |
| 10-dic 22:10 | coordinador | Sesión larga sin Saúl: él pidió avanzar todo, con un agente juez calificando cada ronda del lote | Punto de entrada único `src/job.mjs`; llave en memoria de un proceso local (`scripts/dev-key-agent.mjs`, una sola huella) | En paralelo: video-pipeline (imagen de estudio + verificador), presentador para servicios, web + servidor, paneles de Deska, lote de pruebas |
| 11-dic 01:35 | coordinador | Ajuste al plan de la noche (reglas de Saúl) | Detuve al agente de presentador/avatar (fuera del plan); creé `docs/bitacora-noche.md` | Servicios sin foto: decisión de Saúl |
| 11-dic 01:45 | general (lote) | `scripts/eval.mjs` + 7 casos nuevos | 10 casos de producto, comprobaciones deterministas, comparación entre corridas; probado en simulado | Correr el lote real cuando el motor esté estable |
| 11-dic 01:48 | general (Deska) | Dos community panels + validador | Producto con red y 5 acciones locales; pasan `scripts/check-deska.mjs`; sin probar en Deska | Saúl debe cargarlos con «Load a folder»; poner host tras desplegar |
| 11-dic 01:50 | general (web) | Servidor + web de celular | 3 pantallas, cola, WhatsApp, «Cambiar algo», modo simulado; una prueba real lista en 73 s | Falta teléfono real y despliegue |
| 11-dic 01:55 | video-pipeline | Imagen de estudio + verificador «mismo artículo» + respaldo + costos | Vela: clip verificado. Mac: foto de estudio fija (clip descartado por girar la laptop). Raquetas: respaldo. El verificador rechaza el avatar con el vaso cambiado (+14.5 %) | Integrado. Lote real `r1` en curso; después juez-lote |
| 11-dic 02:10 | lote `r1` (scripts/eval.mjs) | 10 casos reales | 8/10 pasan; 171 s mediana; ~US$0.57 por video (estimado) | Pasarlo al juez del lote |
| 11-dic 02:15 | juez-lote | Calificar `r1` | 23.1/30. Foto de estudio 28.3 vs respaldo 19.7. Tres problemas: foto de estudio descartada sin razón, recortes malos entregados, afirmaciones de estado no dichas. Falso positivo del lote en «dos» | Atacar los tres + el falso positivo, de forma general |
| 11-dic 02:15 | pitch-demo | Guion del demo y descripción | `docs/demo-guion.md`, `docs/descripcion-entrega.md`; lista de tomas que Saúl graba | Saúl graba celular, Deska y voz |
| 11-dic 02:45 | video-pipeline | Los cuatro arreglos | Silueta alineada, reintentos, revisión de recorte + foto original, verificador de afirmaciones, números con letra. 2 imágenes, 0 clips | Correr lote `r2` |
| 11-dic 02:50 | coordinador | Despliegue en Railway | Enlace público; prueba real lista en 322 s; encontré que el panel de Deska mandaba `foto_base64` y el servidor leía `foto`: corregido | Panel de Deska apunta al host real |
| 11-dic 03:00 | lote `r2` | 10 casos reales | 10/10 pasan; 212 s mediana; ~US$0.48 (estimado) | Juez del lote sobre `r2` |
| 11-dic 03:10 | juez-lote | Calificar `r2` | 26.2/30 (antes 23.1). Falla grave: en guitarra se publicó una marca que el vendedor no dijo y que no se lee en la foto. Recorte aún «pegado» en 4 casos | Arreglo general: marca/modelo/especificación solo si lo dijo el vendedor |
| 11-dic 03:15 | vendedor-real | Leer la web y dos resultados | Sí mandaría el video de las velas. Se atora con «2 minutos» (son 3 a 5), «agentes», «sin retoques» | Textos corregidos y desplegados |
| 11-dic 03:15 | deskathon-judge | Recalificar | **59/110** (punta a punta 20, agentes 18, consumidor 11, originalidad 9, video 1, Deska 0) | Lo que más suma es de Saúl: grabar demo (+15 a +20) y cargar paneles en Deska (+10). Agente: README, diagrama, descripción, reporte versionado (hecho) |
| 11-dic 11:30 | coordinador | Prueba de Saúl en producción: publicó «Hago envíos» sin que lo dijera | Verificador de afirmaciones ampliado a compromisos (envíos, entrega, pago, garantía, ofertas); lote de solo texto 10/10 (~US$0.84) | Desplegado; código de acceso y dominio propio activados |
| 11-dic 12:15 | coordinador + release-reviewer | Código de acceso: revisar que ninguna ruta gaste sin él | «Cambiar algo» (`/cambio`) no lo pedía: cerrado en servidor, web y panel de Deska. Revisor: APROBADO, solo crear y cambiar gastan y las dos lo exigen | Desplegado; el código va en la descripción del formulario para el jurado |
| 11-dic 12:20 | coordinador + crítico por capturas | Rediseño de la web con referencia Zeely y técnicas del blog de prompting (crítico de contexto limpio, restar) | Crítico: 6.5/10 a la primera versión; correcciones aplicadas | Desplegado (08e80e4) |
| 11-dic 12:35 | calificador web (3 rondas) | Rúbrica de 13 criterios; calificar → mejorar ×3, solo `web/`, modo simulado | 7.7 → 8.9 → 9.0 → 9.0. Falta para 10: voz plural/singular mezclada, encargo junto a cada ejemplo, prueba social (no existe con fuente) | Cambios aceptados; pendientes anotados para Saúl |
| 11-dic 12:38 | agente backend (hallazgos de Codex, bloque 1) | Que los verificadores puedan impedir una entrega: schema local, papel precio/cantidad, cambios acumulados, salidas aprobadas, llave de dueño, respuestas públicas sin diagnósticos | 27 pruebas `node:test` (25 fallaban antes); lote de solo texto real 10/10 (~US$0.85) | Aceptado; bloques 2 y 3 siguen |
| 11-dic 13:20 | agente backend (hallazgos de Codex, bloques 2 y 3) | Fiabilidad, límites de gasto y evidencia: cada hallazgo confirmado contra el código, con prueba que falla antes y pasa después | Cancelación real, guardado atómico, cuota en disco, agente de llave con lista blanca, fidelidad por piezas, evaluación con código de salida, contrato de progreso y llave del dueño en los paneles, `demo:fake`, CI. Sin modelos ni producción | Pendiente de revisión del coordinador; falta lote con modelos antes de desplegar |
