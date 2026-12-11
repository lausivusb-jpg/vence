import { test } from 'node:test';
import assert from 'node:assert/strict';

import { leerAcuerdo, numeroEnPalabras, fechasEnTexto, normalizar } from '../src/lector.js';

// Todos los textos de esta prueba son inventados: no corresponden a ningún expediente real.

test('lector: números escritos con palabras', () => {
  assert.equal(numeroEnPalabras('treinta y uno'), 31);
  assert.equal(numeroEnPalabras('dos mil veintiséis'), 2026);
  assert.equal(numeroEnPalabras('primero'), 1);
  assert.equal(numeroEnPalabras('veinte'), 20);
  assert.equal(numeroEnPalabras('15'), 15);
  assert.equal(numeroEnPalabras('muchos'), null);
});

test('lector: normalizar conserva la longitud', () => {
  const t = 'León, Guanajuato, a once de diciembre';
  assert.equal(normalizar(t).length, t.length);
  assert.equal(normalizar('Ñandú ÁÉÍÓÚ'), 'nandu aeiou');
});

test('lector: fechas en número y en palabras', () => {
  const f = fechasEnTexto('Ciudad de México, a 3 de diciembre de 2026. Recibido el primero de diciembre del año dos mil veintiséis.');
  assert.deepEqual(f.map((x) => x.fecha), ['2026-12-03', '2026-12-01']);
});

test('lector: admisión con fecha en palabras', () => {
  const r = leerAcuerdo(
    'León, Guanajuato, a once de diciembre de dos mil veintiséis.\n'
    + 'Vista la demanda presentada por TALLER EJEMPLO, S.A. DE C.V., se admite a trámite la demanda; '
    + 'córrase traslado a la autoridad demandada.',
  );
  assert.equal(r.actuacion, 'admision');
  assert.equal(r.fechaAcuerdo, '2026-12-11');
  assert.equal(r.confianza, 'alta');
  assert.match(r.cita, /se admite a trámite la demanda/);
});

test('lector: contestación que abre la ampliación, con plazo en el texto', () => {
  const r = leerAcuerdo(
    'Ciudad de México, a 3 de diciembre de 2026. Se tiene a la autoridad demandada produciendo contestación '
    + 'a la demanda. Con fundamento en la ley de la materia, se concede a la parte actora el término de veinte días '
    + 'para ampliar su demanda.',
  );
  assert.equal(r.actuacion, 'contestacion-ampliacion');
  assert.equal(r.fechaAcuerdo, '2026-12-03');
  assert.equal(r.plazoEnTexto.dias, 20);
  assert.match(r.plazoEnTexto.cita, /término de veinte días/);
});

test('lector: plazo para alegatos en días hábiles', () => {
  const r = leerAcuerdo(
    'Aguascalientes, Ags., a diez de diciembre de dos mil veintiséis. Se concede a las partes un plazo de cinco días '
    + 'hábiles para que formulen alegatos por escrito.',
  );
  assert.equal(r.actuacion, 'alegatos');
  assert.equal(r.plazoEnTexto.dias, 5);
  assert.equal(r.plazoEnTexto.tipoDias, 'habiles');
});

test('lector: sentencia de amparo', () => {
  const r = leerAcuerdo('Por lo expuesto, se resuelve: PRIMERO. La Justicia de la Unión ampara y protege a la parte quejosa.');
  assert.equal(r.actuacion, 'sentencia');
});

test('lector: texto que no reconoce', () => {
  const r = leerAcuerdo('Se recibe oficio y se ordena agregarlo a los autos.');
  assert.equal(r.actuacion, 'desconocida');
  assert.equal(r.confianza, 'baja');
});
