# Pitch de Vence (90 segundos) y preguntas del jurado

Abre la demo en `http://localhost:4173/?hoy=2026-12-11` (o sin `?hoy` para usar la fecha real). Si ya la usaste, pulsa «Restablecer la demostración» al pie.

## Guion

**[0:00–0:10] Hook**
> «Mira: subes el acuerdo que te notificó el juzgado y, en segundos, Vence te dice hasta qué día tienes para responder. Y te explica por qué.»

**[0:10–1:15] Demostración, una función a la vez**
1. **La IA lee el acuerdo.** «Leer acuerdo», asunto «Grupo Industrial Ejemplo» (Exp. FICT-0002/2026), con el PDF ficticio del TFJA de ese expediente. Claude lo lee en la sesión del despacho, sin llave ni login: dice qué se acordó, enseña la frase literal y propone la ampliación: **19 de enero de 2027**. Confirmo y el asunto se actualiza.
2. **El cálculo, día por día.** En «La cuenta» se ve por qué: el TFJA cerró del 14 de diciembre al 1 de enero (Acuerdo SS/2/2026) y la notificación por Boletín surte al segundo día hábil (art. 65): surte el 5 de enero. Cada regla abre su texto y su página oficial.
3. **Si la ley es dudosa, dos fechas.** Si rige todavía el tercer día (transitorio Tercero), sería el 20: Vence lo avisa y trabaja con la más temprana. «A favor y en contra» enseña qué sostiene cada lectura: el texto reformado contra el transitorio y la tesis 2021895, cada uno con su enlace.
4. **Cada juzgado, su calendario.** *Comercializadora Ejemplo*: el sello dice **«Vence el 11 · enero · 2027»** (Juzgado Cuarto). Cambio al Tercero y pasa al **23 de diciembre**: los días rayados son las vacaciones de cada juzgado, con el calendario oficial del Órgano de Administración Judicial enlazado. Lo regreso al Cuarto.
5. **Pausas e incidentes.** El **plazo doble** de León cuando el acto no dijo el medio de defensa; un **incidente** de nulidad de notificaciones que, al promoverse, **suspende el juicio**; la **suspensión «hasta un año»** por fallecimiento.
6. **Tu cliente, informado.** La vista del cliente del mismo asunto es una carta del despacho: «Tenemos hasta el 11 de enero de 2027», en qué etapa va, qué días no trabaja el juzgado y qué necesitamos de él, sin artículos ni jurisprudencia. Y el «Mensaje para el cliente», listo para WhatsApp.
7. **Prescripción.** «Prescripción y caducidad» → «crédito fiscal federal». Exigible desde el 15 de junio de 2026, con una gestión de cobro notificada el lunes 5 de octubre de 2026: se consuma el **lunes 6 de octubre de 2031** (la gestión de cobro reinicia los cinco años del CFF 146 y el domingo 5 se recorre al día hábil siguiente).

**[1:15–1:30] Cierre**
> «Vence: tus plazos, al día y con su fundamento. Cada plazo trae su texto literal y su página en la fuente oficial, y cuando la ley admite dos lecturas, te da la fecha preventiva y te enseña la otra.»

## Preguntas que nos pueden hacer

**¿Y si la IA lee mal el acuerdo?**
Vence enseña la frase de la que sacó cada dato y el abogado confirma antes de que cambie nada. Si el acuerdo dice un número de días distinto al de la ley, lo avisa. Sin IA también funciona: el lector de reglas entiende los acuerdos en texto; la IA es para PDFs escaneados y fotos.

**¿Por qué a veces da dos fechas?**
Porque la ley a veces admite dos lecturas. Para presentar, Vence recomienda la fecha más temprana; para alegar una prescripción, la más tardía. Lo que no está publicado ni cargado se cuenta como hábil y da una sola fecha: para presentar, eso la adelanta. En prescripción juega en contra: las vacaciones generales de las autoridades fiscales federales y los cierres de cada tesorería municipal no están cargados, y si el último día cae en uno de ellos, Vence da la prescripción por consumada ese día y no el siguiente día hábil.

**¿Qué pasa cuando un tribunal suspende labores de último momento?**
Se agrega el día al calendario de ese órgano con su acuerdo o circular, y todos los asuntos que lo cruzan se recalculan solos.

**¿Quién garantiza que las reglas son correctas?**
Los textos se copiaron por script de la fuente oficial y se cotejaron; la circular de los Juzgados de León, que el Periódico Oficial publicó escaneada, se transcribió de la imagen. La compuerta de pruebas no deja entrar un plazo, una forma de cómputo, un incidente o una regla de prescripción sin artículo, texto literal y página (o registro digital, si es tesis), ni un día inhábil sin una fuente oficial con texto. La ventana *Fuentes* reúne los plazos de cada etapa e incidente, los calendarios y la prescripción; las demás variables se citan en el expediente cuando se usan. Lo que no se pudo verificar se marca con ⚠.

**¿Escala a otras materias?**
Cada procedimiento es un conjunto de datos: etapas, plazos con su artículo, formas de cómputo, incidentes y el calendario del órgano. Otra materia entra agregando sus datos verificados mientras sus plazos se cuenten en días hábiles, días naturales, meses o años, que es lo que el motor sabe contar. Los plazos de momento a momento le faltan: así computa la Ley de Amparo los de materia penal (art. 22), y el Código de Procedimiento y Justicia Administrativa de Guanajuato, los señalados en horas (art. 33, fr. IV).

**¿Y los datos de los clientes?**
Los asuntos viven en el navegador del despacho. Sólo el lector con IA envía el documento a Claude, y sólo si el despacho lo activa. La vista del cliente enseña únicamente su etapa, su fecha y lo que necesitamos de él. En producción, cada cliente entraría con un enlace con token por asunto, y el servidor le enviaría sólo esos campos.

**¿Por qué se ve así?**
Es la identidad del despacho (negro, oro y marfil) y la metáfora del oficio: el libro de gobierno y el expediente. El sistema de diseño lo trabajaron dos modelos: Astra (GPT-6.2) propuso; Carlos rechazó la primera versión por genérica; la segunda se careó con Astra sobre capturas reales, de 5/10 a 8/10. Cada contraste se verificó con la fórmula WCAG (`docs/sistema-de-diseno.md`).

**¿Lo empezaron antes del hackathon?**
No. El repositorio nace el día del arranque y el historial de commits lo muestra paso a paso. Trajimos lo que sabemos de litigio; el código, los datos y las reglas se escribieron y verificaron durante el evento.

**¿Cómo saben que no se equivocaron?**
Sometimos a un careo con otra IA (GPT-6.2) las reglas que existían al mediodía, con reglas simétricas: nada sin cita textual. Encontró seis errores reales; el más grave, que en la vía sumaria federal la nulidad de notificaciones es de tres días y no de cinco. Cada uno lo verificamos contra el texto oficial antes de corregirlo, y el acta está en el repositorio (`docs/careo-gpt-2026-12-11.md`). Además, agentes que recalcularon a mano cada asunto y buscaron casos límite encontraron 17 fallas en el motor. La más seria: en las demandas, el surtimiento del acto se contaba con el calendario del tribunal, y una multa notificada el 21 de diciembre vencía un día después del real. Todas quedaron corregidas con su prueba de regresión; hoy son 80 pruebas.

**¿De dónde sale «a favor y en contra»?**
De doce agentes: seis buscaron por artículo, concepto, rubro y en contra, y seis reabrieron cada fuente en el Semanario o en el PDF oficial. De 289 hallazgos, ninguno salió refutado. La aplicación sólo muestra lo confirmado, y dice si una tesis obliga o no en Guanajuato.
