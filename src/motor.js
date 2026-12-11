// Motor de plazos: calcula el vencimiento y deja la cuenta día por día.
//
// computo (lo fija la ley del procedimiento):
//   surte: 'mismo-dia' | 'dia-siguiente' | 'dia-habil-siguiente'
//          o { seguro, probable } cuando la ley admite dos lecturas; el escenario seguro
//          usa la que da la fecha más temprana.
// plazo (lo fija cada actuación):
//   { dias, tipoDias: 'habiles' | 'naturales', recorreSiVenceInhabil }
// El plazo corre desde el día siguiente a aquel en que surte efectos la notificación.

import { sumarDias } from './fechas.js';
import { esInhabil, motivosQueCuentan } from './calendario.js';

function lecturaDeSurte(computo, escenario) {
  const s = computo.surte;
  if (typeof s === 'string') return s;
  return escenario === 'probable' ? s.probable : s.seguro;
}

export function calcularPlazo({ notificacion, plazo, computo, calendario, escenario = 'seguro' }) {
  if (!plazo || !Number.isInteger(plazo.dias) || plazo.dias < 1) {
    throw new Error('El plazo necesita un número entero de días mayor que cero.');
  }
  const inhabil = (f) => esInhabil(f, calendario, escenario);
  const motivos = (f) => motivosQueCuentan(f, calendario, escenario);
  const pasos = [];
  const avisos = [];

  if (inhabil(notificacion)) {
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
  } else if (lectura === 'dia-habil-siguiente') {
    let f = sumarDias(notificacion, 1);
    while (inhabil(f)) {
      pasos.push({ fecha: f, tipo: 'inhabil', fase: 'surte', motivos: motivos(f) });
      f = sumarDias(f, 1);
    }
    surte = f;
  } else {
    throw new Error(`Regla de "surte efectos" desconocida: ${lectura}`);
  }
  if (surte !== notificacion) pasos.push({ fecha: surte, tipo: 'surte', motivos: motivos(surte) });
  else pasos[0].tambienSurte = true;

  // 2. Corre desde el día siguiente.
  let f = sumarDias(surte, 1);
  let contados = 0;
  let inicio = null;
  let vence = null;

  if (plazo.tipoDias === 'habiles') {
    while (contados < plazo.dias) {
      if (inhabil(f)) {
        pasos.push({ fecha: f, tipo: 'inhabil', motivos: motivos(f) });
      } else {
        contados += 1;
        inicio ??= f;
        vence = f;
        pasos.push({ fecha: f, tipo: 'corre', n: contados });
      }
      f = sumarDias(f, 1);
    }
  } else if (plazo.tipoDias === 'naturales') {
    for (let i = 1; i <= plazo.dias; i += 1) {
      inicio ??= f;
      vence = f;
      pasos.push({ fecha: f, tipo: 'corre', n: i, inhabil: inhabil(f) });
      f = sumarDias(f, 1);
    }
    if (plazo.recorreSiVenceInhabil) {
      while (inhabil(vence)) {
        const siguiente = sumarDias(vence, 1);
        pasos.push({ fecha: siguiente, tipo: 'recorre', motivos: motivos(vence) });
        vence = siguiente;
      }
    }
  } else {
    throw new Error(`Tipo de días desconocido: ${plazo.tipoDias}`);
  }

  return {
    escenario,
    notificacion,
    surte,
    lecturaSurte: lectura,
    inicio,
    vence,
    dias: plazo.dias,
    tipoDias: plazo.tipoDias,
    pasos,
    avisos,
  };
}

/**
 * Calcula los dos escenarios. La fecha para presentar es la del seguro (la más temprana);
 * si el probable da otra, se explica por qué.
 */
export function calcularConEscenarios(args) {
  const seguro = calcularPlazo({ ...args, escenario: 'seguro' });
  const probable = calcularPlazo({ ...args, escenario: 'probable' });
  const difieren = seguro.vence !== probable.vence;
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
    if (typeof args.computo.surte === 'object' && args.computo.surte.seguro !== args.computo.surte.probable) {
      dudas.push({ motivo: 'Hay dos lecturas sobre cuándo surte efectos la notificación', estado: 'por-confirmar' });
    }
  }
  return {
    seguro,
    probable,
    difieren,
    presentarA: seguro.vence <= probable.vence ? seguro.vence : probable.vence,
    dudas,
  };
}

/** El motivo que explica mejor un día inhábil: un periodo o un festivo pesa más que el fin de semana. */
function motivoPrincipal(motivos = []) {
  return motivos.find((m) => m.tipo !== 'fin-de-semana') ?? motivos[0] ?? null;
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
      tipo: p.tipo,
      desde: p.fecha,
      hasta: p.fecha,
      n: p.n,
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
