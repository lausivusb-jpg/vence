// Compuerta de datos: ninguna regla entra a Vence sin su fuente oficial.
// Cada plazo, forma de cómputo, modificador, interrupción, suspensión, incidente, calendario y
// regla de prescripción necesita artículo, texto literal, página y un enlace oficial.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { esIsoValida } from '../src/fechas.js';
import { calcularConEscenarios } from '../src/motor.js';
import { leerAcuerdo } from '../src/lector.js';

const leer = (archivo) => JSON.parse(readFileSync(new URL(`../data/${archivo}`, import.meta.url), 'utf8'));
const reglas = leer('reglas.json');
const { calendarios } = leer('calendarios.json');
const { presets } = leer('caducidades.json');
const { asuntos } = leer('asuntos-demo.json');
const { acuerdos } = leer('acuerdos-demo.json');
const calPorId = Object.fromEntries(calendarios.map((c) => [c.id, c]));

const DOMINIOS_OFICIALES = [
  'diputados.gob.mx', 'dof.gob.mx', 'congresogto.gob.mx', 'congreso-gto.s3.amazonaws.com',
  'guanajuato.gob.mx', 'leon.gob.mx', 'tfja.gob.mx', 'pjf.gob.mx', 'cjf.gob.mx', 'scjn.gob.mx', 'oaj.gob.mx',
];
const esOficial = (url) => {
  try {
    const host = new URL(url).hostname;
    return DOMINIOS_OFICIALES.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
};

const revisarCita = (cita, donde) => {
  assert.ok(cita, `${donde}: falta la cita`);
  assert.ok(reglas.fuentes[cita.fuente], `${donde}: fuente desconocida ${cita.fuente}`);
  assert.ok(cita.articulo, `${donde}: falta el artículo`);
  assert.ok(typeof cita.texto === 'string' && cita.texto.length > 20, `${donde}: falta el texto literal`);
  // Una ley se ancla a la página del PDF; una tesis, a su registro digital en el Semanario.
  assert.ok((Number.isInteger(cita.pagina) && cita.pagina > 0) || /^\d{6,8}$/.test(cita.registro ?? ''), `${donde}: falta la página del PDF o el registro`);
};

test('datos: fecha de verificación y ordenamientos con enlace oficial', () => {
  assert.ok(esIsoValida(reglas.verificadoEl), 'verificadoEl debe ser AAAA-MM-DD');
  for (const [id, f] of Object.entries(reglas.fuentes)) {
    assert.ok(f.nombre && f.corto, `fuente ${id}: falta nombre`);
    assert.ok(esOficial(f.url), `fuente ${id}: el enlace no es oficial (${f.url})`);
  }
});

test('datos: cada plazo trae artículo, texto literal y página, igual que sus variables', () => {
  for (const [id, p] of Object.entries(reglas.plazos)) {
    assert.ok(p.actuacion, `plazo ${id}: falta la actuación`);
    assert.ok(Number.isInteger(p.dias) && p.dias > 0, `plazo ${id}: días inválidos`);
    assert.ok(['habiles', 'naturales', 'meses', 'anios'].includes(p.tipoDias), `plazo ${id}: tipo de días inválido`);
    assert.ok(['verificado', 'por-confirmar'].includes(p.estado), `plazo ${id}: estado inválido`);
    revisarCita(p.cita, `plazo ${id}`);
    for (const f of p.formas ?? []) f.citas.forEach((c, i) => revisarCita(c, `plazo ${id}, forma ${f.id} cita ${i + 1}`));
    for (const m of p.modificadores ?? []) revisarCita(m.cita, `plazo ${id}, modificador ${m.id}`);
    if (p.interrupcion) revisarCita(p.interrupcion.cita, `plazo ${id}, interrupción`);
  }
});

test('datos: cada procedimiento tiene cómputo citado, etapas, incidentes y órganos coherentes', () => {
  for (const proc of reglas.procedimientos) {
    assert.ok(calPorId[proc.calendario], `${proc.id}: calendario inexistente`);
    assert.ok(proc.computo?.formas?.length, `${proc.id}: falta la forma de cómputo`);
    for (const f of proc.computo.formas) {
      assert.ok(f.surte, `${proc.id}/${f.id}: falta la regla de «surte efectos»`);
      assert.ok(f.citas?.length, `${proc.id}/${f.id}: el cómputo no cita su fundamento`);
      f.citas.forEach((c, i) => revisarCita(c, `${proc.id}/${f.id} cita ${i + 1}`));
    }
    for (const etapa of proc.etapas) {
      if (etapa.plazo) assert.ok(reglas.plazos[etapa.plazo], `${proc.id}/${etapa.id}: plazo inexistente`);
    }
    for (const [actuacion, etapa] of Object.entries(proc.acuerdos ?? {})) {
      assert.ok(proc.etapas.some((e) => e.id === etapa), `${proc.id}: el acuerdo ${actuacion} apunta a una etapa inexistente`);
    }
    for (const inc of proc.incidentes ?? []) {
      if (inc.id) assert.ok(reglas.plazos[inc.id], `${proc.id}: incidente ${inc.nombre} sin plazo`);
      else revisarCita(inc.cita, `${proc.id}: incidente ${inc.nombre}`);
      if (inc.suspende) revisarCita(inc.citaSuspende, `${proc.id}: incidente ${inc.nombre} (suspensión)`);
    }
    for (const s of proc.suspensiones ?? []) revisarCita(s.cita, `${proc.id}: suspensión ${s.id}`);
    for (const o of proc.organos ?? []) assert.ok(calPorId[o.calendario], `${proc.id}: el órgano ${o.nombre} no tiene calendario`);
  }
});

test('datos: cada día inhábil tiene motivo, estado y una fuente oficial con texto', () => {
  for (const cal of calendarios) {
    for (const r of cal.dias) {
      assert.ok(r.motivo, `${cal.id}: regla sin motivo`);
      assert.ok(['verificado', 'por-confirmar'].includes(r.estado), `${cal.id} «${r.motivo}»: estado inválido`);
      assert.ok(cal.fuentes?.[r.fuente], `${cal.id} «${r.motivo}»: fuente inexistente`);
    }
    for (const [id, f] of Object.entries(cal.fuentes ?? {})) {
      assert.ok(esOficial(f.url), `${cal.id}: la fuente ${id} no es oficial (${f.url})`);
      assert.ok(typeof f.texto === 'string' && f.texto.length > 10, `${cal.id}: la fuente ${id} no trae texto literal`);
    }
  }
});

test('datos: las calculadoras de prescripción y caducidad citan su fundamento', () => {
  for (const p of presets) {
    assert.ok(['dias', 'anios'].includes(p.tipo), `${p.id}: tipo inválido`);
    assert.ok(calPorId[p.calendario], `${p.id}: calendario inexistente`);
    const citas = p.citas ?? [p.cita];
    assert.ok(citas.length, `${p.id}: sin fundamento`);
    citas.forEach((c, i) => revisarCita(c, `${p.id} cita ${i + 1}`));
  }
});

test('datos: los asuntos de demostración son ficticios y calculan', () => {
  for (const a of asuntos) {
    assert.equal(a.ficticio, true, `${a.id}: los asuntos de demostración deben ser ficticios`);
    const proc = reglas.procedimientos.find((p) => p.id === a.procedimiento);
    assert.ok(proc, `${a.id}: procedimiento inexistente`);
    assert.ok(proc.etapas.some((e) => e.id === a.etapa), `${a.id}: etapa inexistente`);
    if (a.calendario) assert.ok(calPorId[a.calendario], `${a.id}: calendario inexistente`);
    if (a.plazo) {
      const def = reglas.plazos[a.plazo.id];
      assert.ok(def, `${a.id}: plazo inexistente`);
      const forma = (def.formas ?? proc.computo.formas).find((f) => f.id === a.plazo.forma) ?? (def.formas ?? proc.computo.formas)[0];
      const r = calcularConEscenarios({
        notificacion: '2026-12-11',
        plazo: { dias: def.dias, tipoDias: def.tipoDias, diasProbable: def.diasProbable },
        computo: { surte: forma.surte, corre: forma.corre },
        calendario: calPorId[a.calendario ?? proc.calendario],
      });
      assert.ok(esIsoValida(r.presentarA), `${a.id}: no calcula`);
    }
  }
});

test('datos: la demanda de amparo no se suspende por las vacaciones de un juzgado', () => {
  // Se presenta antes de que haya juzgado; los juzgados que no están de vacaciones cuentan de manera ordinaria.
  for (const id of ['lamp-demanda', 'lamp-demanda-autoaplicativa']) {
    assert.equal(reglas.plazos[id].calendario, 'pjf', `${id}: debe contarse con el calendario base de la Ley de Amparo`);
  }
  assert.ok(!calPorId.pjf.dias.some((r) => r.tipo === 'rango'), 'el calendario base del amparo no debe traer vacaciones de un juzgado');
  assert.ok(calPorId['pjf-dic'].dias.some((r) => r.tipo === 'rango' && r.desde === '2026-12-16' && r.hasta === '2026-12-31'));
  assert.ok(calPorId['pjf-ene'].dias.some((r) => r.tipo === 'rango' && r.desde === '2027-01-01' && r.hasta === '2027-01-15'));
});

test('datos: el lector reconoce cada acuerdo de ejemplo', () => {
  for (const e of acuerdos) {
    const r = leerAcuerdo(e.texto);
    assert.notEqual(r.actuacion, 'desconocida', `acuerdo de ejemplo ${e.id}: el lector no lo reconoce`);
    assert.ok(asuntos.some((a) => a.id === e.asunto), `acuerdo de ejemplo ${e.id}: asunto inexistente`);
  }
});
