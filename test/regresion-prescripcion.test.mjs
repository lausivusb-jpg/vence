// Regresión de la prescripción: casos R22 a R27 de la auditoría adversarial del 11-dic-2026.
// Cada esperado se calculó a mano desde el texto oficial (CFF arts. 12 y 146, Ley Hacendaria Municipal
// de Guanajuato art. 7; textos en data/caducidades.json) con el calendario de data/calendarios.json.
// Junto a cada fecha va su día de la semana, para revisarla sin correr el código.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { calcularPrescripcion } from '../src/prescripcion.js';

const leer = (archivo) => JSON.parse(readFileSync(new URL(`../data/${archivo}`, import.meta.url), 'utf8'));
const { calendarios } = leer('calendarios.json');
const { presets } = leer('caducidades.json');
const sat = calendarios.find((c) => c.id === 'sat');
const municipal = calendarios.find((c) => c.id === 'municipal-gto');
const HOY = '2026-12-11';

const presc = (args) => calcularPrescripcion({ calendario: sat, hoy: HOY, anios: 5, ...args });
const gestion = (fecha) => ({ fecha, motivo: 'Gestión de cobro notificada' });
// R25, R26 y la parte de tope de R27: crédito exigible el mié 20-may-2015, gestiones el 1-may-2019 y el
// 1-abr-2023 (sin tope, el plazo llegaría al sáb 1-abr-2028). Tope de diez años: mar 20-may-2025.
const conTope = { inicio: '2015-05-20', topeAnios: 10, interrupciones: [gestion('2019-05-01'), gestion('2023-04-01')] };

test('regresión: las reglas en que se apoyan estas pruebas están citadas en data/caducidades.json', () => {
  const textos = presets.find((p) => p.id === 'cff-146').citas.map((c) => c.texto).join(' ');
  assert.match(textos, /cuando no exista el mismo día en el mes de calendario correspondiente, el término será el primer día hábil del siguiente mes de calendario/);
  assert.match(textos, /se prorrogará el plazo hasta el siguiente día hábil/);
  assert.match(textos, /no se computarán los periodos en los que se encontraba suspendido/);
});

test('R22 · la prescripción que empieza el 29 de febrero vence el primer día hábil de marzo', () => {
  // CFF art. 12 párr. cuarto. jue 29-feb-2024 + 5 años: no existe el 29-feb-2029 → jue 1-mar-2029 (hábil).
  const base = presc({ inicio: '2024-02-29' });
  assert.equal(base.fin, '2029-03-01');
  assert.ok(base.pasos.some((p) => p.tipo === 'prorroga-mes' && p.fecha === '2029-03-01'));

  // Una gestión notificada ese 1-mar-2029, último día del plazo, lo interrumpe: vuelve a empezar → mié 1-mar-2034.
  const conGestion = presc({ inicio: '2024-02-29', interrupciones: [gestion('2029-03-01')] });
  assert.deepEqual(conGestion.ignoradas, []);
  assert.equal(conGestion.fin, '2034-03-01');
  assert.equal(conGestion.consumada, false);
});

test('R22 · si el 1 de marzo es inhábil, el primer día hábil de marzo', () => {
  // sáb 29-feb-2020 + 5 años: no existe el 29-feb-2025; sáb 1 y dom 2 de marzo → lun 3-mar-2025.
  assert.equal(presc({ inicio: '2020-02-29' }).fin, '2025-03-03');
  // La gestión del lun 3-mar-2025 llega a tiempo: vuelve a empezar → dom 3-mar-2030 → lun 4-mar-2030.
  const r = presc({ inicio: '2020-02-29', interrupciones: [gestion('2025-03-03')] });
  assert.deepEqual(r.ignoradas, []);
  assert.equal(r.fin, '2030-03-04');
});

test('R22 · el tope de diez años que empieza el 29 de febrero', () => {
  // Gestiones lun 15-ene-2024 (antes del lun 3-mar-2025) y lun 10-ene-2028 (antes del lun 15-ene-2029):
  // el plazo llegaría al 10-ene-2033. Tope: no existe el 29-feb-2030 → vie 1-mar-2030, no el jue 28 de febrero.
  const r = presc({ inicio: '2020-02-29', topeAnios: 10, interrupciones: [gestion('2024-01-15'), gestion('2028-01-10')] });
  assert.deepEqual(r.ignoradas, []);
  assert.equal(r.topeAplicado, '2030-03-01');
  assert.equal(r.fin, '2030-03-01');
});

test('R23 · una gestión notificada el día hábil al que se recorrió el vencimiento llega a tiempo', () => {
  // dom 13-dic-2020 + 5 años = sáb 13-dic-2025 → CFF art. 12 párr. quinto: se prorroga al lun 15-dic-2025.
  assert.equal(presc({ inicio: '2020-12-13' }).fin, '2025-12-15');

  // La gestión del lun 15-dic-2025 cae dentro del plazo: vuelve a empezar → dom 15-dic-2030 → lun 16-dic-2030.
  const r = presc({ inicio: '2020-12-13', interrupciones: [gestion('2025-12-15')] });
  assert.deepEqual(r.ignoradas, []);
  assert.equal(r.fin, '2030-12-16');
  assert.equal(r.consumada, false);

  // La del mar 16-dic-2025 llega con el plazo ya consumado.
  const tarde = presc({ inicio: '2020-12-13', interrupciones: [gestion('2025-12-16')] });
  assert.equal(tarde.fin, '2025-12-15');
  assert.equal(tarde.ignoradas.length, 1);
  assert.match(tarde.ignoradas[0].razon, /consumado/);
  assert.equal(tarde.consumada, true);
});

test('R23 · una suspensión que empieza en el hueco del recorrido también llega a tiempo', () => {
  // Mismo plazo: corría hasta el lun 15-dic-2025. Una suspensión sin fecha de fin desde el dom 14 lo detiene.
  const abierta = presc({ inicio: '2020-12-13', suspensiones: [{ desde: '2025-12-14', hasta: null, motivo: 'PAE suspendido' }] });
  assert.equal(abierta.fin, null);
  assert.equal(abierta.suspendido?.desde, '2025-12-14');
  // Desde el mar 16-dic-2025 ya no: se consumó el lun 15.
  const tarde = presc({ inicio: '2020-12-13', suspensiones: [{ desde: '2025-12-16', hasta: null, motivo: 'PAE suspendido' }] });
  assert.equal(tarde.suspendido, null);
  assert.equal(tarde.fin, '2025-12-15');
  assert.equal(tarde.consumada, true);
  // Lectura de Vence (la ley no lo dice): suspendido justo el lun 15, el plazo no se consuma ese día,
  // sino al día siguiente de que termine la suspensión → mar 16-dic-2025.
  const cerrada = presc({ inicio: '2020-12-13', suspensiones: [{ desde: '2025-12-15', hasta: '2025-12-15', motivo: 'PAE suspendido' }] });
  assert.equal(cerrada.fin, '2025-12-16');
});

test('R24 · una suspensión abierta que empieza antes del fin ya alargado deja el plazo suspendido', () => {
  // mié 1-ene-2020 + 5 años = 1-ene-2025; el PAE suspendido todo 2021 (365 días) lo alarga al jue 1-ene-2026.
  // Una suspensión sin fecha de fin desde el 1-jun-2025 empieza antes: el plazo está suspendido.
  const todo2021 = { desde: '2021-01-01', hasta: '2021-12-31', motivo: 'PAE suspendido' };
  const r = presc({ inicio: '2020-01-01', suspensiones: [todo2021, { desde: '2025-06-01', hasta: null, motivo: 'Juicio en trámite' }] });
  assert.equal(r.fin, null);
  assert.equal(r.suspendido?.desde, '2025-06-01');
  assert.equal(r.consumada, false);

  // Si empieza el lun 5-ene-2026, ya se había consumado: 1-ene-2026 es inhábil → vie 2-ene-2026.
  const despues = presc({ inicio: '2020-01-01', suspensiones: [todo2021, { desde: '2026-01-05', hasta: null, motivo: 'Juicio en trámite' }] });
  assert.equal(despues.suspendido, null);
  assert.equal(despues.fin, '2026-01-02');
  assert.equal(despues.consumada, true);
});

test('R25 · con tope, una suspensión abierta que empieza ya cumplido el tope no impide que se consume', () => {
  // CFF art. 146 párr. quinto: el plazo «en ningún caso, incluyendo cuando este se haya interrumpido, podrá
  // exceder de diez años». El tope se cumplió el mar 20-may-2025; el PAE se suspende el lun 5-ene-2026.
  const r = presc({ ...conTope, suspensiones: [{ desde: '2026-01-05', hasta: null, motivo: 'PAE suspendido por el juicio' }] });
  assert.equal(r.suspendido, null);
  assert.equal(r.topeAplicado, '2025-05-20');
  assert.equal(r.fin, '2025-05-20');
  assert.equal(r.consumada, true);
  // La suspensión registrada no desaparece sin aviso: queda en lo que no contó, con su razón.
  assert.equal(r.suspensionesIgnoradas.length, 1);
  assert.equal(r.suspensionesIgnoradas[0].desde, '2026-01-05');
  assert.match(r.suspensionesIgnoradas[0].razon, /consumado por el tope de 10 años/);

  // Si empieza antes de cumplirse el tope (lun 3-mar-2025), ni el tope ni el plazo se consumaron: suspendido.
  const antes = presc({ ...conTope, suspensiones: [{ desde: '2025-03-03', hasta: null, motivo: 'PAE suspendido por el juicio' }] });
  assert.equal(antes.fin, null);
  assert.equal(antes.suspendido?.desde, '2025-03-03');
});

test('R25 · una gestión posterior al tope ya no interrumpe nada', () => {
  // La del lun 2-jun-2025 llega cumplido el tope (mar 20-may-2025).
  const r = presc({ ...conTope, interrupciones: [...conTope.interrupciones, gestion('2025-06-02')] });
  assert.equal(r.fin, '2025-05-20');
  assert.equal(r.ignoradas.length, 1);
  assert.equal(r.ignoradas[0].fecha, '2025-06-02');
  assert.match(r.ignoradas[0].razon, /consumado por el tope de 10 años/);
  assert.ok(!r.pasos.some((p) => p.tipo === 'interrupcion' && p.fecha === '2025-06-02'));
});

test('R26 · el tope sólo descuenta las suspensiones que empiezan antes de cumplirse', () => {
  // PAE suspendido del lun 5-ene al vie 3-abr-2026 (89 días), cumplido ya el tope: no lo alarga.
  const r = presc({ ...conTope, suspensiones: [{ desde: '2026-01-05', hasta: '2026-04-03', motivo: 'PAE suspendido' }] });
  assert.equal(r.topeAplicado, '2025-05-20');
  assert.equal(r.fin, '2025-05-20');
  assert.equal(r.diasSuspendidos, 0);
  assert.match(r.suspensionesIgnoradas[0]?.razon ?? '', /consumado por el tope de 10 años/);

  // Una que empieza antes y termina después sí lo alarga: jue 1-may a jue 31-jul-2025 (92 días).
  // Al empezar faltaban 20 días (1 a 20 de mayo) y el tope vuelve a correr el 1-ago → mié 20-ago-2025.
  const cruza = presc({ ...conTope, suspensiones: [{ desde: '2025-05-01', hasta: '2025-07-31', motivo: 'PAE suspendido' }] });
  assert.equal(cruza.topeAplicado, '2025-08-20');
  assert.equal(cruza.fin, '2025-08-20');
  assert.equal(cruza.diasSuspendidos, 92);
});

test('R27 · dos suspensiones que se enciman cuentan sus días una sola vez', () => {
  // PAE suspendido del 1 al 31-ene-2021 y domicilio desocupado del 15-ene al 15-feb-2021 (CFF art. 146
  // párrs. tercero y cuarto). El plazo no corre del 1-ene al 15-feb-2021: 46 días (31 + 15), no 63.
  // mié 1-ene-2025 + 46 = dom 16-feb-2025 → lun 17-feb-2025.
  const r = presc({
    inicio: '2020-01-01',
    suspensiones: [
      { desde: '2021-01-01', hasta: '2021-01-31', motivo: 'PAE suspendido' },
      { desde: '2021-01-15', hasta: '2021-02-15', motivo: 'Desocupó el domicilio fiscal sin aviso' },
    ],
  });
  assert.equal(r.diasSuspendidos, 46);
  assert.equal(r.fin, '2025-02-17');
  // En la cuenta sale un solo tramo, con las dos causas.
  const tramos = r.pasos.filter((p) => p.tipo === 'suspension');
  assert.equal(tramos.length, 1);
  assert.equal(tramos[0].dias, 46);
  assert.equal(tramos[0].partes.length, 2);
  assert.equal(tramos[0].motivo, 'PAE suspendido; Desocupó el domicilio fiscal sin aviso');

  // Una contenida en otra no suma nada: 1-ene a 31-mar-2021 (90 días) con el 1 a 28-feb adentro → mar 1-abr-2025.
  const contenida = presc({
    inicio: '2020-01-01',
    suspensiones: [
      { desde: '2021-01-01', hasta: '2021-03-31', motivo: 'PAE suspendido' },
      { desde: '2021-02-01', hasta: '2021-02-28', motivo: 'Desocupó el domicilio fiscal sin aviso' },
    ],
  });
  assert.equal(contenida.diasSuspendidos, 90);
  assert.equal(contenida.fin, '2025-04-01');
});

test('R27 · en el tope, las suspensiones encimadas también cuentan una sola vez', () => {
  // 2-ene a 1-feb-2017 y 15-ene a 15-feb-2017: la unión, del 2-ene al 15-feb-2017, son 45 días (no 31 + 32).
  // mar 20-may-2025 + 45 = vie 4-jul-2025.
  const r = presc({
    ...conTope,
    suspensiones: [
      { desde: '2017-01-02', hasta: '2017-02-01', motivo: 'PAE suspendido' },
      { desde: '2017-01-15', hasta: '2017-02-15', motivo: 'Desocupó el domicilio fiscal sin aviso' },
    ],
  });
  assert.equal(r.topeAplicado, '2025-07-04');
  assert.equal(r.fin, '2025-07-04');
  assert.equal(r.diasSuspendidos, 45);
});

test('regresión: una suspensión anterior a la última interrupción ya no mueve el plazo, y se dice por qué', () => {
  // Exigible el mié 1-ene-2020; PAE suspendido del 1 al 31-mar-2021; gestión notificada el lun 2-ago-2021:
  // el plazo vuelve a empezar → dom 2-ago-2026 → lun 3-ago-2026, sin los días de 2021 (sin tope, nada los cuenta).
  const r = presc({
    inicio: '2020-01-01', interrupciones: [gestion('2021-08-02')],
    suspensiones: [{ desde: '2021-03-01', hasta: '2021-03-31', motivo: 'PAE suspendido' }, { desde: '2021-05-10', hasta: '2021-05-01', motivo: 'Mal capturada' }],
  });
  assert.equal(r.fin, '2026-08-03');
  assert.equal(r.diasSuspendidos, 0);
  assert.deepEqual(r.suspensionesIgnoradas.map((s) => s.razon), [
    'termina antes de empezar',
    'terminó antes de que el plazo volviera a empezar tras la última interrupción',
  ]);
});

test('regresión: la demostración del pitch no cambia (crédito fiscal municipal de Guanajuato)', () => {
  // Exigible el vie 14-ago-2020; requerimiento notificado el lun 20-feb-2023 → dom 20-feb-2028 → lun 21-feb-2028.
  // Con el reinicio al día siguiente: 21-feb-2023 → lun 21-feb-2028. Las dos lecturas dan lo mismo.
  const base = { inicio: '2020-08-14', calendario: municipal, interrupciones: [gestion('2023-02-20')] };
  assert.equal(presc({ ...base, reinicio: 'mismo-dia' }).fin, '2028-02-21');
  assert.equal(presc({ ...base, reinicio: 'dia-siguiente' }).fin, '2028-02-21');
});
