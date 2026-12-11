// Exporta un vencimiento como evento de calendario (RFC 5545), de día completo,
// con recordatorios. Lo abren Outlook, Google Calendar y el calendario del teléfono.

function escapar(texto) {
  return String(texto)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Corta líneas de más de 75 octetos, como pide la norma. */
function doblar(linea) {
  const bytes = new TextEncoder().encode(linea);
  if (bytes.length <= 75) return linea;
  const partes = [];
  let actual = '';
  let tam = 0;
  for (const ch of linea) {
    const t = new TextEncoder().encode(ch).length;
    if (tam + t > (partes.length ? 74 : 75)) {
      partes.push(actual);
      actual = '';
      tam = 0;
    }
    actual += ch;
    tam += t;
  }
  partes.push(actual);
  return partes.join('\r\n ');
}

const compacta = (iso) => iso.replace(/-/g, '');

function sumarUnDia(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * @param {object} evento { uid, fecha 'AAAA-MM-DD', titulo, descripcion, recordatorios: [días antes] }
 * @param {Date} ahora
 */
export function eventoIcs({ uid, fecha, titulo, descripcion, recordatorios = [2, 1] }, ahora = new Date()) {
  const sello = ahora.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lineas = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vence//Plazos del despacho//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${sello}`,
    `DTSTART;VALUE=DATE:${compacta(fecha)}`,
    `DTEND;VALUE=DATE:${compacta(sumarUnDia(fecha))}`,
    `SUMMARY:${escapar(titulo)}`,
    `DESCRIPTION:${escapar(descripcion)}`,
    'TRANSP:TRANSPARENT',
  ];
  for (const dias of recordatorios) {
    lineas.push(
      'BEGIN:VALARM',
      `TRIGGER:-P${dias}D`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapar(`${dias === 1 ? 'Falta 1 día' : `Faltan ${dias} días`}: ${titulo}`)}`,
      'END:VALARM',
    );
  }
  lineas.push('END:VEVENT', 'END:VCALENDAR');
  return `${lineas.map(doblar).join('\r\n')}\r\n`;
}
