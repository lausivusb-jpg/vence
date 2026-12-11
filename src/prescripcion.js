// Prescripción y caducidad: plazos en años, fecha a fecha, con interrupciones (el plazo vuelve
// a empezar), suspensiones (el plazo se detiene) y, cuando la ley lo fija, un tope máximo.
//
// Fecha a fecha con la misma regla que el motor de plazos (CFF art. 12 párr. cuarto; Ley Hacendaria
// Municipal de Guanajuato art. 7 párr. cuarto; textos en data/caducidades.json): vence el mismo día del
// año de calendario siguiente y, si ese día no existe (29 de febrero), «el primer día hábil del siguiente
// mes de calendario». Si el último día es inhábil, se prorroga al siguiente día hábil (párrafo quinto).

import { sumarDias, diasEntre } from './fechas.js';
import { esInhabil } from './calendario.js';
import { sumarMesesFechaAFecha } from './motor.js';

// En prescripción la lectura segura es la consumación MÁS TARDÍA, para no alegarla antes de tiempo:
// un día inhábil «por confirmar» también cuenta como inhábil.
const ESCENARIO = 'probable';
const SIN_CALENDARIO = { dias: [] };
const TOPE_VUELTAS = 20000;
const porFecha = (a, b) => a.fecha.localeCompare(b.fecha);

/** El último día del plazo: la misma fecha si es hábil; si no, el siguiente día hábil. */
function recorrer(fecha, cal) {
  let f = fecha;
  for (let vueltas = 0; esInhabil(f, cal, ESCENARIO); vueltas += 1) {
    if (vueltas > TOPE_VUELTAS) throw new Error('No hay día hábil para recorrer el vencimiento.');
    f = sumarDias(f, 1);
  }
  return f;
}

/**
 * Junta las suspensiones que se enciman: el plazo no corre en ninguno de esos días y cada día cuenta
 * una sola vez. Devuelve tramos ordenados y ajenos entre sí (el que no tiene fecha de fin, si lo hay,
 * es el último y absorbe a los que empiezan después) y las suspensiones que terminan antes de empezar.
 */
function fusionar(suspensiones) {
  const invalidas = suspensiones.filter((s) => s?.desde && s.hasta && s.hasta < s.desde);
  const validas = suspensiones
    .filter((s) => s?.desde && !invalidas.includes(s))
    .map((s) => ({ ...s, hasta: s.hasta || null }))
    .sort(porDesde);
  const tramos = [];
  for (const s of validas) {
    const t = tramos[tramos.length - 1];
    if (t && (t.hasta === null || s.desde <= t.hasta)) {
      if (t.hasta !== null && (s.hasta === null || s.hasta > t.hasta)) t.hasta = s.hasta;
      t.partes.push(s);
    } else {
      tramos.push({ desde: s.desde, hasta: s.hasta, partes: [s] });
    }
  }
  for (const t of tramos) t.motivo = [...new Set(t.partes.map((p) => p.motivo).filter(Boolean))].join('; ');
  return { tramos, invalidas };
}

function porDesde(a, b) {
  return a.desde.localeCompare(b.desde);
}

/**
 * Un reloj que corre desde `desde` y, sin suspensiones, vencería en `nominal`. Sólo lo alarga una
 * suspensión que empieza a más tardar en su último día ya recorrido (el mismo límite que se usa para las
 * interrupciones): la que empieza después llegó con el plazo consumado. Devuelve { fin } sin recorrer,
 * o { fin: null, abierta } cuando una suspensión sin fecha de fin lo detuvo; y los tramos que no
 * contaron: los que terminaron antes de que corriera (`antes`) y los que llegaron tarde (`despues`).
 */
function correr(desde, nominal, tramos, cal) {
  let fin = nominal;
  const contados = [];
  const antes = [];
  for (let k = 0; k < tramos.length; k += 1) {
    const t = tramos[k];
    if (t.hasta !== null && t.hasta < desde) {
      antes.push(t);
      continue;
    }
    const empieza = t.desde > desde ? t.desde : desde;
    if (empieza > recorrer(fin, cal)) return { fin, abierta: null, contados, antes, despues: tramos.slice(k) };
    if (t.hasta === null) return { fin: null, abierta: t, contados, antes, despues: [] };
    const dias = diasEntre(empieza, t.hasta) + 1;
    // El vencimiento se mueve los días que duró la suspensión. Si empezó cuando sólo quedaba el día
    // hábil al que se recorre el vencimiento, el plazo no se consuma mientras dure: a lo más pronto,
    // el día siguiente a que termine (lectura de Vence: la consumación más tardía).
    const movido = sumarDias(fin, dias);
    const trasLaSuspension = sumarDias(t.hasta, 1);
    fin = movido > trasLaSuspension ? movido : trasLaSuspension;
    contados.push({ ...t, desde: empieza, desdeRegistrado: t.desde, dias });
  }
  return { fin, abierta: null, contados, antes, despues: [] };
}

/**
 * @param {object} p
 *   inicio         fecha desde la que corre el plazo (p. ej., cuando el crédito pudo exigirse)
 *   anios          años del plazo
 *   interrupciones [{ fecha, motivo }]: cada una hace que el plazo vuelva a empezar desde esa fecha
 *   suspensiones   [{ desde, hasta | null, motivo }]: el plazo no corre esos días (las que se enciman
 *                  cuentan una sola vez)
 *   topeAnios      tope del plazo total, contado desde el inicio original (las suspensiones no cuentan)
 *   calendario     para el primer día hábil del mes siguiente y para recorrer el vencimiento (opcional)
 *   hoy            para decir si ya se consumó
 *   reinicio       'mismo-dia' | 'dia-siguiente': desde cuándo vuelve a correr tras una interrupción
 * Devuelve el fin (ya recorrido) o `suspendido`, la cuenta en `pasos` y lo que no contó, con su razón:
 * `ignoradas` (interrupciones) y `suspensionesIgnoradas`.
 */
export function calcularPrescripcion({
  inicio, anios, interrupciones = [], suspensiones = [], topeAnios = null, calendario = null, hoy = null,
  reinicio = 'mismo-dia',
}) {
  const cal = calendario ?? SIN_CALENDARIO;
  const { tramos, invalidas } = fusionar(suspensiones);
  const vencimiento = (desde, n) => sumarMesesFechaAFecha(desde, n * 12, cal, ESCENARIO);

  // CFF art. 146 párr. quinto: el tope se cuenta desde que el crédito pudo exigirse, las interrupciones
  // no lo alargan y «no se computarán los periodos en los que se encontraba suspendido»: los que corren
  // dentro del tope; una suspensión que empieza ya cumplido el tope no lo alarga.
  const nominalTope = topeAnios ? vencimiento(inicio, topeAnios) : null;
  const tope = topeAnios ? correr(inicio, nominalTope.fecha, tramos, cal) : null;

  // Se consuma con lo que llegue primero: el plazo contado desde la última interrupción, o el tope.
  // Un reloj detenido por una suspensión sin fecha de fin no se consuma.
  const evaluar = (corre) => {
    const nominal = vencimiento(corre, anios);
    const plazo = correr(corre, nominal.fecha, tramos, cal);
    if (tope && tope.fin !== null && (plazo.fin === null || tope.fin < plazo.fin)) {
      return { ...tope, nominal: nominalTope, porTope: true };
    }
    return { ...plazo, nominal, porTope: false };
  };

  const pasos = [{ fecha: inicio, tipo: 'inicio' }];
  const ignoradas = [];
  let corre = inicio;
  let r = evaluar(corre);

  const ordenadas = [...interrupciones].filter((i) => i.fecha).sort(porFecha);
  for (const i of ordenadas) {
    if (i.fecha < corre) {
      ignoradas.push({ ...i, razon: 'es anterior al inicio del plazo' });
      continue;
    }
    // Una interrupción posterior al último día del plazo, ya recorrido como el resultado, no lo revive.
    if (r.fin !== null && i.fecha > recorrer(r.fin, cal)) {
      const razon = r.porTope
        ? `llegó cuando el plazo ya se había consumado por el tope de ${topeAnios} años`
        : 'llegó cuando el plazo ya se había consumado';
      ignoradas.push({ ...i, razon });
      continue;
    }
    // La ley no dice si vuelve a correr el mismo día de la interrupción o al día siguiente.
    corre = reinicio === 'dia-siguiente' ? sumarDias(i.fecha, 1) : i.fecha;
    r = evaluar(corre);
    pasos.push({ fecha: i.fecha, tipo: 'interrupcion', motivo: i.motivo });
  }

  for (const t of r.contados) {
    pasos.push({
      fecha: t.desde, tipo: 'suspension', motivo: t.motivo, hasta: t.hasta, dias: t.dias,
      desdeRegistrado: t.desdeRegistrado, partes: t.partes,
    });
  }

  // Las suspensiones registradas que no movieron la fecha, con la razón, para que no desaparezcan sin aviso.
  const razonAntes = (t) => (t.hasta < inicio
    ? 'terminó antes de que el plazo empezara a correr'
    : 'terminó antes de que el plazo volviera a empezar tras la última interrupción');
  const razonDespues = r.porTope
    ? `empezó cuando el plazo ya se había consumado por el tope de ${topeAnios} años`
    : 'empezó cuando el plazo ya se había consumado';
  const suspensionesIgnoradas = [
    ...invalidas.map((s) => ({ ...s, razon: 'termina antes de empezar' })),
    ...r.antes.flatMap((t) => t.partes.map((s) => ({ ...s, razon: razonAntes(t) }))),
    ...r.despues.flatMap((t) => t.partes.map((s) => ({ ...s, razon: razonDespues }))),
  ];

  if (r.fin === null) {
    const { desde, motivo } = r.abierta;
    pasos.push({ fecha: desde, tipo: 'suspendido', motivo });
    return {
      inicio, corre, fin: null, suspendido: { desde, motivo }, pasos: pasos.sort(porFecha), ignoradas,
      suspensionesIgnoradas, consumada: false, diasSuspendidos: null, topeAplicado: null, diasRestantes: null,
    };
  }

  let fin = r.fin;
  if (r.nominal.prorrogado) {
    // No existe el mismo día en ese mes (29 de febrero): el primer día hábil del mes siguiente.
    pasos.push({ fecha: r.nominal.fecha, tipo: 'prorroga-mes', anios: r.porTope ? topeAnios : anios });
  }
  if (r.porTope) pasos.push({ fecha: fin, tipo: 'tope', anios: topeAnios });
  for (let vueltas = 0; esInhabil(fin, cal, ESCENARIO); vueltas += 1) {
    if (vueltas > TOPE_VUELTAS) throw new Error('No hay día hábil para recorrer el vencimiento.');
    const siguiente = sumarDias(fin, 1);
    pasos.push({ fecha: siguiente, tipo: 'recorre', desdeFecha: fin });
    fin = siguiente;
  }
  pasos.push({ fecha: fin, tipo: 'fin' });
  pasos.sort(porFecha);

  return {
    inicio,
    corre,
    fin,
    diasSuspendidos: r.contados.reduce((n, t) => n + t.dias, 0),
    topeAplicado: r.porTope ? r.fin : null,
    pasos,
    ignoradas,
    suspensionesIgnoradas,
    suspendido: null,
    consumada: hoy ? hoy > fin : null,
    diasRestantes: hoy ? diasEntre(hoy, fin) : null,
  };
}
