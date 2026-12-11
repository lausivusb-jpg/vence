import {
  hoyIso, fechaLarga, fechaMini, fechaCorta, sumarDias, esIsoValida, diaSemana, diasEntre, nombreDia, MESES,
} from '/src/fechas.js';
import { calcularConEscenarios, resumirPasos, conSuspensiones } from '/src/motor.js';
import { diasHabilesEntre, motivosDelDia } from '/src/calendario.js';
import { leerAcuerdo } from '/src/lector.js';
import { eventoIcs } from '/src/ics.js';
import { calcularPrescripcion } from '/src/prescripcion.js';

const CLAVE = 'vence.asuntos.v2';
const estado = {
  reglas: null,
  calendarios: {},
  caducidades: [],
  turnoLectura: 0,
  demo: [],
  ejemplos: [],
  asuntos: [],
  hoy: '',
  hoyFijado: false,
  ia: false,
  archivo: null,
  lectura: null,
  abierto: null,
  presc: null,
  lecturas: { puntos: [], jugadas: [] },
};

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const plural = (n, uno, varios) => `${n} ${Math.abs(n) === 1 ? uno : varios}`;
const inicial = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Cada nivel de urgencia lleva color, ícono y palabra (nunca sólo color). */
const ESTADO_DE_NIVEL = { vencido: 'critico', hoy: 'critico', urgente: 'critico', pronto: 'proximo', tranquilo: 'plazo', suspendido: 'suspendido', sin: 'info', error: 'insuficiente' };
const icono = (nombre) => `<span class="icono icono-${nombre}" aria-hidden="true"></span>`;
const iconoNivel = (nivel) => icono(ESTADO_DE_NIVEL[nivel] ?? 'info');
const nombreDias = (def, n = def.dias) => {
  if (def.tipoDias === 'naturales') return plural(n, 'día natural', 'días naturales');
  if (def.tipoDias === 'meses') return plural(n, 'mes', 'meses');
  if (def.tipoDias === 'anios') return plural(n, 'año', 'años');
  return plural(n, 'día hábil', 'días hábiles');
};

// ------------------------------------------------------------------ datos

async function obtener(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No pude cargar ${url}`);
  return r.json();
}

async function cargar() {
  const params = new URLSearchParams(location.search);
  const fijada = params.get('hoy') ?? '';
  estado.hoyFijado = esIsoValida(fijada);
  estado.hoy = estado.hoyFijado ? fijada : hoyIso();

  const [reglas, calendarios, demo, ejemplos, caducidades] = await Promise.all([
    obtener('/data/reglas.json'),
    obtener('/data/calendarios.json'),
    obtener('/data/asuntos-demo.json'),
    obtener('/data/acuerdos-demo.json'),
    obtener('/data/caducidades.json'),
  ]);
  estado.reglas = reglas;
  estado.calendarios = Object.fromEntries(calendarios.calendarios.map((c) => [c.id, c]));
  estado.demo = demo.asuntos;
  estado.ejemplos = ejemplos.acuerdos;
  estado.caducidades = caducidades.presets;
  try {
    estado.ia = (await obtener('/api/estado')).ia;
  } catch {
    estado.ia = false;
  }
  try {
    estado.lecturas = await obtener('/data/lecturas.json');
  } catch {
    estado.lecturas = { puntos: [], jugadas: [] };
  }
  const guardado = localStorage.getItem(CLAVE);
  estado.asuntos = guardado ? JSON.parse(guardado) : sembrarDemo();
  const idCliente = params.get('cliente');
  if (idCliente) {
    renderCliente(idCliente);
    return;
  }
  render();
}

/** La demostración fecha sus notificaciones «hace N días» desde hoy, para que siempre esté vigente. */
function haceDias(n) {
  let f = sumarDias(estado.hoy, -n);
  while ([0, 6].includes(diaSemana(f))) f = sumarDias(f, -1);
  return f;
}

function sembrarDemo() {
  return estado.demo.map((original) => {
    const a = structuredClone(original);
    const resolver = (obj, campo) => {
      if (obj && Number.isInteger(obj[`${campo}HaceDias`])) {
        obj[campo] = haceDias(obj[`${campo}HaceDias`]);
        delete obj[`${campo}HaceDias`];
      }
    };
    resolver(a.plazo, 'notificacion');
    resolver(a.plazo?.interrupcion, 'fecha');
    const proc = procedimiento(a.procedimiento);
    for (const s of a.suspensiones ?? []) {
      resolver(s, 'desde');
      const preset = (proc?.suspensiones ?? []).find((x) => x.id === s.preset);
      if (preset) Object.assign(s, { motivo: preset.nombre.toLowerCase(), cita: preset.cita, topeMeses: preset.topeMeses });
    }
    for (const i of a.incidentes ?? []) {
      resolver(i, 'notificacion');
      resolver(i, 'promovido');
    }
    for (const h of a.historial ?? []) h.fecha ??= a.plazo?.notificacion ?? estado.hoy;
    return a;
  });
}

function guardar() {
  localStorage.setItem(CLAVE, JSON.stringify(estado.asuntos));
}

const procedimiento = (id) => estado.reglas.procedimientos.find((p) => p.id === id);
const etapaDe = (proc, id) => proc?.etapas.find((e) => e.id === id);
const buscarAsunto = (id) => estado.asuntos.find((x) => x.id === id);

function definicionDePlazo(plazo) {
  if (!plazo) return null;
  if (plazo.adhoc) return plazo.adhoc;
  return estado.reglas.plazos[plazo.id] ?? null;
}

const formasDe = (proc, def) => def?.formas ?? proc?.computo?.formas ?? [];
const formaDe = (proc, def, id) => {
  const formas = formasDe(proc, def);
  return formas.find((f) => f.id === id) ?? formas[0] ?? null;
};

/** Suspensiones del plazo principal: las que registró el abogado y las de incidentes que suspenden el juicio. */
function suspensionesDe(a, proc) {
  const lista = (a.suspensiones ?? []).map((s) => ({ ...s, hasta: s.hasta || null }));
  for (const i of a.incidentes ?? []) {
    const tipo = (proc.incidentes ?? []).find((t) => t.id === i.tipo);
    if (i.promovido && tipo?.suspende) {
      lista.push({ desde: i.promovido, hasta: i.resuelto || null, motivo: `incidente de ${tipo.nombre.toLowerCase()} en trámite`, cita: tipo.citaSuspende });
    }
  }
  return lista;
}

/** Calcula un plazo con todas sus variables. */
function calcularUno({ a, proc, def, plazo, suspensiones = [] }) {
  const forma = formaDe(proc, def, plazo.forma);
  const cal = estado.calendarios[def.calendario ?? a.calendario ?? proc.calendario];
  const mods = (def.modificadores ?? []).filter((m) => (plazo.modificadores ?? []).includes(m.id));
  const notificacion = plazo.interrupcion?.fecha ?? plazo.notificacion;
  const r = calcularConEscenarios({
    notificacion,
    plazo: {
      dias: def.dias, tipoDias: def.tipoDias ?? 'habiles', diasProbable: def.diasProbable, tipoProbable: def.tipoProbable,
    },
    computo: { surte: forma?.surte ?? 'dia-habil-siguiente', corre: forma?.corre, surteCon: forma?.surteCon },
    calendario: cal,
    suspensiones,
    modificadores: mods,
  });
  const vence = r.presentarA;
  let nivel = 'tranquilo';
  let restantes = null;
  if (r.suspendido) {
    nivel = 'suspendido';
  } else {
    restantes = diasHabilesEntre(estado.hoy, vence, cal);
    if (vence < estado.hoy) nivel = 'vencido';
    else if (vence === estado.hoy) nivel = 'hoy';
    else if (restantes <= 3) nivel = 'urgente';
    else if (restantes <= 7) nivel = 'pronto';
  }
  const cruzaVacaciones = r.seguro.pasos.some((p) => p.tipo === 'inhabil' && p.motivos.some((m) => m.tipo === 'rango' && m.clase !== 'suspension'));
  const suspendidoHoy = suspensiones.length > 0
    && motivosDelDia(estado.hoy, conSuspensiones(cal, suspensiones)).some((m) => m.clase === 'suspension');
  return { def, forma, cal, mods, r, vence, restantes, nivel, cruzaVacaciones, suspendidoHoy, notificacion, plazo };
}

/** Todo lo que hace falta para mostrar un asunto. */
function calcularAsunto(a) {
  const proc = procedimiento(a.procedimiento);
  const etapa = etapaDe(proc, a.etapa);
  const res = { proc, etapa, nivel: 'sin', principal: null, incidentes: [] };
  if (!proc) return res;
  const def = definicionDePlazo(a.plazo);
  if (def && a.plazo?.notificacion) {
    res.principal = calcularUno({ a, proc, def, plazo: a.plazo, suspensiones: suspensionesDe(a, proc) });
  }
  for (const inc of a.incidentes ?? []) {
    const tipo = (proc.incidentes ?? []).find((t) => t.id === inc.tipo);
    const d = tipo?.id ? estado.reglas.plazos[tipo.plazo ?? tipo.id] : null;
    if (!d || inc.promovido || !inc.notificacion) continue;
    res.incidentes.push({ inc, tipo, calc: calcularUno({ a, proc, def: d, plazo: { notificacion: inc.notificacion, forma: inc.forma } }) });
  }
  const candidatos = [res.principal, ...res.incidentes.map((x) => x.calc)].filter((c) => c?.vence);
  candidatos.sort((x, y) => x.vence.localeCompare(y.vence));
  res.proximo = candidatos[0] ?? null;
  res.vence = res.proximo?.vence ?? null;
  res.restantes = res.proximo?.restantes ?? null;
  res.nivel = res.proximo?.nivel ?? (res.principal?.nivel === 'suspendido' ? 'suspendido' : 'sin');
  res.cruzaVacaciones = Boolean(res.principal?.cruzaVacaciones);
  return res;
}

function textoRestantes(c) {
  if (c.nivel === 'sin') return 'Sin plazo en curso';
  if (c.nivel === 'suspendido') return 'Plazo suspendido';
  if (c.nivel === 'vencido') {
    const n = Math.abs(c.restantes ?? 0);
    return n ? `Venció hace ${plural(n, 'día hábil', 'días hábiles')}` : `Venció el ${fechaLarga(c.vence)}`;
  }
  if (c.nivel === 'hoy') return 'Vence hoy';
  return `Quedan ${plural(c.restantes, 'día hábil', 'días hábiles')}, contando hoy`;
}

// ------------------------------------------------------------------ tablero

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ETIQUETA_NIVEL = {
  vencido: 'Vencido', hoy: 'Vence hoy', urgente: 'Urgente', pronto: 'Próximo',
  tranquilo: 'En plazo', suspendido: 'Suspendido', sin: 'Sin plazo en curso', error: 'Revisar datos',
};
const dosCifras = (n) => String(n).padStart(2, '0');

/** Calcula sin tumbar el tablero: si un asunto truena, se marca «revisar datos» y los demás siguen. */
function calcularSeguro(a) {
  try {
    return calcularAsunto(a);
  } catch (error) {
    console.error(error);
    return { proc: procedimiento(a.procedimiento), etapa: null, nivel: 'error', principal: null, incidentes: [], vence: null, error: error.message };
  }
}

function render() {
  $('#hoy').innerHTML = `León, Guanajuato · <strong>${esc(fechaLarga(estado.hoy))}</strong>${estado.hoyFijado ? ' · fecha de demostración' : ''}`;
  const calculados = estado.asuntos.map((a) => ({ a, c: calcularSeguro(a) }));
  calculados.sort((x, y) => (x.c.vence ?? '9999').localeCompare(y.c.vence ?? '9999'));

  const urgentes = calculados.filter(({ c }) => ['vencido', 'hoy', 'urgente'].includes(c.nivel)).length;
  const semana = calculados.filter(({ c }) => c.vence && c.vence >= estado.hoy && c.restantes <= 5).length;
  const vacaciones = calculados.filter(({ c }) => c.cruzaVacaciones).length;
  const especiales = calculados.filter(({ c }) => c.principal?.r.difieren || c.principal?.r.otraLecturaSuspendida || c.nivel === 'suspendido' || c.principal?.suspendidoHoy || c.incidentes.length).length;
  $('#resumen').innerHTML = `
    <div class="cifra nivel-urgente"><span class="cifra-n">${dosCifras(urgentes)}</span><span class="cifra-t">Atención inmediata: vencidos o con tres días hábiles o menos</span></div>
    <div class="cifra nivel-pronto"><span class="cifra-n">${dosCifras(semana)}</span><span class="cifra-t">Vencen en los próximos cinco días hábiles</span></div>
    <div class="cifra"><span class="cifra-n">${dosCifras(vacaciones)}</span><span class="cifra-t">Cruzan vacaciones del tribunal</span></div>
    <div class="cifra" data-estado="controvertido"><span class="cifra-n">${dosCifras(especiales)}</span><span class="cifra-t">Requieren revisión: suspensión, incidente o dos lecturas</span></div>`;

  if (!calculados.length) {
    $('#lista').innerHTML = '<p class="vacio">No hay asuntos. Crea uno o lee un acuerdo.</p>';
    return;
  }
  $('#lista').innerHTML = `<h2 class="titulo-lista"><span>Agenda de términos</span><small>${plural(calculados.length, 'asunto', 'asuntos')}, por fecha de vencimiento</small></h2>
    ${calculados.map(({ a, c }, i) => tarjeta(a, c, i)).join('')}`;
}

/** De los modificadores marcados, los que entran en la fecha preventiva y los que quedan por confirmar. */
function modsDe(p) {
  const entran = p?.r.seguro.modificadores ?? [];
  const entra = (m) => entran.some((x) => x.id === m.id);
  return { aplicados: (p?.mods ?? []).filter(entra), porConfirmar: (p?.mods ?? []).filter((m) => !entra(m)) };
}
const nombreMod = (m) => (m.multiplicar === 2 ? 'doble' : 'modificado');
/** «Falta 1 día», «Faltan 3 días». */
const faltan = (n, uno, varios) => `${n === 1 ? 'Falta' : 'Faltan'} ${plural(n, uno, varios)}`;
/** Una fecha tecleada completa: año de cuatro cifras en un rango razonable. */
const fechaSensata = (f) => esIsoValida(f) && f >= '1990-01-01' && f <= '2100-12-31';

/** Un aviso junto al botón que lo provocó, sin cuadros de diálogo. */
function avisar(boton, texto) {
  let p = boton.parentElement.querySelector('.aviso-campo');
  if (!p) {
    p = document.createElement('p');
    p.className = 'error aviso-campo';
    boton.after(p);
  }
  p.textContent = texto;
}

/** Un renglón del libro de gobierno: fecha, asunto y sello de estado. */
function tarjeta(a, c, i = 0) {
  const p = c.principal;
  const mods = modsDe(p);
  const notas = [
    c.etapa?.nombre ?? '',
    c.cruzaVacaciones ? 'cruza vacaciones' : '',
    mods.aplicados.length ? `plazo ${mods.aplicados.map(nombreMod).join(', ')}` : '',
    mods.porConfirmar.length ? `plazo ${mods.porConfirmar.map(nombreMod).join(', ')} por confirmar` : '',
    p?.nivel === 'suspendido' || p?.suspendidoHoy ? 'plazo suspendido hoy' : '',
    c.incidentes.length ? `${plural(c.incidentes.length, 'incidente', 'incidentes')} por promover` : '',
    a.ficticio ? 'ficticio' : '',
  ].filter(Boolean).map((n) => `<span>${esc(n)}</span>`).join('');
  const lecturas = p?.r.difieren || p?.r.otraLecturaSuspendida ? `<span class="r-lecturas">${icono('controvertido')}dos lecturas</span>` : '';

  let fecha = '<div class="r-fecha"><span class="r-dia">—</span></div>';
  let accion = 'Sin plazo en curso';
  let restan = '';
  if (c.nivel === 'error') {
    accion = 'No pude calcular este asunto';
    restan = c.error;
  } else if (c.proximo) {
    const [anio, mes, dia] = c.vence.split('-').map(Number);
    fecha = `<div class="r-fecha"><span class="r-dia">${dia}</span><span class="r-mes">${MES_CORTO[mes - 1]} · ${anio}</span><span class="r-semana">${esc(nombreDia(c.vence))}</span></div>`;
    accion = c.proximo.def.actuacion;
    restan = textoRestantes(c);
  } else if (c.nivel === 'suspendido') {
    fecha = '<div class="r-fecha"><span class="r-dia">∥</span><span class="r-mes">detenido</span></div>';
    accion = p.def.actuacion;
    restan = `${faltan(p.r.suspendido.faltan, 'día', 'días')} cuando se reanude${p.r.suspendido.reanudaAMasTardar ? `; a más tardar el ${fechaCorta(p.r.suspendido.reanudaAMasTardar)}` : ''}`;
  }
  return `
    <article class="renglon nivel-${c.nivel}" data-abrir="${esc(a.id)}" tabindex="0">
      <div class="r-num">${dosCifras(i + 1)}</div>
      ${fecha}
      <div class="r-asunto">
        <h3 class="r-cliente">${esc(a.cliente)}</h3>
        <p class="r-accion">${esc(accion)}</p>
        <p class="r-meta">${esc(c.proc?.nombre ?? '')}${c.proc?.via ? ` · ${esc(c.proc.via)}` : ''} · ${esc(a.organo)} · Exp. ${esc(a.expediente)}</p>
        <p class="r-notas">${notas}${lecturas}</p>
      </div>
      <div class="r-estado">
        <span class="sello-estado">${iconoNivel(c.nivel === 'error' ? 'error' : c.nivel)}${ETIQUETA_NIVEL[c.nivel] ?? ''}</span>
        <span class="r-restan">${esc(restan)}</span>
      </div>
    </article>`;
}

// ------------------------------------------------------------------ enlaces y la cuenta

function enlaceCita(cita) {
  if (!cita?.fuente) return '';
  if (cita.registro) {
    const url = `https://sjf2.scjn.gob.mx/detalle/tesis/${encodeURIComponent(cita.registro)}`;
    return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(cita.articulo)}</a>`;
  }
  const f = estado.reglas.fuentes[cita.fuente];
  const nombre = f?.corto ?? cita.fuente;
  const etiqueta = /^Transitorio/.test(cita.articulo)
    ? `${nombre}, ${cita.articulo}`
    : `${nombre}, artículo ${cita.articulo}${cita.fraccion ? `, ${cita.fraccion}` : ''}`;
  if (!f?.url) return esc(etiqueta);
  const url = `${f.url}${cita.pagina ? `#page=${cita.pagina}` : ''}`;
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(etiqueta)}</a>`;
}

/** La regla de «fecha a fecha» de la ley que rige el preset (CFF, art. 12, o Ley Hacendaria Municipal, art. 7,
 *  párrafo cuarto), tomada de los textos verificados de data/caducidades.json. */
function citaFechaAFecha(preset) {
  const fuente = preset.citas?.[0]?.fuente;
  const articulo = { cff: '12', lhm: '7' }[fuente];
  if (!articulo) return null;
  return estado.caducidades.flatMap((x) => x.citas ?? [])
    .find((c) => c.fuente === fuente && String(c.articulo) === articulo && c.fraccion === 'párrafo cuarto') ?? null;
}

function citaConTexto(cita) {
  if (!cita) return '';
  return `<div class="fuente">${enlaceCita(cita)}</div>
    <details class="texto-ley"><summary>Ver el texto</summary><blockquote>${esc(cita.texto)}</blockquote></details>`;
}

function enlaceFuenteCalendario(cal, idFuente) {
  const f = cal?.fuentes?.[idFuente];
  if (!f) return '';
  const url = f.url ? `${f.url}${f.pagina ? `#page=${f.pagina}` : ''}` : null;
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(f.nombre)}</a>` : esc(f.nombre);
}

function rango(desde, hasta, conAnio = false) {
  const f = conAnio ? fechaCorta : fechaMini;
  return desde === hasta ? f(desde) : `${f(desde)} al ${f(hasta)}`;
}

function motivoHtml(calc, m) {
  if (!m) return '';
  const fuente = m.clase === 'suspension' ? enlaceCita(m.cita) : enlaceFuenteCalendario(calc.cal, m.fuente);
  const duda = m.estado === 'por-confirmar' ? ' ⚠ por confirmar' : '';
  return `${esc(inicial(m.motivo))}${duda}${fuente ? ` · ${fuente}` : ''}`;
}

function cuentaHtml(calc) {
  const r = calc.r.seguro;
  const grupos = resumirPasos(r.pasos);
  const filas = grupos.map((g) => {
    if (g.tipo === 'notificacion') {
      const titulo = calc.plazo.interrupcion ? 'Corre de nuevo por la interrupción (notificación de la resolución)' : 'Notificación';
      return `<li><div class="tipo">${titulo}${g.tambienSurte ? ' · surte efectos el mismo día' : ''}</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    if (g.tipo === 'surte') return `<li class="surte"><div class="tipo">Surte efectos</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    if (g.tipo === 'espera-surte') {
      return `<li><div class="tipo">${g.n === 1 ? 'Primer' : 'Segundo'} día hábil después de la notificación: todavía no surte efectos</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    if (g.tipo === 'inhabil') {
      const dudoso = g.motivos.some((m) => m.estado === 'por-confirmar');
      return `<li class="inhabil${dudoso ? ' duda-dia' : ''}"><div class="tipo">No corre${g.cuantos > 1 ? ` · ${g.cuantos} días` : ''}</div>
        <div class="cuando">${esc(rango(g.desde, g.hasta))}</div><div class="por">${motivoHtml(calc, g.principal)}</div></li>`;
    }
    if (g.tipo === 'corre') {
      const dias = g.n === g.nHasta ? `día ${g.n}` : `días ${g.n} a ${g.nHasta}`;
      return `<li class="corre"><div class="tipo">Corre · ${dias}</div><div class="cuando">${esc(rango(g.desde, g.hasta))}</div></li>`;
    }
    if (g.tipo === 'inicia') {
      return `<li class="corre"><div class="tipo">Empieza a correr · ${esc(nombreDias({ tipoDias: g.unidad }, g.cantidad))}, fecha a fecha</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    if (g.tipo === 'prorroga-mes') {
      return `<li class="inhabil"><div class="tipo">No existe ese día en el mes: pasa al primer día hábil del mes siguiente</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    if (g.tipo === 'recorre') {
      return `<li class="inhabil"><div class="tipo">El último día es inhábil: se recorre</div><div class="cuando">${esc(fechaLarga(g.desde))}</div><div class="por">${motivoHtml(calc, g.principal)}</div></li>`;
    }
    return '';
  });
  if (r.vence) filas.push(`<li class="vence"><div class="tipo">Vence</div><div class="cuando">${esc(fechaLarga(r.vence))}</div></li>`);
  if (r.suspendido) {
    filas.push(`<li class="vence"><div class="tipo">Detenido desde el ${esc(fechaLarga(r.suspendido.desde))}</div>
      <div class="cuando">Han corrido ${plural(r.suspendido.corridos, 'día', 'días')}; ${faltan(r.suspendido.faltan, 'día', 'días').toLowerCase()} cuando se reanude</div>
      ${r.suspendido.reanudaAMasTardar ? `<div class="por">Por el tope legal, vuelve a correr a más tardar el ${esc(fechaLarga(r.suspendido.reanudaAMasTardar))}</div>` : ''}</li>`);
  }
  return `<ol class="cuenta">${filas.join('')}</ol>`;
}

function fundamentoHtml(calc) {
  const partes = [];
  const { def } = calc;
  if (def.cita?.fuente) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Plazo:</strong> ${def.estado === 'verificado' ? '' : '⚠ por confirmar · '}</div>${citaConTexto(def.cita)}</div>`);
  } else if (def.cita?.acuerdo) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Plazo fijado en el propio acuerdo:</strong></div><blockquote>${esc(def.cita.acuerdo)}</blockquote></div>`);
  }
  if (def.nota) partes.push(`<div class="duda">⚠ ${esc(def.nota)}</div>`);
  if (calc.forma) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Cómputo (${esc(calc.forma.nombre.toLowerCase())}):</strong> ${esc(calc.forma.explicacion ?? '')}</div>
      ${(calc.forma.citas ?? []).map(citaConTexto).join('')}</div>`);
  }
  for (const m of calc.mods) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Plazo ${m.multiplicar === 2 ? 'doble' : 'modificado'}:</strong> ${esc(m.nombre)}${m.estado === 'verificado' ? '' : ' · ⚠ por confirmar que aplique'}</div>${citaConTexto(m.cita)}${m.nota ? `<p class="ayuda">${esc(m.nota)}</p>` : ''}</div>`);
  }
  if (calc.plazo.interrupcion && def.interrupcion) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Interrupción:</strong> ${esc(def.interrupcion.nombre)}</div>${citaConTexto(def.interrupcion.cita)}</div>`);
  }
  if (calc.cal?.nota) partes.push(`<p class="fuente"><strong>Calendario (${esc(calc.cal.nombre)}):</strong> ${esc(calc.cal.nota)}</p>`);
  return partes.join('');
}

function plazoCaja(calc) {
  const { def, r } = calc;
  if (r.suspendido) {
    return `<div class="plazo-caja nivel-suspendido">
      <p class="accion">${esc(def.actuacion)} <span>· ${esc(nombreDias(def, r.seguro.dias))}</span></p>
      <p class="vence">Plazo <strong>suspendido</strong> desde el ${esc(fechaLarga(r.suspendido.desde))}</p>
      <p class="restan">${icono('suspendido')}Han corrido ${plural(r.suspendido.corridos, 'día', 'días')}; ${faltan(r.suspendido.faltan, 'día', 'días').toLowerCase()}</p>
      <p class="ayuda">Al registrar el fin de la suspensión, Vence recalcula.${r.suspendido.reanudaAMasTardar ? ` Si nadie la levanta antes, por el tope legal el plazo vuelve a correr a más tardar el <strong>${esc(fechaLarga(r.suspendido.reanudaAMasTardar))}</strong>.` : ''}</p>
    </div>`;
  }
  const duda = r.difieren
    ? `<div class="duda">${icono('controvertido')} <strong>Dos lecturas.</strong> ${esc(inicial(r.dudas.map((d) => d.motivo).join('; ')))}. Con la otra lectura vencería el
       <strong>${esc(fechaLarga(r.probable.vence))}</strong>. Vence te da la fecha preventiva: la más temprana.</div>`
    : '';
  const { aplicados, porConfirmar } = modsDe(calc);
  const doble = (aplicados.length ? ` (${nombreDias(def)} × ${aplicados.map((m) => m.multiplicar).join(' × ')})` : '')
    + (porConfirmar.length ? ` · plazo ${porConfirmar.map(nombreMod).join(', ')} ⚠ por confirmar: no entra en la fecha preventiva` : '');
  const [anio, mes, dia] = calc.vence.split('-').map(Number);
  const sello = `<div class="sello-termino" aria-hidden="true">
      <span class="sello-termino__titulo">${r.difieren ? 'Fecha preventiva' : 'Vence el'}</span>
      <time datetime="${esc(calc.vence)}"><strong>${dia}</strong><span>${MESES[mes - 1]} · ${anio}</span></time>
      <span class="sello-termino__pie">${esc(nombreDia(calc.vence))}</span>
    </div>`;
  return `<div class="plazo-caja nivel-${calc.nivel}">${sello}<div class="plazo-texto">
    <p class="accion">${esc(def.actuacion)} <span>· ${esc(nombreDias(def, r.seguro.dias))}${esc(doble)}${def.quien ? ` · ${esc(def.quien)}` : ''}</span></p>
    <p class="vence">Presenta a más tardar el <strong>${esc(fechaLarga(calc.vence))}</strong></p>
    <p class="restan">${iconoNivel(calc.nivel)}${esc(textoRestantes(calc))}</p>
    ${r.seguro.avisos.map((t) => `<div class="duda">${esc(t)}</div>`).join('')}
    ${duda}
  </div></div>`;
}

// ------------------------------------------------------------------ a favor y en contra; opciones de actuación

/** ¿La regla de lecturas o la jugada aplica a este asunto? Por procedimiento, plazo o forma de notificación. */
function aplicaA(regla, c, a) {
  const ap = regla.aplica ?? {};
  if (ap.procedimientos && !ap.procedimientos.includes(a.procedimiento)) return false;
  if (ap.plazos && !ap.plazos.includes(a.plazo?.id)) return false;
  if (ap.formas && !ap.formas.includes(c.principal?.forma?.id)) return false;
  return true;
}

const CLASE_FUENTE = {
  jurisprudencia: 'Jurisprudencia', 'precedente-obligatorio': 'Precedente obligatorio', 'tesis-aislada': 'Tesis aislada', ley: 'Ley', acuerdo: 'Acuerdo',
  'jurisprudencia-tfja': 'Jurisprudencia del TFJA', 'precedente-tfja': 'Precedente del TFJA', reglamento: 'Reglamento',
};
const SENTIDO_POSTURA = {
  preventiva: 'Sostiene la fecha preventiva', alternativa: 'Sostiene la otra lectura', superado: 'Criterio superado', contexto: 'Para tener en cuenta',
};

function fuenteLecturaHtml(f) {
  const cita = f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.cita)}</a>` : esc(f.cita);
  return `<li><span class="pill clase-${esc(f.clase)}">${esc(CLASE_FUENTE[f.clase] ?? f.clase)}</span>
    <span class="fuente">${cita}</span>
    ${f.postura ? `<p class="ayuda">${esc(f.postura)}</p>` : ''}
    ${f.texto ? `<details class="texto-ley"><summary>Ver el texto</summary><blockquote>${esc(f.texto)}</blockquote></details>` : ''}</li>`;
}

function lecturasHtml(a, c) {
  const puntos = (estado.lecturas.puntos ?? []).filter((x) => aplicaA(x, c, a));
  if (!puntos.length) return '';
  return `<h3>A favor y en contra</h3>
    <p class="ayuda">Sólo criterios y textos leídos y verificados en la fuente oficial: el Semanario Judicial por registro digital y la ley en su PDF oficial.</p>
    ${puntos.map((x) => `<div class="punto-lectura">
      <p class="punto-titulo">${esc(x.titulo)}</p>
      <div class="comparacion-lecturas">${x.posturas.map((po) => `<div class="postura postura-${esc(po.sentido)}">
        <p class="postura-sentido">${esc(SENTIDO_POSTURA[po.sentido] ?? po.sentido)}</p>
        <p class="postura-resumen">${esc(po.resumen)}</p>
        <ul class="fuentes-lectura">${po.fuentes.map(fuenteLecturaHtml).join('')}</ul></div>`).join('')}</div></div>`).join('')}`;
}

function jugadasHtml(a, c) {
  const lista = (estado.lecturas.jugadas ?? []).filter((x) => aplicaA(x, c, a));
  if (!lista.length) return '';
  return `<h3>Opciones de actuación</h3>
    <p class="ayuda">Puertas que deja la ley cuando el plazo aprieta. Cada una con su texto; ninguna garantiza recuperar un plazo vencido.</p>
    <ol class="jugadas">${lista.map((j) => `<li class="jugada">
      <div><p class="jugada-situacion">${esc(j.situacion)}</p><p class="jugada-que">${esc(j.jugada)}</p>
      <ul class="fuentes-lectura">${j.fuentes.map(fuenteLecturaHtml).join('')}</ul></div></li>`).join('')}</ol>`;
}

// ------------------------------------------------------------------ detalle

function variablesHtml(a, c) {
  const p = c.principal;
  if (!a.plazo || !p) return '';
  const { proc } = c;
  const formas = formasDe(proc, p.def);
  const campos = [];
  if (p.def.variantes?.length > 1) {
    campos.push(`<label class="campo">Supuesto<select data-var="variante">${p.def.variantes.map((id) => {
      const d = estado.reglas.plazos[id];
      return `<option value="${esc(id)}"${id === a.plazo.id ? ' selected' : ''}>${esc(d.actuacion)} (${esc(nombreDias(d))})</option>`;
    }).join('')}</select></label>`);
  }
  campos.push(`<label class="campo">Fecha de notificación<input type="date" data-var="notificacion" value="${esc(a.plazo.notificacion)}"></label>`);
  if (formas.length > 1) {
    campos.push(`<label class="campo">Forma de notificación o cómputo<select data-var="forma">${formas.map((f) => `<option value="${esc(f.id)}"${f.id === p.forma?.id ? ' selected' : ''}>${esc(f.nombre)}</option>`).join('')}</select></label>`);
  }
  if (proc.organos) {
    campos.push(`<label class="campo">Juzgado (define sus vacaciones)<select data-var="organo"><option value="">Sin elegir: sólo días de ley</option>${proc.organos.map((o) => `<option value="${esc(o.nombre)}"${o.nombre === a.organo ? ' selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select></label>`);
  }
  const mods = (p.def.modificadores ?? []).map((m) => `<label class="check"><input type="checkbox" data-var="mod" data-mod="${esc(m.id)}"${(a.plazo.modificadores ?? []).includes(m.id) ? ' checked' : ''}>
    ${esc(m.nombre)} → plazo ${m.multiplicar === 2 ? 'doble' : 'modificado'}${m.estado === 'verificado' ? '' : ' (⚠ por confirmar)'}</label>`).join('');
  const interrupcion = p.def.interrupcion
    ? `<label class="campo">${esc(p.def.interrupcion.nombre)}: fecha en que se notificó la resolución
        <input type="date" data-var="interrupcion" value="${esc(a.plazo.interrupcion?.fecha ?? '')}"></label>
       <p class="ayuda">La resolución de la aclaración interrumpe el término para impugnar: el plazo corre completo desde esa notificación.</p>`
    : '';

  const presets = proc.suspensiones ?? [];
  const lista = (a.suspensiones ?? []).map((s, i) => `<li>${esc(inicial(s.motivo))}: del ${esc(fechaCorta(s.desde))} ${s.hasta ? `al ${esc(fechaCorta(s.hasta))}` : 'sin fecha de fin'}${s.topeMeses ? ` (máximo ${s.topeMeses} meses)` : ''}
     <button class="enlace" data-accion="quitar-suspension" data-i="${i}">quitar</button></li>`).join('');
  return `<h3>Variables del cómputo</h3>
    <div class="variables">
      <div class="fila">${campos.join('')}</div>
      ${mods ? `<div class="checks">${mods}</div>` : ''}
      ${(p.def.sinPlazo ?? []).map((s) => `<p class="ayuda">⚠ ${esc(s.nombre)} · ${enlaceCita(s.cita)}</p>`).join('')}
      ${interrupcion}
      <div class="suspensiones">
        <div class="fuente"><strong>Suspensiones del plazo</strong></div>
        ${lista ? `<ul class="lista-simple">${lista}</ul>` : '<p class="ayuda">Ninguna registrada.</p>'}
        <div class="fila3">
          <label class="campo">Causa<select id="s-causa">${presets.map((s) => `<option value="${esc(s.id)}">${esc(s.nombre)}</option>`).join('')}<option value="otra">Otra (fuerza mayor, acuerdo del órgano…)</option></select></label>
          <label class="campo">Desde<input type="date" id="s-desde"></label>
          <label class="campo">Hasta (vacío si sigue)<input type="date" id="s-hasta"></label>
        </div>
        <button class="btn chico" data-accion="agregar-suspension">Agregar suspensión</button>
      </div>
    </div>`;
}

function incidentesHtml(a, c) {
  const tipos = c.proc.incidentes ?? [];
  if (!tipos.length) return '';
  const filas = (a.incidentes ?? []).map((inc, i) => {
    const tipo = tipos.find((t) => t.id === inc.tipo);
    if (!tipo) return '';
    const pendiente = c.incidentes.find((x) => x.inc === inc);
    let estadoInc = '';
    if (inc.promovido) {
      estadoInc = `Promovido el ${esc(fechaMini(inc.promovido))}.
        ${tipo.suspende ? `<strong>${inc.resuelto ? `Suspendió el juicio hasta el ${esc(fechaMini(inc.resuelto))}.` : 'El juicio principal está suspendido: su plazo no corre.'}</strong>` : ''}
        ${inc.resuelto ? '' : `<span class="fila-mini"><input type="date" data-inc-resuelto="${i}"><button class="btn chico" data-accion="resolver-incidente" data-i="${i}">Se resolvió</button></span>`}`;
    } else if (pendiente) {
      estadoInc = `Vence el <strong>${esc(fechaLarga(pendiente.calc.vence))}</strong> (${esc(textoRestantes(pendiente.calc))}).
        <span class="fila-mini"><input type="date" data-inc-promovido="${i}" value="${esc(estado.hoy)}"><button class="btn chico" data-accion="promover-incidente" data-i="${i}">Lo promoví</button></span>
        <details class="texto-ley"><summary>Ver la cuenta y el fundamento</summary>${cuentaHtml(pendiente.calc)}${fundamentoHtml(pendiente.calc)}</details>`;
    }
    return `<li><div class="tipo-inc">${esc(tipo.nombre)} ${tipo.suspende ? '<span class="pill aviso">suspende el juicio</span>' : ''}
      <button class="enlace" data-accion="quitar-incidente" data-i="${i}">quitar</button></div><div class="ayuda">${estadoInc}</div></li>`;
  }).join('');
  const informativos = tipos.filter((t) => !t.id && t.nota).map((t) => `<p class="ayuda"><strong>${esc(t.nombre)}:</strong> ${esc(t.nota)} ${enlaceCita(t.cita)}</p>`).join('');
  const opciones = tipos.filter((t) => t.id).map((t) => `<option value="${esc(t.id)}">${esc(t.nombre)}${t.suspende ? ' (suspende el juicio)' : ''}</option>`).join('');
  return `<h3>Incidentes</h3>
    ${filas ? `<ul class="lista-simple">${filas}</ul>` : '<p class="ayuda">Sin incidentes.</p>'}
    ${informativos}
    ${opciones ? `<div class="fila3">
      <label class="campo">Incidente<select id="i-tipo">${opciones}</select></label>
      <label class="campo">Fecha de notificación o conocimiento<input type="date" id="i-fecha" value="${esc(estado.hoy)}"></label>
      <div class="campo" style="align-self:end"><button class="btn chico" data-accion="agregar-incidente">Agregar incidente</button></div>
    </div>` : ''}`;
}

/** La escalera de etapas: las ramas (prevención, desechamiento, suspensión) sólo aparecen cuando el asunto está en ellas. */
function lineaDeEtapas(c, a) {
  const RAMAS = new Set(['prevencion', 'desechamiento', 'suspension', 'suspension-provisional', 'suspension-definitiva']);
  const linea = (c.proc?.etapas ?? []).filter((e) => !RAMAS.has(e.id) || e.id === a.etapa);
  return { linea, indiceActual: linea.findIndex((e) => e.id === a.etapa) };
}

function abrirDetalle(id) {
  const a = buscarAsunto(id);
  if (!a) return;
  estado.abierto = id;
  const c = calcularSeguro(a);
  const { linea, indiceActual } = lineaDeEtapas(c, a);
  const etapas = linea.map((e, i) => {
    const clase = i < indiceActual ? 'hecha' : i === indiceActual ? 'actual' : '';
    return `<li class="${clase}">${esc(e.nombre)}</li>`;
  }).join('');

  let plazo = '<p class="ayuda">Esta etapa no tiene un plazo en curso para nosotros.</p>';
  if (c.principal) {
    plazo = `${plazoCaja(c.principal)}
      ${variablesHtml(a, c)}
      <h3>La cuenta</h3>${cuentaHtml(c.principal)}
      <h3>Fundamento</h3>${fundamentoHtml(c.principal)}
      ${lecturasHtml(a, c)}
      ${jugadasHtml(a, c)}`;
  }
  if (c.nivel === 'error') {
    const susp = (a.suspensiones ?? []).map((s, i) => `<li>${esc(inicial(s.motivo))}: del ${esc(fechaCorta(s.desde))} ${s.hasta ? `al ${esc(fechaCorta(s.hasta))}` : 'sin fecha de fin'}
      <button class="enlace" data-accion="quitar-suspension" data-i="${i}">quitar</button></li>`).join('');
    plazo = `<div class="duda">⚠ <strong>No pude calcular este asunto.</strong> ${esc(c.error)} Revisa las fechas de las suspensiones y de los incidentes: puedes quitarlas aquí y Vence recalcula.</div>
      ${susp ? `<h3>Suspensiones del plazo</h3><ul class="lista-simple">${susp}</ul>` : ''}`;
  }

  const historial = (a.historial ?? []).slice().reverse().map((h) => `
    <li><div class="fecha">${esc(h.fecha ? fechaLarga(h.fecha) : '')}${h.motor ? ` · ${h.motor === 'reglas' ? 'leído por reglas' : 'leído con IA'}` : ''}</div>
    ${esc(h.texto)}${h.cita ? `<blockquote>${esc(h.cita)}</blockquote>` : ''}</li>`).join('');

  const dlg = $('#dlg-detalle');
  const scroll = dlg.open ? dlg.scrollTop : 0;
  dlg.innerHTML = `
    <header class="cab">
      <div>
        <p class="sup">${esc(c.proc?.nombre ?? '')}${c.proc?.via ? ` · ${esc(c.proc.via)}` : ''}${a.ficticio ? ' · asunto ficticio' : ''}</p>
        <h2>${esc(a.cliente)}</h2>
        <p class="sup">Exp. ${esc(a.expediente)} · ${esc(a.organo)}</p>
      </div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <ol class="etapas">${etapas}</ol>
      ${c.etapa?.llano ? `<p class="ayuda">${esc(c.etapa.llano)}</p>` : ''}
      ${plazo}
      ${incidentesHtml(a, c)}
      <h3>Lo que el cliente ve</h3>
      <label class="campo">Lo que necesitamos del cliente (uno por renglón)
        <textarea data-cliente="pendientes" rows="3" placeholder="Por ejemplo: firmar la carta poder">${esc((a.paraElCliente ?? []).join('\n'))}</textarea></label>
      <p class="ayuda">Aparece en su vista con la etapa y la próxima fecha, en palabras llanas; sin artículos ni jurisprudencia.</p>
      ${historial ? `<h3>Historial</h3><ul class="historial">${historial}</ul>` : ''}
    </div>
    <footer class="pie-panel">
      <button class="btn primario" data-accion="leer" data-id="${esc(a.id)}">Leer un acuerdo de este asunto</button>
      <a class="btn" href="/?cliente=${encodeURIComponent(a.id)}${estado.hoyFijado ? `&hoy=${estado.hoy}` : ''}" target="_blank" rel="noopener">Vista del cliente</a>
      <button class="btn" data-accion="cliente" data-id="${esc(a.id)}">Mensaje para el cliente</button>
      ${c.principal ? `<button class="btn" data-accion="imprimir" data-id="${esc(a.id)}">Imprimir ficha</button>` : ''}
      ${c.vence ? `<button class="btn" data-accion="ics" data-id="${esc(a.id)}">Agregar al calendario</button>` : ''}
      <button class="btn peligro derecha" data-accion="borrar" data-id="${esc(a.id)}">Eliminar</button>
    </footer>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = scroll;
}

function actualizar(a, cambio) {
  cambio(a);
  guardar();
  render();
  abrirDetalle(a.id);
}

function cambiarVariable(el) {
  const a = buscarAsunto(estado.abierto);
  if (!a?.plazo) return;
  const v = el.dataset.var;
  actualizar(a, (x) => {
    if (v === 'notificacion' && fechaSensata(el.value)) x.plazo.notificacion = el.value;
    if (v === 'forma') x.plazo.forma = el.value;
    if (v === 'variante' && estado.reglas.plazos[el.value]) {
      x.plazo.id = el.value;
      delete x.plazo.forma;
      x.plazo.modificadores = [];
    }
    if (v === 'organo') {
      const proc = procedimiento(x.procedimiento);
      const o = proc.organos.find((y) => y.nombre === el.value);
      x.organo = o?.nombre ?? proc.organoSugerido;
      x.calendario = o?.calendario ?? null;
    }
    if (v === 'mod') {
      const set = new Set(x.plazo.modificadores ?? []);
      if (el.checked) set.add(el.dataset.mod);
      else set.delete(el.dataset.mod);
      x.plazo.modificadores = [...set];
    }
    if (v === 'interrupcion') {
      if (el.value && !fechaSensata(el.value)) return;
      if ((x.plazo.interrupcion?.fecha ?? '') === el.value) return;
      const def = definicionDePlazo(x.plazo);
      x.plazo.interrupcion = el.value ? { fecha: el.value } : null;
      if (x.plazo.interrupcion) {
        x.historial ??= [];
        x.historial.push({ fecha: estado.hoy, texto: `${def.interrupcion.nombre}: el plazo corre de nuevo desde la notificación del ${fechaLarga(el.value)}.` });
      }
    }
  });
}

// ------------------------------------------------------------------ leer acuerdo

function abrirLector(idAsunto) {
  estado.turnoLectura += 1; // una lectura que siga esperando de un lector anterior se descarta
  estado.archivo = null;
  estado.lectura = null;
  const opciones = estado.asuntos.map((a) => `<option value="${esc(a.id)}"${a.id === idAsunto ? ' selected' : ''}>${esc(a.cliente)} · Exp. ${esc(a.expediente)}</option>`).join('');
  const ejemplos = estado.ejemplos.map((e) => `<button class="btn chico" data-ejemplo="${esc(e.id)}">${esc(e.etiqueta)}</button>`).join('');
  const dlg = $('#dlg-leer');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">Lector de acuerdos</p><h2>¿Qué dice el acuerdo?</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <label class="campo">Asunto<select id="l-asunto">${opciones}</select></label>
      <label class="zona" id="l-zona">
        <input type="file" id="l-archivo" accept="application/pdf,image/png,image/jpeg,image/webp" hidden>
        <strong>Arrastra aquí el PDF o la foto del acuerdo</strong>, o haz clic para elegirlo.
        <div id="l-nombre" class="ayuda"></div>
      </label>
      <p class="ayuda">${estado.ia
    ? 'Lector con IA activo: lee PDFs y fotos, y te enseña la frase de la que sacó cada dato.'
    : 'Para leer PDFs y fotos hay que conectar Claude en el servidor. Mientras tanto, pega el texto: el lector de reglas lo entiende.'}</p>
      <label class="campo">O pega el texto del acuerdo<textarea id="l-texto" placeholder="León, Guanajuato, a once de diciembre de dos mil veintiséis. …"></textarea></label>
      ${ejemplos ? `<div class="ejemplos">Probar con un acuerdo ficticio: ${ejemplos}</div>` : ''}
      <div class="fila">
        <label class="campo">¿Qué día te notificaron?<input type="date" id="l-notif" value="${esc(estado.hoy)}"></label>
        <div class="campo" style="align-self:end"><button class="btn primario" data-accion="ejecutar-lectura" style="width:100%">Leer el acuerdo</button></div>
      </div>
      <div id="l-resultado"></div>
    </div>`;
  if (!dlg.open) dlg.showModal();
  prepararZona();
}

function prepararZona() {
  const zona = $('#l-zona');
  const input = $('#l-archivo');
  const tomar = (archivo) => {
    if (!archivo) return;
    if (archivo.size > 14 * 1024 * 1024) {
      $('#l-nombre').textContent = 'El archivo pesa más de 14 MB.';
      return;
    }
    const lector = new FileReader();
    lector.onload = () => {
      estado.archivo = { base64: String(lector.result).split(',')[1], tipo: archivo.type, nombre: archivo.name };
      $('#l-nombre').textContent = `Listo: ${archivo.name}`;
    };
    lector.readAsDataURL(archivo);
  };
  input.addEventListener('change', () => tomar(input.files[0]));
  zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('encima'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('encima'));
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    zona.classList.remove('encima');
    tomar(e.dataTransfer.files[0]);
  });
}

async function ejecutarLectura(boton) {
  const texto = $('#l-texto').value.trim();
  const salida = $('#l-resultado');
  if (!estado.archivo && !texto) {
    salida.innerHTML = '<p class="error">Sube el acuerdo o pega su texto.</p>';
    return;
  }
  boton.disabled = true;
  salida.innerHTML = `<p class="cargando">${estado.archivo ? 'Leyendo el documento con IA…' : 'Leyendo…'}</p>`;
  // La lectura queda atada al asunto elegido al pedirla y a este lector: si se cierra, se reabre o se pide
  // otra lectura mientras la sesión lee, el resultado viejo se descarta.
  const turno = ++estado.turnoLectura;
  const asuntoId = $('#l-asunto').value;
  const dlg = $('#dlg-leer');
  const vigente = () => turno === estado.turnoLectura && dlg.open;
  let resultado;
  try {
    if (estado.archivo) {
      const r = await fetch('/api/leer-acuerdo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archivo: estado.archivo }),
      });
      let datos = await r.json();
      if (!r.ok) throw new Error(datos.error ?? 'No se pudo leer el documento.');
      if (r.status === 202 && datos.pendiente) {
        // Lo lee la sesión de Claude del despacho: esperamos su resultado.
        salida.innerHTML = '<p class="cargando">Claude está leyendo el documento en la sesión del despacho…</p>';
        datos = await esperarLectura(datos.pendiente, vigente);
        if (!datos) return;
      }
      resultado = datos;
    } else {
      resultado = leerAcuerdo(texto);
    }
  } catch (error) {
    if (!vigente()) return;
    salida.innerHTML = `<p class="error">${esc(error.message)}</p>`;
    boton.disabled = false;
    return;
  }
  if (!vigente()) return;
  boton.disabled = false;
  if (resultado.fechaNotificacion) $('#l-notif').value = resultado.fechaNotificacion;
  const notif = $('#l-notif').value || estado.hoy;
  estado.lectura = { resultado, asuntoId, notificacion: notif, etapa: null };
  renderPropuesta();
}

/** Consulta el resultado de la sesión lectora cada segundo y medio, hasta dos minutos y medio.
 *  Devuelve null si el lector que la pidió ya no está (se cerró o se pidió otra lectura). */
async function esperarLectura(id, vigente = () => true) {
  const limite = Date.now() + 150000;
  while (Date.now() < limite) {
    await new Promise((listo) => { setTimeout(listo, 1500); });
    if (!vigente()) return null;
    const r = await fetch(`/api/lectura/${encodeURIComponent(id)}`);
    const datos = await r.json();
    if (r.status === 200) return datos;
    if (!r.ok) throw new Error(datos.error ?? 'La sesión de Claude no pudo leer el documento.');
  }
  throw new Error('La sesión de Claude no respondió a tiempo. Pega el texto del acuerdo y Vence lo lee con reglas.');
}

/** Qué cambiaría en el asunto si se confirma la lectura. */
function propuestaDe(lectura) {
  const a = buscarAsunto(lectura.asuntoId);
  const proc = procedimiento(a?.procedimiento);
  const { resultado } = lectura;
  const etapaId = lectura.etapa ?? proc?.acuerdos?.[resultado.actuacion] ?? null;
  let plazo = null;
  if (etapaId) {
    const etapa = etapaDe(proc, etapaId);
    if (etapa?.plazo) plazo = { id: etapa.plazo, notificacion: lectura.notificacion };
  } else if (resultado.actuacion === 'prevencion' && resultado.plazoEnTexto) {
    plazo = {
      adhoc: {
        actuacion: 'Desahogar la prevención o el requerimiento',
        dias: resultado.plazoEnTexto.dias,
        tipoDias: resultado.plazoEnTexto.tipoDias ?? 'habiles',
        cita: { acuerdo: resultado.plazoEnTexto.cita },
      },
      notificacion: lectura.notificacion,
    };
    return { a, proc, etapaId: a.etapa, plazo };
  }
  return { a, proc, etapaId, plazo };
}

function renderPropuesta() {
  const lectura = estado.lectura;
  const { resultado } = lectura;
  const { a, proc, etapaId, plazo } = propuestaDe(lectura);
  const etapa = etapaDe(proc, etapaId);
  let calculo = '';
  if (plazo) {
    const simulado = calcularAsunto({ ...a, etapa: etapaId, plazo, incidentes: [] });
    const p = simulado.principal;
    if (p?.vence) {
      calculo = `<p><strong>${esc(p.def.actuacion)}</strong>: ${esc(nombreDias(p.def, p.r.seguro.dias))} → presenta a más tardar el
        <strong>${esc(fechaLarga(p.vence))}</strong>${p.r.difieren ? ' <span class="pill aviso">⚠ dos lecturas</span>' : ''}${p.cruzaVacaciones ? ' <span class="pill gris">cruza vacaciones</span>' : ''}</p>`;
      const enTexto = resultado.plazoEnTexto?.dias;
      if (enTexto && !plazo.adhoc && enTexto !== p.def.dias) {
        calculo += `<div class="duda">⚠ El acuerdo menciona ${plural(enTexto, 'día', 'días')} y la regla verificada dice ${p.def.dias}. Revísalo antes de confirmar.</div>`;
      }
    } else if (p?.r.suspendido) {
      calculo = '<p class="ayuda">El plazo nacería suspendido por una suspensión registrada en el asunto.</p>';
    }
  } else if (etapa) {
    calculo = '<p class="ayuda">Esta actuación no abre un plazo para nosotros.</p>';
  }
  const opcionesEtapa = (proc?.etapas ?? []).map((e) => `<option value="${esc(e.id)}"${e.id === etapaId ? ' selected' : ''}>${esc(e.nombre)}</option>`).join('');
  $('#l-resultado').innerHTML = `
    <div class="propuesta">
      <p>Esto entendí: <strong>${esc(resultado.etiqueta)}</strong>
        <span class="pill ${resultado.confianza === 'baja' ? 'rojo' : ''}">${resultado.motor === 'claude-code' ? 'IA · Claude Code' : resultado.motor === 'sesion' ? 'IA · Claude, sesión del despacho' : resultado.motor === 'ia' ? 'IA' : 'reglas'} · confianza ${esc(resultado.confianza)}</span></p>
      ${resultado.cita ? `<blockquote>${esc(resultado.cita)}</blockquote>` : ''}
      ${resultado.fechaAcuerdo ? `<p class="ayuda">Fecha del acuerdo: ${esc(fechaLarga(resultado.fechaAcuerdo))}${resultado.citaFecha ? ` («${esc(resultado.citaFecha)}»)` : ''}</p>` : ''}
      ${resultado.plazoEnTexto ? `<p class="ayuda">El acuerdo menciona un plazo: «${esc(resultado.plazoEnTexto.cita)}»</p>` : ''}
      ${!etapa ? '<p class="error">No sé a qué etapa corresponde. Elígela abajo.</p>' : ''}
      <label class="campo">Etapa del asunto después de este acuerdo
        <select id="p-etapa"><option value="">Elige la etapa…</option>${opcionesEtapa}</select></label>
      ${calculo}
      <div class="pie-panel" style="padding:14px 0 0;border:none">
        <button class="btn primario" data-accion="confirmar-lectura"${etapa ? '' : ' disabled'}>Confirmar y actualizar el asunto</button>
      </div>
    </div>`;
  $('#p-etapa').addEventListener('change', (e) => {
    estado.lectura.etapa = e.target.value || null;
    renderPropuesta();
  });
}

function confirmarLectura() {
  const lectura = estado.lectura;
  const { a, etapaId, plazo } = propuestaDe(lectura);
  if (!a || !etapaId) return;
  a.etapa = etapaId;
  a.plazo = plazo;
  a.historial ??= [];
  a.historial.push({
    fecha: lectura.resultado.fechaAcuerdo ?? estado.hoy,
    texto: `${lectura.resultado.etiqueta}. Notificado el ${fechaLarga(lectura.notificacion)}.`,
    cita: lectura.resultado.cita,
    motor: lectura.resultado.motor,
  });
  guardar();
  render();
  $('#dlg-leer').close();
  abrirDetalle(a.id);
}

// ------------------------------------------------------------------ nuevo asunto

function abrirNuevo() {
  const procs = estado.reglas.procedimientos.map((p) => `<option value="${esc(p.id)}">${esc(p.nombre)}${p.via ? ` · ${esc(p.via)}` : ''}</option>`).join('');
  const dlg = $('#dlg-nuevo');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">Nuevo asunto</p><h2>Dar de alta un asunto</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <form class="cuerpo" id="f-nuevo">
      <div class="fila">
        <label class="campo">Cliente<input name="cliente" required placeholder="Nombre o razón social"></label>
        <label class="campo">Expediente<input name="expediente" required placeholder="Número de expediente"></label>
      </div>
      <label class="campo">Procedimiento<select name="procedimiento" id="n-proc">${procs}</select></label>
      <div id="n-organo-caja"></div>
      <div class="fila">
        <label class="campo">Etapa actual<select name="etapa" id="n-etapa"></select></label>
        <label class="campo">Fecha de la notificación<input type="date" name="notificacion" value="${esc(estado.hoy)}"></label>
      </div>
      <div id="n-variables"></div>
      <p class="ayuda">Si la etapa abre un plazo, Vence lo calcula desde esa notificación. Las demás variables (suspensiones, incidentes, interrupción) se agregan en el asunto.</p>
      <div class="pie-panel" style="padding:18px 0 0;border:none"><button class="btn primario" type="submit">Crear asunto</button></div>
    </form>`;
  const llenar = () => {
    const p = procedimiento($('#n-proc').value);
    $('#n-etapa').innerHTML = p.etapas.map((e) => `<option value="${esc(e.id)}">${esc(e.nombre)}${e.plazo ? ' · abre plazo' : ''}</option>`).join('');
    $('#n-organo-caja').innerHTML = p.organos
      ? `<label class="campo">Juzgado<select name="organo">${p.organos.map((o) => `<option value="${esc(o.nombre)}">${esc(o.nombre)}</option>`).join('')}</select></label>`
      : `<label class="campo">Órgano<input name="organo" required placeholder="${esc(p.organoSugerido ?? '')}" value="${esc(p.organoSugerido ?? '')}"></label>`;
    llenarVariables();
  };
  const llenarVariables = () => {
    const p = procedimiento($('#n-proc').value);
    const etapa = etapaDe(p, $('#n-etapa').value);
    const def = etapa?.plazo ? estado.reglas.plazos[etapa.plazo] : null;
    if (!def) {
      $('#n-variables').innerHTML = '';
      return;
    }
    const formas = formasDe(p, def);
    $('#n-variables').innerHTML = `
      ${formas.length > 1 ? `<label class="campo">Forma de notificación o cómputo<select name="forma">${formas.map((f) => `<option value="${esc(f.id)}">${esc(f.nombre)}</option>`).join('')}</select></label>` : ''}
      ${(def.modificadores ?? []).map((m) => `<label class="check"><input type="checkbox" name="mod" value="${esc(m.id)}"> ${esc(m.nombre)} → plazo ${nombreMod(m)}${m.estado === 'verificado' ? '' : ' (⚠ por confirmar)'}</label>`).join('')}`;
  };
  $('#n-proc').addEventListener('change', llenar);
  $('#n-etapa').addEventListener('change', llenarVariables);
  llenar();
  $('#f-nuevo').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const datos = Object.fromEntries(form);
    const proc = procedimiento(datos.procedimiento);
    const etapa = etapaDe(proc, datos.etapa);
    const organo = proc.organos?.find((o) => o.nombre === datos.organo);
    const a = {
      id: `a${Date.now().toString(36)}`,
      cliente: datos.cliente.trim(),
      expediente: datos.expediente.trim(),
      procedimiento: datos.procedimiento,
      organo: (datos.organo ?? '').trim(),
      calendario: organo?.calendario ?? null,
      etapa: datos.etapa,
      plazo: etapa?.plazo && esIsoValida(datos.notificacion)
        ? { id: etapa.plazo, notificacion: datos.notificacion, forma: datos.forma, modificadores: form.getAll('mod') }
        : null,
      suspensiones: [],
      incidentes: [],
      historial: [{ fecha: estado.hoy, texto: `Alta del asunto en la etapa «${etapa?.nombre ?? datos.etapa}».` }],
    };
    estado.asuntos.push(a);
    guardar();
    render();
    dlg.close();
    abrirDetalle(a.id);
  });
  if (!dlg.open) dlg.showModal();
}

// ------------------------------------------------------------------ prescripción y caducidad

function abrirPrescripcion() {
  const opciones = estado.caducidades.map((p) => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('');
  estado.presc = { id: estado.caducidades[0]?.id, interrupciones: [], suspensiones: [] };
  const dlg = $('#dlg-presc');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">Prescripción y caducidad</p><h2>¿Ya se consumó?</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <label class="campo">Figura<select id="pr-tipo">${opciones}</select></label>
      <div id="pr-form"></div>
      <div id="pr-resultado"></div>
    </div>`;
  $('#pr-tipo').addEventListener('change', (e) => {
    estado.presc = { id: e.target.value, interrupciones: [], suspensiones: [] };
    renderFormPresc();
  });
  if (!dlg.open) dlg.showModal();
  renderFormPresc();
}

function presetActual() {
  return estado.caducidades.find((p) => p.id === estado.presc.id);
}

function renderFormPresc() {
  const p = presetActual();
  const s = estado.presc;
  const listaI = s.interrupciones.map((x, i) => `<li>${esc(fechaCorta(x.fecha))} · ${esc(x.motivo)} <button class="enlace" data-accion="pr-quitar-i" data-i="${i}">quitar</button></li>`).join('');
  const listaS = s.suspensiones.map((x, i) => `<li>Del ${esc(fechaCorta(x.desde))} ${x.hasta ? `al ${esc(fechaCorta(x.hasta))}` : 'sin fecha de fin'} · ${esc(x.motivo)} <button class="enlace" data-accion="pr-quitar-s" data-i="${i}">quitar</button></li>`).join('');
  let campos;
  if (p.tipo === 'dias') {
    campos = `<label class="campo">Fecha de notificación de la última resolución que impulsa el proceso<input type="date" id="pr-inicio" value="${esc(s.inicio ?? '')}"></label>
      <p class="ayuda">${esc(p.inicio)} Interrumpe: ${esc(p.interrumpe)}</p>`;
  } else {
    campos = `<label class="campo">${esc(p.inicioEtiqueta)}<input type="date" id="pr-inicio" value="${esc(s.inicio ?? '')}"></label>
      <div class="suspensiones"><div class="fuente"><strong>Interrupciones</strong> · ${esc(p.interrupciones.etiqueta)}</div>
        ${p.interrupciones.permitidas ? `${listaI ? `<ul class="lista-simple">${listaI}</ul>` : ''}
          <div class="fila3"><label class="campo">Fecha<input type="date" id="pr-i-fecha"></label>
          <label class="campo">Qué fue<input id="pr-i-motivo" placeholder="Requerimiento de pago notificado"></label>
          <div class="campo" style="align-self:end"><button class="btn chico" data-accion="pr-agregar-i">Agregar</button></div></div>` : ''}
      </div>
      <div class="suspensiones"><div class="fuente"><strong>Suspensiones</strong> · ${esc(p.suspensiones.etiqueta)}${p.suspensiones.dudosa ? ' (⚠ la ley se contradice)' : ''}</div>
        ${p.suspensiones.permitidas ? `${listaS ? `<ul class="lista-simple">${listaS}</ul>` : ''}
          <div class="fila3"><label class="campo">Desde<input type="date" id="pr-s-desde"></label>
          <label class="campo">Hasta (vacío si sigue)<input type="date" id="pr-s-hasta"></label>
          <div class="campo" style="align-self:end"><button class="btn chico" data-accion="pr-agregar-s">Agregar</button></div></div>` : ''}
      </div>`;
  }
  $('#pr-form').innerHTML = `${campos}
    ${p.nota ? `<div class="duda">⚠ ${esc(p.nota)}</div>` : ''}
    <div class="pie-panel" style="padding:14px 0 0;border:none"><button class="btn primario" data-accion="pr-calcular">Calcular</button></div>`;
  $('#pr-resultado').innerHTML = '';
}

function calcularPresc() {
  const p = presetActual();
  const s = estado.presc;
  s.inicio = $('#pr-inicio').value;
  if (!esIsoValida(s.inicio)) {
    $('#pr-resultado').innerHTML = '<p class="error">Captura la fecha de inicio.</p>';
    return;
  }
  const cal = estado.calendarios[p.calendario];
  const citas = (p.citas ?? (p.cita ? [p.cita] : [])).map(citaConTexto).join('');
  let html = '';
  if (p.tipo === 'dias') {
    const r = calcularConEscenarios({
      notificacion: s.inicio,
      plazo: { dias: p.plazo.dias, tipoDias: p.plazo.tipoDias, tipoProbable: p.tipoProbable },
      computo: { surte: 'dia-habil-siguiente' },
      calendario: cal,
    });
    const consumada = estado.hoy > r.seguro.vence;
    html = `<div class="plazo-caja nivel-${consumada ? 'vencido' : 'pronto'}">
        <p class="accion">${esc(p.nombre)}</p>
        <p class="vence">Si nadie impulsa el proceso, el plazo se cumple el <strong>${esc(fechaLarga(r.seguro.vence))}</strong></p>
        <p class="restan">${consumada ? 'Ya se cumplió.' : `${faltan(diasEntre(estado.hoy, r.seguro.vence), 'día natural', 'días naturales')}. Promueve antes.`}</p>
        <div class="duda">⚠ Contados como días hábiles, se cumpliría el ${esc(fechaLarga(r.probable.vence))}. Vence te da la fecha preventiva, la más temprana, para que no te sobresean.</div>
      </div>`;
  } else {
    const base = { inicio: p.inicioDiaSiguiente ? sumarDias(s.inicio, 1) : s.inicio, anios: p.anios, topeAnios: p.topeAnios ?? null, calendario: cal, hoy: estado.hoy };
    const interrupciones = p.interrupciones.permitidas ? s.interrupciones : [];
    const suspensiones = p.suspensiones.permitidas ? s.suspensiones : [];
    const a = calcularPrescripcion({ ...base, interrupciones, suspensiones, reinicio: 'mismo-dia' });
    const b = calcularPrescripcion({ ...base, interrupciones, suspensiones, reinicio: 'dia-siguiente' });
    const sinSusp = p.suspensiones.dudosa && suspensiones.length ? calcularPrescripcion({ ...base, interrupciones, suspensiones: [] }) : null;
    if (b.suspendido) {
      html = `<div class="plazo-caja nivel-suspendido"><p class="accion">${esc(p.nombre)}</p>
        <p class="vence">El plazo está <strong>suspendido</strong> desde el ${esc(fechaLarga(b.suspendido.desde))}</p>
        <p class="restan">Registra cuándo terminó la suspensión para calcular la fecha.</p></div>`;
    } else {
      const segura = b.fin > a.fin ? b : a;
      const consumada = estado.hoy > segura.fin;
      const pasos = segura.pasos.map((x) => {
        if (x.tipo === 'inicio') return `<li><div class="tipo">Empieza a correr · ${plural(p.anios, 'año', 'años')}, fecha a fecha</div><div class="cuando">${esc(fechaLarga(x.fecha))}</div></li>`;
        if (x.tipo === 'interrupcion') return `<li class="surte"><div class="tipo">Interrupción: el plazo vuelve a empezar</div><div class="cuando">${esc(fechaLarga(x.fecha))} · ${esc(x.motivo)}</div></li>`;
        if (x.tipo === 'suspension') return `<li class="inhabil"><div class="tipo">Suspendido · ${plural(x.dias, 'día', 'días')}</div><div class="cuando">${esc(rango(x.fecha, x.hasta, true))} · ${esc(x.motivo)}</div></li>`;
        if (x.tipo === 'tope') return `<li class="inhabil"><div class="tipo">Tope de ${x.anios} años desde que el crédito pudo exigirse (sin contar suspensiones)</div><div class="cuando">${esc(fechaLarga(x.fecha))}</div></li>`;
        if (x.tipo === 'recorre') return `<li class="inhabil"><div class="tipo">El último día es inhábil: se recorre</div><div class="cuando">${esc(fechaLarga(x.fecha))}</div></li>`;
        if (x.tipo === 'fin') return `<li class="vence"><div class="tipo">Se consuma</div><div class="cuando">${esc(fechaLarga(x.fecha))}</div></li>`;
        if (x.tipo === 'prorroga-mes') {
          const regla = citaFechaAFecha(p);
          return `<li class="inhabil"><div class="tipo">No existe ese día en el mes: vence el primer día hábil del mes siguiente</div><div class="cuando">${esc(fechaLarga(x.fecha))}</div>${regla ? `<div class="por">${enlaceCita(regla)}</div>` : ''}</li>`;
        }
        return '';
      }).join('');
      const ignoradas = [
        ...segura.ignoradas.map((x) => `<li>${esc(fechaCorta(x.fecha))} · ${esc(x.motivo)}: no cuenta porque ${esc(x.razon)}.</li>`),
        ...(segura.suspensionesIgnoradas ?? []).map((x) => `<li>Suspensión del ${esc(fechaCorta(x.desde))}${x.hasta ? ` al ${esc(fechaCorta(x.hasta))}` : ''} · ${esc(x.motivo)}: no cuenta porque ${esc(x.razon)}.</li>`),
      ].join('');
      const lecturas = a.fin !== b.fin
        ? `<div class="duda">⚠ La ley no dice si después de una interrupción el plazo vuelve a correr el mismo día o al día siguiente (es criterio judicial, no verificado aquí). Con la otra lectura se consumaría el ${esc(fechaLarga(a.fin === segura.fin ? b.fin : a.fin))}. Vence te da la fecha más tardía para que no la alegues antes de tiempo.</div>`
        : '';
      const contradiccion = sinSusp && sinSusp.fin !== segura.fin
        ? `<div class="duda">⚠ Si se lee que el plazo no admite suspensión (primer párrafo del artículo), se habría consumado el ${esc(fechaLarga(sinSusp.fin))}.</div>`
        : '';
      html = `<div class="plazo-caja nivel-${consumada ? 'tranquilo' : 'pronto'}">
          <p class="accion">${esc(p.nombre)}</p>
          <p class="vence">${consumada ? 'Se consumó el' : 'Se consuma el'} <strong>${esc(fechaLarga(segura.fin))}</strong></p>
          <p class="restan">${consumada ? 'Ya puedes hacerla valer.' : `${faltan(diasEntre(estado.hoy, segura.fin), 'día natural', 'días naturales')}.`}</p>
          ${lecturas}${contradiccion}
        </div>
        <h3>La cuenta</h3><ol class="cuenta">${pasos}</ol>
        ${ignoradas ? `<h3>Lo que no cuenta</h3><ul class="lista-simple">${ignoradas}</ul>` : ''}`;
    }
  }
  $('#pr-resultado').innerHTML = `${html}<h3>Fundamento</h3>${citas}${cal?.nota ? `<p class="fuente"><strong>Calendario:</strong> ${esc(cal.nota)}</p>` : ''}`;
}

// ------------------------------------------------------------------ fuentes

function abrirFuentes() {
  const { reglas } = estado;
  const filaPlazo = (d) => {
    const ok = d.estado === 'verificado';
    return `<tr><td>${esc(d.actuacion)}</td><td>${esc(nombreDias(d))}${d.diasProbable ? ` (o ${d.diasProbable})` : ''}</td>
      <td>${citaConTexto(d.cita)}</td><td class="${ok ? 'estado-ok' : 'estado-duda'}">${ok ? '✓ verificado' : '⚠ por confirmar'}</td></tr>`;
  };
  const procs = reglas.procedimientos.map((p) => {
    const ids = [...new Set([...p.etapas.filter((e) => e.plazo).map((e) => e.plazo), ...(p.incidentes ?? []).filter((i) => i.id).map((i) => i.plazo ?? i.id)])];
    const formas = (p.computo.formas ?? []).map((f) => `<div class="fuente"><strong>${esc(f.nombre)}:</strong> ${esc(f.explicacion)}</div>${(f.citas ?? []).map(citaConTexto).join('')}`).join('');
    return `<h3>${esc(p.nombre)} · ${esc(p.via)}</h3>${formas}
      <table class="tabla"><thead><tr><th>Actuación</th><th>Plazo</th><th>Fundamento</th><th>Estado</th></tr></thead><tbody>${ids.map((id) => filaPlazo(reglas.plazos[id])).join('')}</tbody></table>`;
  }).join('');

  const cals = Object.values(estado.calendarios).map((cal) => {
    const filas = cal.dias.map((r) => {
      const ok = r.estado === 'verificado';
      return `<tr><td>${esc(r.motivo)}</td><td>${esc(describirRegla(r))}</td><td>${enlaceFuenteCalendario(cal, r.fuente)}</td>
        <td class="${ok ? 'estado-ok' : 'estado-duda'}">${ok ? '✓ verificado' : '⚠ por confirmar'}</td></tr>`;
    }).join('');
    return `<h3>${esc(cal.nombre)}</h3>${cal.nota ? `<p class="fuente">${esc(cal.nota)}</p>` : ''}
      <table class="tabla"><thead><tr><th>Día inhábil</th><th>Cuándo</th><th>Fuente</th><th>Estado</th></tr></thead><tbody>${filas}</tbody></table>`;
  }).join('');

  const presc = estado.caducidades.map((p) => `<h3>${esc(p.nombre)}</h3>${(p.citas ?? (p.cita ? [p.cita] : [])).map(citaConTexto).join('')}`).join('');
  const fuentes = Object.values(reglas.fuentes).map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nombre)}</a>${f.ultimaReforma ? ` · ${esc(f.ultimaReforma)}` : ''}</li>`).join('');

  const dlg = $('#dlg-fuentes');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">Verificado contra la fuente oficial el ${esc(fechaLarga(reglas.verificadoEl))}</p><h2>Fuentes de cada regla</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <p class="ayuda">Cada plazo, cada día inhábil y cada regla de prescripción enlaza a la página exacta de su fuente oficial, con su texto literal.
      Lo marcado ⚠ admite dos lecturas o no se pudo verificar: Vence te da la fecha preventiva y te dice la otra.</p>
      ${procs}
      <h2 style="margin-top:28px;font-size:18px">Prescripción y caducidad</h2>${presc}
      <h2 style="margin-top:28px;font-size:18px">Calendarios de días inhábiles</h2>${cals}
      <h3>Ordenamientos</h3><ul class="fuente">${fuentes}</ul>
    </div>`;
  if (!dlg.open) dlg.showModal();
}

const NOMBRE_MES = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const ORDINAL = ['', 'primer', 'segundo', 'tercer', 'cuarto'];
const DIA_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function describirRegla(r) {
  switch (r.tipo) {
    case 'fin-de-semana': return 'Sábados y domingos';
    case 'fijo': return `Cada ${r.dia} de ${NOMBRE_MES[r.mes]}`;
    case 'enesimo': return `${inicial(ORDINAL[r.n])} ${DIA_SEMANA[r.diaSemana]} de ${NOMBRE_MES[r.mes]}`;
    case 'rango': return `Del ${fechaLarga(r.desde)} al ${fechaLarga(r.hasta)}`;
    case 'dia': return fechaLarga(r.fecha);
    case 'pascua': return r.desfase === -3 ? 'Jueves santo' : r.desfase === -2 ? 'Viernes santo' : `${r.desfase} días desde Pascua`;
    case 'sexenal': return `${r.dia} de ${NOMBRE_MES[r.mes]}, cada ${r.cada} años desde ${r.desde}`;
    default: return '';
  }
}

// ------------------------------------------------------------------ mensaje al cliente y calendario

function abrirCliente(id) {
  const a = buscarAsunto(id);
  const c = calcularSeguro(a);
  const q = c.proximo;
  const lineas = [
    `Hola. Te comparto cómo va tu asunto (expediente ${a.expediente}):`,
    '',
    `• En qué va: ${c.etapa?.llano ?? c.etapa?.nombre ?? a.etapa}`,
  ];
  if (c.nivel === 'error') lineas.push('• Estamos confirmando la fecha del siguiente paso; te la compartimos en cuanto la tengamos.');
  else if (q?.nivel === 'vencido') lineas.push(`• La fecha límite para ${accionLlana(q.def.actuacion)} fue el ${fechaLarga(q.vence)}; te confirmamos cómo quedó.`);
  else if (q?.vence) lineas.push(`• Lo siguiente: ${accionLlana(q.def.actuacion)}. Lo presentamos a más tardar el ${fechaLarga(q.vence)}.`);
  else if (c.principal?.r.suspendido) lineas.push('• Por ahora el plazo está suspendido; te avisamos en cuanto vuelva a correr.');
  else lineas.push('• Por ahora no corre ningún plazo de nuestro lado; te avisamos en cuanto el juzgado acuerde.');
  lineas.push('', 'Cualquier duda, aquí estamos.');
  const dlg = $('#dlg-cliente');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">${esc(a.cliente)}</p><h2>Mensaje para el cliente</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <p class="ayuda">En lenguaje sencillo, listo para copiar en WhatsApp o en un correo.</p>
      <div class="mensaje" id="c-mensaje">${esc(lineas.join('\n'))}</div>
    </div>
    <footer class="pie-panel"><button class="btn primario" data-accion="copiar">Copiar mensaje</button><span class="ayuda" id="c-ok"></span></footer>`;
  if (!dlg.open) dlg.showModal();
}

// ------------------------------------------------------------------ vista pública del cliente

/** Tramos que no cuentan, en palabras llanas: los inhábiles de tres o más días seguidos. Las suspensiones del
 *  plazo se dicen aparte de las vacaciones, porque en ellas el juzgado sí trabaja. */
function pausasLlanas(calc) {
  return resumirPasos(calc.r.seguro.pasos)
    .filter((g) => g.tipo === 'inhabil' && g.cuantos >= 3)
    .map((g) => ({
      rango: rango(g.desde, g.hasta),
      motivo: g.principal?.clase === 'suspension' ? `plazo detenido: ${g.principal.motivo}` : g.principal?.motivo ?? 'días inhábiles',
    }));
}

/** La actuación, dicha como se la diríamos al cliente. Si no hay frase llana, se usa la del plazo. */
function accionLlana(actuacion) {
  const t = actuacion.toLowerCase();
  if (t.includes('recurso de revisión')) return 'pedir que un tribunal superior revise la decisión del juzgado';
  if (t.includes('cumplimiento')) return 'reclamar que la autoridad no ha cumplido la sentencia como debe';
  if (t.includes('queja')) return 'presentar una queja contra esa decisión';
  if (t.includes('ampliar la demanda')) return 'ampliar la demanda con lo que contestó la autoridad';
  if (t.includes('alegatos')) return 'presentar nuestros argumentos finales';
  if (t.includes('nulidad de notificaciones')) return 'impugnar una notificación mal hecha';
  if (t.includes('reclamación')) return 'pedir que el propio tribunal revise esa decisión';
  if (t.includes('recusar')) return 'pedir que el perito del tribunal sea apartado del asunto';
  if (t.includes('aclaración')) return 'pedir que el juzgado aclare su sentencia';
  if (t.includes('prevención')) return 'corregir lo que nos pidió el juzgado en la demanda';
  if (t.startsWith('presentar la demanda') || t.includes('demanda de')) return 'presentar la demanda';
  return actuacion.charAt(0).toLowerCase() + actuacion.slice(1);
}

function renderCliente(id) {
  document.body.classList.add('modo-cliente');
  const raiz = $('#vista-cliente');
  raiz.hidden = false;
  const a = buscarAsunto(id);
  const barra = `<header class="c-barra"><div class="firma-marca">
    <p class="firma-marca__nombre">Cruz Díaz Legal</p><p class="firma-marca__legal">Mi asunto</p></div></header>`;
  if (!a) {
    raiz.innerHTML = `${barra}<main class="c-hoja"><p class="c-texto">No encontramos este asunto. Pídele a tu abogado un enlace nuevo.</p></main>`;
    return;
  }
  const c = calcularSeguro(a);
  const p = c.principal;
  document.title = `${a.cliente} · Mi asunto · Cruz Díaz Legal`;

  const { linea, indiceActual } = lineaDeEtapas(c, a);
  const etapas = linea.map((e, i) => {
    const paso = i < indiceActual ? 'hecha' : i === indiceActual ? 'actual' : 'pendiente';
    const marca = { hecha: 'Listo', actual: 'Aquí vamos', pendiente: 'Después' }[paso];
    return `<li class="c-etapa ${paso}"${paso === 'actual' ? ' aria-current="step"' : ''}>
      <div><p class="c-etapa-nombre">${esc(e.nombre)}</p><p class="c-etapa-estado">${marca}</p>
      ${paso === 'actual' && e.llano ? `<p class="c-etapa-llano">${esc(e.llano)}</p>` : ''}</div></li>`;
  }).join('');

  let titulo;
  let lead;
  let sellos = '';
  let pausas = '';
  let haciendo;
  // El plazo que se le cuenta al cliente es el más próximo: el principal o un incidente por promover.
  const q = c.proximo;
  if (c.nivel === 'error') {
    titulo = 'Estamos confirmando<em>la próxima fecha.</em>';
    lead = 'Tu abogado está revisando los datos de tu asunto. Te avisamos en cuanto tengamos la fecha.';
    haciendo = 'Revisamos tu expediente para confirmar la próxima fecha.';
  } else if (q?.vence) {
    const accion = accionLlana(q.def.actuacion);
    const [anio, mes, dia] = q.vence.split('-').map(Number);
    const conAnio = anio !== Number(estado.hoy.slice(0, 4)) ? ` de ${anio}` : '';
    if (q.nivel === 'vencido') {
      titulo = `La fecha límite<em>fue el ${dia} de ${MESES[mes - 1]}${conAnio}.</em>`;
      lead = `Ese ${esc(nombreDia(q.vence))} vencía el plazo para ${esc(accion)}. Tu abogado te confirmará cómo quedó.`;
      sellos = `<span class="sello-estado nivel-vencido">${iconoNivel('vencido')}Tu abogado te confirmará cómo quedó</span>`;
      haciendo = 'Revisamos cómo quedó este paso y te lo confirmamos.';
    } else {
      titulo = `Tenemos hasta el<em>${dia} de ${MESES[mes - 1]}${conAnio}.</em>`;
      lead = `Ese ${esc(nombreDia(q.vence))} vence el plazo para ${esc(accion)}. Nosotros nos encargamos.`;
      const restan = q.nivel === 'hoy' ? 'La fecha límite es hoy' : `${faltan(q.restantes, 'día de trabajo', 'días de trabajo')} del juzgado, contando hoy`;
      sellos = `<span class="sello-estado nivel-${q.nivel}">${iconoNivel(q.nivel)}${esc(restan)}</span>`;
      if (q.r.difieren) sellos += `<span class="sello-estado" data-estado="controvertido">${icono('controvertido')}Trabajamos con la fecha más prudente</span>`;
      const lista = pausasLlanas(q).map((x) => `<li><strong>${esc(x.rango)}</strong> · ${esc(x.motivo)}</li>`).join('');
      if (lista) pausas = `<div class="c-pausas"><p>Estos días no cuentan para el plazo</p><ul>${lista}</ul></div>`;
      haciendo = `Preparamos el escrito para ${esc(accion)}. Lo presentaremos antes de la fecha límite.`;
    }
  } else if (p?.r.suspendido) {
    titulo = 'Por ahora, el plazo<em>está detenido.</em>';
    lead = 'El juzgado o la ley detuvieron el plazo. Te avisamos en cuanto vuelva a correr.';
    sellos = `<span class="sello-estado nivel-suspendido">${icono('suspendido')}Plazo suspendido</span>`;
    haciendo = 'Seguimos tu asunto mientras el plazo está detenido; te avisamos en cuanto cambie.';
  } else {
    titulo = 'Tu asunto<em>sigue su curso.</em>';
    lead = 'Por ahora no corre ningún plazo de nuestro lado: esperamos lo que resuelva el juzgado.';
    haciendo = 'Estamos pendientes del juzgado. Tu asunto sigue abierto y te avisamos en cuanto haya novedades.';
  }

  const pendientesLista = a.paraElCliente ?? [];
  const pendientes = pendientesLista.length
    ? `<ul class="c-pendientes">${pendientesLista.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
    : '<p class="c-texto">Por ahora no necesitas hacer nada. Te avisaremos si esto cambia.</p>';
  const ultima = (a.historial ?? []).map((h) => h.fecha).filter(Boolean).sort().pop();

  raiz.innerHTML = `${barra}
    <main class="c-hoja">
      <p class="c-saludo">Hola, ${esc(a.cliente)}</p>
      <h1 class="c-titulo">${titulo}</h1>
      <p class="c-lead">${lead}</p>
      ${sellos ? `<div class="c-sellos">${sellos}</div>` : ''}
      ${pausas}
      <section class="c-seccion" aria-labelledby="c-va"><h2 id="c-va"><span class="c-num">I.</span>En qué va</h2><ol class="c-etapas">${etapas}</ol></section>
      <section class="c-seccion" aria-labelledby="c-ti"><h2 id="c-ti"><span class="c-num">II.</span>Qué necesitamos de ti</h2>${pendientes}</section>
      <section class="c-seccion" aria-labelledby="c-ha"><h2 id="c-ha"><span class="c-num">III.</span>Qué estamos haciendo</h2><p class="c-texto">${haciendo}</p></section>
      <section class="c-seccion" aria-labelledby="c-du"><h2 id="c-du"><span class="c-num">IV.</span>¿Dudas?</h2><p class="c-texto">Escríbele a tu abogado: con gusto te explicamos cada paso.</p></section>
      <footer class="c-pie">
        <p class="c-atentamente">Atentamente,</p>
        <p class="c-firma">Cruz Díaz Legal</p>
        <p class="c-chico">${esc(c.proc?.nombre ?? '')} · Expediente ${esc(a.expediente)} · ${esc(a.organo)}<br>
        ${ultima ? `Actualizado el ${esc(fechaLarga(ultima))}. ` : ''}Las fechas usan el calendario oficial del juzgado · con tecnología de Vence${a.ficticio ? ' · asunto ficticio de demostración' : ''}</p>
      </footer>
    </main>`;
}

/** Ficha del vencimiento para imprimir o guardar en PDF: datos usados, la cuenta, fundamentos y advertencias, sin controles. */
function imprimirFicha(id) {
  const a = buscarAsunto(id);
  const c = calcularSeguro(a);
  const p = c.principal;
  if (!p) return;
  let ficha = $('#ficha-impresion');
  if (!ficha) {
    ficha = document.createElement('div');
    ficha.id = 'ficha-impresion';
    document.body.append(ficha);
  }
  const datos = [
    ['Asunto', `${a.cliente} · Exp. ${a.expediente}`],
    ['Órgano', a.organo],
    ['Procedimiento', `${c.proc?.nombre ?? ''}${c.proc?.via ? ` · ${c.proc.via}` : ''}`],
    ['Etapa', c.etapa?.nombre ?? a.etapa],
    ['Actuación', p.def.actuacion],
    ...(p.plazo.interrupcion
      ? [['Notificación original', fechaLarga(p.plazo.notificacion)],
        [`${p.def.interrupcion?.nombre ?? 'Interrupción'}: notificación (desde aquí corre)`, fechaLarga(p.plazo.interrupcion.fecha)]]
      : [['Notificación', fechaLarga(p.notificacion)]]),
    ['Forma de notificación o cómputo', p.forma?.nombre ?? '—'],
    ['Calendario', p.cal?.nombre ?? '—'],
    ...(p.mods.length ? [['Modificadores marcados', p.mods.map((m) => `${m.nombre}${modsDe(p).porConfirmar.includes(m) ? ' (⚠ por confirmar: no entra en la fecha preventiva)' : ''}`).join('; ')]] : []),
    ...suspensionesDe(a, c.proc).map((x) => ['Suspensión', `${inicial(x.motivo)}: del ${fechaCorta(x.desde)} ${x.hasta ? `al ${fechaCorta(x.hasta)}` : 'sin fecha de fin'}`]),
  ];
  ficha.innerHTML = `<div class="cuerpo">
    <p class="c-firma">Cruz Díaz Legal · Vence · Ficha de control procesal</p>
    <h2 class="c-titulo" style="font-size: 20pt">Ficha del vencimiento</h2>
    <p class="ayuda">Generada el ${esc(fechaLarga(estado.hoy))}${a.ficticio ? ' · asunto ficticio de demostración' : ''}</p>
    ${plazoCaja(p)}
    <h3>Datos utilizados</h3>
    <table class="tabla"><tbody>${datos.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <h3>La cuenta, día por día</h3>${cuentaHtml(p)}
    <h3>Fundamento</h3>${fundamentoHtml(p)}
    <h3>Validación profesional</h3>
    <p>Responsable: ____________________ · Fecha: ____________ · Lectura elegida: ____________</p></div>`;
  ficha.querySelectorAll('details').forEach((d) => { d.open = true; });
  document.body.classList.add('imprimiendo');
  window.addEventListener('afterprint', () => document.body.classList.remove('imprimiendo'), { once: true });
  window.print();
}

function descargarIcs(id) {
  const a = buscarAsunto(id);
  const c = calcularSeguro(a);
  const p = c.proximo;
  if (!p?.vence) return;
  const cita = p.def.cita?.fuente ? `${estado.reglas.fuentes[p.def.cita.fuente]?.corto ?? ''}, artículo ${p.def.cita.articulo}` : 'plazo fijado en el acuerdo';
  const lineas = [
    `${p.def.actuacion} (${nombreDias(p.def, p.r.seguro.dias)}; ${cita}).`,
    `Asunto: ${a.cliente} · Exp. ${a.expediente} · ${a.organo}.`,
    `Notificación: ${fechaLarga(p.r.seguro.notificacion)}. Surte efectos: ${fechaLarga(p.r.seguro.surte)}.`,
    `Presentar a más tardar: ${fechaLarga(p.vence)}.`,
  ];
  if (p.r.difieren) lineas.push(`Ojo: ${p.r.dudas.map((d) => d.motivo).join('; ')}; con la otra lectura vencería el ${fechaLarga(p.r.probable.vence)}.`);
  lineas.push('Calculado con Vence.');
  const ics = eventoIcs({
    uid: `${a.id}-${p.vence}@vence`,
    fecha: p.vence,
    titulo: `Vence: ${p.def.actuacion} · ${a.cliente}`,
    descripcion: lineas.join('\n'),
  });
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  enlace.download = `vence-${a.expediente.replace(/[^\w-]+/g, '_')}-${p.vence}.ics`;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}

// ------------------------------------------------------------------ eventos

/** Qué está mal en un rango de fechas tecleado (desde obligatorio; hasta opcional), o '' si está bien. */
function problemaDeRango(desde, hasta) {
  if (!fechaSensata(desde)) return 'Escribe completa la fecha de inicio.';
  if (hasta && !fechaSensata(hasta)) return 'Revisa la fecha de fin: el año no parece correcto.';
  if (hasta && hasta < desde) return 'La fecha de fin no puede ser anterior a la de inicio.';
  return '';
}

function accionesDelAsunto(accion, boton) {
  const a = buscarAsunto(estado.abierto);
  if (!a) return false;
  const proc = procedimiento(a.procedimiento);
  const i = Number(boton.dataset.i);
  if (accion === 'agregar-suspension') {
    const desde = $('#s-desde').value;
    const hasta = $('#s-hasta').value;
    const problema = problemaDeRango(desde, hasta);
    if (problema) {
      avisar(boton, problema);
      return true;
    }
    const causa = $('#s-causa').value;
    const preset = (proc.suspensiones ?? []).find((s) => s.id === causa);
    actualizar(a, (x) => {
      x.suspensiones ??= [];
      x.suspensiones.push({
        desde, hasta: hasta || null,
        motivo: preset ? preset.nombre.toLowerCase() : 'suspensión decretada (fuerza mayor o acuerdo del órgano)',
        cita: preset?.cita ?? null, topeMeses: preset?.topeMeses,
      });
    });
    return true;
  }
  if (accion === 'quitar-suspension') {
    actualizar(a, (x) => x.suspensiones.splice(i, 1));
    return true;
  }
  if (accion === 'agregar-incidente') {
    const fecha = $('#i-fecha').value;
    if (!esIsoValida(fecha)) return true;
    actualizar(a, (x) => {
      x.incidentes ??= [];
      x.incidentes.push({ tipo: $('#i-tipo').value, notificacion: fecha, promovido: null, resuelto: null });
    });
    return true;
  }
  if (accion === 'promover-incidente') {
    const fecha = $(`[data-inc-promovido="${i}"]`).value;
    if (!fechaSensata(fecha)) {
      avisar(boton, 'Escribe completa la fecha en que lo promoviste.');
      return true;
    }
    actualizar(a, (x) => {
      x.incidentes[i].promovido = fecha;
      const tipo = proc.incidentes.find((t) => t.id === x.incidentes[i].tipo);
      x.historial ??= [];
      x.historial.push({ fecha, texto: `Se promovió el incidente de ${tipo.nombre.toLowerCase()}${tipo.suspende ? '; el juicio principal queda suspendido' : ''}.` });
    });
    return true;
  }
  if (accion === 'resolver-incidente') {
    const fecha = $(`[data-inc-resuelto="${i}"]`).value;
    const problema = problemaDeRango(a.incidentes[i].promovido, fecha) || (fecha ? '' : 'Escribe la fecha en que se resolvió.');
    if (problema) {
      avisar(boton, problema);
      return true;
    }
    actualizar(a, (x) => { x.incidentes[i].resuelto = fecha; });
    return true;
  }
  if (accion === 'quitar-incidente') {
    actualizar(a, (x) => x.incidentes.splice(i, 1));
    return true;
  }
  return false;
}

function accionesPrescripcion(accion, boton) {
  const s = estado.presc;
  if (!s) return false;
  const i = Number(boton.dataset.i);
  const guardarInicio = () => { s.inicio = $('#pr-inicio')?.value ?? s.inicio; };
  if (accion === 'pr-calcular') {
    calcularPresc();
    return true;
  }
  if (accion === 'pr-agregar-i') {
    const fecha = $('#pr-i-fecha').value;
    if (!esIsoValida(fecha)) return true;
    guardarInicio();
    s.interrupciones.push({ fecha, motivo: $('#pr-i-motivo').value.trim() || 'Gestión de cobro' });
    renderFormPresc();
    return true;
  }
  if (accion === 'pr-agregar-s') {
    const desde = $('#pr-s-desde').value;
    const hasta = $('#pr-s-hasta').value;
    const problema = problemaDeRango(desde, hasta);
    if (problema) {
      avisar(boton, problema);
      return true;
    }
    guardarInicio();
    s.suspensiones.push({ desde, hasta: hasta || null, motivo: 'Suspensión registrada' });
    renderFormPresc();
    return true;
  }
  if (accion === 'pr-quitar-i') {
    guardarInicio();
    s.interrupciones.splice(i, 1);
    renderFormPresc();
    return true;
  }
  if (accion === 'pr-quitar-s') {
    guardarInicio();
    s.suspensiones.splice(i, 1);
    renderFormPresc();
    return true;
  }
  return false;
}

document.addEventListener('click', async (e) => {
  const cerrar = e.target.closest('[data-cerrar]');
  if (cerrar) {
    cerrar.closest('dialog').close();
    return;
  }
  if (e.target.tagName === 'DIALOG') {
    e.target.close();
    return;
  }
  const ejemplo = e.target.closest('[data-ejemplo]');
  if (ejemplo) {
    const ej = estado.ejemplos.find((x) => x.id === ejemplo.dataset.ejemplo);
    if (ej) {
      $('#l-texto').value = ej.texto;
      if (ej.asunto && buscarAsunto(ej.asunto)) $('#l-asunto').value = ej.asunto;
    }
    return;
  }
  const tarjetaEl = e.target.closest('[data-abrir]');
  if (tarjetaEl) {
    abrirDetalle(tarjetaEl.dataset.abrir);
    return;
  }
  const boton = e.target.closest('[data-accion]');
  if (!boton) return;
  const { accion, id } = boton.dataset;
  if (accionesDelAsunto(accion, boton) || accionesPrescripcion(accion, boton)) return;
  if (accion === 'leer') {
    $('#dlg-detalle').close();
    abrirLector(id);
  } else if (accion === 'nuevo') abrirNuevo();
  else if (accion === 'fuentes') abrirFuentes();
  else if (accion === 'prescripcion') abrirPrescripcion();
  else if (accion === 'ejecutar-lectura') await ejecutarLectura(boton);
  else if (accion === 'confirmar-lectura') confirmarLectura();
  else if (accion === 'cliente') abrirCliente(id);
  else if (accion === 'ics') descargarIcs(id);
  else if (accion === 'imprimir') imprimirFicha(id);
  else if (accion === 'copiar') {
    await navigator.clipboard.writeText($('#c-mensaje').textContent);
    $('#c-ok').textContent = 'Copiado.';
  } else if (accion === 'borrar') {
    if (window.confirm('¿Eliminar este asunto del tablero?')) {
      estado.asuntos = estado.asuntos.filter((a) => a.id !== id);
      guardar();
      render();
      $('#dlg-detalle').close();
    }
  } else if (accion === 'restablecer') {
    localStorage.removeItem(CLAVE);
    estado.asuntos = sembrarDemo();
    render();
  } else if (accion === 'tema') {
    ponerTema(document.documentElement.dataset.tema === 'papel' ? 'noche' : 'papel');
  }
});

/** Tema: «noche» (negro y oro del despacho) por omisión; «papel» (marfil y tinta) como alterno. */
function ponerTema(tema) {
  const t = tema === 'papel' ? 'papel' : 'noche';
  document.documentElement.dataset.tema = t;
  localStorage.setItem('vence.tema', t);
  const boton = $('[data-accion="tema"]');
  if (boton) {
    boton.setAttribute('aria-pressed', String(t === 'papel'));
    boton.textContent = t === 'papel' ? 'Modo noche' : 'Modo papel';
  }
}
ponerTema(localStorage.getItem('vence.tema'));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('[data-abrir]')) abrirDetalle(e.target.dataset.abrir);
  if (e.key === 'Enter' && e.target.matches('input[type="date"][data-var]')) e.target.blur();
});

// Las fechas del expediente se aplican al salir del campo (o con Enter). Chrome dispara 'change' en cuanto el
// segmento forma una fecha válida: si se aplicara ahí, el primer dígito redibujaría el panel y se perdería el resto.
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (el.matches?.('input[type="date"][data-var]') && el.dataset.pendiente) {
    delete el.dataset.pendiente;
    cambiarVariable(el);
  }
});

document.addEventListener('change', (e) => {
  if (e.target.matches('[data-cliente="pendientes"]')) {
    const a = buscarAsunto(estado.abierto);
    if (!a) return;
    a.paraElCliente = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean);
    guardar();
    return;
  }
  if (e.target.matches('input[type="date"][data-var]')) {
    const el = e.target;
    el.dataset.pendiente = 'si';
    // Al completar un segmento (el mes, el día), Chrome suelta el foco un instante para pasar al siguiente.
    // Se decide en la siguiente vuelta: si el foco volvió al campo, se espera a que salga; si no, se aplica.
    setTimeout(() => {
      if (el.isConnected && el.dataset.pendiente && document.activeElement !== el) {
        delete el.dataset.pendiente;
        cambiarVariable(el);
      }
    }, 0);
    return;
  }
  if (e.target.matches('[data-var]')) {
    cambiarVariable(e.target);
    return;
  }
  if (e.target.id === 'l-notif' && estado.lectura) {
    estado.lectura.notificacion = e.target.value || estado.hoy;
    renderPropuesta();
  }
});

cargar().catch((error) => {
  $('#lista').innerHTML = `<p class="error">No pude arrancar: ${esc(error.message)}</p>`;
  console.error(error);
});
