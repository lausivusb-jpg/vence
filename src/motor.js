// Motor de plazos: calcula el vencimiento y deja la cuenta día por día.
//
// computo (lo fija la ley del procedimiento y la forma de notificación):
//   surte: 'mismo-dia' | 'dia-siguiente' | 'dia-habil-siguiente' | 'segundo-dia-habil-siguiente'
//          | 'tercer-dia-habil-siguiente' | 'mismo-dia-o-habil-siguiente'
//          o { seguro, probable } cuando la ley admite dos lecturas; el escenario seguro
//          usa la que da la fecha más temprana.
//   surteCon: con qué días inhábiles se decide cuándo surte efectos la notificación.
//          (sin valor) el calendario del órgano, el mismo con el que se cuenta el plazo.
//          'fin-de-semana': sólo sábados y domingos. Es para las demandas: la notificación del acto surte
//          «conforme a la ley del acto» (Ley de Amparo, art. 18) o «conforme a la ley aplicable a ésta»
//          (LFPCA, art. 13, fr. I, inciso a), no con los inhábiles del tribunal. Vence no sabe qué días
//          descansa la autoridad que notificó: da la fecha más temprana posible y avisa que podría ser
//          posterior. Los días del plazo se siguen contando con el calendario del órgano.
//   corre: 'dia-siguiente' (por defecto) | 'mismo-dia' (p. ej., «a partir del día de su entrada en vigor»)
// plazo (lo fija cada actuación):
//   { dias, tipoDias: 'habiles' | 'naturales' | 'meses' | 'anios', recorreSiVenceInhabil, diasProbable, tipoProbable }
// variables del asunto:
//   suspensiones: [{ desde, hasta | null, motivo, cita, topeDias, topeMeses }]  días en que el plazo no corre,
//     en cualquier unidad (hábiles, naturales, meses o años). Sin «hasta», la suspensión está abierta y el plazo
//     queda detenido. Un tope («hasta un año») no le pone fecha de fin: sólo dice a más tardar cuándo se reanuda.
//   modificadores: [{ nombre, multiplicar, estado }]                  p. ej., el plazo doble
//
// Lecturas conservadoras: el escenario seguro da la fecha más temprana y el probable, la otra lectura.
//   · Una suspensión registrada no recorre el «surte efectos» en el escenario seguro; en el probable, sí.
//   · Si una suspensión abierta detiene sólo una lectura, la fecha de la otra se presenta y la suspensión va como aviso.

import { sumarDias, iso, aFecha, diasEntre, fechaLarga } from './fechas.js';
import { esInhabil, motivosQueCuentan } from './calendario.js';

const LEJANO = '9999-12-31';
const HABILES_PARA_SURTIR = {
  'dia-habil-siguiente': 1,
  'segundo-dia-habil-siguiente': 2,
  'tercer-dia-habil-siguiente': 3,
};
const TOPE_ITERACIONES = 20000;

/** Sábados y domingos: lo único que Vence da por inhábil cuando el surtimiento se rige por la ley del acto. */
const SOLO_FIN_DE_SEMANA = {
  id: 'fin-de-semana',
  nombre: 'Sólo sábados y domingos',
  dias: [{ tipo: 'fin-de-semana', motivo: 'Sábado o domingo', estado: 'verificado' }],
};

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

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

/**
 * Las suspensiones del plazo se suman al calendario como periodos en que no corre.
 * Una suspensión sin «hasta» queda abierta. Si la ley le pone tope, el tope no es su fin: la de
 * fallecimiento dura «hasta un año, si antes no se ha aceptado el cargo de representante de la sucesión»
 * (LFPCA, art. 13). El periodo se carga hasta el tope, marcado como abierto y con el día en que,
 * a más tardar, el plazo vuelve a correr.
 */
export function conSuspensiones(calendario, suspensiones = []) {
  if (!suspensiones.length) return calendario;
  const extra = suspensiones.map((s) => {
    let tope = null;
    if (s.topeDias && s.desde) tope = sumarDias(s.desde, s.topeDias - 1);
    if (s.topeMeses && s.desde) {
      // «hasta un año»: termina, a lo sumo, la víspera del mismo día del año siguiente.
      const t = sumarDias(mismoDiaMeses(s.desde, s.topeMeses), -1);
      if (!tope || t < tope) tope = t;
    }
    const abierta = !s.hasta;
    let hasta = s.hasta || LEJANO;
    if (tope && tope < hasta) hasta = tope;
    return {
      tipo: 'rango',
      desde: s.desde,
      hasta,
      motivo: `Plazo suspendido: ${s.motivo}`,
      estado: 'verificado',
      clase: 'suspension',
      abierta,
      reanudaAMasTardar: abierta && tope ? sumarDias(tope, 1) : null,
      cita: s.cita ?? null,
    };
  });
  return { ...calendario, dias: [...calendario.dias, ...extra] };
}

/** Plazos por mes o por año: vencen el mismo día del mes o año posterior a aquel en que se iniciaron.
 *  Si ese día no existe, se prorroga al primer día hábil del mes siguiente. Si una suspensión abierta
 *  impide llegar a ese día hábil, devuelve { fecha: null, prorrogado: true, suspendido: { desde } }. */
export function sumarMesesFechaAFecha(inicio, meses, calendario, escenario = 'seguro') {
  const [a, m, d] = inicio.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(na, nm, 0)).getUTCDate();
  if (d <= ultimo) return { fecha: iso(na, nm, d), prorrogado: false };
  let f = nm === 12 ? iso(na + 1, 1, 1) : iso(na, nm + 1, 1);
  let vueltas = 0;
  while (esInhabil(f, calendario, escenario)) {
    if (motivosQueCuentan(f, calendario, escenario).some((x) => x.abierta)) {
      return { fecha: null, prorrogado: true, suspendido: { desde: f } };
    }
    f = sumarDias(f, 1);
    if (++vueltas > TOPE_ITERACIONES) throw new Error('El calendario no deja ningún día hábil para prorrogar el plazo.');
  }
  return { fecha: f, prorrogado: true };
}

/**
 * Cuándo surte efectos la notificación según la regla y el calendario dados.
 * Devuelve { surte, pasos, consultaCalendario, primerDia } o, si una suspensión abierta lo impide,
 * { suspendido: { desde }, pasos, consultaCalendario }.
 */
function surtimiento(notificacion, lectura, cal, escenario) {
  const inhabil = (f) => esInhabil(f, cal, escenario);
  const motivos = (f) => motivosQueCuentan(f, cal, escenario);
  const pasos = [];
  if (lectura === 'mismo-dia') return { surte: notificacion, pasos, consultaCalendario: false };
  if (lectura === 'dia-siguiente') return { surte: sumarDias(notificacion, 1), pasos, consultaCalendario: false };
  if (HABILES_PARA_SURTIR[lectura]) {
    // Surte el primer, segundo o tercer día hábil siguiente a la notificación.
    const n = HABILES_PARA_SURTIR[lectura];
    let f = notificacion;
    let habiles = 0;
    let vueltas = 0;
    while (habiles < n) {
      f = sumarDias(f, 1);
      if (inhabil(f)) {
        const m = motivos(f);
        if (m.some((x) => x.abierta)) return { suspendido: { desde: f }, pasos, consultaCalendario: true };
        pasos.push({ fecha: f, tipo: 'inhabil', fase: 'surte', motivos: m });
      } else {
        habiles += 1;
        if (habiles < n) pasos.push({ fecha: f, tipo: 'espera-surte', n: habiles });
      }
      if (++vueltas > TOPE_ITERACIONES) throw new Error('El calendario no deja ningún día hábil.');
    }
    return { surte: f, pasos, consultaCalendario: true, primerDia: sumarDias(notificacion, 1) };
  }
  if (lectura === 'mismo-dia-o-habil-siguiente') {
    // Surte el mismo día si es hábil; si es inhábil, el día hábil siguiente. Una suspensión abierta lo detiene
    // como en las demás reglas (antes daba vueltas hasta el tope y lanzaba un error: auditoría, R19).
    let f = notificacion;
    let vueltas = 0;
    while (inhabil(f)) {
      const m = motivos(f);
      if (m.some((x) => x.abierta)) return { suspendido: { desde: f }, pasos, consultaCalendario: true };
      if (f !== notificacion) pasos.push({ fecha: f, tipo: 'inhabil', fase: 'surte', motivos: m });
      f = sumarDias(f, 1);
      if (++vueltas > TOPE_ITERACIONES) throw new Error('El calendario no deja ningún día hábil.');
    }
    return { surte: f, pasos, consultaCalendario: true, primerDia: notificacion };
  }
  throw new Error(`Regla de «surte efectos» desconocida: ${lectura}`);
}

/** El primer día, desde `desde`, fuera de toda suspensión; null si alguna suspensión abierta que lo alcanza no tiene tope. */
function reanudacionMaxima(desde, cal, escenario) {
  let f = desde;
  for (let vueltas = 0; vueltas <= TOPE_ITERACIONES; vueltas += 1) {
    const susp = motivosQueCuentan(f, cal, escenario).filter((m) => m.clase === 'suspension');
    if (!susp.length) return f === desde ? null : f;
    if (susp.some((m) => m.abierta && !m.reanudaAMasTardar)) return null;
    f = sumarDias(f, 1);
  }
  return null;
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
  // El plazo quedó detenido por una suspensión abierta: desde cuándo, cuánto corrió, cuánto falta y,
  // si la suspensión tiene tope legal, a más tardar cuándo vuelve a correr.
  const detenido = (desde, corridos, faltan) => ({ desde, corridos, faltan, reanudaAMasTardar: reanudacionMaxima(desde, cal, escenario) });

  if (esInhabil(notificacion, calendario, escenario)) {
    avisos.push('La notificación está fechada en un día inhábil: revisa si es válida y desde cuándo surte efectos.');
  }
  pasos.push({ fecha: notificacion, tipo: 'notificacion', motivos: motivos(notificacion) });

  // 1. ¿Cuándo surte efectos?
  //    · Con surteCon 'fin-de-semana' (demandas: LAmp 18, LFPCA 13-I-a) sólo cuentan sábados y domingos.
  //    · Una suspensión registrada (incidente, fallecimiento, fuerza mayor) no recorre el surtimiento en el
  //      escenario seguro: es la fecha más temprana. En el probable sí lo recorre, que es lo correcto si la
  //      suspensión fue un cierre del órgano (LAmp 19: no son hábiles los días «en que se suspendan las labores»).
  const lectura = lecturaDeSurte(computo, escenario);
  const porLeyDelActo = computo.surteCon === 'fin-de-semana';
  const calBaseSurte = porLeyDelActo ? SOLO_FIN_DE_SEMANA : calendario;
  const calSurte = escenario === 'probable' ? conSuspensiones(calBaseSurte, suspensiones) : calBaseSurte;
  const s = surtimiento(notificacion, lectura, calSurte, escenario);
  pasos.push(...s.pasos);
  if (s.suspendido) {
    return { ...base, surte: null, lecturaSurte: lectura, inicio: null, suspendido: detenido(s.suspendido.desde, 0, dias) };
  }
  const { surte } = s;
  if (surte !== notificacion) pasos.push({ fecha: surte, tipo: 'surte', motivos: motivosQueCuentan(surte, calSurte, escenario) });
  else pasos[0].tambienSurte = true;

  if (porLeyDelActo && s.consultaCalendario) {
    const conTribunal = surtimiento(notificacion, lectura, calendario, escenario);
    avisos.push(`La notificación del acto surte efectos conforme a la ley que rige el acto, no con los días inhábiles del tribunal. Vence la hace surtir el ${fechaLarga(surte)}, contando como inhábiles sólo sábados y domingos: es la fecha más temprana posible. Si la ley del acto declara inhábil algún día, el surtimiento sería posterior.${conTribunal.surte && conTribunal.surte !== surte ? ` Con los días inhábiles del tribunal surtiría el ${fechaLarga(conTribunal.surte)}.` : ''}`);
  }
  // ¿Hay una suspensión registrada que empieza antes de que surta? Entonces el escenario probable la usa para
  // recorrer el surtimiento y las dos lecturas pueden dar fechas distintas.
  let suspensionAntesDeSurtir = false;
  if (s.consultaCalendario && suspensiones.length) {
    for (let d = s.primerDia; d <= surte; d = sumarDias(d, 1)) {
      if (motivos(d).some((m) => m.clase === 'suspension')) {
        suspensionAntesDeSurtir = true;
        break;
      }
    }
  }
  const conSurte = { ...base, surte, lecturaSurte: lectura, suspensionAntesDeSurtir };

  // 2. Corre desde el día siguiente (o desde el mismo día, si la ley lo dice).
  let f = computo.corre === 'mismo-dia' ? surte : sumarDias(surte, 1);
  let inicio = null;
  let vence = null;
  let corridosNaturales = null;

  if (plazo.tipoDias === 'habiles') {
    let contados = 0;
    let vueltas = 0;
    while (contados < dias) {
      if (inhabil(f)) {
        const m = motivos(f);
        if (m.some((x) => x.abierta)) return { ...conSurte, inicio, suspendido: detenido(f, contados, dias - contados) };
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
    // Los días naturales cuentan aunque sean inhábiles, salvo los de una suspensión: en ellos el plazo no corre
    // (antes se contaban y la suspensión sólo servía para recorrer el último día: auditoría, R21).
    let contados = 0;
    let vueltas = 0;
    while (contados < dias) {
      const m = motivos(f);
      if (m.some((x) => x.clase === 'suspension')) {
        if (m.some((x) => x.abierta)) return { ...conSurte, inicio, suspendido: detenido(f, contados, dias - contados) };
        pasos.push({ fecha: f, tipo: 'inhabil', motivos: m });
      } else {
        contados += 1;
        inicio ??= f;
        vence = f;
        pasos.push({ fecha: f, tipo: 'corre', n: contados, inhabil: m.length > 0 });
      }
      f = sumarDias(f, 1);
      if (++vueltas > TOPE_ITERACIONES) throw new Error('El plazo no termina: revisa las suspensiones.');
    }
    corridosNaturales = dias;
  } else if (plazo.tipoDias === 'meses' || plazo.tipoDias === 'anios') {
    // Fecha a fecha con el calendario del órgano (CPJAEMG 33-III; CFF 12). Después se descuentan, día por día,
    // los días suspendidos: el plazo dura los mismos días naturales, sin contar los que estuvo suspendido.
    inicio = f;
    const meses = plazo.tipoDias === 'anios' ? dias * 12 : dias;
    const r = sumarMesesFechaAFecha(inicio, meses, calendario, escenario);
    pasos.push({ fecha: inicio, tipo: 'inicia', unidad: plazo.tipoDias, cantidad: dias });
    if (r.suspendido) return { ...conSurte, inicio, suspendido: detenido(r.suspendido.desde, diasEntre(inicio, r.suspendido.desde), 0) };
    const total = diasEntre(inicio, r.fecha) + 1;
    let prorrogaAnotada = !r.prorrogado;
    let contados = 0;
    let vueltas = 0;
    let d = inicio;
    while (contados < total) {
      if (!prorrogaAnotada && d >= r.fecha) {
        pasos.push({ fecha: r.fecha, tipo: 'prorroga-mes' });
        prorrogaAnotada = true;
      }
      const m = motivos(d);
      if (m.some((x) => x.clase === 'suspension')) {
        if (m.some((x) => x.abierta)) return { ...conSurte, inicio, suspendido: detenido(d, contados, total - contados) };
        pasos.push({ fecha: d, tipo: 'inhabil', motivos: m });
      } else {
        contados += 1;
        vence = d;
      }
      d = sumarDias(d, 1);
      if (++vueltas > TOPE_ITERACIONES * 2) throw new Error('El plazo no termina: revisa las suspensiones.');
    }
    if (!prorrogaAnotada) pasos.push({ fecha: r.fecha, tipo: 'prorroga-mes' });
    corridosNaturales = total;
  } else {
    throw new Error(`Tipo de plazo desconocido: ${plazo.tipoDias}`);
  }

  // 3. Si un plazo en días naturales, meses o años vence en día inhábil, se recorre.
  if (plazo.tipoDias !== 'habiles' && plazo.recorreSiVenceInhabil !== false) {
    let vueltas = 0;
    while (inhabil(vence)) {
      const m = motivos(vence);
      if (m.some((x) => x.abierta)) return { ...conSurte, inicio, suspendido: detenido(vence, corridosNaturales, 0) };
      const siguiente = sumarDias(vence, 1);
      pasos.push({ fecha: siguiente, tipo: 'recorre', motivos: m, desdeFecha: vence });
      vence = siguiente;
      if (++vueltas > TOPE_ITERACIONES) throw new Error('No hay día hábil para recorrer el vencimiento.');
    }
  }

  return { ...conSurte, inicio, vence, suspendido: null };
}

/** Por qué las dos lecturas pueden dar fechas distintas. */
function dudasEntre(args, seguro, probable) {
  const dudas = [];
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
  if (seguro.suspensionAntesDeSurtir) {
    dudas.push({
      motivo: 'Una suspensión registrada empieza antes de que surta efectos la notificación; si también recorre el surtimiento (por ejemplo, porque el órgano cerró), la notificación surte después',
      estado: 'por-confirmar',
    });
  }
  return dudas;
}

/**
 * Calcula los dos escenarios. La fecha para presentar es la más temprana; si el probable da otra,
 * se explica por qué. Si una suspensión abierta detiene una sola lectura, se presenta la fecha de la
 * otra y la suspensión va como aviso (otraLecturaSuspendida); si detiene las dos, no hay fecha.
 */
export function calcularConEscenarios(args) {
  const seguro = calcularPlazo({ ...args, escenario: 'seguro' });
  const probable = calcularPlazo({ ...args, escenario: 'probable' });
  let suspendido = null;
  let presentarA = null;
  let otraLecturaSuspendida = null;
  if (seguro.suspendido && probable.suspendido) {
    suspendido = seguro.suspendido;
  } else if (seguro.suspendido || probable.suspendido) {
    // La lectura que vence antes de que empiece la suspensión da la fecha preventiva (auditoría, R17).
    const [conFecha, detenida] = seguro.suspendido ? [probable, seguro] : [seguro, probable];
    presentarA = conFecha.vence;
    otraLecturaSuspendida = { escenario: detenida.escenario, ...detenida.suspendido };
  } else {
    presentarA = seguro.vence <= probable.vence ? seguro.vence : probable.vence;
  }
  // «difieren» exige las dos fechas: la interfaz enseña la del probable como «la otra lectura».
  const difieren = !seguro.suspendido && !probable.suspendido && seguro.vence !== probable.vence;
  const dudas = difieren || otraLecturaSuspendida ? dudasEntre(args, seguro, probable) : [];
  if (otraLecturaSuspendida) {
    const d = otraLecturaSuspendida;
    const porQue = dudas.length ? `Dos lecturas. ${dudas.map((x) => x.motivo).join('; ')}. ` : '';
    const corrido = `${d.corridos === 1 ? 'ha corrido' : 'han corrido'} ${plural(d.corridos, 'día', 'días')}`;
    const falta = `${d.faltan === 1 ? 'falta' : 'faltan'} ${plural(d.faltan, 'día', 'días')}`;
    const tope = d.reanudaAMasTardar ? ` (a más tardar el ${fechaLarga(d.reanudaAMasTardar)})` : '';
    seguro.avisos.push(`${porQue}Con la otra lectura, el plazo queda detenido desde el ${fechaLarga(d.desde)}: ${corrido} y ${falta} cuando se reanude${tope}. Vence te da la fecha preventiva: la de la lectura en que el plazo vence antes de la suspensión.`);
  }
  return { seguro, probable, difieren, presentarA, dudas, suspendido, otraLecturaSuspendida };
}

/** El motivo que explica mejor un día inhábil: una suspensión; luego un periodo (vacaciones); luego un festivo
 *  o un día suelto; al final, el fin de semana. Así un festivo dentro de las vacaciones no parte su renglón. */
function motivoPrincipal(motivos = []) {
  return motivos.find((m) => m.clase === 'suspension')
    ?? motivos.find((m) => m.tipo === 'rango')
    ?? motivos.find((m) => m.tipo !== 'fin-de-semana')
    ?? motivos[0]
    ?? null;
}

/**
 * Junta pasos consecutivos para mostrarlos: los días que corren seguidos van en un renglón
 * y los inhábiles seguidos con el mismo motivo principal, en otro (unas vacaciones con fines
 * de semana y festivos adentro quedan en un solo renglón).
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
