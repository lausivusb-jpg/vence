// Lector de acuerdos sin IA.
// Reconoce las actuaciones más comunes por sus fórmulas, saca la fecha del acuerdo
// (aunque venga en palabras: «a once de diciembre de dos mil veintiséis») y el plazo
// que menciona el propio acuerdo. Devuelve la frase de la que sacó cada cosa.

import { esIsoValida, iso } from './fechas.js';

const SIN_ACENTO = {
  á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u', ñ: 'n',
  Á: 'a', É: 'e', Í: 'i', Ó: 'o', Ú: 'u', Ü: 'u', Ñ: 'n',
};

/** Minúsculas y sin acentos, con la MISMA longitud que el original (para recortar citas). */
export function normalizar(texto) {
  let salida = '';
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (SIN_ACENTO[c]) {
      salida += SIN_ACENTO[c];
    } else {
      const bajo = c.toLowerCase();
      salida += bajo.length === 1 ? bajo : c;
    }
  }
  return salida;
}

const NUMEROS = {
  cero: 0, un: 1, uno: 1, una: 1, primero: 1, primer: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14,
  quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
  veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
};

/** 'treinta y uno' → 31 · 'dos mil veintiseis' → 2026 · '15' → 15. null si no lo entiende. */
export function numeroEnPalabras(texto) {
  const s = normalizar(String(texto)).trim().replace(/\s+/g, ' ');
  if (/^\d+$/.test(s)) return Number(s);
  if (s.includes('mil')) {
    const [antes, despues] = s.split('mil');
    const miles = antes.trim() ? numeroEnPalabras(antes) : 1;
    const resto = despues.trim() ? numeroEnPalabras(despues) : 0;
    return miles === null || resto === null ? null : miles * 1000 + resto;
  }
  let total = 0;
  for (const parte of s.split(' y ')) {
    const n = NUMEROS[parte.trim()];
    if (n === undefined) return null;
    total += n;
  }
  return total;
}

const MESES = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};
const PALABRA_NUM = '(?:\\d{1,2}|[a-z]+(?: y [a-z]+)?)';
const ANIO = '(?:\\d{4}|dos mil(?: [a-z]+){0,3})';
const RE_FECHA = new RegExp(
  `(${PALABRA_NUM}) de (${Object.keys(MESES).join('|')}) del? (?:ano )?(${ANIO})`, 'g',
);

/** Todas las fechas que aparecen en el texto, en orden, como 'AAAA-MM-DD'. */
export function fechasEnTexto(texto) {
  const n = normalizar(texto);
  const fechas = [];
  for (const m of n.matchAll(RE_FECHA)) {
    const dia = numeroEnPalabras(m[1]);
    const anio = numeroEnPalabras(m[3].replace(/\s+(?:se|en|el|la|que|por|para|con|y)$/, ''));
    if (dia === null || anio === null) continue;
    const f = iso(anio, MESES[m[2]], dia);
    if (esIsoValida(f)) fechas.push({ fecha: f, indice: m.index, texto: texto.slice(m.index, m.index + m[0].length) });
  }
  return fechas;
}

// Fórmulas, de la más específica a la más general.
const ACTUACIONES = [
  {
    id: 'sentencia',
    etiqueta: 'Sentencia',
    patrones: [/se dicta sentencia/, /puntos? resolutivos?/, /r ?e ?s ?u ?e ?l ?v ?e ?:/, /la justicia de la union (?:no )?ampara (?:y|ni) protege/, /se sobresee en el juicio/],
  },
  {
    id: 'alegatos',
    etiqueta: 'Plazo para alegatos',
    patrones: [/(?:formul|present|rend)\w* (?:sus |los )?alegatos/, /para (?:que formulen )?alegatos/, /alegatos por escrito/],
  },
  {
    id: 'cierre',
    etiqueta: 'Cierre de instrucción',
    patrones: [/se declara cerrada la instruccion/, /cierre de (?:la )?instruccion/],
  },
  {
    id: 'contestacion-ampliacion',
    etiqueta: 'Contestación admitida: corre la ampliación',
    requiere: [/contestacion/, /amplia(?:r|cion)/],
    patrones: [/amplia(?:r|cion)\w*(?: de)? (?:su |la )?demanda/],
  },
  {
    id: 'contestacion',
    etiqueta: 'Contestación de demanda',
    patrones: [/(?:produciendo|formulando|dando) contestacion/, /por contestada la demanda/, /contestacion a la demanda/],
  },
  {
    id: 'desechamiento',
    etiqueta: 'Desechamiento de la demanda',
    patrones: [/se desecha (?:de plano )?(?:la )?demanda/],
  },
  {
    id: 'admision',
    etiqueta: 'Admisión de la demanda',
    patrones: [/se admite (?:a tramite )?(?:la )?demanda/, /se admite a tramite/, /admitase (?:la )?demanda/],
  },
  {
    id: 'suspension-definitiva',
    etiqueta: 'Resolución sobre la suspensión definitiva',
    patrones: [/suspension definitiva/],
  },
  {
    id: 'suspension-provisional',
    etiqueta: 'Resolución sobre la suspensión provisional',
    patrones: [/se (?:concede|niega) la suspension provisional/, /suspension provisional/],
  },
  {
    id: 'prevencion',
    etiqueta: 'Prevención o requerimiento',
    patrones: [/se (?:le )?previene/, /se (?:le )?requiere/, /apercibid[oa]/],
  },
];

const RE_PLAZO = /(?:termino|plazo)(?: legal)? de (\d{1,3}|[a-z]+(?: y [a-z]+)?) dias(?: (habiles|naturales))?/;

function fraseAlrededor(original, inicio, fin) {
  const corte = /[.;\n]/;
  let a = inicio;
  while (a > 0 && !corte.test(original[a - 1])) a -= 1;
  let b = fin;
  while (b < original.length && !corte.test(original[b])) b += 1;
  let frase = original.slice(a, b + 1).replace(/\s+/g, ' ').trim();
  if (frase.length > 320) frase = `${frase.slice(0, 317)}…`;
  return frase;
}

export function leerAcuerdo(texto) {
  const original = String(texto ?? '');
  const n = normalizar(original);
  const resultado = {
    actuacion: 'desconocida',
    etiqueta: 'No reconocí la actuación',
    cita: null,
    fechaAcuerdo: null,
    citaFecha: null,
    plazoEnTexto: null,
    confianza: 'baja',
    motor: 'reglas',
  };
  if (!n.trim()) return resultado;

  for (const a of ACTUACIONES) {
    if (a.requiere && !a.requiere.every((r) => r.test(n))) continue;
    const coincidencia = a.patrones.map((p) => p.exec(n)).find(Boolean);
    if (!coincidencia) continue;
    resultado.actuacion = a.id;
    resultado.etiqueta = a.etiqueta;
    resultado.cita = fraseAlrededor(original, coincidencia.index, coincidencia.index + coincidencia[0].length);
    break;
  }

  // Fecha del acuerdo: la que va precedida de «a» en el encabezado; si no, la primera.
  const fechas = fechasEnTexto(original);
  const encabezado = fechas.find((f) => f.indice < 400 && /\ba\s*$/.test(n.slice(Math.max(0, f.indice - 4), f.indice)));
  const elegida = encabezado ?? fechas[0];
  if (elegida) {
    resultado.fechaAcuerdo = elegida.fecha;
    resultado.citaFecha = elegida.texto;
  }

  const plazo = RE_PLAZO.exec(n);
  if (plazo) {
    const dias = numeroEnPalabras(plazo[1]);
    if (dias) {
      resultado.plazoEnTexto = {
        dias,
        tipoDias: plazo[2] === 'naturales' ? 'naturales' : plazo[2] === 'habiles' ? 'habiles' : null,
        cita: fraseAlrededor(original, plazo.index, plazo.index + plazo[0].length),
      };
    }
  }

  if (resultado.actuacion !== 'desconocida') {
    resultado.confianza = resultado.fechaAcuerdo ? 'alta' : 'media';
  }
  return resultado;
}
