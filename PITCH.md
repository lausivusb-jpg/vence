# Pitch de Vence (90 segundos) y preguntas del jurado

Abre la demo en `http://localhost:4173/?hoy=2026-12-11` (o sin `?hoy` para usar la fecha real). Si ya la usaste, pulsa «Restablecer la demostración» al pie.

## Guion

**[0:00–0:15] Gancho**
> «Me notifican una sentencia de amparo el martes 8 de diciembre. ¿Cuándo vence la revisión? Depende del juzgado. Y casi nadie lo sabe.»

**[0:15–0:35] Problema**
> «Desde 2023 cada Juzgado de Distrito toma su propia quincena de vacaciones. En León, el Cuarto descansa en diciembre y el Tercero en enero. Si tu calculadora supone que todos descansan en diciembre, te dice 11 de enero. En el Tercero, vence el 23 de diciembre. Llegas en enero y perdiste.»

**[0:35–1:10] Demostración**
1. Abro el asunto de *Comercializadora Ejemplo*: el sello de término dice **«Vence el 11 · enero · 2027»** (Juzgado Cuarto). Cambio el juzgado al Tercero y el sello cambia a **23 de diciembre**. La cuenta enseña por qué: los días rayados son las vacaciones de cada juzgado, con el calendario oficial del Órgano de Administración Judicial enlazado.
2. **Leer acuerdo**, asunto «Grupo Industrial Ejemplo» (Exp. FICT-0002/2026), con el PDF ficticio del TFJA de ese expediente: Claude lo lee en la sesión del despacho, sin llave ni login. Vence entiende la actuación, enseña la frase literal y propone la ampliación: **19 de enero de 2027**. El TFJA cerró del 14 de diciembre al 1 de enero (Acuerdo SS/2/2026) y la notificación por Boletín surte al segundo día hábil (art. 65): surte el 5 de enero. Si rige todavía el tercer día (transitorio Tercero), sería el 20, y Vence lo avisa. En el expediente, «A favor y en contra» enseña qué sostiene cada lectura: el texto reformado contra el transitorio y la tesis 2021895, cada uno con su enlace.
3. Enseño las variables: el **plazo doble** de León cuando el acto no dijo el medio de defensa; un **incidente** de nulidad de notificaciones que, al promoverse, **suspende el juicio**; la **suspensión «hasta un año»** por fallecimiento.
4. **Vista del cliente**: el mismo asunto, como lo ve el cliente. Es una carta del despacho: «Tenemos hasta el 11 de enero de 2027», en qué etapa va, qué días no trabaja el juzgado y qué necesitamos de él. Sin artículos ni jurisprudencia.
5. **Prescripción y caducidad** → «crédito fiscal municipal en Guanajuato». Exigible desde el 14 de agosto de 2020, con un requerimiento de pago notificado el 20 de febrero de 2023: se consuma el **lunes 21 de febrero de 2028** (la interrupción reinicia los cinco años y el domingo 20 se recorre al día hábil siguiente).

**[1:10–1:30] Cierre**
> «Cada regla tiene su texto literal y su página en la fuente oficial; las pruebas no dejan entrar ninguna que no la tenga. Cuando la ley admite dos lecturas, Vence no adivina: te da la fecha preventiva y te enseña la otra. Es para el despacho que no se puede dar el lujo de perder un plazo.»

## Preguntas que nos pueden hacer

**¿Y si la IA lee mal el acuerdo?**
Vence enseña la frase de la que sacó cada dato y el abogado confirma antes de que cambie nada. Si el acuerdo dice un número de días distinto al de la ley, lo avisa. Sin IA también funciona: el lector de reglas entiende los acuerdos en texto; la IA es para PDFs escaneados y fotos.

**¿Por qué a veces da dos fechas?**
Porque la ley a veces admite dos lecturas, o un calendario no está publicado. Para presentar, Vence recomienda la fecha más temprana; para alegar una prescripción, la más tardía. Nunca te deja llegar tarde ni alegar antes de tiempo.

**¿Qué pasa cuando un tribunal suspende labores de último momento?**
Se agrega el día al calendario de ese órgano con su acuerdo o circular, y todos los asuntos que lo cruzan se recalculan solos.

**¿Quién garantiza que las reglas son correctas?**
Cada regla se copió por script del PDF oficial y trae su página; la ventana *Fuentes* las enseña todas, y la compuerta de pruebas falla si alguna no trae fuente. Lo que no se pudo verificar se marca con ⚠.

**¿Escala a otras materias?**
Cada procedimiento es un conjunto de datos: etapas, plazos con su artículo, formas de cómputo, incidentes y el calendario del órgano. Agregar civil, laboral o penal es agregar datos verificados, no reescribir el motor.

**¿Y los datos de los clientes?**
Los asuntos viven en el navegador del despacho. Sólo el lector con IA envía el documento a Claude, y sólo si el despacho lo activa. La vista del cliente enseña únicamente su etapa, su fecha y lo que necesitamos de él. En producción, cada cliente entraría con un enlace con token por asunto, y el servidor le enviaría sólo esos campos.

**¿Por qué se ve así?**
Es la identidad del despacho (negro, oro y marfil) y la metáfora del oficio: el libro de gobierno y el expediente. El sistema de diseño lo trabajaron dos modelos: Astra (GPT-6.2) propuso; Carlos rechazó la primera versión por genérica; la segunda se careó con Astra sobre capturas reales, de 5/10 a 8/10. Cada contraste se verificó con la fórmula WCAG (`docs/sistema-de-diseno.md`).

**¿Lo empezaron antes del hackathon?**
No. El repositorio nace el día del arranque y el historial de commits lo muestra paso a paso. Trajimos lo que sabemos de litigio; el código, los datos y las reglas se escribieron y verificaron durante el evento.

**¿Cómo saben que no se equivocaron?**
Sometimos todas las reglas a un careo con otra IA (GPT-6.2), con reglas simétricas: nada sin cita textual. Encontró seis errores reales; el más grave, que en la vía sumaria federal la nulidad de notificaciones es de tres días y no de cinco. Cada uno lo verificamos contra el texto oficial antes de corregirlo, y el acta está en el repositorio (`docs/careo-gpt-2026-12-11.md`). Además, agentes que recalcularon a mano cada asunto y buscaron casos límite encontraron 17 fallas en el motor. La más seria: en las demandas, el surtimiento del acto se contaba con el calendario del tribunal, y una multa notificada el 21 de diciembre vencía un día después del real. Todas quedaron corregidas con su prueba de regresión; hoy son 80 pruebas.

**¿De dónde sale «a favor y en contra»?**
De doce agentes: seis buscaron por artículo, concepto, rubro y en contra, y seis reabrieron cada fuente en el Semanario o en el PDF oficial. De 289 hallazgos, ninguno salió refutado. La aplicación sólo muestra lo confirmado, y dice si una tesis obliga o no en Guanajuato.
