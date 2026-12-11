# Sistema de diseño de Vence · Cruz Díaz Legal (v2)

Vence es la herramienta del despacho y, desde hoy, también su versión pública para clientes («Mi asunto»). Este sistema de diseño es de las dos. Archivos: `public/tokens.css` (tokens) y `public/styles.css` (componentes).

## Cómo se hizo: dos modelos y un careo

1. **v1, de Astra (GPT-6.2).** Propuso principios, tokens en tema claro y oscuro, componentes y la vista del cliente. Calculó la razón de contraste de cada par.
2. **Verificación de Laishamon.** Recalculé los 41 contrastes de Astra con la fórmula WCAG 2.x (`luminancia relativa sRGB; (L1 + 0.05) / (L2 + 0.05)`). Los 41 coinciden, con una diferencia máxima de 0.01. El único par bajo el mínimo es el oro decorativo sobre marfil (2.20:1), que la propia Astra reservó para adornos.
3. **Carlos rechazó la v1.** Textual: «se ve muy IA genérico», «no trae tanto los colores del logo Cruz Díaz», «¿eso es lo mejor que pueden hacer dos modelos de frontera?». Tenía razón: tarjetas redondeadas con sombra, borde de color a la izquierda, píldoras y botón verde azulado son la plantilla SaaS de siempre.
4. **v2, la actual.** Usa la identidad del despacho (negro, oro y marfil; Cormorant Garamond) y una metáfora propia del oficio: el libro de gobierno y el expediente.
5. **Careo de diseño sobre capturas reales** con Astra. Resultado en la sección final.

## Principios

1. **La identidad es la del despacho.** Negro `#07070A`, oro `#D8BC5E` y `#C9A227`, marfil `#F6F4EE`. Cormorant Garamond en lo editorial; Inter en los datos.
2. **Libro de gobierno, no tarjetas.** Renglones con reglas finas, número de asiento, sellos de oficialía y secciones en número romano. Sin sombras flotantes ni esquinas redondeadas.
3. **La fecha y la acción mandan.** La fecha va grande en Cormorant; las etiquetas, en versalitas pequeñas.
4. **Nunca sólo color.** Cada estado es un sello con ícono y palabra: urgente, próximo, en plazo, suspendido, revisar datos.
5. **La incertidumbre se dibuja.** Las dos lecturas van en recuadro punteado. Los días que no corren aparecen rayados en la cuenta y en la carta al cliente.

## Temas

- **Noche** (por omisión): negro, oro y marfil. La retícula dorada al 5 % que traía la v2 se quitó tras el careo con Astra; `tokens.css` todavía define `--reticula`, pero ningún componente la usa.
- **Papel** (`<html data-tema="papel">`): marfil, tinta y oro legible. La banda superior sigue negra con oro en los dos temas.
- **Impresión**: la ficha del vencimiento siempre sale en blanco y negro, en A4.

## Contraste verificado (WCAG 2.x, AA)

Mínimos: 4.5:1 para texto y 3:1 para bordes de control y foco. Todo se calculó con la fórmula WCAG en `contraste.mjs`, un script de trabajo que quedó fuera del repositorio. Resultado: 26 pares de la v2 y 52 de la v1 (los 41 que citó Astra, más 11 que agregué), ninguno por debajo del mínimo salvo el oro decorativo sobre marfil, que nunca se usa como texto.

| Par | Noche | Papel |
|---|---|---|
| Texto principal sobre panel | 17.39 | 16.97 (#17171C / #FBF9F4) |
| Texto secundario sobre panel | 10.74 | 7.33 |
| Secundario sobre la raya de un día inhábil (peor caso) | 8.00 | 5.16 |
| Oro de fechas y etiquetas | 10.80 (#D8BC5E / #07070A) | 6.23 (#76590A / #FBF9F4) |
| Botón principal | 10.80 (negro sobre oro) | 16.24 (marfil sobre tinta) |
| Crítico | 6.73 | 10.53 |
| Próximo | 13.72 | 6.22 |
| En plazo | 14.39 | 5.72 |
| Dos lecturas | 9.63 | 7.41 |
| Borde de control (mín. 3) | 4.46 | 3.83 |

## Tipografía

| Uso | Familia | Tamaño |
|---|---|---|
| Día del sello de término | Cormorant Garamond 500 | 5 rem |
| Fecha del renglón | Cormorant Garamond 500 | 3.4 rem (2.8 rem en pantallas de hasta 640 px) |
| Cifras del resumen | Cormorant Garamond 500 | 3 rem; la de atención inmediata, 3.75 rem |
| «Tenemos hasta el…» en la carta al cliente | Cormorant Garamond 500 | 2.5–4.5 rem, según el ancho de la pantalla |
| Nombre del cliente, títulos y fecha del término | Cormorant Garamond 600 | 1.35–2.75 rem |
| Texto literal de la ley | Cormorant Garamond 500 | 1.3 rem, interlineado 1.55 |
| Datos, formularios y cuerpo | Inter 400–700 | 0.75–1 rem; en la carta al cliente, hasta 1.25 rem |
| Etiquetas | Inter 600–700 en versalitas | 0.65–0.75 rem; interletrado de 0.055 a 0.24 em: 0.07 em en la clase general (`.versalitas`) y 0.16 em (`--versalitas`) en el mes del renglón y la acción del plazo |

Si no hay red, `tokens.css` cae en Georgia y Segoe UI sin romper la composición. En producción, las fuentes deben alojarse en el propio servidor para no exponer la IP del cliente a terceros.

## Componentes

- **Banda negra**: firma tipográfica «VENCE / CRUZ DÍAZ LEGAL» con doble regla asimétrica; las acciones van en el mismo renglón.
- **Línea de fecha y cifras**: «León, Guanajuato · viernes 11 de diciembre de 2026» y cuatro cifras en Cormorant; la de atención inmediata, mayor.
- **Renglón del libro de gobierno**: número de asiento, fecha grande (en oro, o en crítico si urge), cliente en Cormorant, actuación, órgano y expediente. Las notas llevan rombos dorados y el estado, un sello.
- **Sello de estado**: rectángulo de 2 px de radio, borde y texto del color del estado, ícono SVG local y palabra en versalitas.
- **Expediente**: hoja de pantalla completa. Las secciones van numeradas en romano al margen; las etapas, en 01, 02, 03, con la actual subrayada en oro.
- **Sello de término** (firma visual): doble filete, el día grande, mes, año y día de la semana; coral si urge. Al lado, «Presenta a más tardar el» y la fecha completa.
- **La cuenta**: un asiento por tramo. Lo inhábil va rayado a 135°; el vencimiento cierra con doble regla del color crítico.
- **Cita literal**: el texto de la ley en Cormorant, con filete dorado de 1 px y enlace a la página del PDF oficial.
- **Mi asunto (carta al cliente)**: firma tipográfica del despacho, saludo y el gesto de la portada del despacho («Tenemos hasta el / *11 de enero de 2027.*» en oro). Siguen los días que no cuentan, cuatro secciones en romano y la firma «Atentamente, Cruz Díaz Legal».
- **Ficha imprimible**: datos utilizados, la cuenta, el fundamento y un espacio de validación profesional.

## Qué no hacer

- Tarjetas redondeadas con sombra, bordes de color a la izquierda, píldoras ni degradados: es la plantilla genérica.
- Oro como texto sobre marfil: usar `--oro-texto` (#76590A).
- Partículas, resplandores o animaciones de urgencia: el movimiento se limita a transiciones de 140 ms y respeta `prefers-reduced-motion`.
- Comunicar un estado sólo con color.
- Mostrarle al cliente artículos, jurisprudencia o las dos lecturas: él ve la fecha preventiva y «trabajamos con la fecha más prudente».
- Publicar el portal sin control de acceso. En producción, cada cliente entra con un enlace con token por asunto, y el servidor le envía sólo los campos autorizados; ocultarlos con CSS no basta. Recomendación de Astra, aceptada.

## Careo de diseño v2 con Astra

Astra calificó la v1 con **5/10** («funcional, pero genérica») y la v2 con **8/10** («identidad reconocible y una buena metáfora visual»). Propuso correcciones con el cambio CSS exacto. Verifiqué con la fórmula los 8 contrastes que citó: los 8 coinciden, y el único que falla (oro claro sobre marfil, 1.69:1) ya no se usaba como texto en papel.

| Propuesta de Astra | Veredicto | Qué se hizo |
|---|---|---|
| La retícula de fondo es el recurso más genérico | Aceptada | Se quitó; la geometría la dan las reglas del libro |
| La banda parece barra de herramientas | Aceptada | Un solo renglón; la fecha pasa a línea de periódico: «León, Guanajuato · viernes…» |
| Las cifras parecen tablero financiero | Aceptada | Sin divisiones verticales; la de atención inmediata manda (1.3fr, 3.75 rem); etiquetas en minúscula de oración |
| El renglón necesita columnas permanentes | Aceptada | Asiento · fecha · asunto · sello alineado a la derecha |
| El expediente sigue siendo un modal | Aceptada | Hoja de pantalla completa, con doble filete dorado bajo la cabecera |
| Los romanos deben numerar el documento, no las etapas | Aceptada | Secciones en romano al margen; etapas en 01, 02, 03 |
| La carta al cliente sigue siendo procesal | Aceptada | Frases llanas por actuación («pedir que un tribunal superior revise la decisión del juzgado»); «días de trabajo del juzgado» |
| Los monogramas circulares son comunes | Aceptada | Firma tipográfica con doble regla asimétrica (100 % y 40 %) en la banda y la carta |
| Demasiadas versalitas espaciadas | Aceptada en parte | La clase general de versalitas bajó de 0.16 a 0.07 em; el 0.16 em (`--versalitas`) queda en el mes del renglón y la acción del plazo, y los sellos conservan su interletrado |
| El rayado de inhábiles estorba la lectura | Aceptada | El rayado queda en una franja lateral de 10 px |
| Botón dorado en lugar del verde azulado | Retirada | Era ya la decisión de la v2; Astra retiró su propuesta de la v1 |
| Firma visual: el **sello de término** | Aceptada | Doble filete, «Vence el» (o «Fecha preventiva» si hay dos lecturas), el día en Cormorant de 5 rem, mes, año y día de la semana. No aparece si el plazo está suspendido o faltan datos |
