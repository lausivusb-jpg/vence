// Lector de acuerdos con IA (sólo en el servidor): lee PDFs y fotos y devuelve la actuación,
// las fechas, el plazo que menciona el acuerdo y la frase literal de la que salió.
//
// Dos motores, en este orden:
//   1. El API de Claude (SDK oficial), si hay credenciales.
//   2. Claude Code instalado en la misma computadora (`claude -p`), con la sesión de quien lo usa.
//      Sirve cuando no hay llave del API o la cuenta no tiene saldo.
// Si ninguno está disponible, la interfaz ofrece el lector de reglas sobre el texto pegado.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import Anthropic from '@anthropic-ai/sdk';

const MODELO = 'claude-opus-5-5';

const ACTUACIONES = [
  'admision', 'contestacion', 'contestacion-ampliacion', 'alegatos', 'cierre', 'sentencia',
  'suspension-provisional', 'suspension-definitiva', 'prevencion', 'desechamiento', 'otra',
];

// Esquema simple a propósito: cadenas vacías y cero significan «no viene en el documento».
const ESQUEMA = {
  type: 'object',
  properties: {
    actuacion: { type: 'string', enum: ACTUACIONES },
    etiqueta: { type: 'string', description: 'Nombre breve de la actuación, en español.' },
    cita: { type: 'string', description: 'Frase copiada textualmente del documento que demuestra la actuación.' },
    fechaAcuerdo: { type: 'string', description: 'Fecha del acuerdo en formato AAAA-MM-DD, o cadena vacía.' },
    citaFecha: { type: 'string', description: 'Texto literal donde aparece la fecha del acuerdo, o cadena vacía.' },
    fechaNotificacion: { type: 'string', description: 'Fecha de notificación si el documento la trae (AAAA-MM-DD), o cadena vacía.' },
    plazoDias: { type: 'integer', description: 'Días del plazo si el documento lo menciona expresamente; 0 si no.' },
    plazoTipoDias: { type: 'string', enum: ['habiles', 'naturales', ''] },
    citaPlazo: { type: 'string', description: 'Frase literal donde aparece el plazo, o cadena vacía.' },
    organo: { type: 'string' },
    expediente: { type: 'string' },
  },
  required: [
    'actuacion', 'etiqueta', 'cita', 'fechaAcuerdo', 'citaFecha', 'fechaNotificacion',
    'plazoDias', 'plazoTipoDias', 'citaPlazo', 'organo', 'expediente',
  ],
  additionalProperties: false,
};

const SISTEMA = `Lees acuerdos y resoluciones de tribunales mexicanos para un despacho de abogados.
Tu trabajo es clasificar la actuación y extraer datos para calcular plazos. Reglas:
- La cita, la citaFecha y la citaPlazo se copian TEXTUALMENTE del documento, sin parafrasear.
- Si un dato no aparece en el documento, deja la cadena vacía (o 0 en plazoDias). No supongas ni calcules fechas.
- plazoDias sólo cuando el documento menciona expresamente un plazo en días para una de las partes.
- Las fechas escritas con palabras («a once de diciembre de dos mil veintiséis») se convierten a AAAA-MM-DD.
- actuacion: admision (se admite la demanda); contestacion (se tiene por contestada); contestacion-ampliacion
  (además corre el plazo para ampliar la demanda); alegatos (plazo para formular alegatos); cierre (cierre de
  instrucción); sentencia; suspension-provisional; suspension-definitiva; prevencion (prevención o requerimiento);
  desechamiento; otra.`;

const TIPOS_IMAGEN = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const EXTENSION = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export class ErrorDeLector extends Error {
  constructor(mensaje, estado = 502) {
    super(mensaje);
    this.estado = estado;
  }
}

// ---------------------------------------------------------------- disponibilidad

export function apiDisponible() {
  return Boolean(
    process.env.ANTHROPIC_API_KEY
    || process.env.ANTHROPIC_AUTH_TOKEN
    || existsSync(join(homedir(), '.config', 'anthropic')),
  );
}

let claudeCode = null;
export function claudeCodeDisponible() {
  if (claudeCode === null) {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
    claudeCode = r.status === 0 && Boolean(r.stdout.trim());
  }
  return claudeCode;
}

export function iaDisponible() {
  return apiDisponible() || sesionDisponible() || claudeCodeDisponible();
}

// ---------------------------------------------------------------- normalización común

const fechaValida = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? '') ? s : null);

/** «hábiles» o «naturales», con o sin acento; cualquier otra cosa no se adivina. */
function tipoDeDias(valor) {
  const t = String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  return ['habiles', 'naturales'].includes(t) ? t : null;
}

function normalizar(datos, motor, modelo) {
  const actuacion = ACTUACIONES.includes(datos.actuacion) ? datos.actuacion : 'otra';
  const dias = Number.isInteger(datos.plazoDias) ? datos.plazoDias : Number.parseInt(datos.plazoDias, 10) || 0;
  return {
    actuacion: actuacion === 'otra' ? 'desconocida' : actuacion,
    etiqueta: datos.etiqueta || 'Actuación',
    cita: datos.cita || null,
    fechaAcuerdo: fechaValida(datos.fechaAcuerdo),
    citaFecha: datos.citaFecha || null,
    fechaNotificacion: fechaValida(datos.fechaNotificacion),
    plazoEnTexto: dias > 0 ? { dias, tipoDias: tipoDeDias(datos.plazoTipoDias), cita: datos.citaPlazo || null } : null,
    organo: datos.organo || null,
    expediente: datos.expediente || null,
    confianza: datos.cita ? 'alta' : 'media',
    motor,
    modelo,
  };
}

/** Saca el primer objeto JSON de un texto (por si viene envuelto en un bloque de código). */
function extraerJson(texto) {
  const inicio = texto.indexOf('{');
  const fin = texto.lastIndexOf('}');
  if (inicio < 0 || fin <= inicio) throw new ErrorDeLector('La respuesta no trajo los datos en el formato esperado.', 502);
  try {
    return JSON.parse(texto.slice(inicio, fin + 1));
  } catch {
    throw new ErrorDeLector('La respuesta no trajo los datos en el formato esperado.', 502);
  }
}

// ---------------------------------------------------------------- motor 1: API de Claude

let cliente = null;

function bloqueDeArchivo({ base64, tipo }) {
  if (tipo === 'application/pdf') {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  }
  if (TIPOS_IMAGEN.has(tipo)) {
    return { type: 'image', source: { type: 'base64', media_type: tipo, data: base64 } };
  }
  throw new ErrorDeLector(`Tipo de archivo no soportado: ${tipo}. Usa PDF, PNG, JPG o WEBP.`, 400);
}

export async function leerConApi({ base64, tipo, nombre }) {
  cliente ??= new Anthropic();
  const bloque = bloqueDeArchivo({ base64: base64.replace(/\s+/g, ''), tipo });
  let respuesta;
  try {
    respuesta = await cliente.beta.messages.create({
      model: MODELO,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SISTEMA,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: ESQUEMA } },
      messages: [{
        role: 'user',
        content: [bloque, { type: 'text', text: `Clasifica este documento${nombre ? ` («${nombre}»)` : ''} y extrae los datos.` }],
      }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new ErrorDeLector('Las credenciales del API de Claude no son válidas.', 503);
    if (error instanceof Anthropic.RateLimitError) throw new ErrorDeLector('El API de Claude está saturado; intenta en un momento.', 503);
    if (error instanceof Anthropic.BadRequestError) {
      throw new ErrorDeLector(`El API de Claude no aceptó la petición (revisa el documento o el saldo de la cuenta). Detalle: ${error.message}`, 400);
    }
    if (error instanceof Anthropic.APIConnectionError) throw new ErrorDeLector('No hay conexión con el API de Claude.', 503);
    if (error instanceof Anthropic.APIError) throw new ErrorDeLector(`Error del API de Claude (${error.status}).`, 502);
    throw error;
  }
  if (respuesta.stop_reason === 'refusal') throw new ErrorDeLector('Claude no quiso leer este documento.', 422);
  const texto = respuesta.content.find((b) => b.type === 'text')?.text;
  if (!texto) throw new ErrorDeLector('Claude no devolvió datos.', 502);
  return normalizar(extraerJson(texto), 'ia', respuesta.model);
}

// ---------------------------------------------------------------- motor 2: Claude Code local

function correr(comando, args, entrada, cwd, limiteMs) {
  return new Promise((resolver, rechazar) => {
    const env = { ...process.env };
    // Que Claude Code use la sesión de la persona, no una llave del API sin saldo.
    delete env.ANTHROPIC_API_KEY;
    const hijo = spawn(comando, args, { cwd, env, shell: process.platform === 'win32', windowsHide: true });
    let salida = '';
    let errores = '';
    const reloj = setTimeout(() => {
      hijo.kill();
      rechazar(new ErrorDeLector('Claude Code tardó demasiado en leer el acuerdo.', 504));
    }, limiteMs);
    hijo.stdout.on('data', (d) => { salida += d; });
    hijo.stderr.on('data', (d) => { errores += d; });
    hijo.on('error', (e) => {
      clearTimeout(reloj);
      rechazar(new ErrorDeLector(`No pude abrir Claude Code: ${e.message}`, 503));
    });
    hijo.on('close', () => {
      clearTimeout(reloj);
      if (!salida.trim()) rechazar(new ErrorDeLector(`Claude Code no respondió. ${errores.slice(0, 300)}`, 502));
      else resolver(salida);
    });
    hijo.stdin.end(entrada);
  });
}

export async function leerConClaudeCode({ base64, tipo }) {
  const ext = EXTENSION[tipo];
  if (!ext) throw new ErrorDeLector(`Tipo de archivo no soportado: ${tipo}. Usa PDF, PNG, JPG o WEBP.`, 400);
  const carpeta = await mkdtemp(join(tmpdir(), 'vence-'));
  const archivo = `acuerdo.${ext}`;
  await writeFile(join(carpeta, archivo), Buffer.from(base64, 'base64'));
  const claves = Object.entries(ESQUEMA.properties)
    .map(([k, v]) => `- ${k}${v.enum ? ` (uno de: ${v.enum.filter(Boolean).join(', ')} o cadena vacía)` : ''}${v.description ? `: ${v.description}` : ''}`)
    .join('\n');
  const instruccion = `${SISTEMA}

Lee con la herramienta Read el archivo «${archivo}» que está en la carpeta actual. Después responde ÚNICAMENTE con un
objeto JSON, sin texto antes ni después y sin bloque de código, con estas claves:
${claves}`;
  try {
    const salida = await correr(
      'claude',
      ['-p', '--output-format', 'json', '--allowedTools', 'Read', '--max-turns', '4'],
      instruccion,
      carpeta,
      180000,
    );
    let envoltura;
    try {
      envoltura = JSON.parse(salida);
    } catch {
      throw new ErrorDeLector('Claude Code respondió en un formato inesperado.', 502);
    }
    if (envoltura.is_error) {
      if (/authenticat|log ?in|oauth/i.test(envoltura.result ?? '')) {
        throw new ErrorDeLector('Claude Code no tiene la sesión iniciada en esta computadora: abre una terminal, corre «claude» y escribe /login.', 503);
      }
      throw new ErrorDeLector(`Claude Code no pudo leer el acuerdo: ${envoltura.result ?? 'error desconocido'}`, 502);
    }
    return normalizar(extraerJson(envoltura.result ?? ''), 'claude-code', Object.keys(envoltura.modelUsage ?? {})[0] ?? 'claude-code');
  } finally {
    // En Windows, Claude Code puede soltar la carpeta un instante después de cerrar (EBUSY). La limpieza
    // reintenta y, si aun así falla, no tumba la lectura: la carpeta temporal la limpia el sistema.
    await rm(carpeta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((error) => {
      console.warn(`No pude borrar la carpeta temporal ${carpeta}: ${error.code ?? error.message}`);
    });
  }
}

// ---------------------------------------------------------------- motor 3: una sesión de Claude del despacho
// Como las tareas de la app de Claude: una sesión abierta del despacho vigila la bandeja, lee cada documento que cae
// con su propia herramienta de lectura (con la suscripción de quien la abrió, sin llave ni inicio de sesión aparte)
// y deja el resultado en la bandeja de salida. El navegador espera el resultado consultando /api/lectura/<id>.

export const BANDEJA = join(dirname(fileURLToPath(import.meta.url)), '..', 'bandeja');
const ENTRADA = join(BANDEJA, 'entrada');
const SALIDA = join(BANDEJA, 'salida');
const SENAL = join(BANDEJA, 'lectora-activa.txt');

/** La sesión lectora toca su señal cada minuto (latido). Si pasan 15 sin tocarla, ya no escucha. */
const LATIDO_MS = 15 * 60 * 1000;
/** Un documento de la última media hora sin respuesta después de tres minutos indica que la sesión dejó de leer. */
const SIN_RESPUESTA_MS = 3 * 60 * 1000;
const EVIDENCIA_MS = 30 * 60 * 1000;

/** Hay sesión lectora si su latido es reciente y no dejó documentos recientes sin contestar. */
export function sesionDisponible() {
  try {
    const ahora = Date.now();
    if (ahora - statSync(SENAL).mtimeMs > LATIDO_MS) return false;
    if (!existsSync(ENTRADA)) return true;
    for (const nombre of readdirSync(ENTRADA)) {
      if (!nombre.endsWith('.listo')) continue;
      const espera = ahora - statSync(join(ENTRADA, nombre)).mtimeMs;
      const id = nombre.slice(0, -'.listo'.length);
      if (espera > SIN_RESPUESTA_MS && espera < EVIDENCIA_MS && !existsSync(join(SALIDA, `${id}.json`))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function encolarParaSesion({ base64, tipo, nombre }) {
  const ext = EXTENSION[tipo];
  if (!ext) throw new ErrorDeLector(`Tipo de archivo no soportado: ${tipo}. Usa PDF, PNG, JPG o WEBP.`, 400);
  await mkdir(ENTRADA, { recursive: true });
  await mkdir(SALIDA, { recursive: true });
  const id = `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  await writeFile(join(ENTRADA, `${id}.${ext}`), Buffer.from(base64, 'base64'));
  // La señal «.listo» va al final: la sesión sólo toma archivos completos.
  await writeFile(join(ENTRADA, `${id}.listo`), JSON.stringify({ id, archivo: `${id}.${ext}`, tipo, nombre: nombre ?? null, recibido: new Date().toISOString() }));
  return id;
}

/** El resultado de la sesión, normalizado; null si todavía no está. */
export async function resultadoDeSesion(id) {
  if (!/^[a-z0-9]+-[a-f0-9]{6}$/.test(id ?? '')) throw new ErrorDeLector('Lectura desconocida.', 404);
  let texto;
  try {
    texto = await readFile(join(SALIDA, `${id}.json`), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let datos;
  try {
    datos = extraerJson(texto);
  } catch (error) {
    // La sesión puede estar escribiendo todavía: un archivo a medias de hace menos de 15 s cuenta como «aún no está».
    const { mtimeMs } = await stat(join(SALIDA, `${id}.json`));
    if (Date.now() - mtimeMs < 15000) return null;
    throw error;
  }
  if (datos.error) throw new ErrorDeLector(`La sesión de Claude no pudo leer el documento: ${datos.error}`, 422);
  return normalizar(datos, 'sesion', datos.modelo || 'Claude (sesión del despacho)');
}

// ---------------------------------------------------------------- orden de los motores

export async function leerConIA(archivo) {
  let errorApi = null;
  if (apiDisponible()) {
    try {
      return await leerConApi(archivo);
    } catch (error) {
      if (!(error instanceof ErrorDeLector) || error.estado === 422) throw error;
      errorApi = error;
    }
  }
  // Sin API utilizable: si hay una sesión de Claude del despacho escuchando, el documento va a su bandeja.
  if (sesionDisponible()) {
    return { pendiente: await encolarParaSesion(archivo), motor: 'sesion' };
  }
  if (claudeCodeDisponible()) {
    try {
      return await leerConClaudeCode(archivo);
    } catch (error) {
      if (errorApi && error instanceof ErrorDeLector) {
        throw new ErrorDeLector(`${errorApi.message} Y con Claude Code local: ${error.message}`, error.estado);
      }
      throw error;
    }
  }
  throw errorApi ?? new ErrorDeLector('No hay ningún motor de IA disponible en este servidor.', 503);
}
