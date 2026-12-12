// Escritura en disco del servidor: atómica (archivo temporal + rename) y en orden.
// Un lector nunca ve un job.json a medias, dos guardados seguidos no se pisan, y un fallo de escritura se informa.
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { writeFile, rename, unlink, readFile } from 'node:fs/promises';

export async function escribirAtomico(file, texto) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  try {
    await writeFile(tmp, texto);
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

// → guardar(file, valor): serializa el valor EN EL MOMENTO de la llamada (una foto fija del estado) y lo escribe después
// de los guardados anteriores del mismo archivo. Devuelve una promesa que siempre resuelve: true si quedó en disco, false si no
// (y entonces llama a onError(file, error)). `errores` cuenta los fallos para /api/health.
export function crearGuardador(onError = () => {}) {
  const colas = new Map();
  const guardar = (file, valor) => {
    let texto;
    try { texto = JSON.stringify(valor); } catch (e) { guardar.errores++; onError(file, e); return Promise.resolve(false); }
    const previa = colas.get(file) || Promise.resolve();
    const tarea = previa.then(() => escribirAtomico(file, texto)).then(() => true, (e) => { guardar.errores++; onError(file, e); return false; });
    colas.set(file, tarea);
    tarea.then(() => { if (colas.get(file) === tarea) colas.delete(file); });
    return tarea;
  };
  guardar.errores = 0;
  return guardar;
}

export async function leerJSON(file, defecto = null) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return defecto; }
}

// Cuota diaria que sobrevive a un reinicio del proceso: se guarda en <DATA_DIR>/cuota.json.
// OJO: es tan duradera como ese disco. En un despliegue sin volumen persistente (Railway sin volumen) el disco se
// estrena en cada despliegue y la cuenta vuelve a cero: ahí el tope real de gasto es el presupuesto/cuota del proveedor.
// El día de la cuota es el de Guadalajara (America/Mexico_City), no el de UTC: con UTC la cuenta se reiniciaba a las 6 de la tarde.
export const diaLocal = (fecha = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);
export async function crearCuota({ file, max, guardar, hoy = () => diaLocal() }) {
  const leida = await leerJSON(file, {});
  let dia = leida && leida.date === hoy() && Number.isInteger(leida.count) ? { date: leida.date, count: leida.count } : { date: hoy(), count: 0 };
  const alDia = () => { if (dia.date !== hoy()) dia = { date: hoy(), count: 0 }; return dia; };
  return {
    agotada: () => alDia().count >= max,
    usados: () => alDia().count,
    fecha: () => alDia().date,
    // Gasta uno. → false si ya no hay. El guardado va en cola; `guardado` permite esperarlo en pruebas.
    gastar() { const d = alDia(); if (d.count >= max) return false; d.count++; this.guardado = guardar(file, { ...d }); return true; },
    guardado: Promise.resolve(true),
  };
}
