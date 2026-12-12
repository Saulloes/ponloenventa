// Identidad del negocio (opcional): nombre y logo que el vendedor da para que el anuncio diga QUIÉN vende.
//   - El nombre es un hecho dicho por el vendedor: el guionista y el director pueden usarlo, y los verificadores no lo rechazan.
//     Sus cifras («Café 1910») y sus palabras («Mi Tiendita», «Tres Marías») valen solo como parte del nombre: no autorizan
//     un precio, una cantidad ni hablar en primera persona.
//   - El logo se usa TAL CUAL (píxeles del vendedor): solo se reduce y se pasa a PNG conservando la transparencia. Ningún modelo lo toca.
//     Una imagen inválida o enorme se ignora con una nota; nunca rompe el video.
import { stat } from 'node:fs/promises';
import path from 'node:path';

export const MAX_NOMBRE = 60;
export const LOGO_FILE = 'negocio-logo.png';
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const LOGO_MAX_PIXELS = 25e6;
const LOGO_FORMATS = new Set(['png', 'jpeg', 'webp']);

// Nombre saneado: una línea, sin caracteres de control ni comillas/llaves que rompan un prompt, máx. 60. '' si no queda nada.
export function cleanNombre(s) {
  return String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\ufeff]/g, ' ').replace(/["“”«»<>{}\[\]`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE).trim();
}

const fold = (ch) => { const x = ch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return x.length === 1 ? x : ch; };
const edge = (c) => !c || !/[a-z0-9ñ]/.test(c);
// Quita el nombre del negocio de un texto (sin distinguir mayúsculas ni acentos, como palabra completa), dejando espacios en su lugar.
// Sirve para revisar el resto: «Café 1910 a 45 pesos» → se revisa «a 45 pesos».
export function sinNombre(text, nombres = []) {
  let t = String(text ?? '');
  for (const nombre of nombres) {
    const needle = [...cleanNombre(nombre)].map(fold).join('');
    if (needle.length < 2) continue;
    const chars = [...t], hay = chars.map(fold);
    for (let i = 0; i + needle.length <= hay.length; i++) {
      if (hay.slice(i, i + needle.length).join('') !== needle || !edge(hay[i - 1]) || !edge(hay[i + needle.length])) continue;
      for (let k = i; k < i + needle.length; k++) chars[k] = ' ';
      i += needle.length - 1;
    }
    t = chars.join('');
  }
  return t;
}
export const tieneNombre = (text, nombre) => !!cleanNombre(nombre) && sinNombre(text, [nombre]) !== String(text ?? '');

// El hecho tal como lo reciben el director y el guionista, y la línea que se añade a «lo que dijo el vendedor» para los revisores.
export const hechoNegocio = (nombre) => `Nombre del negocio (lo escribió el vendedor): ${nombre}`;
export const dichoConNegocio = (sellerText, negocio) => (negocio?.nombre ? `${sellerText || ''}\n\nEl nombre de mi negocio es: ${negocio.nombre}` : sellerText || '');
export const nombresDe = (negocio) => (negocio?.nombre ? [negocio.nombre] : []);

// Entrada de runJob → { nombre, logo: 'negocio-logo.png' | null, notas: [..] }, con el logo ya normalizado dentro de workDir. null si no hay nada.
export async function prepareNegocio(negocio, workDir) {
  if (!negocio || typeof negocio !== 'object') return null;
  const nombre = cleanNombre(negocio.nombre), notas = [];
  let logo = null;
  if (negocio.logoPath) {
    try {
      const st = await stat(negocio.logoPath);
      if (st.size > LOGO_MAX_BYTES) throw new Error('pesa demasiado');
      const { default: sharp } = await import('sharp');
      const meta = await sharp(negocio.logoPath, { limitInputPixels: false }).metadata(); // solo la cabecera: el tope de píxeles va antes de decodificar
      if (!LOGO_FORMATS.has(meta.format)) throw new Error('no es PNG, JPG ni WebP');
      if (!meta.width || !meta.height || meta.width * meta.height > LOGO_MAX_PIXELS) throw new Error('es demasiado grande');
      if (meta.width < 24 || meta.height < 24) throw new Error('es demasiado chico');
      await sharp(negocio.logoPath, { limitInputPixels: LOGO_MAX_PIXELS }).rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 6 }).toFile(path.join(workDir, LOGO_FILE));
      logo = LOGO_FILE;
    } catch (e) {
      if (e?.name === 'AbortError' || e?.code === 'CANCELADO') throw e;
      notas.push(`No usé el logo (${/demasiado|no es PNG/.test(e.message) ? e.message : 'no pude abrir esa imagen'}): el video sale ${nombre ? 'con el nombre del negocio, sin logo' : 'sin logo'}.`);
    }
  }
  if (!nombre && !logo && !notas.length) return null;
  return { nombre, logo, notas };
}
export const logoPathOf = (negocio, workDir) => (negocio?.logo ? path.join(workDir, path.basename(negocio.logo)) : null);
