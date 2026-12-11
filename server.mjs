// Servidor local de Vence: sirve la interfaz y el lector de acuerdos.
//   npm start  →  http://localhost:4173

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { leerAcuerdo } from './src/lector.js';
import { leerConIA, iaDisponible, sesionDisponible, resultadoDeSesion, ErrorDeLector } from './src/lector-ia.mjs';

// `node server.mjs --llaves=C:\ruta\.env` toma SÓLO ANTHROPIC_API_KEY de un archivo .env que ya exista
// fuera del repositorio. La llave nunca se escribe en el proyecto.
const argLlaves = process.argv.find((a) => a.startsWith('--llaves='));
if (argLlaves && !process.env.ANTHROPIC_API_KEY) {
  try {
    const linea = readFileSync(argLlaves.slice('--llaves='.length), 'utf8')
      .split(/\r?\n/)
      .find((l) => /^\s*ANTHROPIC_API_KEY\s*=/.test(l));
    if (linea) process.env.ANTHROPIC_API_KEY = linea.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g, '');
  } catch (error) {
    console.error('No pude leer el archivo de llaves:', error.message);
  }
}

const RAIZ = dirname(fileURLToPath(import.meta.url));
const PUERTO = Number(process.env.PORT) || 4173;
const LIMITE = 15 * 1024 * 1024;
const CARPETAS = ['public', 'src', 'data'];

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

function rutaPublica(urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  rel = rel === '/' ? 'public/index.html' : rel.replace(/^\/+/, '');
  if (!CARPETAS.some((c) => rel.startsWith(`${c}/`))) rel = `public/${rel}`;
  const absoluta = normalize(join(RAIZ, rel));
  const permitida = CARPETAS.some((c) => absoluta.startsWith(join(RAIZ, c) + sep));
  return permitida ? absoluta : null;
}

function enviarJson(res, estado, cuerpo) {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(cuerpo));
}

async function leerCuerpo(req) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > LIMITE) throw new ErrorDeLector('El archivo pesa más de 15 MB.', 413);
    partes.push(parte);
  }
  return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
}

async function leerAcuerdoApi(req, res) {
  let cuerpo;
  try {
    cuerpo = await leerCuerpo(req);
  } catch (error) {
    return enviarJson(res, error.estado ?? 400, { error: error.estado ? error.message : 'La petición no es JSON válido.' });
  }
  const { texto, archivo } = cuerpo;
  if (archivo?.base64) {
    if (!iaDisponible()) {
      return enviarJson(res, 503, {
        error: 'Para leer PDFs y fotos, Vence necesita el API de Claude (ant auth login o ANTHROPIC_API_KEY) o Claude Code instalado en esta computadora. Mientras tanto, pega el texto del acuerdo.',
      });
    }
    try {
      const lectura = await leerConIA(archivo);
      // La sesión de Claude del despacho lee aparte: el navegador consulta /api/lectura/<id> hasta tener el resultado.
      return enviarJson(res, lectura.pendiente ? 202 : 200, lectura);
    } catch (error) {
      console.error('[lector-ia]', error.message);
      return enviarJson(res, error.estado ?? 500, { error: error.message });
    }
  }
  if (typeof texto === 'string' && texto.trim()) {
    return enviarJson(res, 200, leerAcuerdo(texto));
  }
  return enviarJson(res, 400, { error: 'Manda el texto del acuerdo o un archivo.' });
}

const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'POST' && url.pathname === '/api/leer-acuerdo') return await leerAcuerdoApi(req, res);
    if (req.method === 'GET' && url.pathname === '/api/estado') return enviarJson(res, 200, { ia: iaDisponible(), sesion: sesionDisponible() });
    if (req.method === 'GET' && url.pathname.startsWith('/api/lectura/')) {
      try {
        const lectura = await resultadoDeSesion(decodeURIComponent(url.pathname.slice('/api/lectura/'.length)));
        return enviarJson(res, lectura ? 200 : 202, lectura ?? { pendiente: true });
      } catch (error) {
        return enviarJson(res, error.estado ?? 500, { error: error.message });
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return enviarJson(res, 405, { error: 'Método no permitido.' });

    const ruta = rutaPublica(url.pathname);
    if (!ruta) return enviarJson(res, 404, { error: 'No encontrado.' });
    const contenido = await readFile(ruta);
    res.writeHead(200, {
      'Content-Type': TIPOS[extname(ruta).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : contenido);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return enviarJson(res, 404, { error: 'No encontrado.' });
    console.error(error);
    return enviarJson(res, 500, { error: 'Error interno.' });
  }
});

servidor.listen(PUERTO, () => {
  console.log(`Vence corriendo en http://localhost:${PUERTO}`);
  console.log(iaDisponible()
    ? 'Lector con IA: activo.'
    : 'Lector con IA: sin credenciales del API ni Claude Code en esta computadora. El lector de reglas funciona igual.');
});
