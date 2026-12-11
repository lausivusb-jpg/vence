// Regresión del motor de plazos: los casos de la auditoría adversarial del 11-dic-2026 (R17 a R21, R28, R30,
// el hallazgo transversal de las demandas y el incidente de d-jam-sumaria). Cada «esperado» se calculó a mano
// desde el texto oficial que ya está en data/ (se cita en el comentario), no copiando lo que da el código.
// Los asuntos son ficticios; las fechas, las de la auditoría.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  calcularPlazo, calcularConEscenarios, conSuspensiones, sumarMesesFechaAFecha, resumirPasos,
} from '../src/motor.js';

const leer = (archivo) => JSON.parse(readFileSync(new URL(`../data/${archivo}`, import.meta.url), 'utf8'));
const reglas = leer('reglas.json');
const C = Object.fromEntries(leer('calendarios.json').calendarios.map((c) => [c.id, c]));
const proc = (id) => reglas.procedimientos.find((p) => p.id === id);
const formasDe = (plazoId, procId) => reglas.plazos[plazoId].formas ?? proc(procId).computo.formas;

/** Como arma el cómputo la interfaz (public/app.js, calcularUno), pasando también surteCon de la forma. */
function comoLaInterfaz({
  plazoId, procId, formaId, notificacion, calendario, suspensiones = [], modificadores = [],
}) {
  const def = reglas.plazos[plazoId];
  const formas = formasDe(plazoId, procId);
  const forma = formas.find((f) => f.id === formaId) ?? formas[0];
  return calcularConEscenarios({
    notificacion,
    plazo: { dias: def.dias, tipoDias: def.tipoDias ?? 'habiles', diasProbable: def.diasProbable, tipoProbable: def.tipoProbable },
    computo: { surte: forma?.surte ?? 'dia-habil-siguiente', corre: forma?.corre, surteCon: forma?.surteCon },
    calendario: C[calendario ?? def.calendario ?? proc(procId).calendario],
    suspensiones,
    modificadores: (def.modificadores ?? []).filter((m) => modificadores.includes(m.id)),
  });
}

// Calendario de PRUEBA, inventado: sólo fines de semana y 1 de enero.
const CAL_PRUEBA = {
  id: 'prueba',
  dias: [
    { tipo: 'fin-de-semana', motivo: 'Sábado o domingo', estado: 'verificado' },
    { tipo: 'fijo', mes: 1, dia: 1, motivo: '1 de enero', estado: 'verificado' },
  ],
};
const inhabilesResumidos = (pasos) => resumirPasos(pasos).filter((g) => g.tipo === 'inhabil')
  .map((g) => `${g.desde}..${g.hasta} ${g.clave} (${g.cuantos})`);

// ------------------------------------------------------------------ 1. Transversal: demandas «según la ley del acto»

test('regresión · transversal: los datos activan surteCon sólo en las demandas que surten según la ley del acto', () => {
  // Ley de Amparo, art. 18: los plazos corren desde que «surta efectos, conforme a la ley del acto, la notificación».
  // LFPCA, art. 13, fr. I, inciso a): «lo que se determinará conforme a la ley aplicable a ésta».
  const lamp18 = formasDe('lamp-demanda').find((f) => f.id === 'ley-del-acto').citas.find((c) => c.articulo === '18');
  assert.match(lamp18.texto, /conforme a la ley del acto, la notificación/);
  assert.match(reglas.plazos['lfpca-demanda'].cita.texto, /lo que se determinará conforme a la ley aplicable a ésta/);
  const conSurteCon = [
    ...Object.entries(reglas.plazos).flatMap(([id, p]) => (p.formas ?? []).filter((f) => f.surteCon).map((f) => `${id}/${f.id}/${f.surteCon}`)),
    ...reglas.procedimientos.flatMap((p) => p.computo.formas.filter((f) => f.surteCon).map((f) => `${p.id}/${f.id}`)),
  ];
  // Paso 5 de los datos (verificación independiente): en las demandas ante los Juzgados Administrativos
  // Municipales, la notificación del acto también la hace la autoridad, no el Juzgado (CPJAEMG, art. 44).
  assert.deepEqual(conSurteCon.sort(), [
    'cpj-demanda/acto-autoridad/fin-de-semana',
    'cpj-sumaria-demanda/acto-autoridad/fin-de-semana',
    'lamp-demanda/ley-del-acto/fin-de-semana',
    'lfpca-demanda/ley-resolucion-habil/fin-de-semana',
    'lfpca-sumaria-demanda/ley-resolucion-habil/fin-de-semana',
  ]);
});

test('regresión · transversal (amparo): la notificación del SAT del jue 19-nov-2026 surte el vie 20, aunque el 20-nov sea inhábil en amparo', () => {
  // Surte conforme a la ley del acto (LAmp 18); Vence sólo descarta sábados y domingos: vie 20-nov.
  // Los días del plazo son los hábiles de la Ley de Amparo (art. 19: no cuentan sábados, domingos ni el 20 de
  // noviembre) y corren desde el día siguiente (art. 22): lun 23 (1) … vie 27 (5), 30-nov a 4-dic (6 a 10),
  // 7 a 11-dic (11 a 15) → vie 11-dic-2026. Con el calendario del tribunal habría surtido el lun 23 y vencido el 14-dic.
  const r = comoLaInterfaz({ plazoId: 'lamp-demanda', procId: 'amparo-indirecto', formaId: 'ley-del-acto', notificacion: '2026-11-19' });
  assert.equal(r.seguro.surte, '2026-11-20');
  assert.equal(r.seguro.inicio, '2026-11-23');
  assert.equal(r.presentarA, '2026-12-11');
  const aviso = r.seguro.avisos.find((t) => /sábados y domingos/.test(t));
  assert.ok(aviso, 'falta el aviso de la ley del acto');
  assert.match(aviso, /posterior/);
  assert.match(aviso, /lunes 23 de noviembre de 2026/);
  // El SAT notifica el vie 9-oct-2026: surte el lun 12-oct (inhábil en amparo, pero el surtimiento no se rige por el
  // art. 19); corre del 13-oct: 13-16 (1-4), 19-23 (5-9), 26-30 (10-14), lun 2-nov (15) → lun 2-nov-2026.
  const octubre = comoLaInterfaz({ plazoId: 'lamp-demanda', procId: 'amparo-indirecto', formaId: 'ley-del-acto', notificacion: '2026-10-09' });
  assert.equal(octubre.seguro.surte, '2026-10-12');
  assert.equal(octubre.presentarA, '2026-11-02');
});

test('regresión · transversal (TFJA): la notificación del SAT del vie 9-oct-2026 surte el lun 12, inhábil para el Tribunal', () => {
  // LFPCA 13-I-a: surte conforme a la ley de la resolución; Vence sólo descarta sábados y domingos → lun 12-oct.
  // Los 30 días corren desde el día siguiente en los días en que abren las Salas (LFPCA 74; Acuerdo SS/2/2026:
  // inhábiles el 2 y el 16 de noviembre): 13-16 oct (1-4), 19-23 (5-9), 26-30 (10-14), 3-6 nov (15-18), 9-13 (19-23),
  // 17-20 (24-27), 23, 24 y mié 25-nov (28-30) → 25-nov-2026. Con el calendario del Tribunal: surte 13-oct y 26-nov.
  const r = comoLaInterfaz({ plazoId: 'lfpca-demanda', procId: 'nulidad-federal', formaId: 'ley-resolucion-habil', notificacion: '2026-10-09' });
  assert.equal(r.seguro.surte, '2026-10-12');
  assert.equal(r.seguro.inicio, '2026-10-13');
  assert.equal(r.presentarA, '2026-11-25');
  assert.ok(r.seguro.avisos.some((t) => /martes 13 de octubre de 2026/.test(t)));
  // Vía sumaria: misma forma, misma regla.
  const sumaria = comoLaInterfaz({ plazoId: 'lfpca-sumaria-demanda', procId: 'nulidad-federal-sumaria', formaId: 'ley-resolucion-habil', notificacion: '2026-10-09' });
  assert.equal(sumaria.seguro.surte, '2026-10-12');
});

test('regresión · transversal (TFJA): notificación del vie 11-dic-2026, justo antes del cierre del Tribunal', () => {
  // Surte el lun 14-dic (sólo fines de semana). El plazo no corre del 14 al 31-dic ni el 1-ene (SS/2/2026), ni el
  // 2 y 3-ene: empieza el lun 4-ene-2027. 4-8 (1-5), 11-15 (6-10), 18-22 (11-15), 25-29 (16-20), 1-5 feb (21-25),
  // 8-12 feb (26-30) → vie 12-feb-2027, con el calendario cargado (el de 2027 del TFJA no se publica aún).
  const r = comoLaInterfaz({ plazoId: 'lfpca-demanda', procId: 'nulidad-federal', formaId: 'ley-resolucion-habil', notificacion: '2026-12-11' });
  assert.equal(r.seguro.surte, '2026-12-14');
  assert.equal(r.seguro.inicio, '2027-01-04');
  assert.equal(r.presentarA, '2027-02-12');
  assert.ok(r.seguro.avisos.some((t) => /lunes 4 de enero de 2027/.test(t)));
});

test('regresión · transversal: sin surteCon, el surtimiento sigue con el calendario del órgano', () => {
  // Las notificaciones del propio Tribunal surten con sus días hábiles (LFPCA 70 y 74): el 12-oct es inhábil → mar 13.
  // 14-16 (1-3), 19-23 (4-8), 26-30 (9-13), 3-6 nov (14-17), 9-13 (18-22), 17-20 (23-26), 23-26 (27-30) → jue 26-nov.
  const r = calcularConEscenarios({
    notificacion: '2026-10-09', plazo: { dias: 30, tipoDias: 'habiles' }, computo: { surte: 'dia-habil-siguiente' }, calendario: C.tfja,
  });
  assert.equal(r.seguro.surte, '2026-10-13');
  assert.equal(r.presentarA, '2026-11-26');
  assert.ok(!r.seguro.avisos.some((t) => /sábados y domingos/.test(t)));
});

// ------------------------------------------------------------------ 2. Suspensión con tope sin fecha de fin (R30)

test('regresión · R30 (d-tfja-suspendido): la suspensión «hasta un año» sin fecha de fin deja el plazo detenido', () => {
  // LFPCA 13: «el plazo se suspenderá hasta un año, si antes no se ha aceptado el cargo de representante de la sucesión».
  // Notificación lun 16-nov-2026 (inhábil para el TFJA) → surte mar 17 → corre 18, 19, 20, 23, 24, 25, 26, 27 y 30-nov
  // (9 días); fallece el mar 1-dic-2026: faltan 21. El año es sólo el tope: termina, a lo sumo, el 30-nov-2027, y el
  // plazo vuelve a correr a más tardar el mié 1-dic-2027.
  const fallecimiento = proc('nulidad-federal').suspensiones.find((s) => s.id === 'fallecimiento');
  assert.equal(fallecimiento.topeMeses, 12);
  const suspension = { desde: '2026-12-01', hasta: null, motivo: fallecimiento.nombre.toLowerCase(), cita: fallecimiento.cita, topeMeses: fallecimiento.topeMeses };
  const r = comoLaInterfaz({ plazoId: 'lfpca-demanda', procId: 'nulidad-federal', notificacion: '2026-11-16', suspensiones: [suspension] });
  assert.equal(r.presentarA, null);
  assert.deepEqual(r.suspendido, { desde: '2026-12-01', corridos: 9, faltan: 21, reanudaAMasTardar: '2027-12-01' });
  assert.ok(r.seguro.avisos.some((t) => /día inhábil/.test(t)), 'el 16-nov es inhábil para el TFJA');
  // Si se registra que el cargo se aceptó el vie 15-ene-2027, el plazo vuelve a correr: lun 18-ene (10) … 22 (14),
  // 25-29 (15-19), 1-5 feb (20-24), 8-12 (25-29), lun 15-feb-2027 (30).
  const aceptado = comoLaInterfaz({
    plazoId: 'lfpca-demanda', procId: 'nulidad-federal', notificacion: '2026-11-16', suspensiones: [{ ...suspension, hasta: '2027-01-15' }],
  });
  assert.equal(aceptado.presentarA, '2027-02-15');
});

test('regresión · R30: conSuspensiones deja abierta la suspensión con tope y guarda hasta cuándo puede durar', () => {
  const cal = conSuspensiones(CAL_PRUEBA, [{ desde: '2026-12-01', hasta: null, topeMeses: 12, motivo: 'fallecimiento' }]);
  const regla = cal.dias.at(-1);
  assert.equal(regla.abierta, true);
  assert.equal(regla.hasta, '2027-11-30'); // víspera del 1-dic-2027
  assert.equal(regla.reanudaAMasTardar, '2027-12-01');
  // Con fecha de fin registrada, la suspensión se cierra (y el tope la limita si se pasa del año).
  const cerrada = conSuspensiones(CAL_PRUEBA, [{ desde: '2026-12-01', hasta: '2028-03-01', topeMeses: 12, motivo: 'fallecimiento' }]).dias.at(-1);
  assert.equal(cerrada.abierta, false);
  assert.equal(cerrada.hasta, '2027-11-30');
});

test('regresión · R14 con la regla nueva: «hasta un año» desde el 29 de febrero', () => {
  // Plazo de 5 hábiles notificado lun 21-feb-2028: surte mar 22; corre 23, 24, 25 y lun 28 (4); el mar 29-feb empieza la
  // suspensión sin fecha de fin → detenido, falta 1. El 29-feb-2029 no existe: la lectura más corta del año termina la
  // suspensión el 27-feb-2029, así que a más tardar vuelve a correr el mié 28-feb-2029.
  const r = calcularPlazo({
    notificacion: '2028-02-21', plazo: { dias: 5, tipoDias: 'habiles' }, computo: { surte: 'dia-habil-siguiente' },
    calendario: CAL_PRUEBA, suspensiones: [{ desde: '2028-02-29', hasta: null, topeMeses: 12, motivo: 'fallecimiento' }],
  });
  assert.equal(r.vence ?? null, null);
  assert.deepEqual(r.suspendido, { desde: '2028-02-29', corridos: 4, faltan: 1, reanudaAMasTardar: '2029-02-28' });
});

test('regresión · una suspensión con tope que se cumplió antes de que empiece el plazo ya no lo detiene', () => {
  // Suspendido desde el 6-ene-2025 «hasta un año»: a lo sumo terminó el 5-ene-2026. Un plazo de 3 hábiles notificado
  // el lun 2-nov-2026 corre normal: surte mar 3; corre 4, 5 y vie 6-nov-2026.
  const r = calcularConEscenarios({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo: { surte: 'dia-habil-siguiente' },
    calendario: CAL_PRUEBA, suspensiones: [{ desde: '2025-01-06', hasta: null, topeMeses: 12, motivo: 'incapacidad' }],
  });
  assert.equal(r.suspendido, null);
  assert.equal(r.presentarA, '2026-11-06');
});

// ------------------------------------------------------------------ 3. La suspensión de una sola lectura (R17)

test('regresión · R17 (amparo): una suspensión abierta que sólo alcanza al probable no borra la fecha segura', () => {
  // Queja contra la suspensión provisional: 2 días (LAmp 98-I). Notificación a la parte el vie 11-dic-2026.
  // Seguro: surte «desde el día siguiente» (LAmp 31-II), sáb 12; corre lun 14 (1) y mar 15 (2) → mar 15-dic.
  // Probable: surte el hábil siguiente, lun 14; corre mar 15 (1); el mié 16 se suspenden las labores sin fecha de fin
  // (LAmp 19) → detenido con 1 día por correr. Presentar: 15-dic, avisando la otra lectura.
  const r = comoLaInterfaz({
    plazoId: 'lamp-queja-suspension', procId: 'amparo-indirecto', formaId: 'parte', notificacion: '2026-12-11', calendario: 'pjf-ene',
    suspensiones: [{ desde: '2026-12-16', hasta: null, motivo: 'suspensión de labores del órgano' }],
  });
  assert.equal(r.seguro.vence, '2026-12-15');
  assert.equal(r.presentarA, '2026-12-15');
  assert.equal(r.suspendido, null);
  assert.equal(r.difieren, false); // la interfaz enseña r.probable.vence cuando difieren: aquí no existe
  assert.deepEqual(r.otraLecturaSuspendida, { escenario: 'probable', desde: '2026-12-16', corridos: 1, faltan: 1, reanudaAMasTardar: null });
  assert.ok(r.seguro.avisos.some((t) => /otra lectura, el plazo queda detenido desde el miércoles 16 de diciembre de 2026/.test(t)));
});

test('regresión · R17 (variante JAM): el plazo doble dudoso queda detenido pero los 30 días vencen antes', () => {
  // Vía sumaria: 30 días (CPJAEMG 304 C); el doble (144, último párrafo) está por confirmar en esta vía.
  // Notificación lun 2-nov-2026 → surte mar 3; el día 30 es el mié 16-dic (16-nov inhábil). Fuerza mayor abierta desde
  // el jue 17-dic (art. 34): con 60 días el plazo queda detenido con 30 corridos y 30 por correr. Presentar: 16-dic.
  const r = comoLaInterfaz({
    plazoId: 'cpj-sumaria-demanda', procId: 'jam-sumaria', notificacion: '2026-11-02', modificadores: ['sin-medio-defensa'],
    suspensiones: [{ desde: '2026-12-17', hasta: null, motivo: 'fuerza mayor decretada por la autoridad' }],
  });
  assert.equal(r.presentarA, '2026-12-16');
  assert.equal(r.otraLecturaSuspendida.desde, '2026-12-17');
  assert.equal(r.otraLecturaSuspendida.corridos, 30);
  assert.equal(r.otraLecturaSuspendida.faltan, 30);
});

// ------------------------------------------------------------------ 4. La suspensión antes de que surta (R18)

test('regresión · R18 (JAM): una suspensión que empieza antes de que surta no recorre el surtimiento en la fecha preventiva', () => {
  // Ampliación en la vía sumaria: 3 días (304 F). Notificación mié 9-dic-2026; incidente de nulidad de notificaciones
  // promovido el jue 10 y resuelto el jue 17 (suspende: art. 290). Seguro: surte el hábil siguiente, jue 10 (art. 44); el
  // plazo empezaría el vie 11 pero no corre hasta el 17: vie 18 (1), lun 21 (2), vacaciones del 22-dic al 6-ene, jue
  // 7-ene-2027 (3). Probable (la suspensión también recorre el surtimiento): surte vie 18; lun 21 (1), 7-ene (2), 8-ene (3).
  const r = comoLaInterfaz({
    plazoId: 'cpj-sumaria-ampliacion', procId: 'jam-sumaria', notificacion: '2026-12-09',
    suspensiones: [{ desde: '2026-12-10', hasta: '2026-12-17', motivo: 'incidente de nulidad de notificaciones en trámite' }],
  });
  assert.equal(r.seguro.surte, '2026-12-10');
  assert.equal(r.seguro.vence, '2027-01-07');
  assert.equal(r.probable.surte, '2026-12-18');
  assert.equal(r.probable.vence, '2027-01-08');
  assert.equal(r.presentarA, '2027-01-07');
  assert.equal(r.difieren, true);
  assert.ok(r.dudas.some((d) => /antes de que surta efectos la notificación/.test(d.motivo)));
});

test('regresión · R18 (TFJA, Boletín): la suspensión que termina antes de que empiece el plazo no se lleva dos hábiles', () => {
  // Ampliación: 10 días (LFPCA 17). Publicación en el Boletín el lun 7-dic-2026; incidente del mar 8 al mié 9.
  // Seguro: surte al 2.º día hábil (LFPCA 65), mié 9; corre jue 10 (1), vie 11 (2); del 12-dic al 3-ene no corre
  // (fines de semana y SS/2/2026); 4-8 ene (3-7), 11, 12 y mié 13-ene-2027 (8-10).
  // Probable: 3.er día hábil sin contar los suspendidos: jue 10, vie 11, lun 4-ene → surte 4-ene; 5-8 (1-4), 11-15 (5-9),
  // lun 18-ene-2027 (10).
  const r = comoLaInterfaz({
    plazoId: 'lfpca-ampliacion', procId: 'nulidad-federal', formaId: 'boletin', notificacion: '2026-12-07',
    suspensiones: [{ desde: '2026-12-08', hasta: '2026-12-09', motivo: 'incidente de nulidad de notificaciones en trámite' }],
  });
  assert.equal(r.seguro.surte, '2026-12-09');
  assert.equal(r.seguro.vence, '2027-01-13');
  assert.equal(r.probable.surte, '2027-01-04');
  assert.equal(r.probable.vence, '2027-01-18');
  assert.equal(r.presentarA, '2027-01-13');
});

// ------------------------------------------------------------------ 5. «Mismo día o hábil siguiente» y suspensión abierta (R19)

test('regresión · R19: constancia electrónica en sábado con suspensión de labores abierta: detenido, sin error', () => {
  // Queja contra la suspensión: 2 días (98-I). Constancia el sáb 12-dic-2026: surte el día hábil siguiente (P./J.
  // 220/2026, en data/). Seguro: la suspensión no recorre el surtimiento → surte lun 14 y el plazo, que empezaría el mar 15,
  // queda detenido: 0 corridos, faltan 2. Probable: el lun 14 ya no es hábil (LAmp 19, «aquellos en que se suspendan
  // las labores») → no llega a surtir: detenido desde el 14.
  let r;
  assert.doesNotThrow(() => {
    r = comoLaInterfaz({
      plazoId: 'lamp-queja-suspension', procId: 'amparo-indirecto', formaId: 'electronica', notificacion: '2026-12-12', calendario: 'pjf',
      suspensiones: [{ desde: '2026-12-14', hasta: null, motivo: 'suspensión de labores del órgano' }],
    });
  });
  assert.equal(r.presentarA, null);
  assert.equal(r.suspendido.corridos, 0);
  assert.equal(r.suspendido.faltan, 2);
  assert.equal(r.seguro.surte, '2026-12-14');
  assert.equal(r.seguro.suspendido.desde, '2026-12-15');
  assert.equal(r.probable.surte, null);
  assert.equal(r.probable.suspendido.desde, '2026-12-14');
});

// ------------------------------------------------------------------ 6. Meses: prórroga a un mes suspendido (R20)

test('regresión · R20: plazo por meses que se prorroga a un mes con suspensión abierta: detenido y sin colgarse', () => {
  // 1 mes, notificación jue 28-ene-2027 → surte vie 29 → inicia sáb 30-ene. No existe el 30-feb: «el término será el
  // primer día hábil del siguiente mes de calendario» (CFF 12, párr. cuarto, en data/caducidades.json) → lun 1-mar, pero
  // desde ese día el plazo está suspendido sin fecha de fin → detenido desde el 1-mar: corrieron los 30 días del 30-ene
  // al 28-feb y queda el último día.
  const t0 = Date.now();
  const r = calcularPlazo({
    notificacion: '2027-01-28', plazo: { dias: 1, tipoDias: 'meses' }, computo: { surte: 'dia-habil-siguiente' },
    calendario: C.sat, suspensiones: [{ desde: '2027-03-01', hasta: null, motivo: 'suspensión abierta' }],
  });
  assert.ok(Date.now() - t0 < 2000, 'no debe recorrer el calendario hasta el año 9999');
  assert.equal(r.vence ?? null, null);
  assert.equal(r.inicio, '2027-01-30');
  assert.deepEqual(r.suspendido, { desde: '2027-03-01', corridos: 30, faltan: 1, reanudaAMasTardar: null });
});

test('regresión · R20: sumarMesesFechaAFecha respeta la suspensión abierta y tiene tope', () => {
  const conAbierta = conSuspensiones(C.sat, [{ desde: '2027-03-01', hasta: null, motivo: 'suspensión abierta' }]);
  assert.deepEqual(sumarMesesFechaAFecha('2027-01-30', 1, conAbierta), { fecha: null, prorrogado: true, suspendido: { desde: '2027-03-01' } });
  // Un calendario sin ningún día hábil (inventado) ya no da vueltas hasta el año 9999: avisa.
  const cerrado = { dias: [{ tipo: 'rango', desde: '2027-01-01', hasta: '9999-12-31', motivo: 'Cerrado (prueba)', estado: 'verificado' }] };
  const t0 = Date.now();
  assert.throws(() => sumarMesesFechaAFecha('2027-01-30', 1, cerrado), /ningún día hábil/);
  assert.ok(Date.now() - t0 < 2000);
});

// ------------------------------------------------------------------ 7. Naturales, meses y años descuentan suspensiones (R21)

test('regresión · R21: en días naturales, la suspensión en medio del plazo se descuenta', () => {
  // 10 naturales; notificación jue 7-ene-2027 → surte vie 8 (CPJAEMG 44) → corre sáb 9 (1), dom 10 (2); suspendido
  // del 11 al 15; sáb 16 (3) … sáb 23 (10). Vence en sábado → se recorre (art. 35) al lun 25-ene-2027.
  const base = {
    notificacion: '2027-01-07', plazo: { dias: 10, tipoDias: 'naturales' }, computo: { surte: 'dia-habil-siguiente' }, calendario: C['jam-leon'],
  };
  const r = calcularPlazo({ ...base, suspensiones: [{ desde: '2027-01-11', hasta: '2027-01-15', motivo: 'fuerza mayor decretada por la autoridad' }] });
  assert.equal(r.vence, '2027-01-25');
  // Abierta desde el 11: corrieron 2 y faltan 8.
  const abierta = calcularPlazo({ ...base, suspensiones: [{ desde: '2027-01-11', hasta: null, motivo: 'fuerza mayor decretada por la autoridad' }] });
  assert.deepEqual(abierta.suspendido, { desde: '2027-01-11', corridos: 2, faltan: 8, reanudaAMasTardar: null });
});

test('regresión · R21: en meses, los días suspendidos en medio del plazo también se descuentan', () => {
  // 1 mes que inicia el vie 15-ene-2027 (surte el mismo día de la notificación, jue 14): vencería el lun 15-feb-2027
  // (mismo día del mes posterior; CPJAEMG 33-III). Estuvo suspendido del 20 al 29-ene (10 días que no corren) →
  // jue 25-feb-2027, hábil.
  const r = calcularPlazo({
    notificacion: '2027-01-14', plazo: { dias: 1, tipoDias: 'meses' }, computo: { surte: 'mismo-dia' }, calendario: CAL_PRUEBA,
    suspensiones: [{ desde: '2027-01-20', hasta: '2027-01-29', motivo: 'incidente' }],
  });
  assert.equal(r.inicio, '2027-01-15');
  assert.equal(r.vence, '2027-02-25');
  // Sin la suspensión, la fecha a fecha de siempre.
  const sin = calcularPlazo({ notificacion: '2027-01-14', plazo: { dias: 1, tipoDias: 'meses' }, computo: { surte: 'mismo-dia' }, calendario: CAL_PRUEBA });
  assert.equal(sin.vence, '2027-02-15');
});

// ------------------------------------------------------------------ 8. El resumen de la cuenta (R28)

test('regresión · R28: un festivo dentro de las vacaciones no parte su renglón', () => {
  // cpj-prevencion (5 días, art. 267), notificación jue 17-dic-2026: surte vie 18; lun 21 (1); vacaciones del 22-dic al
  // 6-ene (Circular 004/JAM LEÓN/2026), con el 25-dic y el 1-ene adentro; 7 (2), 8 (3), 11 (4), mar 12-ene-2027 (5).
  const jam = calcularPlazo({
    notificacion: '2026-12-17', plazo: { dias: 5, tipoDias: 'habiles' }, computo: { surte: 'dia-habil-siguiente' }, calendario: C['jam-leon'],
  });
  assert.equal(jam.vence, '2027-01-12');
  assert.deepEqual(inhabilesResumidos(jam.pasos), [
    '2026-12-19..2026-12-20 Sábado o domingo (2)',
    '2026-12-22..2027-01-06 Segundo periodo de vacaciones de los Juzgados (16)',
    '2027-01-09..2027-01-10 Sábado o domingo (2)',
  ]);
  // Juzgado de Distrito con vacaciones del 16 al 31-dic (con el 25-dic adentro): constancia del sáb 12-dic (R05).
  const pjf = calcularPlazo({
    notificacion: '2026-12-12', plazo: { dias: 10, tipoDias: 'habiles' }, computo: { surte: 'mismo-dia-o-habil-siguiente' }, calendario: C['pjf-dic'],
  });
  assert.equal(pjf.vence, '2027-01-14');
  assert.deepEqual(inhabilesResumidos(pjf.pasos), [
    '2026-12-13..2026-12-13 Sábado o domingo (1)',
    '2026-12-16..2026-12-31 Vacaciones del juzgado (segunda quincena de diciembre de 2026) (16)',
    '2027-01-01..2027-01-01 1 de enero (1)',
    '2027-01-02..2027-01-03 Sábado o domingo (2)',
    '2027-01-09..2027-01-10 Sábado o domingo (2)',
  ]);
  // Una suspensión sigue ganando sobre las vacaciones que se enciman (R03): un solo renglón del 21-dic al 8-ene.
  const r03 = calcularPlazo({
    notificacion: '2026-12-16', plazo: { dias: 5, tipoDias: 'habiles' }, computo: { surte: 'dia-habil-siguiente' }, calendario: C['jam-leon'],
    suspensiones: [{ desde: '2026-12-21', hasta: '2027-01-08', motivo: 'fuerza mayor decretada por la autoridad' }],
  });
  assert.equal(r03.vence, '2027-01-14');
  assert.ok(inhabilesResumidos(r03.pasos).includes('2026-12-21..2027-01-08 Plazo suspendido: fuerza mayor decretada por la autoridad (19)'));
});

// ------------------------------------------------------------------ 9. d-jam-sumaria: nulidad de notificaciones en la vía sumaria

test('regresión · vía sumaria municipal: el incidente de nulidad de notificaciones tiene 3 días (304 N) y la otra lectura, 5 (294 y 304 A)', () => {
  const def = reglas.plazos['cpj-sumaria-nulidad-notificaciones'];
  assert.equal(def.dias, 3);
  assert.equal(def.diasProbable, 5);
  assert.equal(def.estado, 'por-confirmar');
  assert.equal(def.cita.articulo, '304 N');
  assert.match(def.cita.texto, /A falta de disposición expresa que establezca el plazo respectivo en la vía sumaria, se aplicará el de tres días/);
  const citas = Object.fromEntries(def.formas[0].citas.map((c) => [c.articulo, c]));
  assert.match(citas['294'].texto, /dentro de los cinco días siguientes a aquél en que se haya tenido conocimiento de la notificación/);
  assert.match(citas['304 A'].texto, /en lo no previsto, se aplicarán las demás disposiciones del presente Código/);
  assert.equal(citas['304 A'].pagina, 66);
  // En la vía sumaria el incidente conserva su tipo (el que usan los asuntos ya registrados y la demostración) y su
  // campo «plazo» apunta a la regla de esta vía; la ordinaria conserva los cinco días de su regla expresa.
  const sumaria = proc('jam-sumaria').incidentes.find((i) => i.id === 'cpj-nulidad-notificaciones');
  assert.equal(sumaria.plazo, 'cpj-sumaria-nulidad-notificaciones');
  assert.equal(sumaria.suspende, true);
  const ordinaria = proc('jam-ordinaria').incidentes.find((i) => i.id === 'cpj-nulidad-notificaciones');
  assert.equal(ordinaria.plazo, undefined);
  assert.equal(reglas.plazos['cpj-nulidad-notificaciones'].dias, 5);
  // El incidente de la demostración (d-jam-sumaria) sigue encontrando su tipo en la vía sumaria.
  const demo = leer('asuntos-demo.json').asuntos.find((a) => a.id === 'd-jam-sumaria');
  assert.ok(demo.incidentes.every((inc) => proc(demo.procedimiento).incidentes.some((t) => t.id === inc.tipo)));
});

test('regresión · d-jam-sumaria: el incidente por promover vence el 15-dic (3 días) y avisa la otra lectura', () => {
  // Conocimiento de la notificación irregular: jue 10-dic-2026. Corre desde el día siguiente, sólo en hábiles (CPJAEMG
  // 33-I y II): vie 11 (1), lun 14 (2), mar 15 (3) → 15-dic. Otra lectura: 5 días (294) y surtimiento al hábil siguiente
  // (44): surte vie 11; lun 14 (1), 15, 16, 17, vie 18 (5) → 18-dic. (Con 5 días sin ese surtimiento serían el 17-dic: el
  // escenario probable de Vence junta todas las lecturas tardías.)
  // El plazo del incidente se resuelve como debe hacerlo la interfaz: tipo.plazo ?? tipo.id.
  const tipo = proc('jam-sumaria').incidentes.find((t) => t.id === 'cpj-nulidad-notificaciones');
  const r = comoLaInterfaz({ plazoId: tipo.plazo ?? tipo.id, procId: 'jam-sumaria', notificacion: '2026-12-10' });
  assert.equal(r.seguro.vence, '2026-12-15');
  assert.equal(r.probable.vence, '2026-12-18');
  assert.equal(r.presentarA, '2026-12-15');
  assert.equal(r.difieren, true);
  assert.ok(r.dudas.some((d) => /3 o 5 días/.test(d.motivo)));
});

// ------------------------------------------------------------------ El tablero de demostración no cambia (R31)

test('regresión · las fechas del tablero de demostración no cambian (R31)', () => {
  const fechas = {
    'd-tfja': comoLaInterfaz({ plazoId: 'lfpca-ampliacion', procId: 'nulidad-federal', notificacion: '2026-12-11' }).presentarA,
    'd-amparo-queja': comoLaInterfaz({ plazoId: 'lamp-queja-suspension', procId: 'amparo-indirecto', formaId: 'parte', notificacion: '2026-12-10', calendario: 'pjf-ene' }).presentarA,
    'd-amparo-revision': comoLaInterfaz({ plazoId: 'lamp-revision', procId: 'amparo-indirecto', formaId: 'parte', notificacion: '2026-12-08', calendario: 'pjf-dic' }).presentarA,
    'd-jam-doble': comoLaInterfaz({ plazoId: 'cpj-demanda', procId: 'jam-ordinaria', notificacion: '2026-11-20', modificadores: ['sin-medio-defensa'] }).presentarA,
    'd-jam-sumaria': comoLaInterfaz({ plazoId: 'cpj-sumaria-ampliacion', procId: 'jam-sumaria', notificacion: '2026-12-09' }).presentarA,
    'd-jam-aclaracion': comoLaInterfaz({ plazoId: 'cpj-revision', procId: 'jam-ordinaria', notificacion: '2026-12-09' }).presentarA,
  };
  // Cuentas a mano de la auditoría (auditoria-recalculo.json y R31).
  assert.deepEqual(fechas, {
    'd-tfja': '2027-01-19',
    'd-amparo-queja': '2026-12-15',
    'd-amparo-revision': '2027-01-11',
    'd-jam-doble': '2027-03-04',
    'd-jam-sumaria': '2026-12-15',
    'd-jam-aclaracion': '2027-01-11',
  });
});

test('regresión · transversal (JAM León): la multa notificada el lun 21-dic-2026 surte el 22 (día de la autoridad) aunque el Juzgado esté de vacaciones', () => {
  // CPJAEMG, art. 44: la notificación surte el día hábil siguiente; la del acto la hizo la autoridad, no el Juzgado.
  // Cálculo a mano del verificador independiente: surte el mar 22-dic; los 30 días hábiles corren con el calendario
  // del Juzgado (vacaciones del 22-dic al 6-ene) y vencen el jue 18-feb-2027. Antes Vence daba el 19-feb.
  const def = reglas.plazos['cpj-demanda'];
  const forma = def.formas.find((f) => f.id === 'acto-autoridad');
  const r = calcularConEscenarios({
    notificacion: '2026-12-21',
    plazo: { dias: def.dias, tipoDias: def.tipoDias ?? 'habiles' },
    computo: { surte: forma.surte, surteCon: forma.surteCon },
    calendario: C['jam-leon'], suspensiones: [], modificadores: [],
  });
  assert.equal(r.seguro.surte, '2026-12-22');
  assert.equal(r.presentarA, '2027-02-18');
  assert.ok(r.seguro.avisos.some((t) => /ley que rige el acto/.test(t)));
});
