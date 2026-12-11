import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  diaSemana, enesimoDiaSemana, domingoDePascua, fechaLarga, sumarDias, esIsoValida,
} from '../src/fechas.js';
import { motivosDelDia, esInhabil, diasHabilesEntre } from '../src/calendario.js';
import { calcularPlazo, calcularConEscenarios, resumirPasos } from '../src/motor.js';

// Calendario de PRUEBA, inventado para ejercitar el motor. No representa a ningún órgano real.
const calendarioPrueba = {
  id: 'prueba',
  dias: [
    { tipo: 'fin-de-semana', motivo: 'Sábado o domingo', estado: 'verificado' },
    { tipo: 'fijo', mes: 1, dia: 1, motivo: '1 de enero', estado: 'verificado' },
    { tipo: 'dia', fecha: '2026-12-14', motivo: 'Circular no publicada', estado: 'por-confirmar' },
    { tipo: 'rango', desde: '2026-12-21', hasta: '2026-12-31', motivo: 'Vacaciones', estado: 'verificado' },
  ],
};

test('fechas: día de la semana y formato largo', () => {
  assert.equal(diaSemana('2026-12-11'), 5);
  assert.equal(fechaLarga('2026-12-11'), 'viernes 11 de diciembre de 2026');
  assert.equal(sumarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(esIsoValida('2026-02-30'), false);
  assert.equal(esIsoValida('2026-02-28'), true);
});

test('fechas: n-ésimo día de la semana', () => {
  assert.equal(enesimoDiaSemana(2026, 2, 1, 1), '2026-02-02'); // primer lunes de febrero
  assert.equal(enesimoDiaSemana(2026, 3, 1, 3), '2026-03-16'); // tercer lunes de marzo
  assert.equal(enesimoDiaSemana(2026, 11, 1, 3), '2026-11-16'); // tercer lunes de noviembre
});

test('fechas: domingo de Pascua', () => {
  assert.equal(domingoDePascua(2025), '2025-04-20');
  assert.equal(domingoDePascua(2026), '2026-04-05');
  assert.equal(domingoDePascua(2027), '2027-03-28');
});

test('calendario: motivos y escenarios', () => {
  assert.equal(esInhabil('2026-12-12', calendarioPrueba), true); // sábado
  assert.equal(esInhabil('2026-12-14', calendarioPrueba, 'seguro'), false); // dudoso cuenta como hábil
  assert.equal(esInhabil('2026-12-14', calendarioPrueba, 'probable'), true);
  assert.deepEqual(motivosDelDia('2026-12-25', calendarioPrueba).map((m) => m.motivo), ['Vacaciones']);
  assert.equal(diasHabilesEntre('2026-12-15', '2026-12-18', calendarioPrueba), 4);
  assert.equal(diasHabilesEntre('2026-12-18', '2026-12-15', calendarioPrueba), -3);
});

test('motor: plazo de 5 días hábiles que cruza vacaciones, en los dos escenarios', () => {
  const args = {
    notificacion: '2026-12-11',
    plazo: { dias: 5, tipoDias: 'habiles' },
    computo: { surte: 'dia-habil-siguiente' },
    calendario: calendarioPrueba,
  };
  // Seguro: el 14 (dudoso) cuenta como hábil → surte el lunes 14; corre 15, 16, 17, 18 y 4 de enero.
  const seguro = calcularPlazo({ ...args, escenario: 'seguro' });
  assert.equal(seguro.surte, '2026-12-14');
  assert.equal(seguro.inicio, '2026-12-15');
  assert.equal(seguro.vence, '2027-01-04');
  // Probable: el 14 es inhábil → surte el 15; corre 16, 17, 18, 4 y 5 de enero.
  const probable = calcularPlazo({ ...args, escenario: 'probable' });
  assert.equal(probable.surte, '2026-12-15');
  assert.equal(probable.vence, '2027-01-05');

  const ambos = calcularConEscenarios(args);
  assert.equal(ambos.difieren, true);
  assert.equal(ambos.presentarA, '2027-01-04');
  assert.equal(ambos.dudas[0].motivo, 'Circular no publicada');
});

test('motor: dos lecturas de "surte efectos"; el escenario seguro usa la más temprana', () => {
  const args = {
    notificacion: '2026-12-11', // viernes
    plazo: { dias: 1, tipoDias: 'habiles' },
    computo: { surte: { seguro: 'dia-siguiente', probable: 'dia-habil-siguiente' } },
    calendario: { dias: [{ tipo: 'fin-de-semana', motivo: 'Sábado o domingo', estado: 'verificado' }] },
  };
  const r = calcularConEscenarios(args);
  assert.equal(r.seguro.surte, '2026-12-12'); // sábado (día natural siguiente)
  assert.equal(r.seguro.vence, '2026-12-14'); // lunes
  assert.equal(r.probable.surte, '2026-12-14');
  assert.equal(r.probable.vence, '2026-12-15');
  assert.equal(r.presentarA, '2026-12-14');
});

test('motor: resumen de la cuenta junta días seguidos', () => {
  const r = calcularPlazo({
    notificacion: '2026-12-11',
    plazo: { dias: 5, tipoDias: 'habiles' },
    computo: { surte: 'dia-habil-siguiente' },
    calendario: calendarioPrueba,
    escenario: 'seguro',
  });
  const grupos = resumirPasos(r.pasos);
  const vacaciones = grupos.find((g) => g.clave === 'Vacaciones');
  assert.equal(vacaciones.desde, '2026-12-21');
  assert.equal(vacaciones.hasta, '2026-12-31');
  assert.equal(vacaciones.cuantos, 11);
  const ultimo = grupos[grupos.length - 1];
  assert.equal(ultimo.tipo, 'corre');
  assert.equal(ultimo.desde, '2027-01-04');
});

test('motor: rechaza un plazo sin días', () => {
  assert.throws(() => calcularPlazo({
    notificacion: '2026-12-11', plazo: { dias: 0, tipoDias: 'habiles' },
    computo: { surte: 'mismo-dia' }, calendario: calendarioPrueba,
  }));
});
