// Motor de plazos: calcula el vencimiento y deja la cuenta día por día.
//
// computo (lo fija la ley del procedimiento y la forma de notificación):
//   surte: 'mismo-dia' | 'dia-siguiente' | 'dia-habil-siguiente'
//          o { seguro, probable } cuando la ley admite dos lecturas; el escenario seguro
//          usa la que da la fecha más temprana.
//   corre: 'dia-siguiente' (por defecto) | 'mismo-dia' (p. ej., «a partir del día de su entrada en vigor»)
// plazo (lo fija cada actuación):
//   { dias, tipoDias: 'habiles' | 'naturales' | 'meses' | 'anios', recorreSiVenceInhabil }
// variables del asunto:
//   suspensiones: [{ desde, hasta | null, motivo, cita, topeDias }]  días en que el plazo no corre
//   modificadores: [{ nombre, multiplicar, estado }]                  p. ej., el plazo doble

import { sumarDias, iso, aFecha } from './fechas.js';
import { esInhabil, motivosQueCuentan } from './calendario.js';

const LEJANO = '9999-12-31';
const HABILES_PARA_SURTIR = {
  'dia-habil-siguiente': 1,
  'segundo-dia-habil-siguiente': 2,
  'tercer-dia-habil-siguiente': 3,
};
const TOPE_ITERACIONES = 20000;

function lecturaDeSurte(computo, escenario) {
  const s = computo.surte;
  if (typeof s === 'string') return s;
  return escenario === 'probable' ? s.probable : s.seguro;
}

/** El mismo día, n meses después; si no existe, el último día de ese mes. */
export function mismoDiaMeses(desde, meses) {
  const [a, m, d] = desde.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(na, nm, 0)).getUTCDate();
  return iso(na, nm, Math.min(d, ultimo));
}

/** Las suspensiones del plazo se suman al calendario como periodos en que no corre. */
export function conSuspensiones(calendario, suspensiones = []) {
  if (!suspensiones.length) return calendario;
  const extra = suspensiones.map((s) => {
    let hasta = s.hasta || LEJANO;
    if (s.topeDias && s.desde) {
      const tope = sumarDias(s.desde, s.topeDias - 1);
      if (tope < hasta) hasta = tope;
    }
    if (s.topeMeses && s.desde) {
      // «hasta un año»: termina la víspera del mismo día del año siguiente.
      const tope = sumarDias(mismoDiaMeses(s.desde, s.topeMeses), -1);
      if (tope < hasta) hasta = tope;
    }
    return {
      tipo: 'rango',
      desde: s.desde,
      hasta,
      motivo: `Plazo suspendido: ${s.motivo}`,
      estado: 'verificado',
      clase: 'suspension',
      abierta: hasta === LEJANO,
      cita: s.cita ?? null,
    };
  });
  return { ...calendario, dias: [...calendario.dias, ...extra] };
}

/** Plazos por mes o por año: vencen el mismo día del mes o año posterior a aquel en que se iniciaron.
 *  Si ese día no existe, se prorroga al primer día hábil del mes siguiente. */
export function sumarMesesFechaAFecha(inicio, meses, calendario, escenario = 'seguro') {
  const [a, m, d] = inicio.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(na, nm, 0)).getUTCDate();
  if (d <= ultimo) return { fecha: iso(na, nm, d), prorrogado: false };
  let f = nm === 12 ? iso(na + 1, 1, 1) : iso(na, nm + 1, 1);
  while (esInhabil(f, calendario, escenario)) f = sumarDias(f, 1);
  return { fecha: f, prorrogado: true };
}

export function calcularPlazo({
  notificacion, plazo, computo, calendario, escenario = 'seguro', suspensiones = [], modificadores = [],
}) {
  if (!plazo || !Number.isInteger(plazo.dias) || plazo.dias < 1) {
    throw new Error('El plazo necesita un número entero mayor que cero.');
  }
  const aplicados = modificadores.filter((m) => m.estado === 'verificado' || escenario === 'probable');
  // Cuando la ley admite dos lecturas del número o del tipo de días, el escenario probable usa la otra.
  const diasBase = escenario === 'probable' && plazo.diasProbable ? plazo.diasProbable : plazo.dias;
  plazo = { ...plazo, tipoDias: escenario === 'probable' && plazo.tipoProbable ? plazo.tipoProbable : plazo.tipoDias };
  const dias = aplicados.reduce((n, m) => (m.multiplicar ? n * m.multiplicar : n), diasBase);

  const cal = conSuspensiones(calendario, suspensiones);
  const inhabil = (f) => esInhabil(f, cal, escenario);
  const motivos = (f) => motivosQueCuentan(f, cal, escenario);
  const pasos = [];
  const avisos = [];
  const base = {
    escenario, notificacion, dias, diasBase: plazo.dias, tipoDias: plazo.tipoDias, modificadores: aplicados, pasos, avisos,
  };

  if (esInhabil(notificacion, calendario, escenario)) {
    avisos.push('La notificación está fechada en un día inhábil: revisa si es válida y desde cuándo surte efectos.');
  }
  pasos.push({ fecha: notificacion, tipo: 'notificacion', motivos: motivos(notificacion) });

  // 1. ¿Cuándo surte efectos?
  const lectura = lecturaDeSurte(computo, escenario);
  let surte;
  if (lectura === 'mismo-dia') {
    surte = notificacion;
  } else if (lectura === 'dia-siguiente') {
    surte = sumarDias(notificacion, 1);
  } else if (HABILES_PARA_SURTIR[lectura]) {
    // Surte el primer, segundo o tercer día hábil siguiente a la notificación.
    const n = HABILES_PARA_SURTIR[lectura];
    let f = notificacion;
    let habiles = 0;
    let vueltas = 0;
    while (habiles < n) {
      f = sumarDias(f, 1);
      if (inhabil(f)) {
        const m = motivos(f);
        if (m.some((x) => x.abierta)) return { ...base, surte: null, suspendido: { desde: f, corridos: 0, faltan: dias } };
        pasos.push({ fecha: f, tipo: 'inhabil', fase: 'surte', motivos: m });
      } else {
        habiles += 1;
        if (habiles < n) pasos.push({ fecha: f, tipo: 'espera-surte', n: habiles });
      }
      if (++vueltas > TOPE_ITERACIONES) throw new Error('El calendario no deja ningún día hábil.');
    }
    surte = f;
  } else if (lectura === 'mismo-dia-o-habil-siguiente') {
    // Surte el mismo día si es hábil; si es inhábil, el día hábil siguiente.
    let f = notificacion;
    let vueltas = 0;
    while (inhabil(f)) {
      if (f !== notificacion) pasos.push({ fecha: f, tipo: 'inhabil', fase: 'surte', motivos: motivos(f) });
      f = sumarDias(f, 1);
      if (++vueltas > TOPE_ITERACIONES) throw new Error('El calendario no deja ningún día hábil.');
    }
    surte = f;
  } else {
    throw new Error(`Regla de «surte efectos» desconocida: ${lectura}`);
  }
  if (surte !== notificacion) pasos.push({ fecha: surte, tipo: 'surte', motivos: motivos(surte) });
  else pasos[0].tambienSurte = true;

  // 2. Corre desde el día siguiente (o desde el mismo día, si la ley lo dice).
  let f = computo.corre === 'mismo-dia' ? surte : sumarDias(surte, 1);
  let inicio = null;
  let vence = null;

  if (plazo.tipoDias === 'habiles') {
    let contados = 0;
    let vueltas = 0;
    while (contados < dias) {
      if (inhabil(f)) {
        const m = motivos(f);
        if (m.some((x) => x.abierta)) {
          return { ...base, surte, lecturaSurte: lectura, inicio, suspendido: { desde: f, corridos: contados, faltan: dias - contados } };
        }
        pasos.push({ fecha: f, tipo: 'inhabil', motivos: m });
      } else {
        contados += 1;
        inicio ??= f;
        vence = f;
        pasos.push({ fecha: f, tipo: 'corre', n: contados });
      }
      f = sumarDias(f, 1);
      if (++vueltas > TOPE_ITERACIONES) throw new Error('El plazo no termina: revisa el calendario y las suspensiones.');
    }
  } else if (plazo.tipoDias === 'naturales') {
    inicio = f;
    for (let i = 1; i <= dias; i += 1) {
      pasos.push({ fecha: f, tipo: 'corre', n: i, inhabil: inhabil(f) });
      vence = f;
      f = sumarDias(f, 1);
    }
  } else if (plazo.tipoDias === 'meses' || plazo.tipoDias === 'anios') {
    inicio = f;
    const meses = plazo.tipoDias === 'anios' ? dias * 12 : dias;
    const r = sumarMesesFechaAFecha(inicio, meses, cal, escenario);
    pasos.push({ fecha: inicio, tipo: 'inicia', unidad: plazo.tipoDias, cantidad: dias });
    if (r.prorrogado) pasos.push({ fecha: r.fecha, tipo: 'prorroga-mes' });
    vence = r.fecha;
  } else {
    throw new Error(`Tipo de plazo desconocido: ${plazo.tipoDias}`);
  }

  // 3. Si un plazo en días naturales, meses o años vence en día inhábil, se recorre.
  if (plazo.tipoDias !== 'habiles' && plazo.recorreSiVenceInhabil !== false) {
    let vueltas = 0;
    while (inhabil(vence)) {
      const m = motivos(vence);
      if (m.some((x) => x.abierta)) return { ...base, surte, inicio, suspendido: { desde: vence, corridos: dias, faltan: 0 } };
      const siguiente = sumarDias(vence, 1);
      pasos.push({ fecha: siguiente, tipo: 'recorre', motivos: m, desdeFecha: vence });
      vence = siguiente;
      if (++vueltas > TOPE_ITERACIONES) throw new Error('No hay día hábil para recorrer el vencimiento.');
    }
  }

  return { ...base, surte, lecturaSurte: lectura, inicio, vence, suspendido: null };
}

/**
 * Calcula los dos escenarios. La fecha para presentar es la del seguro (la más temprana);
 * si el probable da otra, se explica por qué.
 */
export function calcularConEscenarios(args) {
  const seguro = calcularPlazo({ ...args, escenario: 'seguro' });
  const probable = calcularPlazo({ ...args, escenario: 'probable' });
  const suspendido = seguro.suspendido ?? probable.suspendido ?? null;
  const difieren = !suspendido && seguro.vence !== probable.vence;
  const dudas = [];
  if (difieren) {
    const vistos = new Set();
    for (const p of probable.pasos) {
      for (const m of p.motivos ?? []) {
        if (m.estado === 'por-confirmar' && !vistos.has(m.motivo)) {
          vistos.add(m.motivo);
          dudas.push(m);
        }
      }
    }
    for (const m of args.modificadores ?? []) {
      if (m.estado !== 'verificado') dudas.push({ motivo: `${m.nombre} (por confirmar que aplique aquí)`, estado: 'por-confirmar' });
    }
    if (typeof args.computo.surte === 'object' && args.computo.surte.seguro !== args.computo.surte.probable) {
      dudas.push({ motivo: 'Hay dos lecturas sobre cuándo surte efectos la notificación', estado: 'por-confirmar' });
    }
    if (args.plazo.diasProbable) {
      dudas.push({ motivo: `La ley admite dos lecturas: ${args.plazo.dias} o ${args.plazo.diasProbable} días`, estado: 'por-confirmar' });
    }
    if (args.plazo.tipoProbable) {
      dudas.push({ motivo: 'La ley admite contar estos días como naturales o como hábiles', estado: 'por-confirmar' });
    }
  }
  let presentarA = null;
  if (!suspendido) presentarA = seguro.vence <= probable.vence ? seguro.vence : probable.vence;
  return { seguro, probable, difieren, presentarA, dudas, suspendido };
}

/** El motivo que explica mejor un día inhábil: una suspensión, un periodo o un festivo pesan más que el fin de semana. */
function motivoPrincipal(motivos = []) {
  return motivos.find((m) => m.clase === 'suspension')
    ?? motivos.find((m) => m.tipo !== 'fin-de-semana')
    ?? motivos[0]
    ?? null;
}

/**
 * Junta pasos consecutivos para mostrarlos: los días que corren seguidos van en un renglón
 * y los inhábiles seguidos con el mismo motivo principal, en otro (unas vacaciones con fines
 * de semana adentro quedan en un solo renglón).
 */
export function resumirPasos(pasos) {
  const grupos = [];
  for (const p of pasos) {
    const ultimo = grupos[grupos.length - 1];
    const principal = motivoPrincipal(p.motivos);
    const clave = principal?.motivo ?? '';
    if (p.tipo === 'corre' && ultimo?.tipo === 'corre') {
      ultimo.hasta = p.fecha;
      ultimo.nHasta = p.n;
      continue;
    }
    if (p.tipo === 'inhabil' && ultimo?.tipo === 'inhabil' && ultimo.clave === clave) {
      ultimo.hasta = p.fecha;
      ultimo.cuantos += 1;
      continue;
    }
    grupos.push({
      ...p,
      desde: p.fecha,
      hasta: p.fecha,
      nHasta: p.n,
      motivos: p.motivos ?? [],
      principal,
      clave,
      cuantos: 1,
      tambienSurte: p.tambienSurte ?? false,
    });
  }
  return grupos;
}

export { aFecha };
