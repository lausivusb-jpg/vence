// Lector de acuerdos con IA (sólo en el servidor): lee PDFs y fotos con Claude y devuelve
// la actuación, las fechas, el plazo que menciona el acuerdo y la frase literal de la que salió.
// Si no hay credenciales, el servidor responde que este lector no está disponible y la
// interfaz ofrece el lector de reglas sobre el texto pegado.

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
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

export function iaDisponible() {
  return Boolean(
    process.env.ANTHROPIC_API_KEY
    || process.env.ANTHROPIC_AUTH_TOKEN
    || existsSync(join(homedir(), '.config', 'anthropic')),
  );
}

function bloqueDeArchivo({ base64, tipo }) {
  if (tipo === 'application/pdf') {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  }
  if (TIPOS_IMAGEN.has(tipo)) {
    return { type: 'image', source: { type: 'base64', media_type: tipo, data: base64 } };
  }
  throw new ErrorDeLector(`Tipo de archivo no soportado: ${tipo}. Usa PDF, PNG, JPG o WEBP.`, 400);
}

export class ErrorDeLector extends Error {
  constructor(mensaje, estado = 502) {
    super(mensaje);
    this.estado = estado;
  }
}

let cliente = null;

export async function leerConIA({ base64, tipo, nombre }) {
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
    if (error instanceof Anthropic.AuthenticationError) throw new ErrorDeLector('Las credenciales de Claude no son válidas.', 503);
    if (error instanceof Anthropic.RateLimitError) throw new ErrorDeLector('Claude está saturado; intenta en un momento.', 503);
    if (error instanceof Anthropic.BadRequestError) {
      throw new ErrorDeLector(`Claude no aceptó la petición (revisa el documento o el saldo de la cuenta del API). Detalle: ${error.message}`, 400);
    }
    if (error instanceof Anthropic.APIConnectionError) throw new ErrorDeLector('No hay conexión con Claude.', 503);
    if (error instanceof Anthropic.APIError) throw new ErrorDeLector(`Error de Claude (${error.status}).`, 502);
    throw error;
  }

  if (respuesta.stop_reason === 'refusal') throw new ErrorDeLector('Claude no quiso leer este documento.', 422);
  const texto = respuesta.content.find((b) => b.type === 'text')?.text;
  if (!texto) throw new ErrorDeLector('Claude no devolvió datos.', 502);

  let datos;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new ErrorDeLector('La respuesta de Claude no vino en el formato esperado.', 502);
  }
  if (!ACTUACIONES.includes(datos.actuacion)) datos.actuacion = 'otra';
  const fecha = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? '') ? s : null);

  return {
    actuacion: datos.actuacion === 'otra' ? 'desconocida' : datos.actuacion,
    etiqueta: datos.etiqueta || 'Actuación',
    cita: datos.cita || null,
    fechaAcuerdo: fecha(datos.fechaAcuerdo),
    citaFecha: datos.citaFecha || null,
    fechaNotificacion: fecha(datos.fechaNotificacion),
    plazoEnTexto: datos.plazoDias > 0
      ? { dias: datos.plazoDias, tipoDias: datos.plazoTipoDias || null, cita: datos.citaPlazo || null }
      : null,
    organo: datos.organo || null,
    expediente: datos.expediente || null,
    confianza: datos.cita ? 'alta' : 'media',
    motor: 'ia',
    modelo: respuesta.model,
  };
}
