// Variables que cambian el cómputo: plazo doble, suspensiones, meses y años, cómputo desde el mismo día.
// Calendario de PRUEBA, inventado: no representa a ningún órgano real.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { calcularPlazo, calcularConEscenarios, sumarMesesFechaAFecha, mismoDiaMeses } from '../src/motor.js';

const cal = {
  dias: [
    { tipo: 'fin-de-semana', motivo: 'Sábado o domingo', estado: 'verificado' },
    { tipo: 'fijo', mes: 1, dia: 1, motivo: '1 de enero', estado: 'verificado' },
  ],
};
const computo = { surte: 'dia-habil-siguiente' };

test('variables: plazo doble verificado aplica en los dos escenarios', () => {
  const r = calcularConEscenarios({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo, calendario: cal,
    modificadores: [{ nombre: 'Plazo doble', multiplicar: 2, estado: 'verificado' }],
  });
  // surte mar 3; corre 4, 5, 6, 9, 10, 11 → 6 días
  assert.equal(r.seguro.dias, 6);
  assert.equal(r.presentarA, '2026-11-11');
  assert.equal(r.difieren, false);
});

test('variables: plazo doble dudoso sólo en el escenario probable', () => {
  const r = calcularConEscenarios({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo, calendario: cal,
    modificadores: [{ nombre: 'Plazo doble', multiplicar: 2, estado: 'por-confirmar' }],
  });
  assert.equal(r.seguro.vence, '2026-11-06');
  assert.equal(r.probable.vence, '2026-11-11');
  assert.equal(r.presentarA, '2026-11-06');
  assert.match(r.dudas.map((d) => d.motivo).join(' '), /Plazo doble/);
});

test('variables: una suspensión cerrada detiene el plazo', () => {
  const r = calcularPlazo({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo, calendario: cal,
    suspensiones: [{ desde: '2026-11-05', hasta: '2026-11-10', motivo: 'Incidente de previo y especial pronunciamiento' }],
  });
  // corre 4 (1); suspendido del 5 al 10; corre 11 (2), 12 (3)
  assert.equal(r.vence, '2026-11-12');
  assert.ok(r.pasos.some((p) => p.tipo === 'inhabil' && p.motivos.some((m) => m.clase === 'suspension')));
});

test('variables: una suspensión abierta deja el plazo detenido y dice cuánto falta', () => {
  const r = calcularConEscenarios({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo, calendario: cal,
    suspensiones: [{ desde: '2026-11-05', hasta: null, motivo: 'Fallecimiento del interesado' }],
  });
  assert.equal(r.presentarA, null);
  assert.equal(r.suspendido.desde, '2026-11-05');
  assert.equal(r.suspendido.corridos, 1);
  assert.equal(r.suspendido.faltan, 2);
});

test('variables: suspensión «hasta un año» con tope', () => {
  // Esta prueba esperaba antes vence = 2027-11-08 con la suspensión SIN fecha de fin: daba por hecho que
  // la suspensión dura el año completo y entregaba esa fecha como vencimiento firme. Estaba mal. El año es
  // sólo el tope: la incapacidad suspende el plazo «hasta por un año» y «La suspensión cesará tan pronto
  // como se acredite que se ha aceptado el cargo de persona tutora» (LFPCA, art. 13, texto en data/reglas.json).
  // Si el cargo se acepta antes, el plazo vence semanas después de esa aceptación, no en noviembre de 2027:
  // 2027-11-08 es la fecha MÁS TARDÍA posible, contra la regla de Vence de dar la más temprana
  // (auditoría adversarial, R30 y d-tfja-suspendido). Mientras no se registre el fin, el plazo queda detenido.
  const r = calcularPlazo({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo, calendario: cal,
    suspensiones: [{ desde: '2026-11-05', hasta: null, topeMeses: 12, motivo: 'Incapacidad decretada' }],
  });
  assert.equal(mismoDiaMeses('2026-11-05', 12), '2027-11-05');
  // surte mar 3; corre mié 4 (1); detenido desde el jue 5 con 2 por correr; el tope termina el 4-nov-2027,
  // así que a más tardar vuelve a correr el vie 5-nov-2027.
  assert.equal(r.vence ?? null, null);
  assert.deepEqual(r.suspendido, { desde: '2026-11-05', corridos: 1, faltan: 2, reanudaAMasTardar: '2027-11-05' });
  // La fecha que antes se daba como firme sigue saliendo cuando se registra que la suspensión duró el año:
  // suspendido del 5-nov-2026 al 4-nov-2027; corre el 5-nov-2027 (vie) y el 8-nov-2027 (lun).
  const cerrada = calcularPlazo({
    notificacion: '2026-11-02', plazo: { dias: 3, tipoDias: 'habiles' }, computo, calendario: cal,
    suspensiones: [{ desde: '2026-11-05', hasta: '2027-11-04', topeMeses: 12, motivo: 'Incapacidad decretada' }],
  });
  assert.equal(cerrada.vence, '2027-11-08');
});

test('variables: plazos por mes y por año, fecha a fecha', () => {
  // 31 de enero + 1 mes: no existe el 31 de febrero → primer día hábil de marzo (2027-03-01, lunes)
  assert.deepEqual(sumarMesesFechaAFecha('2027-01-31', 1, cal), { fecha: '2027-03-01', prorrogado: true });
  const r = calcularPlazo({
    notificacion: '2021-03-12', plazo: { dias: 5, tipoDias: 'anios' }, computo, calendario: cal,
  });
  // surte lun 15-mar-2021; inicia mar 16; 5 años → lun 16-mar-2026
  assert.equal(r.inicio, '2021-03-16');
  assert.equal(r.vence, '2026-03-16');
});

test('variables: plazo en años que vence en inhábil se recorre', () => {
  const r = calcularPlazo({
    notificacion: '2021-01-07', plazo: { dias: 1, tipoDias: 'anios' }, computo, calendario: cal,
  });
  // surte vie 8; inicia sáb 9-ene-2021; vence dom 9-ene-2022 → se recorre al lun 10
  assert.equal(r.vence, '2022-01-10');
  assert.ok(r.pasos.some((p) => p.tipo === 'recorre'));
});

test('variables: surte al segundo o al tercer día hábil (Boletín Jurisdiccional)', () => {
  // Publicación el viernes 6-nov-2026: hábiles siguientes lun 9 (1.º), mar 10 (2.º), mié 11 (3.º).
  const base = { notificacion: '2026-11-06', plazo: { dias: 1, tipoDias: 'habiles' }, calendario: cal };
  const segundo = calcularPlazo({ ...base, computo: { surte: 'segundo-dia-habil-siguiente' } });
  assert.equal(segundo.surte, '2026-11-10');
  assert.equal(segundo.vence, '2026-11-11');
  const r = calcularConEscenarios({ ...base, computo: { surte: { seguro: 'segundo-dia-habil-siguiente', probable: 'tercer-dia-habil-siguiente' } } });
  assert.equal(r.presentarA, '2026-11-11');
  assert.equal(r.probable.vence, '2026-11-12');
});

test('variables: constancia electrónica en día inhábil surte el día hábil siguiente', () => {
  const sabado = calcularPlazo({
    notificacion: '2026-11-07', plazo: { dias: 1, tipoDias: 'habiles' }, computo: { surte: 'mismo-dia-o-habil-siguiente' }, calendario: cal,
  });
  assert.equal(sabado.surte, '2026-11-09'); // lunes
  assert.equal(sabado.vence, '2026-11-10');
  const lunes = calcularPlazo({
    notificacion: '2026-11-09', plazo: { dias: 1, tipoDias: 'habiles' }, computo: { surte: 'mismo-dia-o-habil-siguiente' }, calendario: cal,
  });
  assert.equal(lunes.surte, '2026-11-09');
  assert.equal(lunes.vence, '2026-11-10');
});

test('variables: cómputo «a partir del día» (corre el mismo día)', () => {
  const r = calcularPlazo({
    notificacion: '2026-11-02', plazo: { dias: 2, tipoDias: 'habiles' },
    computo: { surte: 'mismo-dia', corre: 'mismo-dia' }, calendario: cal,
  });
  assert.equal(r.inicio, '2026-11-02');
  assert.equal(r.vence, '2026-11-03');
});
