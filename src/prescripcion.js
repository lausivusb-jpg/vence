// Prescripción y caducidad: plazos en años, fecha a fecha, con interrupciones (el plazo vuelve
// a empezar), suspensiones (el plazo se detiene) y, cuando la ley lo fija, un tope máximo.

import { sumarDias, diasEntre } from './fechas.js';
import { esInhabil } from './calendario.js';
import { mismoDiaMeses } from './motor.js';

/** Días naturales en que [desde, hasta] se encima con una suspensión. */
function diasEncimados(desde, hasta, s) {
  const a = s.desde > desde ? s.desde : desde;
  const finS = s.hasta ?? '9999-12-31';
  const b = finS < hasta ? finS : hasta;
  return a > b ? 0 : diasEntre(a, b) + 1;
}

/**
 * @param {object} p
 *   inicio        fecha desde la que corre el plazo (p. ej., cuando el crédito pudo exigirse)
 *   anios         años del plazo
 *   interrupciones [{ fecha, motivo }]: cada una hace que el plazo vuelva a empezar desde esa fecha
 *   suspensiones  [{ desde, hasta | null, motivo }]: el plazo no corre esos días
 *   topeAnios     tope del plazo total, contado desde el inicio original (las suspensiones no cuentan)
 *   calendario    para recorrer el vencimiento si cae en día inhábil (opcional)
 *   hoy           para decir si ya se consumó
 */
export function calcularPrescripcion({
  inicio, anios, interrupciones = [], suspensiones = [], topeAnios = null, calendario = null, hoy = null,
  reinicio = 'mismo-dia',
}) {
  const pasos = [{ fecha: inicio, tipo: 'inicio' }];
  let corre = inicio;
  let fin = mismoDiaMeses(corre, anios * 12);
  const ignoradas = [];

  const ordenadas = [...interrupciones].filter((i) => i.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha));
  for (const i of ordenadas) {
    if (i.fecha < corre) {
      ignoradas.push({ ...i, razon: 'es anterior al inicio del plazo' });
      continue;
    }
    // Una interrupción posterior al vencimiento ya no revive el plazo.
    const finConSuspensiones = extender(corre, fin, suspensiones);
    if (i.fecha > finConSuspensiones) {
      ignoradas.push({ ...i, razon: 'llegó cuando el plazo ya se había consumado' });
      continue;
    }
    // La ley no dice si vuelve a correr el mismo día de la interrupción o al día siguiente.
    corre = reinicio === 'dia-siguiente' ? sumarDias(i.fecha, 1) : i.fecha;
    fin = mismoDiaMeses(corre, anios * 12);
    pasos.push({ fecha: i.fecha, tipo: 'interrupcion', motivo: i.motivo });
  }

  const abierta = suspensiones.find((s) => !s.hasta && s.desde <= fin);
  if (abierta) {
    return {
      inicio, corre, fin: null, suspendido: { desde: abierta.desde, motivo: abierta.motivo }, pasos, ignoradas,
      consumada: false,
    };
  }

  const finSinSusp = fin;
  fin = extender(corre, fin, suspensiones);
  const diasSuspendidos = diasEntre(finSinSusp, fin);
  for (const s of suspensiones) {
    const n = diasEncimados(corre, fin, s);
    if (n > 0) pasos.push({ fecha: s.desde, tipo: 'suspension', motivo: s.motivo, hasta: s.hasta, dias: n });
  }

  let topeAplicado = null;
  if (topeAnios) {
    const totalSusp = suspensiones.reduce((n, s) => n + diasEncimados(inicio, '9999-12-30', s), 0);
    const tope = sumarDias(mismoDiaMeses(inicio, topeAnios * 12), totalSusp);
    if (tope < fin) {
      topeAplicado = tope;
      fin = tope;
      pasos.push({ fecha: tope, tipo: 'tope', anios: topeAnios });
    }
  }

  if (calendario) {
    while (esInhabil(fin, calendario, 'seguro')) {
      const siguiente = sumarDias(fin, 1);
      pasos.push({ fecha: siguiente, tipo: 'recorre', desdeFecha: fin });
      fin = siguiente;
    }
  }
  pasos.push({ fecha: fin, tipo: 'fin' });
  pasos.sort((a, b) => a.fecha.localeCompare(b.fecha));

  return {
    inicio,
    corre,
    fin,
    diasSuspendidos,
    topeAplicado,
    pasos,
    ignoradas,
    suspendido: null,
    consumada: hoy ? hoy > fin : null,
    diasRestantes: hoy ? diasEntre(hoy, fin) : null,
  };
}

/** Agrega al vencimiento los días suspendidos dentro del periodo, hasta que ya no cambie. */
function extender(corre, fin, suspensiones) {
  let actual = fin;
  for (let vuelta = 0; vuelta < 50; vuelta += 1) {
    const total = suspensiones.reduce((n, s) => n + (s.hasta ? diasEncimados(corre, actual, s) : 0), 0);
    const nuevo = sumarDias(fin, total);
    if (nuevo === actual) return actual;
    actual = nuevo;
  }
  return actual;
}
