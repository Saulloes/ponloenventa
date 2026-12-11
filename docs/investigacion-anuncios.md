# Investigación: anuncios que rinden → plantillas

Fecha: 10-dic-2026. Complementa `investigacion-herramientas.md` sin repetirlo. Casi todas las cifras vienen de plataformas o proveedores con interés propio. «Sin fuente» = no encontramos respaldo sólido.

## 1. Dónde ver anuncios ganadores

| Fuente | Costo | Métricas | API / export | Uso automatizado |
|---|---|---|---|---|
| **TikTok Creative Center, Top Ads** | Gratis; sin sesión solo 5 anuncios ([ayuda](https://ads.tiktok.com/help/article/how-to-use-the-top-ads-dashboard?lang=en)) | Orden por alcance, CTR, vistas de 2 s y 6 s, CVR, likes; gráfica segundo a segundo. Solo anuncios autorizados por el anunciante ([ayuda](https://ads.tiktok.com/help/article/top-ads?lang=en)) | Sin API oficial encontrada; solo scrapers de terceros ([ejemplo](https://apify.com/lexis-solutions/tiktok-top-ads-scraper)) | Sin fuente; usar a mano |
| **Meta Ad Library** | Gratis | Anuncios comerciales: solo estado activo y fecha de inicio; gasto e impresiones solo en políticos ([Shopify](https://www.shopify.com/blog/ad-library-facebook)) → «días activo» es solo un proxy | API oficial limitada a anuncios políticos/sociales y UE ([resumen de terceros](https://dev.to/odeeb/building-a-facebook-ad-library-scraper-api-limits-and-the-real-approach-3bad)) | Meta prohíbe la recolección automatizada sin permiso ([política](https://developers.facebook.com/docs/development/terms-and-policies/automated-data-collection/)) |
| **Motion** (ahora runneth.com) | De pago; su biblioteca de formatos es pública | Gasto real agregado: 578,750 creativos, 6,015 cuentas, 1,290 M USD en Meta, sep-2025 a ene-2026 ([biblioteca](https://runneth.com/library/formats/)) | Sin fuente | Sin fuente |
| **Foreplay, Minea, AdSpy, BigSpy** | Foreplay desde 59 USD/mes; Minea 49; AdSpy 149; BigSpy 9 ([Creatify](https://creatify.ai/blog/foreplay-pricing-(2026)-plans-credits-and-what-you-ll-actually-pay), [Trendtrack](https://www.trendtrack.io/blog-post/how-much-does-an-ad-spy-tool-cost-per-month)) | Proxies (días activo, interacción); no ven gasto real | Sin fuente | Sin fuente |

**Dataset abierto:** [liangyuch/ttcc-v0_2_0](https://huggingface.co/datasets/liangyuch/ttcc-v0_2_0) en Hugging Face: ~61.8 mil anuncios de Top Ads con `ctr_global`, `cost_bucket`, `percentile_global`, likes y video. Licencia «tiktok-creative-center-research-only»: sirve para estudiar patrones, no para producto. No encontramos otro.

## 2. Formatos que más se repiten entre ganadores

Única fuente con método declarado: Motion. «Ganador» = creativo que gasta ≥ 10× la mediana de su cuenta; «tasa de acierto» = % de creativos del formato que lo logran ([biblioteca](https://runneth.com/library/formats/)). Son marcas que pagan anuncios en Meta, no vendedores particulares.

| Formato | Tasa de acierto | Volumen | ¿Sirve para servicios? |
|---|---|---|---|
| Unboxing | 9.8 % | 2.1 % de los creativos | No |
| Oferta primero (banner de precio/descuento) | 8.6 % | 21.9 % de creativos, 29.3 % del gasto | Sí |
| Demostración (producto en uso) | 8.1 % | 12.6 % | Parcial |
| Testimonio (historia personal) | 6.5 % | 13.3 % | Sí, el más natural |
| Antes y después | Top 10, sin cifra | — | Sí, si hay resultado visible |

**Estructura segundo a segundo:** sin fuente con datos por formato. Las de «Qué proponemos» son síntesis nuestra con las reglas ya documentadas (propuesta en 3 s, 5–10 palabras/s). **Duración ideal:** TikTok dice que no hay número mágico ([ayuda](https://ads.tiktok.com/resources/help/article/creative-best-practices?lang=en)); sin fuente para una cifra.

## 3. Sonido

- **Meta (Reels), estudio exploratorio de Toluna sin tamaño de muestra:** voz + música juntas, 2.1× probabilidad de quedar en el 20 % superior de intención de compra; CTA en pantalla y/o audio, 1.9×; hook con imagen y sonido, 1.5× ([Meta](https://www.facebook.com/business/news/reels-creative-strategies)).
- **TikTok (Kantar, encargado por TikTok):** 88 % dice que el sonido es esencial en TikTok; 73 % «se detendría a mirar» anuncios con audio. Son opiniones, no rendimiento medido ([Social Media Today](https://www.socialmediatoday.com/news/tiktok-shares-new-insights-into-the-importance-of-sound-for-marketing-promo/601569)).
- Compatible con «verse sin sonido»: voz + música + texto que diga lo mismo.

**Música de las plataformas, ¿se puede adjuntar?**
- **Meta Sound Collection:** licencia gratuita, comercial o no, pero solo dentro de productos de Meta; prohíbe usar o distribuir el audio de forma independiente ([términos](https://www.facebook.com/sound/collection/terms)). No podemos incrustarla en nuestro MP4. API: sin fuente.
- **TikTok Commercial Music Library:** gratis para negocios en actividades comerciales de TikTok ([ayuda](https://ads.tiktok.com/help/article/commercial-music-library)). Un tercero afirma adjuntar pistas vía la Business API ([bundle.social](https://bundle.social/tiktok-commercial-music-library)); no verificado con TikTok.
- **Usuario común:** en Estados de WhatsApp puede agregar música del catálogo desde la app (hasta 60 s en video) ([WhatsApp](https://blog.whatsapp.com/add-music-to-your-whatsapp-status)). Reels: igual, dentro de la app. Marketplace: sin fuente.
- Implicación: el video lleva audio propio (voz + música con licencia redistribuible) y sugerimos «agrega una canción desde la app».

## 4. UGC con avatar

**Cómo lo hacen:** TikTok Symphony declara que sus avatares de stock se crean con actores pagados y licenciados para uso comercial, en más de 30 idiomas, y la herramienta es gratuita para anunciantes pero vive dentro de TikTok ([TikTok](https://newsroom.tiktok.com/en-us/announcing-symphony-avatars), [créditos](https://ads.tiktok.com/resources/help/article/about-symphony-credits?lang=en)). Arcads no publica método ni precios; una reseña estima ~11 USD por video ([eesel](https://www.eesel.ai/blog/arcads-ai-pricing)). HeyGen, Synthesia, MakeUGC: proporción grabado/generado, sin fuente.

**Costo por API de un clip de 12 s** (calculado por nosotros con el precio publicado; no incluye voz):

| Vía | Precio publicado | Clip 12 s |
|---|---|---|
| Lip-sync sobre video existente: Kling en fal | 0.014 USD/s, bloques de 5 s ([fal](https://fal.ai/docs/model-api-reference/video-generation-api/kling-video-lipsync)) | ~0.21 USD |
| HeyGen API, Avatar III | ~1 USD/min, saldo mínimo 5 USD ([anam.ai](https://anam.ai/blog/heygen-pricing), fuente secundaria) | ~0.20 USD |
| Hedra Character-3 (foto + audio) | 2.5 ¢/s a 540p, 5 ¢/s a 720p ([Hedra](https://www.hedra.com/models/video/hedra/character-3)) | 0.30–0.60 USD |
| Kling AI Avatar v2 estándar en fal | 0.0562 USD/s ([fal](https://fal.ai/models/fal-ai/kling-video/ai-avatar/v2/standard)) | ~0.67 USD |
| Creatify API, AI Avatar | 5 créditos por 30 s; 500 créditos por 99 USD/mes ([docs](https://docs.creatify.ai/billing)) | ~1 USD + suscripción |
| Captions Mirage | 0.15 USD/s, bloques de 6 s ([docs](https://captions.ai/help/docs/api/pricing)) | 1.80 USD |

D-ID por API y calidad del español de México en cada motor: sin fuente; hay que probar.

**Vía más barata para «avatares ya hechos»:** generar una sola vez 4–6 personajes ficticios (clip base de alguien hablando a cámara) y, por pedido, solo sintetizar la voz y aplicar lip-sync (~0.20 USD) o foto + audio en Hedra (~0.30 USD). Personajes ficticios evitan licenciar la imagen de personas reales; rotular como IA.

## 5. ¿Alguien ya hace «plantillas de anuncios ganadores»?

- **Creatify Ad Clone:** el usuario pega el link de un anuncio que «ya funciona» (o el agente busca anuncios longevos en Meta Ad Library), más su producto; genera una versión propia de ~15 s con el mismo hook, ritmo y CTA. «Ganador» = lleva mucho tiempo activo, sin métrica ([página](https://creatify.ai/features/ad-clone)).
- **Icon:** «clona anuncios ganadores de marcas» desde su Adspy ([página](https://icon.com/products/adspy)).
- Ambas suponen que el usuario sabe elegir el anuncio de referencia. No encontramos una que elija la plantilla por la persona.

## Qué proponemos

Tres plantillas, 9:16, 10–15 s, texto que repite lo que dice la voz:

1. **Oferta directa** (producto o servicio). 0–2 s: artículo o nombre del servicio + precio grande. 2–8 s: dos o tres hechos confirmados, uno por tarjeta. 8–12 s: precio otra vez + «Mándame mensaje». Variantes: precio primero / hecho primero. Insumos: foto (opcional en servicios) y hechos.
2. **Demostración / antes y después** (producto). 0–2 s: pregunta-problema en texto. 2–9 s: el artículo real en contexto, dos tomas. 9–13 s: precio + CTA. Variante: lista de 3 beneficios. Insumos: 1–4 fotos.
3. **Testimonio con avatar** (válida para servicios). 0–3 s: avatar a cámara con el hook («¿Buscas abogado en…?»). 3–10 s: qué ofrece y para quién, con subtítulos palabra por palabra. 10–14 s: tarjeta con contacto y CTA. Variantes: personaje y tono. Regla: el avatar presenta, no finge ser cliente; cero reseñas inventadas.

**Viable en 36 h:** plantillas 1 y 2 sobre el pipeline FFmpeg actual; plantilla 3 con un personaje y una sola API (Hedra o lip-sync en fal); música con licencia; elegir plantilla automáticamente y explicarlo en `decisions`.

**Después:** analizar el dataset de Top Ads (solo investigación); más personajes; medir el rendimiento de nuestros propios videos, único dato válido para vendedores particulares en México.
