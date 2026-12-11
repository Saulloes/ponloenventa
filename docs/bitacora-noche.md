# Bitácora de la noche (11-dic)

Saúl pidió trabajar sin él, con estas reglas: solo lo del plan (nada de experimentos nuevos), orden lote → arreglar lo que más falle → web de celular, con dos precios se publica el primero, 45 min máximo por problema, no correr Veo en bucle, commit y push por bloque con release-reviewer, y las decisiones que son suyas se dejan anotadas.

Las horas son del reloj de la máquina.

## 01:35 — Arranque y ajuste al plan
- Hecho: punto de entrada único `src/job.mjs` (`runJob`); llave de Vertex en memoria de un proceso local con una sola huella (`scripts/dev-key-agent.mjs`), para no depender de Touch ID; agente `juez-lote` definido.
- En curso (agentes en paralelo, archivos separados): video-pipeline (imagen de estudio + verificador «mismo artículo» + respaldo + costos, punto 2 del plan), web + servidor (prioridad 1 del juez), paneles de Deska (prioridad 3), lote de pruebas (`scripts/eval.mjs`, punto 1 del plan).
- Me salí del plan y lo corregí: había lanzado un agente para la plantilla de presentador (avatar para servicios). Con la regla «nada de avatares ni UGC esta noche» lo detuve a los pocos minutos; no dejó código. `runJob` responde con un mensaje claro si llega un encargo sin foto. Queda para decisión de Saúl.
- Orden: Saúl pidió lote primero. El lote y el motor nuevo se están construyendo a la vez; la primera corrida real del lote se hace en cuanto el motor con imagen de estudio esté estable, y de ahí se arregla lo que más falle.
- Clips de Veo generados esta noche hasta ahora: 0 por mí (los agentes reportan los suyos; tope del agente de video: 6 clips de 4 s y 14 imágenes).
- Sigue: esperar reportes, revisar cuadros yo mismo, correr lote + juez-lote.

## 02:05 — Cierre del bloque 1 (motor nuevo, web, Deska, lote)
- Hecho: los cuatro agentes entregaron (detalle en PROJECT-STATE.md, «Noche del 11-dic»). Revisé yo los cuadros de vela y Mac: se ven de anuncio, sin el efecto de «pegado».
- Contra las prioridades del juez: (1) web para celular: existe y corre local; falta enlace público. (2) video demo + descripción: sin empezar. (3) panel Deska: escrito y validado localmente; sin probar en Deska.
- Clips de Veo esta noche: 4 del agente de video (2 Fast, 2 Lite) + 1 de la prueba real de la web = 5. Imágenes: 8 + 1.
- En curso: lote real `r1` (10 casos, hasta 10 clips; una sola pasada, no bucle).
- Sigue: juez-lote sobre `r1` → arreglar lo que más falle → enlace público → guion del demo.
- Tropiezo: el proceso que guarda la llave solo acepta el host global de Vertex; Veo se corre con `PEV_VEO_LOC=global`. No lo reinicio porque pediría otra huella.

## Decisiones que quedan para Saúl
- Plantilla de presentador para servicios (avatar): ¿se retoma? Hoy un encargo sin foto no se atiende.
- Código de acceso en el panel de Deska: sus docs dicen que un panel no debe pedir llaves ni contraseñas; podría objetarse en revisión del Marketplace.
- `/cambio` no pide código de acceso (el id del trabajo es aleatorio y hay tope diario).
