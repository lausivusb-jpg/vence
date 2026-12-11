// Compuerta de «a favor y en contra» y opciones de actuación: nada entra sin texto literal,
// enlace a fuente oficial y, si es tesis, su registro digital; todo apunta a reglas que existen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (n) => JSON.parse(readFileSync(new URL(`../data/${n}`, import.meta.url), 'utf8'));
const { puntos, jugadas } = leer('lecturas.json');
const reglas = leer('reglas.json');
const DOMINIOS = ['sjf2.scjn.gob.mx', 'www.diputados.gob.mx', 'dof.gob.mx', 'congreso-gto.s3.amazonaws.com', 'www.tfja.gob.mx'];
const CLASES = new Set(['ley', 'jurisprudencia', 'precedente-obligatorio', 'tesis-aislada', 'acuerdo', 'jurisprudencia-tfja', 'precedente-tfja', 'reglamento']);
const SENTIDOS = new Set(['preventiva', 'alternativa', 'superado', 'contexto']);

const procedimientos = new Set(reglas.procedimientos.map((p) => p.id));
const plazos = new Set(Object.keys(reglas.plazos));
const formas = new Set([
  ...reglas.procedimientos.flatMap((p) => (p.computo?.formas ?? []).map((f) => f.id)),
  ...Object.values(reglas.plazos).flatMap((p) => (p.formas ?? []).map((f) => f.id)),
]);

function revisarFuente(f, donde) {
  assert.ok(CLASES.has(f.clase), `${donde}: clase desconocida ${f.clase}`);
  assert.ok(f.cita?.trim(), `${donde}: sin cita`);
  assert.ok(f.texto?.trim().length > 20, `${donde}: sin texto literal`);
  const url = new URL(f.url);
  assert.equal(url.protocol, 'https:', `${donde}: el enlace no es https`);
  assert.ok(DOMINIOS.includes(url.hostname), `${donde}: ${url.hostname} no es fuente oficial`);
  if (['jurisprudencia', 'tesis-aislada', 'precedente-obligatorio'].includes(f.clase)) {
    assert.match(f.registro ?? '', /^\d{6,8}$/, `${donde}: tesis sin registro digital`);
    assert.equal(url.hostname, 'sjf2.scjn.gob.mx', `${donde}: la tesis debe enlazar al Semanario`);
  }
  assert.ok(/verificador adversarial|cotejado en el PDF oficial \(pág\. \d+/.test(f.verificado ?? ''), `${donde}: sin constancia de verificación`);
}

function revisarAplica(aplica, donde) {
  for (const id of aplica.procedimientos ?? []) assert.ok(procedimientos.has(id), `${donde}: procedimiento ${id} no existe`);
  for (const id of aplica.plazos ?? []) assert.ok(plazos.has(id), `${donde}: plazo ${id} no existe`);
  for (const id of aplica.formas ?? []) assert.ok(formas.has(id), `${donde}: forma ${id} no existe`);
}

test('cada punto de «a favor y en contra» trae posturas con fuentes verificadas', () => {
  assert.ok(puntos.length >= 1);
  for (const p of puntos) {
    revisarAplica(p.aplica, p.id);
    assert.ok(p.posturas.some((po) => po.sentido === 'preventiva'), `${p.id}: falta la postura preventiva`);
    for (const po of p.posturas) {
      assert.ok(SENTIDOS.has(po.sentido), `${p.id}: sentido ${po.sentido}`);
      assert.ok(po.fuentes.length >= 1, `${p.id}: postura sin fuentes`);
      po.fuentes.forEach((f, i) => revisarFuente(f, `${p.id}/${po.sentido}[${i}]`));
    }
  }
});

test('cada opción de actuación trae su fundamento verificado', () => {
  assert.ok(jugadas.length >= 1);
  for (const j of jugadas) {
    revisarAplica(j.aplica, j.id);
    assert.ok(j.situacion?.trim() && j.jugada?.trim(), `${j.id}: falta la situación o la jugada`);
    j.fuentes.forEach((f, i) => revisarFuente(f, `${j.id}[${i}]`));
  }
});
