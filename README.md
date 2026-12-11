# Vence

**Que no se te venza ningún plazo.** Tablero de plazos y etapas para el despacho litigante.

> Proyecto de hackathon, construido desde cero a partir del 11 de diciembre de 2026. Los asuntos de demostración son ficticios.

## El problema

Un plazo mal contado pierde un juicio, y no hay segunda oportunidad. Contarlo bien exige tres cosas que hoy viven en la cabeza del abogado:

1. **Cuándo surte efectos la notificación**, que cambia de una ley a otra.
2. **Qué días no corren en ese órgano**: fines de semana, festivos (que tampoco son los mismos en todas las leyes), vacaciones y circulares de cada tribunal.
3. **Qué plazo abre cada acuerdo**, y para quién.

Hoy eso se hace a mano, en Excel o con calculadoras que dan una fecha sin enseñar la cuenta.

## Qué hace Vence

| | |
|---|---|
| **Lee el acuerdo** | Pegas el texto o subes el PDF o la foto. Vence identifica la actuación (admisión, contestación con ampliación, alegatos, sentencia, suspensión, prevención…), la fecha del acuerdo aunque venga en palabras y el plazo que menciona. Te enseña la frase de la que sacó cada dato y tú confirmas. |
| **Mueve la etapa y calcula** | Al confirmar, el asunto pasa a su nueva etapa y Vence calcula el siguiente plazo con las reglas de esa ley. |
| **Enseña su cuenta** | Notificación → surte efectos → días que corren → días que no corren y por qué → vencimiento. Cada regla enlaza a su artículo en el PDF oficial, en la página exacta. |
| **Calendario de cada órgano** | Inhábiles por ley y por acuerdo de cada tribunal, con su fuente. |
| **Nunca adivina** | Si un día inhábil no se pudo verificar (por ejemplo, un calendario que el juzgado no ha publicado), Vence lo cuenta como hábil y te da la **fecha más temprana**, avisándote qué día está en duda y qué fecha resultaría si se confirma. |
| **Tablero del despacho** | Qué vence hoy, qué vence esta semana, qué cruza vacaciones y en qué etapa va cada asunto. |
| **Mensaje para el cliente** | En lenguaje sencillo, listo para copiar en WhatsApp: en qué va su asunto y qué sigue. |

## Procedimientos incluidos

- **Juicio contencioso administrativo federal** (Tribunal Federal de Justicia Administrativa), vía ordinaria.
- **Amparo indirecto** (Juzgados de Distrito).
- **Proceso administrativo ante los Juzgados Administrativos Municipales de León, Guanajuato.**

Cada plazo y cada día inhábil está en `data/` con su texto literal, la página del PDF oficial y la fecha en que se cotejó. La ventana **Fuentes** de la aplicación los muestra todos.

## Cómo correrlo

Requiere Node.js 20 o superior.

```bash
npm install
npm start        # http://localhost:4173
npm test         # pruebas del motor y del lector
```

Para fijar la fecha de la demostración: `http://localhost:4173/?hoy=2026-12-11`.

### Lector con IA (opcional)

El lector de reglas funciona sin conexión. Para leer PDFs y fotos, el servidor usa Claude (`claude-opus-5-5`) a través del SDK oficial de Anthropic, con respaldo automático del servidor si el modelo declina una petición. Credenciales:

```bash
ant auth login   # o define ANTHROPIC_API_KEY
```

## Cómo está hecho

- `src/fechas.js` — aritmética de fechas en UTC, Pascua y n-ésimos días de la semana.
- `src/calendario.js` — reglas de inhabilidad con fuente y estado (`verificado` / `por-confirmar`).
- `src/motor.js` — cálculo del plazo día por día, en dos escenarios (seguro y probable).
- `src/lector.js` — lector de acuerdos por reglas: actuación, fechas en palabras, plazo y cita.
- `src/lector-ia.mjs` — lector con IA para PDFs y fotos (sólo servidor), con salida JSON estructurada.
- `data/` — reglas verificadas, calendarios, asuntos y acuerdos ficticios.
- `public/` — interfaz sin compilación (HTML, CSS y módulos de JavaScript).

Los asuntos se guardan en el navegador (localStorage). Sólo el lector con IA envía el documento a Claude, y sólo cuando está activado.

## Límites conocidos

- Es una herramienta de apoyo: el abogado confirma cada lectura y cada fecha.
- Los calendarios se actualizan a mano con cada acuerdo o circular del órgano.
- Los procedimientos incluidos cubren sus plazos principales, no todos los incidentes.
