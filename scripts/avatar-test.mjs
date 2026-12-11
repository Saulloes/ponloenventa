// Prueba de la plantilla «presentador»: un personaje FICTICIO dice una frase a cámara (para servicios, sin foto de producto).
// node --env-file=.env scripts/avatar-test.mjs [--tier fast|lite|standard]
import { mkdir } from 'node:fs/promises';
import { animate } from '../src/veo.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const tier = arg('tier', 'fast');
const frase = arg('frase', '¿Problemas con tu contrato de renta? Soy abogada, te asesoro por WhatsApp. La primera consulta es gratis.');
const prompt = `Vertical selfie-style UGC video, handheld phone look, natural daylight. A fictional Mexican woman in her late thirties, lawyer, wearing a navy blazer, sitting in a small tidy office with a bookshelf softly out of focus. She looks straight at the camera and says in Mexican Spanish, in a warm, confident and natural tone: "${frase}" She gestures lightly with one hand. No on-screen text, no subtitles, no logos, no music.`;
await mkdir('out/avatar', { recursive: true });
const r = await animate({ tier, seconds: 8, prompt, outPath: `out/avatar/presentadora-${tier}.mp4`, audio: true, people: true, negative: 'subtitles, captions, on-screen text, logo, watermark, music' });
console.log(JSON.stringify({ ...r, segundos_espera: (r.ms / 1000).toFixed(1) }, null, 2));
