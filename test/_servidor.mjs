// Servidor real en modo simulado para pruebas (PEV_FAKE=1): datos ficticios en directorios temporales, sin proveedores.
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const puertoLibre = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

// Resultado ficticio con una bitácora variada: notas que el servidor resume, una con detalle y una que no pasó.
export async function resultadoSimulado() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'pev-simulado-'));
  await writeFile(path.join(base, 'video.mp4'), Buffer.from('video ficticio de prueba'));
  await sharp({ create: { width: 90, height: 160, channels: 3, background: '#335577' } }).jpeg().toFile(path.join(base, 'video.jpg'));
  await writeFile(path.join(base, 'publicacion.txt'), 'Velas de soya\n\nEn $500.\n');
  await writeFile(path.join(base, 'result.json'), JSON.stringify({
    entregable: true, sugerencias: [{ tip: 'Di dónde entregas', why: 'Es lo primero que preguntan.' }], facts: ['Precio: $500'],
    plan: { listing: { marketplace_title: 'Velas de soya', marketplace_description: 'En $500.', whatsapp_message: 'Vendo velas en $500.' }, decisions: ['Puse el precio al final.'] },
    fact_check: { ok: true, problems: [] }, fidelity: { ok: true }, video: { path: path.join(base, 'video.mp4'), duration: 6, width: 1080, height: 1920 }, trace: [],
    bitacora: [
      { agente: 'analista', rol: 'Analista: mira la foto', hizo: 'Vi: tres velas color crema. El vendedor dijo 2 hechos.', porque: 'Para encuadrar.' },
      { agente: 'hechos', rol: 'Verificador de hechos: revisa cifras', hizo: 'Todas las cifras están en lo que dijo el vendedor.', porque: 'Regla.', ok: true },
      { agente: 'estudio', rol: 'Fotógrafo de estudio: rehace la foto', hizo: 'No pude hacer la foto de estudio (intento 1).', porque: 'Motivo: proveedor ocupado', ok: false },
      { agente: 'render', rol: 'Render: arma el video', hizo: 'Video de 6.0 s.', porque: 'Determinista.' },
    ],
  }));
  const foto = 'data:image/jpeg;base64,' + (await sharp({ create: { width: 320, height: 320, channels: 3, background: '#aa8844' } }).jpeg().toBuffer()).toString('base64');
  return { base, foto };
}

// `base`: carpeta de un resultado guardado (PEV_FAKE_DIR). Sin ella, el servidor reproduce su ejemplo de la plantilla con personaje.
export async function levantar(base, extra = {}) {
  const port = await puertoLibre(), data = await mkdtemp(path.join(os.tmpdir(), 'pev-datos-'));
  const env = { PATH: process.env.PATH, PORT: String(port), DATA_DIR: data, PEV_FAKE: '1', ...(base ? { PEV_FAKE_DIR: base } : {}), PEV_FAKE_MS: '800', PEV_MAX_JOBS_PER_DAY: '500', PEV_CONCURRENCY: '4', ...extra };
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], { env, stdio: 'ignore' });
  const s = { url: `http://127.0.0.1:${port}`, data, proc, port };
  for (let i = 0; i < 100; i++) { try { if ((await fetch(s.url + '/api/health')).ok) return s; } catch { /* aún no escucha */ } await espera(100); }
  proc.kill('SIGKILL');
  throw new Error('el servidor de prueba no arrancó');
}
