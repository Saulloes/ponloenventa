// Reparación al arrancar: videos hechos antes del 12-dic quedaron marcados con píxeles 80:1 (se ven como una raya en Safari de iPhone).
// Se corrige la marca sin recodificar (copia directa, menos de un segundo por video). No toca los que ya están bien.
import { spawn } from 'node:child_process';
import { readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

const ff = (args) => new Promise((res) => { let err = ''; const p = spawn(ffmpegPath, ['-hide_banner', ...args]); p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => res({ code, err })); p.on('error', () => res({ code: 1, err })); });
async function videos(dir, depth = 3) {
  let out = []; let ents = []; try { ents = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.isDirectory() && depth > 0) out = out.concat(await videos(path.join(dir, e.name), depth - 1));
    else if (e.name === 'video.mp4') out.push(path.join(dir, e.name));
  }
  return out;
}
export async function repararVideos(dir) {
  let n = 0;
  for (const f of await videos(dir)) {
    const { err } = await ff(['-i', f]);
    const sar = /\[SAR (\d+):(\d+)/.exec(err);
    if (!sar || sar[1] === sar[2]) continue;
    const tmp = f.replace(/\.mp4$/, '.sar.mp4');
    const r = await ff(['-loglevel', 'error', '-y', '-i', f, '-c', 'copy', '-bsf:v', 'h264_metadata=sample_aspect_ratio=1/1', '-movflags', '+faststart', tmp]);
    if (r.code === 0) { await rename(tmp, f); n++; }
  }
  return n;
}
