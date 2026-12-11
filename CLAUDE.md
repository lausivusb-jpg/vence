# Vence — reglas del proyecto (hackathon)

Este repositorio nace el **11 de diciembre de 2026**, día de arranque del hackathon. Todo lo que contiene se escribió a partir de ese día.

## Reglas duras

1. **Nada anterior entra.** No se copia código, texto, datos ni archivos creados antes del 11-dic-2026, de ninguna carpeta; en particular, nada de bóvedas de notas ni de proyectos previos del equipo. El conocimiento sí entra; los archivos no.
2. **No se invocan skills ni herramientas preexistentes del equipo** para producir piezas del proyecto. Todo se escribe aquí.
3. **Cada regla de plazo y cada día inhábil lleva su fuente oficial**: ordenamiento con nombre completo, artículo, texto literal, enlace oficial y fecha de verificación. Lo que no se pudo verificar se marca `por-confirmar`; la herramienta lo muestra con ⚠️ y nunca lo presenta como cierto.
4. **Datos ficticios.** Ningún cliente, expediente ni acuerdo real. Los asuntos de demostración son inventados y así lo dicen.
5. **Secretos fuera del repo.** Las credenciales van en variables de entorno o en `.env` (ignorado por git), nunca en el código.
6. **Commits chicos y frecuentes, con push seguido.** El historial es la prueba de que se trabajó desde hoy.

## Cómo está armado

- `src/` — lógica pura, compartida por el navegador y las pruebas (fechas, calendario, motor de plazos, lector de acuerdos, etapas).
- `data/` — reglas verificadas, calendarios de inhábiles y asuntos ficticios.
- `public/` — la interfaz (HTML, CSS y JS sin compilación).
- `server.mjs` — servidor local: sirve la interfaz y el lector de acuerdos con IA.
- `test/` — pruebas con `node --test`.
