// Oído del agente: audio del vendedor → texto, con Gemini en Vertex (entiende audio directo).
// Transcribe literal: no corrige el modo de hablar ni completa lo que no se oyó.
import { readFile } from 'node:fs/promises';
import { vfetch, publisherURL } from './vertex.mjs';

const MODEL = process.env.PEV_STT_MODEL || process.env.PEV_MODEL || 'gemini-4-hydrogen';
const MIME = { '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.aac': 'audio/aac' };

export async function transcribe(audioPath, { model = MODEL, loc = 'global' } = {}) {
  const t0 = Date.now();
  const buf = await readFile(audioPath);
  const ext = audioPath.slice(audioPath.lastIndexOf('.')).toLowerCase();
  const j = await vfetch(publisherURL(model, 'generateContent', loc), {
    systemInstruction: { parts: [{ text: 'Transcribes audios de vendedores en español de México, grabados con celular, con ruido de fondo y frases cortadas. Escribe EXACTAMENTE lo que dice la persona, con sus palabras y muletillas. Los precios y cantidades van con cifras ("150 pesos"). Si una parte no se entiende escribe [no se entiende]; nunca la inventes ni la completes. Devuelve solo la transcripción.' }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: MIME[ext] || 'audio/mpeg', data: buf.toString('base64') } }, { text: 'Transcribe este audio.' }] }],
    // «Pensar poco»: transcribir no necesita razonamiento largo (10 s en vez de hasta 34 s). Otros modelos no aceptan el parámetro.
    generationConfig: { temperature: 0, ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) },
  });
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  return { text, model, ms: Date.now() - t0, usage: j.usageMetadata, bytes: buf.length };
}
