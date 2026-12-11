# Investigación: herramientas «foto/link de producto → video anuncio»

Fecha: 10-dic-2026. Fuentes públicas (páginas de producto, docs, blogs, repos). Casi todo lo comercial es marketing del proveedor: donde no hay detalle técnico dice **no público**.

## 1. Herramientas comerciales

| Herramienta | Pipeline visible | Cómo cuidan el producto | Pide al usuario |
|---|---|---|---|
| **Creatify** (URL→video) | `POST /links` raspa título, descripción, imágenes, reseñas, logo, resumen y audiencias sugeridas → el usuario puede curar medios → `link_to_videos` con `visual_style`, `script_style`, `aspect_ratio 9x16`, `video_length`, `target_platform` → render. Flags `no_cta`, `no_caption`, `no_stock_broll`. [docs](https://docs.creatify.ai/api-documentation/url-to-video/link-to-video) | Usa las imágenes raspadas como material; mecanismo **no público** | URL, avatar/voz opcional |
| **Creatify Agent, modos Auto y «Flow»** | Auto: raspa, revisa anuncios de competidores, arma storyboard, entrega 5 escenas con música y explica hook, personas y tomas. Flow: lienzo de nodos; muestra el plan hook→CTA y pide confirmar antes de generar. [blog](https://creatify.ai/blog/how-to-use-creatifys-agent-to-build-ads-that-actually-convert) | **No público** | URL + prompt corto |
| **Pippit / CapCut Commerce** | Link (Shopify, Amazon, TikTok Shop) → importa datos e imágenes → tipo de video, avatar, voz, idioma, formato → «Quick Edit» → exportar. [guía](https://www.pippit.ai/blog/e-commerce/how-to-turn-shopify-product-links-into-video-ads) | **No público** | Link |
| **Photoroom** | Recorte → fondo generado → animación con movimiento elegido de una lista; hasta 4 fotos de ángulos. [video](https://www.photoroom.com/tools/video-generator) | Su modelo de fondos hace *outpainting* con máscara rígida: «no puede extender nada desde dentro de la máscara» ([post](https://www.photoroom.com/inside-photoroom/photoroom-foundation-diffusion-model)). «Fidelity Layer»: entender → generar → inspeccionar con VLM propio → corregir región o regenerar → verificar ([post](https://www.photoroom.com/blog/introducing-photoroom-fidelity-layer-for-image-editing)) | 1 foto |
| **Topview** (Product Avatar / AnyShoot) | Plantilla de avatar → sube producto → lo coloca a mano y ajusta máscara → 3 previas. [guía](https://www.topview.ai/guides/product-avatar) | Admite «menos precisión en forma y tamaño» en modo estándar ([guía](https://www.topview.ai/guides/how-to-use-product-anyshoot)) | Foto + posición |
| **Pebblely / Flair** | Recorte automático (con pincel de corrección) → fondo por descripción → sombras y reflejos generados. [Pebblely](https://pebblely.com/blog/create-product-images-with-ai/) | Preservación a nivel píxel **no público** | Foto + tema |
| **Arcads** | El usuario trae el guion (hook, cuerpo, CTA); actores IA lo dicen. [reseña](https://www.eesel.ai/blog/arcads-ai) | No aplica (centrado en actor) | Guion |

**La que empieza con «Flow…»**: no hay una identificación segura. Candidatas: el **modo Flow de Creatify Agent** (arriba), **FlowVideo.ai** (generador de anuncios desde URL; su página no se pudo leer, respondió 402) y **Flow de Google** (herramienta de cine sobre Veo, no de anuncios). Icon, AdCreative y Claid: no revisadas a fondo.

Dato clave: Photoroom mide que su mejor modelo base conserva el producto completo solo en **29.0 %** de 850 productos; con verificación y corrección sube a **38.2 %**. Ni el líder del sector logra fidelidad pidiéndosela al modelo.

## 2. Repos abiertos

| Repo | Licencia | Qué nos sirve |
|---|---|---|
| [danielgatis/rembg](https://github.com/danielgatis/rembg) | MIT | Recorte local |
| [ZhengPeng7/BiRefNet](https://github.com/ZhengPeng7/BiRefNet) | MIT | Máscara de borde fino (vidrio, mecha) |
| [yahoo/photo-background-generation](https://github.com/yahoo/photo-background-generation) | Apache-2.0 | ControlNet de inpainting que evita la «expansión del objeto» (el mismo defecto que vimos con el vaso) |
| [lllyasviel/IC-Light](https://github.com/lllyasviel/IC-Light) | Apache-2.0 (código); pesos v1 OpenRAIL-M, v2 no abiertos según [wiki](https://comfyui-wiki.com/en/models/ic-light) | Reiluminar el recorte para que cuadre con el fondo. Ojo: altera píxeles del artículo; choca con nuestra regla salvo como sombra/luz ambiental |
| [meap158/ComfyUI-Background-Replacement](https://github.com/meap158/ComfyUI-Background-Replacement) | MIT | Flujo de referencia recorte → fondo |
| [Vincentwei1021/video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) | Apache-2.0 | «Recetas de toma» para promos (ideas de movimiento y ritmo) |
| [remotion-dev/template-prompt-to-video](https://github.com/remotion-dev/template-prompt-to-video) | Sin licencia declarada; Remotion tiene licencia propia | Solo referencia; seguimos con FFmpeg |

Técnica descrita en [Hugging Face](https://huggingface.co/blog/OzzyGT/diffusers-image-compositing): pegar el recorte sobre el fondo y armonizar con img2img de baja fuerza. No pega los píxeles originales de vuelta; nosotros sí debemos hacerlo.

## 3. Estructura del anuncio (con fuente)

- **Producto en los primeros 2 s**: ROI 2.3× mayor. **Diseñado para verse sin sonido**: 4.8×. **Optimizado para móvil**: 1.9×. Producto en contexto de uso: +26 %. Estudio Meta + Analytic Partners, más de 500 anuncios y 70 campañas; citado por [Social Media Today, 14-dic-2022](https://www.socialmediatoday.com/news/Meta-Shares-Key-Video-Ad-Tips/638814/). Son campañas de marca pagadas, no publicaciones de Marketplace.
- **Orden hook → puntos de venta → CTA claro**; propuesta en los primeros 3 s, hook en los primeros 6 s; 9:16, mínimo 720p, zona segura; **5–10 palabras por segundo** de texto. [TikTok, ayuda oficial](https://ads.tiktok.com/help/article/creative-best-practices?lang=en) (recomendaciones sin cifras de resultado).
- «90 % del recuerdo se captura en 6 s»: viene de [Creative Codes de TikTok](https://www.tiktok.com/business/en/creative-codes), dato del propio proveedor.
- **Sin fuente sólida**: «85 % se ve sin sonido», duración ideal exacta, y cualquier cifra para Marketplace o estados de WhatsApp. No encontramos datos para México ni para venta entre particulares.

## 4. Que el modelo de video no deforme el artículo

- **Generar solo el entorno y componer el artículo aprobado encima**; texto, precio y logos se agregan después, nunca dentro de la generación. [Magic Hour](https://magichour.ai/blog/how-to-keep-products-consistent-in-ai-videos)
- **Artículo quieto; se mueve cámara, luz o fondo.** Un solo movimiento por toma, clips cortos.
- **Primer + último fotograma** (Veo 3.1 lo admite en Vertex: [docs](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/video/generate-videos-from-first-and-last-frames)). Aviso: los extremos pueden verse bien y el medio derivar.
- **Revisión por fotogramas** al inicio, medio y final contra la foto: forma, etiqueta, color, número de piezas. Rechazar si cambia algo.
- Investigación: [ConsID-Gen](https://arxiv.org/abs/2602.10113) usa vistas auxiliares; sin código utilizable hoy.

## Qué adoptamos (36 horas, por impacto/esfuerzo)

1. **Veo solo para el fondo, artículo real compuesto encima con FFmpeg.** Fondo vacío (superficie, luz, partículas) con cámara casi fija; nuestro recorte encima con movimiento propio y sombra de contacto. Fidelidad por construcción.
2. **Plantilla fija de escenas**: 0–2 s artículo grande + qué es; 2–6 s uno o dos hechos; cierre con precio y «Mándame mensaje». Texto legible sin sonido, ≤ 10 palabras por segundo, dentro de zona segura.
3. **Verificación automática numérica** en 3 fotogramas (proporción, IoU de la máscara, color medio) antes de aceptar cualquier clip generado; si falla, video base. El juez LLM solo acompaña.
4. **Mejor máscara** (BiRefNet o rembg con modelo BiRefNet) y borde inferior corregido: el recorte es lo que más se nota.
5. **Explicar el plan como Creatify Agent**: mostrar al vendedor hook, escenas y por qué, usando nuestro `decisions`. Sirve también para el video demo frente a «Veo directo».
