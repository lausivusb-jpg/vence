// Prescripción con interrupciones, suspensiones y tope. Fechas inventadas para probar el cálculo.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { calcularPrescripcion } from '../src/prescripcion.js';

test('prescripción: cinco años fecha a fecha', () => {
  const r = calcularPrescripcion({ inicio: '2020-03-10', anios: 5, hoy: '2026-12-11' });
  assert.equal(r.fin, '2025-03-10');
  assert.equal(r.consumada, true);
});

test('prescripción: una interrupción hace que el plazo vuelva a empezar', () => {
  const r = calcularPrescripcion({
    inicio: '2020-03-10', anios: 5, hoy: '2026-12-11',
    interrupciones: [{ fecha: '2023-06-01', motivo: 'Gestión de cobro notificada' }],
  });
  assert.equal(r.corre, '2023-06-01');
  assert.equal(r.fin, '2028-06-01');
  assert.equal(r.consumada, false);
});

test('prescripción: una interrupción tardía no revive el plazo', () => {
  const r = calcularPrescripcion({
    inicio: '2018-01-15', anios: 5, hoy: '2026-12-11',
    interrupciones: [{ fecha: '2024-02-01', motivo: 'Requerimiento de pago' }],
  });
  assert.equal(r.fin, '2023-01-15');
  assert.equal(r.ignoradas.length, 1);
  assert.match(r.ignoradas[0].razon, /consumado/);
});

test('prescripción: la suspensión alarga el plazo los días que duró', () => {
  const r = calcularPrescripcion({
    inicio: '2020-01-01', anios: 5,
    suspensiones: [{ desde: '2021-01-01', hasta: '2021-01-10', motivo: 'Procedimiento suspendido' }],
  });
  assert.equal(r.fin, '2025-01-11');
  assert.equal(r.diasSuspendidos, 10);
});

test('prescripción: el tope máximo corta las interrupciones', () => {
  const r = calcularPrescripcion({
    inicio: '2015-05-20', anios: 5, topeAnios: 10, hoy: '2026-12-11',
    interrupciones: [{ fecha: '2019-05-01', motivo: 'Gestión' }, { fecha: '2023-04-01', motivo: 'Gestión' }],
  });
  // sin tope vencería el 1-abr-2028; con tope de 10 años desde el inicio, el 20-may-2025
  assert.equal(r.topeAplicado, '2025-05-20');
  assert.equal(r.fin, '2025-05-20');
  assert.equal(r.consumada, true);
});

test('prescripción: una suspensión abierta detiene el cálculo', () => {
  const r = calcularPrescripcion({
    inicio: '2022-01-01', anios: 5, suspensiones: [{ desde: '2023-01-01', hasta: null, motivo: 'Juicio en trámite' }],
  });
  assert.equal(r.fin, null);
  assert.equal(r.suspendido.desde, '2023-01-01');
});
