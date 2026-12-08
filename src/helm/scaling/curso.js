// HELM — Business Scaling: «El Método Business Scaling · por Laurent Behot».
//
// La formación de Laurent dentro de HELM: cada clase tiene arriba su audio (lo
// sube la plataforma, ver api/scaling.js → material) y debajo la herramienta
// que hace lo que se explica, con Laurent A.I preguntando de una en una hasta
// sacar el entregable. Los entregables se quedan en la Biblioteca del perfil
// (etiquetas `scaling` y `scaling:<clase>`), así que las clases siguientes, la
// Biblia y el resto de agentes del perfil los leen.
//
// Este fichero lo leen el panel (src/helm/views/BusinessScaling.jsx) y el
// servidor (api/scaling.js, para el system prompt de cada clase). Sin JSX ni
// nada del navegador.
//
// ⚠ El índice. La app original (claude.ai, 7-dic-2026) sigue el «índice de
// formación minimalista» de Laurent: 55 clases en 9 fases (0 a 8). De ese
// índice solo se conocen aquí las fases 0 y 1 (sus títulos salen en la
// conversación con la que se encargó la app). Las fases 2 a 8 están como
// `pendiente`: se rellenan con el índice, siguiendo el mismo molde. Las claves
// de clase ('0.1'…) son las que guardan el progreso: no se cambian.
//
// Cada clase:
//   id, titulo
//   resumen   → lo que se entiende en esta clase (2-3 frases)
//   haces     → «Hoy haces»: la acción
//   llevas    → «Te llevas»: el entregable, en una línea
//   pide      → lo que Laurent A.I tiene que sacarle al alumno, en orden
//   entregable→ { titulo, formato }: cómo se escribe el entregable final
//   calculadora → opcional: 'numero' | 'precio' (ver CALCULADORAS)
//   usa       → opcional: entregables de otras clases que necesita delante

export const MARCA = {
  nombre: 'El Método Business Scaling',
  autor: 'Laurent Behot',
  firma: 'El Método Business Scaling · por Laurent Behot',
  ia: 'Laurent A.I',
  iaSub: 'La IA de Laurent Behot',
  naranja: '#e8590c',
}

export const FASES = [
  {
    n: 0, titulo: 'Arranque', lema: 'Tu número, tu regla y tu bloque diario',
    clases: [
      {
        id: '0.1', titulo: 'Bienvenida y la única regla',
        resumen: 'Cómo funciona el método y la única regla que lo sostiene: ejecutar cada día lo que toca, aunque no salga perfecto. Aquí no se acumula teoría; cada clase termina con algo hecho.',
        haces: 'Escribir tu compromiso: qué vas a construir, para cuándo y qué vas a dejar de hacer para conseguirlo.',
        llevas: 'Tu compromiso por escrito.',
        pide: [
          'Desde dónde parte hoy (a qué se dedica, cuánto factura al mes ahora mismo).',
          'Qué quiere conseguir en los próximos 90 días, en una cifra al mes.',
          'Por qué ahora: qué pasa si dentro de un año sigue igual.',
          'Cuántas horas reales a la semana puede dedicar y en qué franjas.',
          'Qué va a dejar de hacer para que esas horas existan.',
        ],
        entregable: { titulo: 'Mi compromiso', formato: 'Un compromiso breve en primera persona: punto de partida, objetivo a 90 días en cifra, el porqué, las horas y franjas, lo que deja de hacer y la regla («cada día ejecuto lo que toca»). Máximo 200 palabras.' },
      },
      {
        id: '0.2', titulo: 'Tu número', calculadora: 'numero',
        resumen: 'La matemática inversa: de la cifra que quieres facturar al mes salen las ventas, las llamadas, las conversaciones y los mensajes que necesitas cada día. Es un embudo: lo que entra arriba decide lo que sale abajo.',
        haces: 'Calcular tu número: ventas, llamadas, conversaciones y mensajes al día para llegar a tu objetivo.',
        llevas: 'Tu número del día, por escrito.',
        pide: [
          'Su objetivo de facturación mensual.',
          'El precio (aunque sea provisional) de lo que va a vender.',
          'Qué tasas supone o conoce: de cada 10 llamadas cuántas cierra, de cada 10 conversaciones cuántas agendan, de cada 10 mensajes cuántos contestan. Si no lo sabe, usa las de la calculadora como punto de partida y díselo.',
        ],
        entregable: { titulo: 'Mi número', formato: 'Una tabla con: objetivo mensual, precio, ventas al mes, llamadas al mes, conversaciones al mes, mensajes al mes y mensajes al día (en 22 días laborables). Debajo, tres líneas: qué tasa es la que más mueve el número y cómo la va a medir.' },
      },
      {
        id: '0.3', titulo: 'Tu bloque diario',
        resumen: 'El tarro de arena y piedras: si primero metes la arena (correos, redes, urgencias), las piedras no caben. Tu bloque diario es la hora en la que solo se hace lo que acerca a tu número.',
        haces: 'Fijar tu bloque diario (hora y duración) y preparar tu hoja de seguimiento.',
        llevas: 'Tu bloque diario y tu hoja de seguimiento.',
        usa: ['0.2'],
        pide: [
          'A qué hora del día tiene la cabeza más fresca y nadie le interrumpe.',
          'Cuánto puede durar el bloque de forma realista, todos los días laborables.',
          'Qué tareas concretas caben dentro (mensajes, seguimientos, contenido, llamadas), sacadas de su número.',
          'Dónde va a llevar el seguimiento (Google Sheets, Excel…).',
        ],
        entregable: { titulo: 'Mi bloque diario', formato: 'El horario del bloque (días, hora, duración), la lista de tareas del bloque con cantidades sacadas de su número, las reglas del bloque (móvil fuera, etc.) y las columnas de la hoja de seguimiento diaria: fecha, mensajes enviados, respuestas, conversaciones, llamadas agendadas, llamadas hechas, ventas, facturación.' },
      },
    ],
  },
  {
    n: 1, titulo: 'Oferta', lema: 'A quién, qué y por cuánto',
    clases: [
      {
        id: '1.1', titulo: 'Resultado, dolor y avatar',
        resumen: 'No vendes un servicio, vendes un resultado a una persona concreta que tiene un dolor concreto. Antes de hablar de oferta, hay que tener claras las tres piezas.',
        haces: 'Definir el resultado que das, el dolor que resuelves y la persona que lo sufre.',
        llevas: 'Tu primer borrador de avatar: resultado, dolor y persona.',
        usa: ['0.1'],
        pide: [
          'Qué sabe hacer y qué resultados ha conseguido (para sí o para otros), con cifras si las hay.',
          'A quién ha ayudado ya o a quién le gustaría ayudar.',
          'El resultado concreto y medible que esa persona quiere (no «mejorar», sino cuánto y en cuánto tiempo).',
          'El dolor: qué le pasa hoy, con sus palabras, y qué le cuesta no resolverlo.',
          'Qué ha probado ya esa persona y por qué no le ha funcionado.',
        ],
        entregable: { titulo: 'Resultado, dolor y avatar', formato: 'Tres bloques: «El resultado» (una frase medible), «El dolor» (cómo lo dice él, lo que le cuesta, lo que ya probó) y «La persona» (quién es, situación, edad o etapa, dónde está). Cierra con una frase: «Ayudo a [persona] a [resultado] sin [lo que odia]».' },
      },
      {
        id: '1.2', titulo: 'Filtra tu nicho',
        resumen: 'Un nicho sirve si es lo bastante pequeño para que te reconozcan como especialista y lo bastante grande para que haya clientes que pagan. Se filtra por tamaño, capacidad de pago, facilidad para encontrarlos y competencia.',
        haces: 'Pasar tu nicho por los filtros y decidir si sigue, se estrecha o se cambia.',
        llevas: 'Tu nicho validado, con su veredicto.',
        usa: ['1.1'],
        pide: [
          'El nicho candidato en una frase (y, si duda, uno o dos alternativos).',
          'Cuántas personas o negocios así cree que hay y dónde se juntan (redes, asociaciones, grupos).',
          'Si pueden pagar un servicio high ticket: cuánto facturan o ganan, y si ya pagan por soluciones parecidas.',
          'Qué competencia conoce: quién vende algo parecido, a qué precio, y qué hace distinto él.',
          'Si le motiva trabajar con ellos durante años.',
        ],
        entregable: { titulo: 'Mi nicho validado', formato: 'Una tabla de filtros (tamaño, capacidad de pago, dónde encontrarlos, competencia, motivación) con nota de 1 a 5 y una línea de justificación en cada uno. Debajo, el veredicto: sigue / estrecharlo (cómo) / cambiarlo (a cuál), y el nicho final en una frase. Si un dato es suposición, márcalo como «por validar».' },
      },
      {
        id: '1.3', titulo: 'Entrevistas con tu avatar',
        resumen: 'Lo que crees que le duele a tu cliente y lo que le duele de verdad no suelen coincidir. Cinco conversaciones con personas reales de tu nicho valen más que una semana pensando.',
        haces: 'Preparar el mensaje para pedir la entrevista y el guion de preguntas, y hacer al menos cinco.',
        llevas: 'Tu guion de entrevista y el mensaje para conseguirlas.',
        usa: ['1.1', '1.2'],
        pide: [
          'Dónde va a buscar a las personas a entrevistar y cuántas puede contactar esta semana.',
          'Si tiene ya entrevistas hechas: qué frases literales le dijeron (para meterlas en el avatar).',
          'Qué duda tiene sobre su avatar que las entrevistas deberían resolver.',
        ],
        entregable: { titulo: 'Guion de entrevistas', formato: 'El mensaje para pedir la entrevista (corto, sin vender nada), el guion de 8-10 preguntas abiertas en orden (situación, dolor, lo que ya probó, lo que pagaría, cómo sería el éxito) y una plantilla para apuntar las respuestas literales. Si el alumno trajo frases reales, añade «Lo que ya sabemos» con ellas.' },
      },
      {
        id: '1.4', titulo: 'Posicionamiento en una frase',
        resumen: 'Si no se entiende en una frase qué haces y para quién, no se entiende. El posicionamiento es la frase que hace que la persona correcta piense «esto es para mí» y la incorrecta se vaya.',
        haces: 'Escribir tu frase de posicionamiento y su versión para la biografía.',
        llevas: 'Tu posicionamiento en una frase.',
        usa: ['1.1', '1.2', '1.3'],
        pide: [
          'Qué le hace distinto de lo que ya hay (método, experiencia, enfoque).',
          'Qué cree que la mayoría hace mal en su sector.',
          'Cómo quiere que le recuerden en una palabra o dos.',
        ],
        entregable: { titulo: 'Mi posicionamiento', formato: 'La frase de posicionamiento (máximo 20 palabras), tres variantes, la versión para biografía de Instagram (máximo 150 caracteres) y «Para quién NO es» en una línea.' },
      },
      {
        id: '1.5', titulo: 'Construye tu oferta',
        resumen: 'La ecuación del valor: sube el resultado soñado y la probabilidad de conseguirlo, y baja el tiempo y el esfuerzo que le cuesta al cliente. Una oferta high ticket es la que hace que decir que no parezca una tontería.',
        haces: 'Construir tu oferta high ticket pieza a pieza.',
        llevas: 'Tu oferta en una página.',
        usa: ['1.1', '1.2', '1.4'],
        pide: [
          'El resultado definido que puede prometer y en cuánto tiempo.',
          'Qué conocimientos, experiencia y pruebas aporta (casos, cifras, testimonios).',
          'Cómo va a entregar el servicio: sesiones, acompañamiento, plantillas, revisión, comunidad…',
          'Qué obstáculos tiene el cliente por el camino y cómo los quita cada pieza.',
          'Qué garantía puede dar sin arruinarse.',
          'Por qué ahora: plazas, fechas o bonus que tengan sentido de verdad.',
        ],
        entregable: { titulo: 'Mi oferta', formato: 'Nombre de la oferta, la promesa en una frase (resultado + plazo + para quién), qué incluye (cada pieza con el obstáculo que quita), la ecuación del valor (resultado soñado, probabilidad, tiempo, esfuerzo: cómo mejora cada uno), garantía, escasez/urgencia reales y la oferta en un párrafo. Si falta un dato, escribe [por definir: …].' },
      },
      {
        id: '1.6', titulo: 'Tu producto MVP',
        resumen: 'El MVP es la versión mínima que ya entrega el resultado. No hace falta tenerlo todo grabado ni automatizado para vender: hace falta saber exactamente qué pasa la semana 1, la 2 y la 12.',
        haces: 'Diseñar la entrega mínima de tu oferta, semana a semana.',
        llevas: 'Tu MVP con su calendario de entrega.',
        usa: ['1.5'],
        pide: [
          'Cuánto dura el programa o servicio y cada cuánto hay contacto con el cliente.',
          'Qué tiene que haber conseguido el cliente en la primera semana para sentir que ha acertado.',
          'Qué hitos intermedios hay hasta el resultado final.',
          'Qué puede ser plantilla, grabación o checklist y qué tiene que hacer él en persona.',
        ],
        entregable: { titulo: 'Mi producto MVP', formato: 'Duración y formato, la «victoria rápida» de la semana 1, el calendario semana a semana (qué se hace, qué entrega él, qué consigue el cliente), los materiales mínimos que hacen falta y lo que se deja para más adelante.' },
      },
      {
        id: '1.7', titulo: 'El precio high ticket', calculadora: 'precio',
        resumen: 'El precio no se saca de lo que cobran otros ni de lo que te atreves a pedir: se saca del valor del resultado para el cliente y de lo que te cuesta entregarlo. Y conviene saber tu precio por hora real.',
        haces: 'Fijar el precio de tu oferta y comprobar tu precio por hora real.',
        llevas: 'Tu precio, justificado.',
        usa: ['1.5', '1.6', '0.2'],
        pide: [
          'Cuánto vale para el cliente conseguir el resultado (en dinero, en un año).',
          'Cuántas horas le lleva entregar el servicio a un cliente, de principio a fin.',
          'Qué precio tiene en mente y qué precio pondría a los primeros clientes.',
          'Cómo lo cobraría: pago único, plazos, depósito.',
        ],
        entregable: { titulo: 'Mi precio', formato: 'El precio, las formas de pago, el valor del resultado para el cliente y la proporción precio/valor, el precio por hora real (precio ÷ horas de entrega), el precio a los primeros clientes y cuándo sube, y cómo encaja con su número de la 0.2 (ventas al mes que necesita a ese precio).' },
      },
      {
        id: '1.8', titulo: 'Tu asistente con IA',
        resumen: 'Con la oferta, el avatar y el posicionamiento escritos, la IA deja de dar respuestas genéricas: ya sabe de quién hablas y qué vendes. Todo lo que has hecho en esta fase es su contexto.',
        haces: 'Montar tu documento maestro para que cualquier IA trabaje con tu negocio.',
        llevas: 'Tu documento maestro del negocio.',
        usa: ['0.1', '0.2', '1.1', '1.2', '1.4', '1.5', '1.6', '1.7'],
        pide: [
          'Si hay algo de lo que ha construido que ya no le encaja o ha cambiado.',
          'En qué tareas va a usar más la IA (mensajes, contenido, guiones, propuestas).',
          'Cómo habla él: tú o usted, tono, palabras que usa y que nunca usaría.',
        ],
        entregable: { titulo: 'Mi documento maestro', formato: 'Un documento para pegar al principio de cualquier conversación con una IA: quién es y qué vende, el avatar, el posicionamiento, la oferta y su precio, su número, su tono (con ejemplos de palabras sí/no) y 5 instrucciones fijas para la IA. Escrito en segunda persona, dirigido a la IA («Trabajas para…»).' },
      },
    ],
  },
  // Del índice de Laurent faltan aquí las fases 2 a 8 (las conocidas por la
  // conversación: 4.2 prospectos, 4.3 DM en frío con reto de mañana y tarde,
  // 5.2 y 5.4 prácticas con un prospecto simulado, 5.6 análisis de una
  // llamada, 7.3 y 7.4 los números del mes).
  ...[2, 3, 4, 5, 6, 7, 8].map(n => ({ n, titulo: `Fase ${n}`, lema: 'Llega con el índice de Laurent', pendiente: true, clases: [] })),
]

export const CLASES = FASES.flatMap(f => f.clases.map(c => ({ ...c, fase: f.n })))
export const claseDe = (id) => CLASES.find(c => c.id === id) || null
export const siguienteDe = (id) => {
  const i = CLASES.findIndex(c => c.id === id)
  return i >= 0 ? CLASES[i + 1] || null : null
}

// Las etiquetas con las que un entregable vive en la Biblioteca.
export const ETIQUETA = 'scaling'
export const etiquetaDe = (id) => `scaling:${id}`

// ── Calculadoras ──────────────────────────────────────────────────────────
// Puras: las usa el panel para pintar y el servidor para darle las cifras a
// Laurent A.I cuando el alumno ya las ha metido.
export const CALC_NUMERO_DEFECTO = { objetivo: 10000, precio: 2000, cierre: 25, agenda: 30, respuesta: 15, dias: 22 }
export function calcNumero(v = {}) {
  const x = { ...CALC_NUMERO_DEFECTO, ...v }
  const pct = (n) => Math.max(0.01, Number(n) / 100)
  const ventas = Math.ceil(Number(x.objetivo) / Math.max(1, Number(x.precio)))
  const llamadas = Math.ceil(ventas / pct(x.cierre))
  const conversaciones = Math.ceil(llamadas / pct(x.agenda))
  const mensajes = Math.ceil(conversaciones / pct(x.respuesta))
  const dias = Math.max(1, Number(x.dias) || 22)
  return { ventas, llamadas, conversaciones, mensajes, mensajesDia: Math.ceil(mensajes / dias), llamadasSemana: Math.ceil(llamadas / (dias / 5)) }
}

export const CALC_PRECIO_DEFECTO = { precio: 2000, horas: 20, fijas: 0, valor: 10000 }
export function calcPrecio(v = {}) {
  const x = { ...CALC_PRECIO_DEFECTO, ...v }
  const horas = Math.max(0.5, Number(x.horas) + Number(x.fijas || 0))
  const porHora = Number(x.precio) / horas
  const proporcion = Number(x.valor) > 0 ? Number(x.valor) / Math.max(1, Number(x.precio)) : 0
  return { porHora: Math.round(porHora), proporcion: Math.round(proporcion * 10) / 10 }
}

// El progreso del alumno a partir del documento guardado (helm_onboarding,
// form 'scaling'): cuántas clases hechas, por fase, y cuál toca.
export function progresoDe(estado) {
  const clases = estado?.clases || {}
  const hechas = CLASES.filter(c => clases[c.id]?.hecha)
  const toca = CLASES.find(c => !clases[c.id]?.hecha) || null
  const porFase = FASES.map(f => ({
    n: f.n, total: f.clases.length, hechas: f.clases.filter(c => clases[c.id]?.hecha).length,
  }))
  return { hechas: hechas.length, total: CLASES.length, toca, porFase }
}
