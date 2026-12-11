// Calendario de días inhábiles de un órgano.
//
// Un calendario es una lista de reglas. Cada regla trae su motivo, su fuente y su estado:
// 'verificado' (se leyó en la fuente oficial) o 'por-confirmar' (no se pudo verificar).
//
// Tipos de regla:
//   fin-de-semana                     sábados y domingos
//   fijo      { mes, dia }            un día fijo cada año (1 de enero)
//   enesimo   { mes, diaSemana, n }   el n-ésimo día de la semana de un mes (tercer lunes de marzo)
//   rango     { desde, hasta }        un periodo (vacaciones)
//   dia       { fecha }               un día suelto (una circular)
//   pascua    { desfase }             días contados desde el domingo de Pascua (jueves santo = -3)
//   sexenal   { mes, dia, desde, cada } un día que se repite cada tantos años
// Opcional en cualquier regla: vigencia { desde, hasta } para reglas que sólo aplican en un periodo.

import { diaSemana, enesimoDiaSemana, domingoDePascua, sumarDias } from './fechas.js';

function aplica(regla, isoFecha, anio, mes, dia) {
  switch (regla.tipo) {
    case 'fin-de-semana': {
      const d = diaSemana(isoFecha);
      return d === 0 || d === 6;
    }
    case 'fijo':
      return regla.mes === mes && regla.dia === dia;
    case 'enesimo':
      return regla.mes === mes && enesimoDiaSemana(anio, regla.mes, regla.diaSemana, regla.n) === isoFecha;
    case 'rango':
      return isoFecha >= regla.desde && isoFecha <= regla.hasta;
    case 'dia':
      return regla.fecha === isoFecha;
    case 'pascua':
      return sumarDias(domingoDePascua(anio), regla.desfase) === isoFecha;
    case 'sexenal':
      return regla.mes === mes && regla.dia === dia && anio >= regla.desde && (anio - regla.desde) % regla.cada === 0;
    default:
      throw new Error(`Tipo de regla de calendario desconocido: ${regla.tipo}`);
  }
}

function vigente(regla, isoFecha) {
  if (!regla.vigencia) return true;
  if (regla.vigencia.desde && isoFecha < regla.vigencia.desde) return false;
  if (regla.vigencia.hasta && isoFecha > regla.vigencia.hasta) return false;
  return true;
}

/** Todas las razones por las que un día podría ser inhábil, con su estado. */
export function motivosDelDia(isoFecha, calendario) {
  const anio = Number(isoFecha.slice(0, 4));
  const mes = Number(isoFecha.slice(5, 7));
  const dia = Number(isoFecha.slice(8, 10));
  const motivos = [];
  for (const regla of calendario.dias) {
    if (!vigente(regla, isoFecha)) continue;
    if (aplica(regla, isoFecha, anio, mes, dia)) {
      motivos.push({
        motivo: regla.motivo,
        tipo: regla.tipo,
        clase: regla.clase ?? null,
        abierta: regla.abierta ?? false,
        // Suspensión abierta con tope legal («hasta un año»): el día en que, a más tardar, el plazo vuelve a correr.
        reanudaAMasTardar: regla.reanudaAMasTardar ?? null,
        cita: regla.cita ?? null,
        fuente: regla.fuente ?? null,
        // Lo que no dice expresamente 'verificado' se trata como dudoso.
        estado: regla.estado === 'verificado' ? 'verificado' : 'por-confirmar',
      });
    }
  }
  return motivos;
}

/**
 * Escenario 'seguro': sólo lo verificado vuelve inhábil un día; lo dudoso se cuenta como hábil,
 *   y así la fecha de vencimiento sale lo más temprano posible.
 * Escenario 'probable': lo dudoso también vuelve inhábil el día.
 */
export function motivosQueCuentan(isoFecha, calendario, escenario = 'seguro') {
  return motivosDelDia(isoFecha, calendario)
    .filter((m) => m.estado === 'verificado' || escenario === 'probable');
}

export function esInhabil(isoFecha, calendario, escenario = 'seguro') {
  return motivosQueCuentan(isoFecha, calendario, escenario).length > 0;
}

/** Días hábiles desde `desde` hasta `hasta`, ambos incluidos. Negativo si `hasta` ya pasó. */
export function diasHabilesEntre(desde, hasta, calendario, escenario = 'seguro') {
  if (hasta < desde) {
    let n = 0;
    for (let f = sumarDias(hasta, 1); f <= desde; f = sumarDias(f, 1)) {
      if (!esInhabil(f, calendario, escenario)) n++;
    }
    return -n;
  }
  let n = 0;
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    if (!esInhabil(f, calendario, escenario)) n++;
  }
  return n;
}
