import { test } from 'node:test';
import assert from 'node:assert/strict';

import { eventoIcs } from '../src/ics.js';

test('ics: evento de día completo con recordatorios y texto escapado', () => {
  const ics = eventoIcs({
    uid: 'a1-2027-01-04@vence',
    fecha: '2027-01-04',
    titulo: 'Vence: Ampliar la demanda · Cliente Ficticio, S.A.',
    descripcion: 'Línea uno; con punto y coma\nLínea dos, con coma',
  }, new Date('2026-12-11T18:00:00Z'));
  assert.match(ics, /DTSTART;VALUE=DATE:20270104\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20270105\r\n/);
  assert.match(ics, /DTSTAMP:20261211T180000Z/);
  assert.match(ics, /Cliente Ficticio\\, S\.A\./);
  assert.match(ics, /TRIGGER:-P2D/);
  assert.match(ics, /TRIGGER:-P1D/);
  const desplegado = ics.replace(/\r\n /g, '');
  assert.match(desplegado, /Línea uno\\; con punto y coma\\nLínea dos\\, con coma/);
  for (const linea of ics.split('\r\n')) {
    assert.ok(new TextEncoder().encode(linea).length <= 75, `línea demasiado larga: ${linea}`);
  }
});
