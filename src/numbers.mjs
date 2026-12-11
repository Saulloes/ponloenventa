// Números escritos con letra («dos», «veintiséis», «trescientos ochenta», «dos mil ochocientos») → cifras.
// Lo usan el verificador de hechos y el lote de pruebas para tratar igual «dos» y «2». Sin dependencias.
const U = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const T = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const C = { cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900 };
for (const k of Object.keys(C)) if (k.endsWith('os')) C[k.slice(0, -2) + 'as'] = C[k];
const strip = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const kind = (w) => (w in U ? (U[w] < 10 ? 'u' : 'd') : w in T ? 't' : w in C ? 'c' : w === 'mil' ? 'm' : null);

// → [{ value, text }] una entrada por cada número escrito con letra, en orden. «un par» y «par» cuentan como 2.
// Una palabra que no puede seguir a la anterior empieza otro número («dos tres» = 2 y 3; «treinta y cinco» = 35).
export function numberWords(text) {
  const words = strip(text).match(/[a-zñ]+|\d+|[^\sa-zñ\d]/g) || [];
  const out = [];
  let i = 0;
  while (i < words.length) {
    if (words[i] === 'par') { out.push({ value: 2, text: 'par' }); i++; continue; }
    if (!kind(words[i])) { i++; continue; }
    let total = 0, cur = 0, last = null, j = i;
    for (; j < words.length; j++) {
      let w = words[j], k = kind(w);
      if (w === 'y' && last === 't' && kind(words[j + 1]) === 'u') continue; // «treinta y cinco»
      if (!k) break;
      // orden válido dentro de un grupo: centenas → decenas → unidades; «mil» cierra el grupo
      if (k === 'm') { if (last === 'm') break; total += (cur || 1) * 1000; cur = 0; last = 'm'; continue; }
      if (k === 'c' && last && last !== 'm') break;
      if ((k === 't' || k === 'd') && last && last !== 'm' && last !== 'c') break;
      if (k === 'u' && last && last !== 'm' && last !== 'c' && !(last === 't' && words[j - 1] === 'y')) break;
      cur += U[w] ?? T[w] ?? C[w]; last = k === 'd' ? 'u' : k; // 10–29 ya traen su unidad
      if (last === 'u' && k === 'u' && words[j - 1] === 'y') { j++; break; }
    }
    while (words[j - 1] === 'y') j--;
    out.push({ value: total + cur, text: words.slice(i, j).join(' ') });
    i = Math.max(j, i + 1);
  }
  return out;
}
// Solo los valores, como texto («2», «2800»). minimum: descarta los menores (p. ej. 2 para ignorar los artículos «un/una»).
export const wordNumbers = (text, { minimum = 0 } = {}) => numberWords(text).filter((n) => n.value >= minimum).map((n) => String(n.value));
