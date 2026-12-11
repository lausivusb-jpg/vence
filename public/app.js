import { hoyIso, fechaLarga, fechaMini, sumarDias, esIsoValida, diaSemana } from '/src/fechas.js';
import { calcularConEscenarios, resumirPasos } from '/src/motor.js';
import { diasHabilesEntre } from '/src/calendario.js';
import { leerAcuerdo } from '/src/lector.js';
import { eventoIcs } from '/src/ics.js';

const CLAVE = 'vence.asuntos.v1';
const estado = {
  reglas: null,
  calendarios: {},
  demo: [],
  ejemplos: [],
  asuntos: [],
  hoy: '',
  hoyFijado: false,
  ia: false,
  archivo: null,
  lectura: null,
};

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const plural = (n, uno, varios) => `${n} ${Math.abs(n) === 1 ? uno : varios}`;
const inicial = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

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

  const [reglas, calendarios, demo, ejemplos] = await Promise.all([
    obtener('/data/reglas.json'),
    obtener('/data/calendarios.json'),
    obtener('/data/asuntos-demo.json'),
    obtener('/data/acuerdos-demo.json'),
  ]);
  estado.reglas = reglas;
  estado.calendarios = Object.fromEntries(calendarios.calendarios.map((c) => [c.id, c]));
  estado.demo = demo.asuntos;
  estado.ejemplos = ejemplos.acuerdos;
  try {
    estado.ia = (await obtener('/api/estado')).ia;
  } catch {
    estado.ia = false;
  }
  const guardado = localStorage.getItem(CLAVE);
  estado.asuntos = guardado ? JSON.parse(guardado) : sembrarDemo();
  render();
}

/** Los asuntos de demostración fechan su notificación «hace N días», para que siempre estén vigentes. */
function sembrarDemo() {
  return estado.demo.map((original) => {
    const a = structuredClone(original);
    if (a.plazo && Number.isInteger(a.plazo.haceDias)) {
      let f = sumarDias(estado.hoy, -a.plazo.haceDias);
      while ([0, 6].includes(diaSemana(f))) f = sumarDias(f, -1);
      a.plazo.notificacion = f;
      delete a.plazo.haceDias;
      for (const h of a.historial ?? []) h.fecha ??= f;
    }
    return a;
  });
}

function guardar() {
  localStorage.setItem(CLAVE, JSON.stringify(estado.asuntos));
}

const procedimiento = (id) => estado.reglas.procedimientos.find((p) => p.id === id);
const etapaDe = (proc, id) => proc?.etapas.find((e) => e.id === id);

function definicionDePlazo(plazo) {
  if (!plazo) return null;
  if (plazo.adhoc) return plazo.adhoc;
  return estado.reglas.plazos[plazo.id] ?? null;
}

/** Todo lo que hace falta para mostrar un asunto: su plazo calculado en los dos escenarios. */
function calcularAsunto(a) {
  const proc = procedimiento(a.procedimiento);
  const etapa = etapaDe(proc, a.etapa);
  const def = definicionDePlazo(a.plazo);
  if (!proc || !def || !a.plazo?.notificacion) return { proc, etapa, nivel: 'sin' };
  const cal = estado.calendarios[def.calendario ?? proc.calendario];
  const r = calcularConEscenarios({
    notificacion: a.plazo.notificacion,
    plazo: { dias: def.dias, tipoDias: def.tipoDias ?? 'habiles', recorreSiVenceInhabil: def.recorreSiVenceInhabil },
    computo: def.computo ?? proc.computo,
    calendario: cal,
  });
  const vence = r.presentarA;
  const restantes = diasHabilesEntre(estado.hoy, vence, cal);
  let nivel = 'tranquilo';
  if (vence < estado.hoy) nivel = 'vencido';
  else if (vence === estado.hoy) nivel = 'hoy';
  else if (restantes <= 3) nivel = 'urgente';
  else if (restantes <= 7) nivel = 'pronto';
  const cruzaVacaciones = r.seguro.pasos.some((p) => p.tipo === 'inhabil' && p.motivos.some((m) => m.tipo === 'rango'));
  return { proc, etapa, def, cal, r, vence, restantes, nivel, cruzaVacaciones };
}

function textoRestantes(c) {
  if (c.nivel === 'sin') return 'Sin plazo en curso';
  if (c.nivel === 'vencido') return `Venció hace ${plural(-c.restantes, 'día hábil', 'días hábiles')}`;
  if (c.nivel === 'hoy') return 'Vence hoy';
  return `Quedan ${plural(c.restantes, 'día hábil', 'días hábiles')}, contando hoy`;
}

// ------------------------------------------------------------------ tablero

function render() {
  $('#hoy').innerHTML = `Hoy: <strong>${esc(fechaLarga(estado.hoy))}</strong>${estado.hoyFijado ? ' · fecha de demostración' : ''}`;
  const calculados = estado.asuntos.map((a) => ({ a, c: calcularAsunto(a) }));
  calculados.sort((x, y) => (x.c.vence ?? '9999') .localeCompare(y.c.vence ?? '9999'));

  const urgentes = calculados.filter(({ c }) => ['vencido', 'hoy', 'urgente'].includes(c.nivel)).length;
  const semana = calculados.filter(({ c }) => c.vence && c.restantes >= 0 && c.restantes <= 5).length;
  const vacaciones = calculados.filter(({ c }) => c.cruzaVacaciones).length;
  const dudas = calculados.filter(({ c }) => c.r?.difieren).length;
  $('#resumen').innerHTML = `
    <div class="chip rojo"><div class="n">${urgentes}</div><div class="t">vencidos o con 3 días hábiles o menos</div></div>
    <div class="chip naranja"><div class="n">${semana}</div><div class="t">vencen en los próximos 5 días hábiles</div></div>
    <div class="chip"><div class="n">${vacaciones}</div><div class="t">cruzan un periodo de vacaciones</div></div>
    <div class="chip ambar"><div class="n">${dudas}</div><div class="t">con un día por confirmar en el calendario</div></div>`;

  if (!calculados.length) {
    $('#lista').innerHTML = '<p class="vacio">No hay asuntos. Crea uno o lee un acuerdo.</p>';
    return;
  }
  $('#lista').innerHTML = `<h2 class="titulo-lista">Asuntos, por vencimiento</h2>${calculados.map(({ a, c }) => tarjeta(a, c)).join('')}`;
}

function tarjeta(a, c) {
  const etiquetas = [
    `<span class="pill">${esc(c.etapa?.nombre ?? a.etapa)}</span>`,
    c.cruzaVacaciones ? '<span class="pill gris">cruza vacaciones</span>' : '',
    c.r?.difieren ? '<span class="pill aviso">⚠ calendario por confirmar</span>' : '',
    a.ficticio ? '<span class="pill gris">ficticio</span>' : '',
  ].join('');
  const plazo = c.vence
    ? `<div class="t-accion">${esc(c.def.actuacion)}</div>
       <div class="t-fecha">${esc(inicial(fechaMini(c.vence)))}</div>
       <div class="t-restan">${esc(textoRestantes(c))}</div>`
    : '<div class="t-accion">Sin plazo en curso</div>';
  return `
    <article class="tarjeta nivel-${c.nivel}" data-abrir="${esc(a.id)}" tabindex="0">
      <div>
        <div class="t-cliente">${esc(a.cliente)}</div>
        <div class="t-meta">${esc(c.proc?.nombre ?? '')} · ${esc(a.organo)} · Exp. ${esc(a.expediente)}</div>
        <div class="t-etiquetas">${etiquetas}</div>
      </div>
      <div class="t-plazo">${plazo}</div>
    </article>`;
}

// ------------------------------------------------------------------ detalle

function enlaceCita(cita) {
  const f = estado.reglas.fuentes[cita.fuente];
  const nombre = f?.corto ?? cita.fuente;
  const etiqueta = `${nombre}, artículo ${cita.articulo}${cita.fraccion ? `, ${cita.fraccion}` : ''}`;
  if (!f?.url) return esc(etiqueta);
  const url = `${f.url}${cita.pagina ? `#page=${cita.pagina}` : ''}`;
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(etiqueta)}</a>`;
}

function enlaceFuenteCalendario(cal, idFuente) {
  const f = cal?.fuentes?.[idFuente];
  if (!f) return '';
  const url = f.url ? `${f.url}${f.pagina ? `#page=${f.pagina}` : ''}` : null;
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(f.nombre)}</a>` : esc(f.nombre);
}

function rango(desde, hasta) {
  return desde === hasta ? fechaMini(desde) : `${fechaMini(desde)} al ${fechaMini(hasta)}`;
}

function motivosHtml(c, g) {
  const lista = g.principal ? [g.principal] : [];
  return lista.map((m) => {
    const fuente = enlaceFuenteCalendario(c.cal, m.fuente);
    const duda = m.estado === 'por-confirmar' ? ' ⚠ por confirmar' : '';
    return `${esc(m.motivo)}${duda}${fuente ? ` · ${fuente}` : ''}`;
  }).join('<br>');
}

function cuentaHtml(c) {
  const grupos = resumirPasos(c.r.seguro.pasos);
  const filas = grupos.map((g) => {
    if (g.tipo === 'notificacion') {
      return `<li><div class="tipo">Notificación${g.tambienSurte ? ' (surte efectos el mismo día)' : ''}</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    if (g.tipo === 'surte') {
      return `<li class="surte"><div class="tipo">Surte efectos</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    if (g.tipo === 'inhabil') {
      const dudoso = g.motivos.some((m) => m.estado === 'por-confirmar');
      return `<li class="inhabil${dudoso ? ' duda-dia' : ''}"><div class="tipo">No corre${g.cuantos > 1 ? ` · ${g.cuantos} días` : ''}</div>
        <div class="cuando">${esc(rango(g.desde, g.hasta))}</div><div class="por">${motivosHtml(c, g)}</div></li>`;
    }
    if (g.tipo === 'corre') {
      const dias = g.n === g.nHasta ? `día ${g.n}` : `días ${g.n} a ${g.nHasta}`;
      return `<li class="corre"><div class="tipo">Corre · ${dias}</div><div class="cuando">${esc(rango(g.desde, g.hasta))}</div></li>`;
    }
    if (g.tipo === 'recorre') {
      return `<li class="inhabil"><div class="tipo">Se recorre al día hábil siguiente</div><div class="cuando">${esc(fechaLarga(g.desde))}</div></li>`;
    }
    return '';
  });
  filas.push(`<li class="vence"><div class="tipo">Vence</div><div class="cuando">${esc(fechaLarga(c.r.seguro.vence))}</div></li>`);
  return `<ol class="cuenta">${filas.join('')}</ol>`;
}

function fundamentoHtml(c) {
  const partes = [];
  const cita = c.def.cita;
  if (cita?.fuente) {
    partes.push(`<div class="fundamento">
      <div class="fuente"><strong>Plazo:</strong> ${enlaceCita(cita)}${c.def.estado === 'verificado' ? '' : ' · ⚠ por confirmar'}</div>
      ${cita.texto ? `<blockquote>${esc(cita.texto)}</blockquote>` : ''}</div>`);
  } else if (cita?.acuerdo) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Plazo fijado en el propio acuerdo:</strong></div>
      <blockquote>${esc(cita.acuerdo)}</blockquote></div>`);
  }
  const computo = c.def.computo ?? c.proc.computo;
  if (computo?.explicacion) {
    partes.push(`<div class="fundamento"><div class="fuente"><strong>Cómputo:</strong> ${esc(computo.explicacion)}</div>
      ${(computo.citas ?? []).map((ct) => `<div class="fuente">${enlaceCita(ct)}</div>${ct.texto ? `<blockquote>${esc(ct.texto)}</blockquote>` : ''}`).join('')}</div>`);
  }
  if (c.cal?.nota) partes.push(`<p class="fuente"><strong>Calendario:</strong> ${esc(c.cal.nota)}</p>`);
  return partes.join('');
}

function abrirDetalle(id) {
  const a = estado.asuntos.find((x) => x.id === id);
  if (!a) return;
  const c = calcularAsunto(a);
  const indiceActual = c.proc?.etapas.findIndex((e) => e.id === a.etapa) ?? -1;
  const etapas = (c.proc?.etapas ?? []).map((e, i) => {
    const clase = i < indiceActual ? 'hecha' : i === indiceActual ? 'actual' : '';
    return `<li class="${clase}">${esc(e.nombre)}</li>`;
  }).join('');

  let plazo = '<p class="ayuda">Esta etapa no tiene un plazo en curso para nosotros.</p>';
  if (c.vence) {
    const duda = c.r.difieren
      ? `<div class="duda">⚠ ${esc(c.r.dudas.map((d) => d.motivo).join('; '))}. Si eso se confirma, vencería el
         <strong>${esc(fechaLarga(c.r.probable.vence))}</strong>. Vence te muestra la fecha más temprana.</div>`
      : '';
    plazo = `<div class="plazo-caja nivel-${c.nivel}">
      <p class="accion">${esc(c.def.actuacion)} <span>· ${plural(c.def.dias, c.def.tipoDias === 'naturales' ? 'día natural' : 'día hábil', c.def.tipoDias === 'naturales' ? 'días naturales' : 'días hábiles')}${c.def.quien ? ` · ${esc(c.def.quien)}` : ''}</span></p>
      <p class="vence">Presenta a más tardar el <strong>${esc(fechaLarga(c.vence))}</strong></p>
      <p class="restan">${esc(textoRestantes(c))}</p>
      ${c.r.seguro.avisos.map((t) => `<div class="duda">${esc(t)}</div>`).join('')}
      ${duda}
    </div>
    <h3>La cuenta</h3>${cuentaHtml(c)}
    <h3>Fundamento</h3>${fundamentoHtml(c)}`;
  }

  const historial = (a.historial ?? []).slice().reverse().map((h) => `
    <li><div class="fecha">${esc(h.fecha ? fechaLarga(h.fecha) : '')}${h.motor ? ` · ${h.motor === 'ia' ? 'leído con IA' : 'leído por reglas'}` : ''}</div>
    ${esc(h.texto)}${h.cita ? `<blockquote>${esc(h.cita)}</blockquote>` : ''}</li>`).join('');

  const dlg = $('#dlg-detalle');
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
      ${historial ? `<h3>Historial</h3><ul class="historial">${historial}</ul>` : ''}
    </div>
    <footer class="pie-panel">
      <button class="btn primario" data-accion="leer" data-id="${esc(a.id)}">Leer un acuerdo de este asunto</button>
      <button class="btn" data-accion="cliente" data-id="${esc(a.id)}">Mensaje para el cliente</button>
      ${c.vence ? `<button class="btn" data-accion="ics" data-id="${esc(a.id)}">Agregar al calendario</button>` : ''}
      <button class="btn peligro derecha" data-accion="borrar" data-id="${esc(a.id)}">Eliminar</button>
    </footer>`;
  if (!dlg.open) dlg.showModal();
}

// ------------------------------------------------------------------ leer acuerdo

function abrirLector(idAsunto) {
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
  let resultado;
  try {
    if (estado.archivo) {
      const r = await fetch('/api/leer-acuerdo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archivo: estado.archivo }),
      });
      const datos = await r.json();
      if (!r.ok) throw new Error(datos.error ?? 'No se pudo leer el documento.');
      resultado = datos;
    } else {
      resultado = leerAcuerdo(texto);
    }
  } catch (error) {
    salida.innerHTML = `<p class="error">${esc(error.message)}</p>`;
    boton.disabled = false;
    return;
  }
  boton.disabled = false;
  const notif = resultado.fechaNotificacion ?? $('#l-notif').value ?? estado.hoy;
  if (resultado.fechaNotificacion) $('#l-notif').value = resultado.fechaNotificacion;
  estado.lectura = { resultado, asuntoId: $('#l-asunto').value, notificacion: notif, etapa: null };
  renderPropuesta();
}

/** Qué cambiaría en el asunto si se confirma la lectura. */
function propuestaDe(lectura) {
  const a = estado.asuntos.find((x) => x.id === lectura.asuntoId);
  const proc = procedimiento(a?.procedimiento);
  const { resultado } = lectura;
  let etapaId = lectura.etapa ?? proc?.acuerdos?.[resultado.actuacion] ?? null;
  let plazo = null;
  if (resultado.actuacion === 'prevencion' && resultado.plazoEnTexto && !lectura.etapa) {
    etapaId = a.etapa;
    plazo = {
      adhoc: {
        actuacion: 'Desahogar la prevención o el requerimiento',
        dias: resultado.plazoEnTexto.dias,
        tipoDias: resultado.plazoEnTexto.tipoDias ?? 'habiles',
        cita: { acuerdo: resultado.plazoEnTexto.cita },
      },
      notificacion: lectura.notificacion,
    };
  } else {
    const etapa = etapaDe(proc, etapaId);
    if (etapa?.plazo) plazo = { id: etapa.plazo, notificacion: lectura.notificacion };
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
    const simulado = calcularAsunto({ ...a, etapa: etapaId, plazo });
    if (simulado.vence) {
      calculo = `<p><strong>${esc(simulado.def.actuacion)}</strong>: ${plural(simulado.def.dias, 'día', 'días')}
        ${simulado.def.tipoDias === 'naturales' ? 'naturales' : 'hábiles'} → presenta a más tardar el
        <strong>${esc(fechaLarga(simulado.vence))}</strong>${simulado.r.difieren ? ' <span class="pill aviso">⚠ hay un día por confirmar</span>' : ''}</p>`;
      const enTexto = resultado.plazoEnTexto?.dias;
      if (enTexto && !plazo.adhoc && enTexto !== simulado.def.dias) {
        calculo += `<div class="duda">⚠ El acuerdo menciona ${plural(enTexto, 'día', 'días')} y la regla verificada dice ${simulado.def.dias}. Revísalo antes de confirmar.</div>`;
      }
    }
  } else if (etapa) {
    calculo = '<p class="ayuda">Esta actuación no abre un plazo para nosotros.</p>';
  }
  const opcionesEtapa = (proc?.etapas ?? []).map((e) => `<option value="${esc(e.id)}"${e.id === etapaId ? ' selected' : ''}>${esc(e.nombre)}</option>`).join('');
  $('#l-resultado').innerHTML = `
    <div class="propuesta">
      <p>Esto entendí: <strong>${esc(resultado.etiqueta)}</strong>
        <span class="pill ${resultado.confianza === 'baja' ? 'rojo' : ''}">${resultado.motor === 'ia' ? 'IA' : 'reglas'} · confianza ${esc(resultado.confianza)}</span></p>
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
  const procs = estado.reglas.procedimientos.map((p) => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('');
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
      <label class="campo">Órgano<input name="organo" id="n-organo" required></label>
      <div class="fila">
        <label class="campo">Etapa actual<select name="etapa" id="n-etapa"></select></label>
        <label class="campo">Fecha de la notificación<input type="date" name="notificacion" value="${esc(estado.hoy)}"></label>
      </div>
      <p class="ayuda">Si la etapa abre un plazo, Vence lo calcula desde esa notificación.</p>
      <div class="pie-panel" style="padding:18px 0 0;border:none"><button class="btn primario" type="submit">Crear asunto</button></div>
    </form>`;
  const llenarEtapas = () => {
    const p = procedimiento($('#n-proc').value);
    $('#n-etapa').innerHTML = p.etapas.map((e) => `<option value="${esc(e.id)}">${esc(e.nombre)}${e.plazo ? ' · abre plazo' : ''}</option>`).join('');
    $('#n-organo').placeholder = p.organoSugerido ?? '';
  };
  $('#n-proc').addEventListener('change', llenarEtapas);
  llenarEtapas();
  $('#f-nuevo').addEventListener('submit', (e) => {
    e.preventDefault();
    const datos = Object.fromEntries(new FormData(e.target));
    const proc = procedimiento(datos.procedimiento);
    const etapa = etapaDe(proc, datos.etapa);
    const a = {
      id: `a${Date.now().toString(36)}`,
      cliente: datos.cliente.trim(),
      expediente: datos.expediente.trim(),
      procedimiento: datos.procedimiento,
      organo: datos.organo.trim(),
      etapa: datos.etapa,
      plazo: etapa?.plazo && esIsoValida(datos.notificacion) ? { id: etapa.plazo, notificacion: datos.notificacion } : null,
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

// ------------------------------------------------------------------ fuentes

function abrirFuentes() {
  const { reglas } = estado;
  const procs = reglas.procedimientos.map((p) => {
    const filas = p.etapas.filter((e) => e.plazo).map((e) => {
      const d = reglas.plazos[e.plazo];
      if (!d) return '';
      const ok = d.estado === 'verificado';
      return `<tr><td>${esc(d.actuacion)}</td><td>${plural(d.dias, 'día', 'días')} ${d.tipoDias === 'naturales' ? 'naturales' : 'hábiles'}</td>
        <td>${d.cita ? enlaceCita(d.cita) : ''}${d.cita?.texto ? `<details class="texto-ley"><summary>Ver texto</summary><blockquote>${esc(d.cita.texto)}</blockquote></details>` : ''}</td>
        <td class="${ok ? 'estado-ok' : 'estado-duda'}">${ok ? '✓ verificado' : '⚠ por confirmar'}</td></tr>`;
    }).join('');
    const computo = (p.computo.citas ?? []).map((ct) => `<div class="fuente">${enlaceCita(ct)}</div>${ct.texto ? `<details class="texto-ley"><summary>Ver texto</summary><blockquote>${esc(ct.texto)}</blockquote></details>` : ''}`).join('');
    return `<h3>${esc(p.nombre)}${p.via ? ` · ${esc(p.via)}` : ''}</h3>
      <p class="fuente">${esc(p.computo.explicacion ?? '')}</p>${computo}
      <table class="tabla"><thead><tr><th>Actuación</th><th>Plazo</th><th>Fundamento</th><th>Estado</th></tr></thead><tbody>${filas}</tbody></table>`;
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

  const fuentes = Object.values(reglas.fuentes).map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nombre)}</a>${f.ultimaReforma ? ` · ${esc(f.ultimaReforma)}` : ''}</li>`).join('');

  const dlg = $('#dlg-fuentes');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">Verificado contra la fuente oficial el ${esc(fechaLarga(reglas.verificadoEl))}</p><h2>Fuentes de cada regla</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <p class="ayuda">Cada plazo y cada día inhábil enlaza a su fuente oficial. Lo marcado ⚠ no se pudo verificar: Vence lo
      cuenta como día hábil para darte siempre la fecha más temprana.</p>
      ${procs}
      <h2 style="margin-top:28px;font-size:18px">Calendarios de días inhábiles</h2>
      ${cals}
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
    case 'enesimo': return `${ORDINAL[r.n]} ${DIA_SEMANA[r.diaSemana]} de ${NOMBRE_MES[r.mes]}`;
    case 'rango': return `Del ${fechaLarga(r.desde)} al ${fechaLarga(r.hasta)}`;
    case 'dia': return fechaLarga(r.fecha);
    case 'pascua': return r.desfase === -3 ? 'Jueves santo' : r.desfase === -2 ? 'Viernes santo' : `${r.desfase} días desde Pascua`;
    case 'sexenal': return `${r.dia} de ${NOMBRE_MES[r.mes]}, cada ${r.cada} años desde ${r.desde}`;
    default: return '';
  }
}

// ------------------------------------------------------------------ mensaje al cliente

function abrirCliente(id) {
  const a = estado.asuntos.find((x) => x.id === id);
  const c = calcularAsunto(a);
  const lineas = [
    `Hola. Te comparto cómo va tu asunto (expediente ${a.expediente}):`,
    '',
    `• En qué va: ${c.etapa?.llano ?? c.etapa?.nombre ?? a.etapa}`,
  ];
  if (c.vence) lineas.push(`• Lo siguiente: ${c.def.actuacion.toLowerCase()}. Lo presentamos a más tardar el ${fechaLarga(c.vence)}.`);
  else lineas.push('• Por ahora no corre ningún plazo de nuestro lado; te avisamos en cuanto el juzgado acuerde.');
  lineas.push('', 'Cualquier duda, aquí estamos.');
  const mensaje = lineas.join('\n');
  const dlg = $('#dlg-cliente');
  dlg.innerHTML = `
    <header class="cab">
      <div><p class="sup">${esc(a.cliente)}</p><h2>Mensaje para el cliente</h2></div>
      <button class="cerrar" data-cerrar aria-label="Cerrar">×</button>
    </header>
    <div class="cuerpo">
      <p class="ayuda">En lenguaje sencillo, listo para copiar en WhatsApp o en un correo.</p>
      <div class="mensaje" id="c-mensaje">${esc(mensaje)}</div>
    </div>
    <footer class="pie-panel"><button class="btn primario" data-accion="copiar">Copiar mensaje</button><span class="ayuda" id="c-ok"></span></footer>`;
  if (!dlg.open) dlg.showModal();
}

// ------------------------------------------------------------------ calendario (.ics)

function descargarIcs(id) {
  const a = estado.asuntos.find((x) => x.id === id);
  const c = calcularAsunto(a);
  if (!c.vence) return;
  const cita = c.def.cita?.fuente ? `${estado.reglas.fuentes[c.def.cita.fuente]?.corto ?? ''}, artículo ${c.def.cita.articulo}` : 'plazo fijado en el acuerdo';
  const lineas = [
    `${c.def.actuacion} (${c.def.dias} días ${c.def.tipoDias === 'naturales' ? 'naturales' : 'hábiles'}; ${cita}).`,
    `Asunto: ${a.cliente} · Exp. ${a.expediente} · ${a.organo}.`,
    `Notificación: ${fechaLarga(c.r.seguro.notificacion)}. Surte efectos: ${fechaLarga(c.r.seguro.surte)}.`,
    `Presentar a más tardar: ${fechaLarga(c.vence)}.`,
  ];
  if (c.r.difieren) lineas.push(`Ojo: hay días por confirmar (${c.r.dudas.map((d) => d.motivo).join('; ')}); si se confirman, vencería el ${fechaLarga(c.r.probable.vence)}.`);
  lineas.push('Calculado con Vence.');
  const ics = eventoIcs({
    uid: `${a.id}-${c.vence}@vence`,
    fecha: c.vence,
    titulo: `Vence: ${c.def.actuacion} · ${a.cliente}`,
    descripcion: lineas.join('\n'),
  });
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  enlace.download = `vence-${a.expediente.replace(/[^\w-]+/g, '_')}-${c.vence}.ics`;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}

// ------------------------------------------------------------------ eventos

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
      if (ej.asunto && estado.asuntos.some((a) => a.id === ej.asunto)) $('#l-asunto').value = ej.asunto;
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
  if (accion === 'leer') {
    $('#dlg-detalle').close();
    abrirLector(id);
  } else if (accion === 'nuevo') abrirNuevo();
  else if (accion === 'fuentes') abrirFuentes();
  else if (accion === 'ejecutar-lectura') await ejecutarLectura(boton);
  else if (accion === 'confirmar-lectura') confirmarLectura();
  else if (accion === 'cliente') abrirCliente(id);
  else if (accion === 'ics') descargarIcs(id);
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
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('[data-abrir]')) abrirDetalle(e.target.dataset.abrir);
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'l-notif' && estado.lectura) {
    estado.lectura.notificacion = e.target.value || estado.hoy;
    renderPropuesta();
  }
});

cargar().catch((error) => {
  $('#lista').innerHTML = `<p class="error">No pude arrancar: ${esc(error.message)}</p>`;
  console.error(error);
});
