// Fechas como cadenas 'AAAA-MM-DD'. Toda la aritmética se hace en UTC
// para que el resultado no dependa de la zona horaria de quien lo corre.

const MS_DIA = 86400000;

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function aFecha(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

export function aIso(fecha) {
  return fecha.toISOString().slice(0, 10);
}

export function esIsoValida(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return aIso(aFecha(iso)) === iso;
}

export function sumarDias(iso, n) {
  return aIso(new Date(aFecha(iso).getTime() + n * MS_DIA));
}

/** 0 = domingo … 6 = sábado */
export function diaSemana(iso) {
  return aFecha(iso).getUTCDay();
}

export function diasEntre(desde, hasta) {
  return Math.round((aFecha(hasta) - aFecha(desde)) / MS_DIA);
}

export function iso(anio, mes, dia) {
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** El n-ésimo día de la semana de un mes (p. ej., el tercer lunes de marzo). mes: 1-12. */
export function enesimoDiaSemana(anio, mes, diaSem, n) {
  const primero = new Date(Date.UTC(anio, mes - 1, 1));
  const desfase = (diaSem - primero.getUTCDay() + 7) % 7;
  return aIso(new Date(Date.UTC(anio, mes - 1, 1 + desfase + (n - 1) * 7)));
}

/** Domingo de Pascua (algoritmo gregoriano anónimo de Meeus, Jones y Butcher). */
export function domingoDePascua(anio) {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(anio, mes, dia);
}

export function nombreDia(isoFecha) {
  return DIAS[diaSemana(isoFecha)];
}

/** 'viernes 11 de diciembre de 2026' */
export function fechaLarga(isoFecha) {
  const f = aFecha(isoFecha);
  return `${DIAS[f.getUTCDay()]} ${f.getUTCDate()} de ${MESES[f.getUTCMonth()]} de ${f.getUTCFullYear()}`;
}

/** '11 dic 2026' */
export function fechaCorta(isoFecha) {
  const f = aFecha(isoFecha);
  return `${f.getUTCDate()} ${MESES_CORTOS[f.getUTCMonth()]} ${f.getUTCFullYear()}`;
}

/** 'vie 11 dic' */
export function fechaMini(isoFecha) {
  const f = aFecha(isoFecha);
  return `${DIAS[f.getUTCDay()].slice(0, 3)} ${f.getUTCDate()} ${MESES_CORTOS[f.getUTCMonth()]}`;
}

/** La fecha de hoy en la zona horaria indicada (por defecto, centro de México). */
export function hoyIso(zona = 'America/Mexico_City', ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ahora);
}

export { MESES };
