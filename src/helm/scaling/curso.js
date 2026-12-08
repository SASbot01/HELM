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
// El índice: el «Índice de la mentoría: de experto con ventas a 10.000 €
// recurrentes» de Laurent (artefacto de claude.ai, 6-dic-2026): 40 lecciones,
// fases 0 a 8 con su hito para avanzar (`hito`) y el módulo transversal de
// Mentalidad (M.1-M.5, `transversal`: no entra en «te toca»).
//   · Fases 2 a 8 y Mentalidad: tal cual el índice.
//   · Fases 0 y 1: se quedan las 11 clases de la app original de claude.ai,
//     que desglosan las 6 del índice y ya tienen sus audios grabados por
//     Laurent con esa numeración: índice 0.1 = 0.1 + 0.2 · índice 0.2 = 0.3 ·
//     índice 1.1 = 1.1 + 1.2 + 1.3 + 1.4 · índice 1.2 = 1.5 · índice 1.3 =
//     1.6 · índice 1.4 = 1.7 · 1.8 (asistente con IA) es de la app.
// Las claves de clase ('0.1'…) son las que guardan el progreso: no se cambian.
//
// Cada clase:
//   id, titulo, cuando (opcional, Mentalidad: cuándo se ve)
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
    hito: 'Objetivo traducido a actividad diaria y medible.',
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
    hito: 'Oferta, precio y roadmap MVP revisados y aprobados en sesión con Laurent.',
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
  // Fases 2 a 8: del «Índice de la mentoría: de experto con ventas a 10.000 €
  // recurrentes» de Laurent (artefacto de claude.ai, 6-dic-2026), tal cual sus
  // títulos, contenido y entregables. Leído el 8-dic-2026.
  {
    n: 2, titulo: 'Funnel', lema: 'A dónde llega la gente',
    hito: 'El funnel funciona de punta a punta y cada paso tiene su métrica.',
    clases: [
      {
        id: '2.1', titulo: 'Tipos de funnel y cuál elegir',
        resumen: 'Antes de publicar una sola pieza decides a dónde lleva cada CTA. Cada paso del funnel sube un nivel de consciencia: del problema a la solución y de la solución al programa. Hay cuatro modelos: A · todo por chat (reel → palabra clave → recurso por DM → agenda), B · YouTube directo (reel → vídeo que funciona como VSL encubierto → agenda), C · YouTube + recurso a medida (reel → vídeo → recurso con formulario → llamada) y D · landing con lead magnet personalizado (reel → landing con micro VSL → formulario → lead magnet → llamada).',
        haces: 'Elegir uno de los cuatro modelos y dibujarlo paso a paso, con el CTA de cada pieza.',
        llevas: 'Tu funnel elegido, dibujado paso a paso.',
        usa: ['1.1', '1.5'],
        pide: [
          'Dónde está hoy su audiencia y cuántos seguidores tiene en Instagram y en YouTube.',
          'Si tiene YouTube en marcha o puede publicar un vídeo largo por semana.',
          'Cuánto tiempo y cuánta producción puede asumir (grabar vídeos, montar una landing).',
          'Qué recurso podría regalar a cambio de la palabra clave o del formulario.',
        ],
        entregable: { titulo: 'Mi funnel', formato: 'El modelo elegido (A, B, C o D) y por qué encaja con su situación, el recorrido paso a paso (pieza → CTA → siguiente paso → agenda) con la métrica de cada paso, y qué hace falta construir para tenerlo listo. Recuerda: A pide menos producción y funciona con una cuenta pequeña; B y C exigen YouTube en marcha; D suma una landing y recoge los datos de cada lead.' },
      },
      {
        id: '2.2', titulo: 'El activo que convierte',
        resumen: 'Es la pieza que lleva a alguien de saber que necesita ayuda a querer este programa: un VSL chat de 15 a 20 minutos (modelo A) o el vídeo de YouTube que hace de VSL encubierto (B y C). Explica el mecanismo, enseña casos, responde objeciones y cuenta qué pasa en la llamada. Se graba en crudo; sin casos propios, se arranca con casos de terceros o un Loom personalizado y se regraba en la fase 8.',
        haces: 'Escribir el guion de tu activo de conversión y grabarlo en crudo.',
        llevas: 'Tu activo de conversión grabado.',
        usa: ['2.1', '1.4', '1.5'],
        pide: [
          'Qué formato le toca según su funnel: VSL chat o vídeo de YouTube.',
          'El mecanismo: por qué su forma de conseguir el resultado funciona cuando lo demás no.',
          'Qué casos o pruebas puede enseñar (propios o de terceros).',
          'Las tres objeciones que más oye o que más teme.',
          'Qué pasa exactamente en la llamada y para quién no es.',
        ],
        entregable: { titulo: 'Guion de mi activo de conversión', formato: 'Guion por bloques con tiempos aproximados (15-20 min): gancho, el problema y su coste, el mecanismo, casos o pruebas, objeciones respondidas, qué pasa en la llamada y para quién no es, y la llamada a la acción. Escrito para decirlo en voz alta, sin leerlo palabra por palabra.' },
      },
      {
        id: '2.3', titulo: 'Recurso, formulario y agenda',
        resumen: 'Lo que prometen los CTA tiene que existir: el recurso (plantilla, guía o clase), la landing con su micro VSL si el funnel la usa, el formulario que cualifica (situación, objetivo y capacidad de inversión) y la página de agenda con preguntas filtro, según lo que pida el funnel elegido.',
        haces: 'Dejar listos el recurso, el formulario y la página de agenda de tu funnel.',
        llevas: 'Recurso, formulario y página de agenda listos.',
        usa: ['2.1', '1.1'],
        pide: [
          'Qué recurso va a entregar y qué problema pequeño resuelve.',
          'Qué necesita saber de un lead antes de hablar con él (situación, objetivo, capacidad de inversión).',
          'Qué herramienta usa para la agenda (Calendly, Google Calendar…) y qué huecos ofrece.',
          'Si su funnel lleva landing: qué promete en el titular.',
        ],
        entregable: { titulo: 'Mi recurso, formulario y agenda', formato: 'El índice del recurso con su título, las preguntas del formulario de cualificación (con opciones donde convenga), las preguntas filtro de la página de agenda y, si el funnel usa landing, el titular, el guion del micro VSL (1-2 min) y el texto del botón.' },
      },
      {
        id: '2.4', titulo: 'Conectar y probar',
        resumen: 'La palabra clave dispara un DM automático (ManyChat) que entrega el recurso al instante; quien deja el formulario recibe una llamada en menos de 5 minutos, con seguimiento de 7 días si no contesta. Se recorre el funnel de punta a punta con un contacto de prueba y se fija la métrica de cada paso: visionado, respuesta y agenda.',
        haces: 'Conectar la automatización y recorrer tu funnel de punta a punta con un contacto de prueba.',
        llevas: 'Tu funnel probado de punta a punta.',
        usa: ['2.1', '2.3'],
        pide: [
          'Qué palabra clave va a usar y qué dirá el DM automático.',
          'Quién llama a los formularios en menos de 5 minutos y desde dónde.',
          'Qué falló o qué tardó en la prueba de punta a punta.',
        ],
        entregable: { titulo: 'Mi funnel conectado', formato: 'La palabra clave y el texto del DM automático, el guion de la llamada de los 5 minutos, la secuencia de seguimiento de 7 días (día y mensaje), el checklist de la prueba de punta a punta y la tabla de métricas por paso (visionado, respuesta, agenda) con dónde se mide cada una.' },
      },
    ],
  },
  {
    n: 3, titulo: 'Atracción', lema: 'Instagram y YouTube de nicho',
    hito: '4 semanas seguidas cumpliendo el calendario y los primeros mensajes entrantes desde el contenido.',
    clases: [
      {
        id: '3.1', titulo: 'Estrategia de contenido',
        resumen: 'Las conversaciones llegan por dos vías: el alumno sale a buscarlas (fase 4) y el contenido las atrae. Siempre contenido de nicho, nunca viral: a un servicio high ticket le sirven pocas personas con el problema y el presupuesto. La estrategia es un mensaje propio (el enemigo, lo viejo frente a lo nuevo, un mecanismo con nombre), tres pilares (nicho, autoridad y valor) y ángulos sacados de lo que el cliente ideal dice en las conversaciones.',
        haces: 'Escribir tu estrategia: mensaje, pilares y 20 ángulos.',
        llevas: 'Tu documento de estrategia con mensaje, pilares y 20 ángulos.',
        usa: ['1.1', '1.4', '1.5'],
        pide: [
          'Contra qué está: la forma vieja de resolver el problema que él rechaza.',
          'Cómo se llama (o cómo podría llamarse) su mecanismo.',
          'Qué frases literales oye a sus clientes o prospectos.',
          'Qué temas domina mejor que nadie de su sector.',
        ],
        entregable: { titulo: 'Mi estrategia de contenido', formato: 'El mensaje propio (el enemigo, lo viejo frente a lo nuevo, el mecanismo con nombre), los tres pilares (nicho, autoridad y valor) explicados en dos líneas cada uno y 20 ángulos de contenido numerados, cada uno con el pilar al que pertenece.' },
      },
      {
        id: '3.2', titulo: 'El perfil como landing',
        resumen: 'El perfil es la primera landing que ve un prospecto: foto con la cara visible; bio con el resultado, a quién ayuda y un CTA con palabra clave; destacados de oferta, casos y quién soy; y tres publicaciones fijadas con prueba.',
        haces: 'Optimizar tu perfil de Instagram para que convierta.',
        llevas: 'Tu perfil optimizado.',
        usa: ['1.4', '2.1', '2.4'],
        pide: [
          'Su bio actual y su nombre de perfil.',
          'Qué casos, testimonios o pruebas puede fijar.',
          'Qué historias puede guardar en los destacados de oferta, casos y quién soy.',
        ],
        entregable: { titulo: 'Mi perfil optimizado', formato: 'Nombre de perfil, bio (máximo 150 caracteres) con resultado, a quién ayuda y CTA con la palabra clave, el contenido de cada destacado (oferta, casos, quién soy) y las tres publicaciones fijadas con su idea y su prueba. Un checklist final de 6 puntos.' },
      },
      {
        id: '3.3', titulo: 'Reels que atraen',
        resumen: 'Los reels traen gente nueva y casi todo el trabajo va al gancho de los tres primeros segundos. Estructura: gancho, problema específico, solución (el qué, no el cómo), prueba y CTA con un recurso. Ritmo: de 4 a 7 reels y 2 carruseles por semana, guionizados con IA.',
        haces: 'Escribir tu banco de ganchos y publicar tus primeros 8 reels.',
        llevas: 'Un banco de 20 ganchos y los primeros 8 reels publicados.',
        usa: ['3.1', '2.4'],
        pide: [
          'Qué ángulos de su estrategia quiere convertir primero en reels.',
          'Cuántos reels puede grabar a la semana de forma realista.',
          'Qué recurso o palabra clave va en el CTA de los reels.',
        ],
        entregable: { titulo: 'Mis ganchos y reels', formato: '20 ganchos numerados (máximo 12 palabras cada uno) y 8 guiones de reel con la estructura gancho → problema específico → solución (el qué, no el cómo) → prueba → CTA con la palabra clave. Cada guion, de 30 a 45 segundos dichos en voz alta.' },
      },
      {
        id: '3.4', titulo: 'Historias que venden',
        resumen: 'Las historias convierten a quien ya te sigue. Cada semana se alternan tres secuencias: hand raiser (un resultado, cómo se logró y un recurso para quien responde), invitación directa (clientes, programa y pregunta) y conexión sin CTA.',
        haces: 'Montar tu plantilla semanal de secuencias y publicar la primera semana.',
        llevas: 'Tu plantilla semanal de secuencias y la primera semana publicada.',
        usa: ['3.1', '1.5'],
        pide: [
          'Qué resultado reciente (suyo o de un cliente) puede contar esta semana.',
          'Qué recurso ofrece a quien responda a la secuencia hand raiser.',
          'Qué parte de su día o de su historia le apetece enseñar en la de conexión.',
        ],
        entregable: { titulo: 'Mis secuencias de historias', formato: 'La plantilla semanal (qué día va cada secuencia) y las tres secuencias de esta semana historia a historia: hand raiser (resultado, cómo se logró, recurso para quien responde), invitación directa (clientes, programa, pregunta) y conexión sin CTA. Cada historia con su texto en pantalla y lo que se ve.' },
      },
      {
        id: '3.5', titulo: 'YouTube: autoridad que vende sola',
        resumen: 'Desde la semana 4, un vídeo largo por semana (o cada dos si no da el tiempo). Ideas validadas: vídeos que multiplican la media de su canal, copiando la estructura y no el tema. Título y miniatura antes del guion, un caso real dentro y una sola llamada a la acción al final. Cada vídeo se trocea en 3 a 5 reels.',
        haces: 'Montar tu banco de ideas validadas y publicar tu primer vídeo largo.',
        llevas: 'Un banco de 6 ideas validadas y el primer vídeo publicado.',
        usa: ['3.1', '2.1'],
        pide: [
          'Qué canales de su nicho sigue y qué vídeos suyos han multiplicado su media.',
          'Qué caso real puede contar en el primer vídeo.',
          'Cada cuánto puede publicar un vídeo largo.',
        ],
        entregable: { titulo: 'Mis ideas de YouTube', formato: '6 ideas validadas, cada una con: el vídeo de referencia y por qué funcionó, el título, la idea de miniatura y el caso real que meterá. Después, la escaleta del primer vídeo (gancho, bloques, caso, CTA único al final) y los 3-5 reels que saldrán de él.' },
      },
      {
        id: '3.6', titulo: 'Sistema semanal y medición',
        resumen: 'Un día de grabación por lotes y un calendario de 4 semanas. Cada pieza lleva el CTA del funnel de la fase 2 y una etiqueta propia. Se mide en mensajes, llamadas y clientes por pieza, no en likes.',
        haces: 'Montar tu calendario de 4 semanas, la automatización y tu tablero de contenido.',
        llevas: 'Calendario, automatización activa y tablero de contenido.',
        usa: ['3.3', '3.4', '3.5', '2.4'],
        pide: [
          'Qué día de la semana va a grabar por lotes y cuántas horas.',
          'Dónde lleva el calendario y dónde apunta las métricas.',
          'Qué piezas ha publicado ya y qué le han traído (mensajes, llamadas).',
        ],
        entregable: { titulo: 'Mi sistema de contenido', formato: 'El día de grabación por lotes, el calendario de 4 semanas (día, formato, ángulo, CTA y etiqueta de cada pieza) y las columnas del tablero de contenido: pieza, etiqueta, fecha, mensajes, llamadas y clientes.' },
      },
    ],
  },
  {
    n: 4, titulo: 'Conversaciones', lema: 'Buscar, atender y agendar a diario',
    hito: '20 conversaciones nuevas al día durante 2 semanas seguidas y las primeras llamadas en agenda.',
    clases: [
      {
        id: '4.1', titulo: 'Mercado cálido primero',
        resumen: 'El corazón del programa son 20 conversaciones nuevas al día entre las que se buscan y las que llegan, 5 días por semana, con seguimiento hasta que la llamada queda en agenda. Se empieza por el mercado cálido: contactos, antiguos clientes y red profesional, con un mensaje de reactivación que no vende. Es la vía más corta a las primeras llamadas y a los primeros casos.',
        haces: 'Escribir a 50 contactos cálidos con un mensaje de reactivación que no vende.',
        llevas: '50 contactos cálidos escritos.',
        usa: ['1.1', '1.5'],
        pide: [
          'Quiénes forman su mercado cálido: contactos, antiguos clientes, red profesional.',
          'Cuánto hace que no habla con ellos y por dónde suele hacerlo.',
          'Qué le da miedo de escribirles (si le frena, que vea la clase M.4, Vender sin miedo).',
        ],
        entregable: { titulo: 'Mi mercado cálido', formato: 'Tres versiones del mensaje de reactivación (antiguo cliente, contacto personal, red profesional), cortas y sin vender, y la plantilla de la lista: nombre, relación, canal, fecha de envío, respuesta y siguiente paso. Meta: 50 contactos escritos.' },
      },
      {
        id: '4.2', titulo: 'Encuentra a tus prospectos',
        resumen: 'Búsqueda por nicho, perfiles sugeridos de referentes y grupos del sector; seguidores extraídos y filtrados con IA por palabras de la bio.',
        haces: 'Montar tu lista de 200 prospectos que encajan.',
        llevas: 'Una lista de 200 prospectos que encajan.',
        usa: ['1.1', '1.2'],
        pide: [
          'Qué palabras de la bio delatan a su cliente ideal.',
          'Qué referentes, hashtags o grupos sigue su cliente ideal.',
          'Qué señales lo descartan (tamaño, sector, ubicación).',
        ],
        entregable: { titulo: 'Mi lista de prospectos', formato: 'Las fuentes de búsqueda (nicho, referentes, grupos), las palabras clave de la bio que sí y las que descartan, y las columnas de la hoja de prospectos: usuario, fuente, encaje (1-3), fecha del primer mensaje, estado, próximo paso y fecha. Meta: 200 prospectos que encajan.' },
      },
      {
        id: '4.3', titulo: 'El primer mensaje',
        resumen: 'Personal, corto y sin vender: nombre, una observación concreta de su perfil, un hueco honesto, una insinuación de valor y una pregunta abierta. Alternativa: vídeo o audio de 20 segundos pidiendo permiso para enseñarle algo. Respeta los límites diarios de cada plataforma.',
        haces: 'Escribir dos guiones de primer mensaje y probarlos: unos por la mañana y otros por la tarde.',
        llevas: 'Dos guiones probados, cada uno con su tasa de respuesta.',
        usa: ['1.1', '1.4', '1.5', '4.2', '0.2'],
        pide: [
          'Dos o tres perfiles reales de su lista para escribir ejemplos sobre ellos.',
          'Qué hueco honesto puede señalar sin ofender.',
          'Cuántos mensajes puede mandar al día según su número de la 0.2.',
        ],
        entregable: { titulo: 'Mis guiones de primer mensaje', formato: 'Guion A y guion B con la estructura nombre → observación concreta → hueco honesto → insinuación de valor → pregunta abierta; la alternativa en vídeo o audio de 20 segundos; tres ejemplos reales escritos; el reto diario (cuántos por la mañana y cuántos por la tarde, sacados de su número) y cómo apuntar la tasa de respuesta de cada guion.' },
      },
      {
        id: '4.4', titulo: 'Atender lo que llega',
        resumen: 'Escribir a cada nuevo seguidor y responder en el día a quien comenta, contesta una historia o envía la palabra clave, con la misma cualificación que en frío.',
        haces: 'Montar tu rutina diaria de bandeja de entrada.',
        llevas: 'Tu rutina diaria de bandeja de entrada.',
        usa: ['4.3', '2.4'],
        pide: [
          'Por dónde le llegan hoy mensajes (seguidores, comentarios, historias, palabra clave).',
          'A qué hora puede revisar la bandeja cada día.',
          'Cómo responde ahora y qué se le queda sin contestar.',
        ],
        entregable: { titulo: 'Mi rutina de bandeja de entrada', formato: 'La rutina diaria (hora y orden), un mensaje de bienvenida para nuevos seguidores, respuestas tipo para comentario, respuesta a historia y palabra clave, y las preguntas de cualificación que usa en todos los casos.' },
      },
      {
        id: '4.5', titulo: 'De la conversación a la llamada',
        resumen: 'Cualificar con tres preguntas (situación, objetivo, capacidad de inversión), enviar el activo del funnel (VSL chat o vídeo) y, cuando responde, el enlace de agenda. La mayoría de llamadas se pierden por no insistir: hasta 7 seguimientos espaciados, con notas de voz y algún meme del nicho.',
        haces: 'Escribir tu guion de cualificación y tu cadena de seguimiento.',
        llevas: 'Tu guion de cualificación y tu cadena de seguimiento.',
        usa: ['4.3', '2.2', '2.3'],
        pide: [
          'Cómo pregunta hoy por la capacidad de inversión (o si no lo pregunta).',
          'En qué punto se le quedan las conversaciones.',
          'Qué tono usa en los seguimientos y qué le parece demasiado insistente.',
        ],
        entregable: { titulo: 'Cualificación y seguimiento', formato: 'Las tres preguntas de cualificación con su orden y su transición, el mensaje con el activo del funnel, el mensaje con el enlace de agenda y la cadena de 7 seguimientos (día y texto, marcando cuáles van en nota de voz).' },
      },
    ],
  },
  {
    n: 5, titulo: 'Llamada y cierre', lema: 'Diagnóstico, objeciones y cobro',
    hito: 'Primer cliente cobrado antes de la semana 8.',
    clases: [
      {
        id: '5.1', titulo: 'La llamada de diagnóstico',
        resumen: 'Convertir llamadas en clientes con una estructura fija que se puede medir y mejorar cada semana. Situación actual, situación deseada, obstáculos y coste de no hacer nada, con preguntas que dejan al prospecto ver su propio problema. Después, el roadmap MVP como puente y el precio sin rodeos.',
        haces: 'Escribir tu guion de llamada de diagnóstico.',
        llevas: 'Tu guion de llamada propio.',
        usa: ['1.5', '1.6', '1.7'],
        pide: [
          'Cómo hace hoy las llamadas y dónde se le atascan.',
          'Qué preguntas le funcionan para que el prospecto vea su problema.',
          'Cómo presenta ahora el precio.',
        ],
        entregable: { titulo: 'Mi guion de llamada', formato: 'Guion por fases con tiempos: apertura y marco, situación actual, situación deseada, obstáculos, coste de no hacer nada, presentación del roadmap MVP como puente, precio sin rodeos y cierre. Con las preguntas literales de cada fase y qué escuchar en cada respuesta.' },
      },
      {
        id: '5.2', titulo: 'Objeciones y cobro',
        resumen: '«Lo tengo que pensar», «no tengo el dinero», «lo hablo con mi pareja»: aislar, preguntar y reencuadrar sin presionar. Enlace de pago listo y plan de pagos interno.',
        haces: 'Preparar la respuesta a tus 5 objeciones más repetidas y dejar listo el cobro.',
        llevas: 'Las 5 objeciones más repetidas con su respuesta.',
        usa: ['5.1', '1.7'],
        pide: [
          'Qué objeciones oye más (o teme más) en sus llamadas.',
          'Cómo cobra: enlace de pago, transferencia, plan de pagos.',
          'Qué ha respondido otras veces y qué pasó.',
        ],
        entregable: { titulo: 'Mis objeciones y cobro', formato: 'Las 5 objeciones, cada una con: qué suele esconder, cómo aislarla, la pregunta que hacer y el reencuadre, sin presionar. Después, cómo se cobra en la misma llamada: enlace de pago y plan de pagos interno.' },
      },
      {
        id: '5.3', titulo: 'Que se presente a la llamada',
        resumen: 'Confirmación el día antes y el mismo día, y una página o vídeo corto previo con quién eres, qué va a pasar en la llamada y un caso.',
        haces: 'Montar tu secuencia de confirmación y tu pre-llamada.',
        llevas: 'Tu secuencia de confirmación y pre-llamada.',
        usa: ['2.3', '5.1'],
        pide: [
          'Cuántas llamadas agendadas se le caen hoy.',
          'Por dónde confirma (WhatsApp, correo, DM).',
          'Qué caso puede enseñar antes de la llamada.',
        ],
        entregable: { titulo: 'Mi confirmación y pre-llamada', formato: 'El mensaje de confirmación del día antes y el del mismo día, y el guion de la página o vídeo corto previo: quién eres, qué va a pasar en la llamada y un caso.' },
      },
      {
        id: '5.4', titulo: 'Mejora cada llamada con IA',
        resumen: 'Grabar la llamada y subirla a una app de análisis con IA, que señala dónde se perdió la venta y qué cambiar. Seguimiento de quien no cerró.',
        haces: 'Revisar tus llamadas de la semana y medir tu tasa de cierre.',
        llevas: 'Tu revisión semanal de llamadas y tu tasa de cierre medida.',
        usa: ['5.1', '5.2'],
        pide: [
          'Cuántas llamadas ha hecho esta semana y cuántas cerró.',
          'La transcripción o el resumen de una llamada que no cerró (puede pegarla aquí).',
          'Qué hace con quien no cerró.',
        ],
        entregable: { titulo: 'Revisión semanal de llamadas', formato: 'Llamadas hechas, cierres y tasa de cierre; por cada llamada perdida, en qué fase se perdió y qué cambiar; la mejora de la semana (una sola) y el seguimiento a quien no cerró.' },
      },
    ],
  },
  {
    n: 6, titulo: 'Entrega', lema: 'Onboarding 48 h, entrega y testimonios',
    hito: 'Primer caso de éxito documentado y publicado.',
    clases: [
      {
        id: '6.1', titulo: 'Onboarding en 48 horas',
        resumen: 'Cada cliente tiene que acabar en un resultado, un testimonio y, si encaja, una renovación o un referido. El cliente decide si acertó en las primeras 48 horas: en ese plazo, contrato (servicio, plazo, condiciones de la garantía y permiso para usar su caso), factura, acceso al canal y primera llamada con un plan para esa misma semana.',
        haces: 'Montar tu checklist de onboarding de 48 horas.',
        llevas: 'Tu checklist de onboarding.',
        usa: ['1.5', '1.6'],
        pide: [
          'Qué pasa hoy cuando alguien paga.',
          'Qué canal usa con sus clientes (WhatsApp, Slack, Telegram…).',
          'Qué tiene que llevarse el cliente de la primera llamada.',
        ],
        entregable: { titulo: 'Mi onboarding de 48 horas', formato: 'El checklist con plazo de cada paso (contrato con servicio, plazo, condiciones de la garantía y permiso para usar su caso; factura; acceso al canal; primera llamada), el mensaje de bienvenida y el guion de la primera llamada con el plan de esa semana.' },
      },
      {
        id: '6.2', titulo: 'Entregar con el roadmap',
        resumen: 'Llamadas con cadencia fija, chat directo y el roadmap siempre visible. Cada solución que se repite se graba o se guarda: es el futuro producto.',
        haces: 'Montar tu biblioteca de respuestas y grabaciones.',
        llevas: 'Tu biblioteca de respuestas y grabaciones.',
        usa: ['1.6', '6.1'],
        pide: [
          'Con qué cadencia hace las llamadas con cada cliente.',
          'Qué preguntas o problemas se le repiten entre clientes.',
          'Dónde guarda hoy lo que explica.',
        ],
        entregable: { titulo: 'Mi biblioteca de entrega', formato: 'La cadencia de entrega (llamadas, chat, revisión del roadmap) y la biblioteca: cada pregunta o problema repetido con su respuesta o la grabación que hay que hacer, ordenado por la fase del roadmap a la que pertenece.' },
      },
      {
        id: '6.3', titulo: 'Testimonios, renovación y referidos',
        resumen: 'Pedir el testimonio en el momento de la victoria, grabarlo con un guion de antes y después, y convertirlo en contenido. Ofrecer la renovación cuando llega el resultado y pedir referidos.',
        haces: 'Documentar y publicar tu primer caso de éxito.',
        llevas: 'Tu primer caso de éxito publicado.',
        usa: ['6.1', '3.1'],
        pide: [
          'Qué cliente ha conseguido ya un resultado, aunque sea pequeño.',
          'Cómo estaba antes y cómo está ahora, con cifras si las hay.',
          'Qué le ofrecería para renovar y cómo pediría referidos.',
        ],
        entregable: { titulo: 'Mi primer caso de éxito', formato: 'El guion de la grabación del testimonio (antes, qué hizo, después, para quién lo recomienda), el caso escrito para publicar, dos piezas de contenido que salen de él, el mensaje para ofrecer la renovación y el mensaje para pedir referidos.' },
      },
    ],
  },
  {
    n: 7, titulo: 'Recurrencia', lema: 'Ciclos mensuales, productizar y medir',
    hito: '2 ventas al mes durante 2 meses seguidos.',
    clases: [
      {
        id: '7.1', titulo: 'El ciclo de venta mensual',
        resumen: 'Pasar de «cerré un cliente» a vender cada mes sin depender del ánimo ni de un mes bueno. Tres semanas de venta privada (contenido de valor, hand raisers y conversaciones) y una de venta pública con un motivo real: subida de precio, un bono nuevo o plazas que de verdad se cierran. Nunca venta pública por desesperación en un mes flojo.',
        haces: 'Diseñar el calendario mensual de tu ciclo de venta.',
        llevas: 'El calendario mensual del ciclo.',
        usa: ['3.4', '1.5'],
        pide: [
          'Cómo vende hoy mes a mes y qué meses le han ido peor.',
          'Qué motivo real puede usar en la próxima semana de venta pública.',
          'Cuántas plazas puede atender de verdad.',
        ],
        entregable: { titulo: 'Mi ciclo de venta mensual', formato: 'El calendario del mes semana a semana: tres semanas de venta privada (contenido de valor, hand raisers, conversaciones) y una de venta pública con su motivo real, las piezas de cada semana y la regla: nunca venta pública por desesperación.' },
      },
      {
        id: '7.2', titulo: 'Productizar',
        resumen: 'Cuando ya hay de 3 a 5 clientes con el mismo recorrido, se pasa de oferta personalizada a una sola oferta por capas: material grabado, llamada grupal y acceso directo. Las clases se alojan en un aula privada.',
        haces: 'Convertir tu servicio en una oferta productizada y montar el aula.',
        llevas: 'Tu oferta productizada y el aula montada.',
        usa: ['1.5', '1.6', '6.2'],
        pide: [
          'Cuántos clientes ha tenido y qué recorrido se repite entre ellos.',
          'Qué de lo que hace puede grabarse una vez y servir para todos.',
          'Qué tiene que seguir haciendo en directo.',
        ],
        entregable: { titulo: 'Mi oferta productizada', formato: 'La oferta por capas (material grabado, llamada grupal, acceso directo) con qué entra en cada una, el índice del aula privada por módulos (sacado de la biblioteca de la 6.2) y qué cambia en el precio y en la promesa respecto a la oferta personalizada.' },
      },
      {
        id: '7.3', titulo: 'La revisión mensual',
        resumen: 'Si bajan las ventas, se revisa por capas y en orden: conversaciones, agenda, asistencia, cierre y entrega. En la entrega se vigilan los reembolsos (por debajo del 5 %) y la tasa de éxito (por encima del 30 % en acompañamiento guiado).',
        haces: 'Hacer tu revisión del mes por capas y elegir una sola mejora.',
        llevas: 'Tu revisión escrita y una sola mejora para el mes.',
        usa: ['0.2', '0.3'],
        pide: [
          'Los totales del mes de su hoja de seguimiento: mensajes, conversaciones, llamadas agendadas, llamadas hechas, ventas y facturación.',
          'Reembolsos del mes y cuántos clientes han conseguido el resultado.',
          'Qué cree que ha fallado.',
        ],
        entregable: { titulo: 'Mi revisión mensual', formato: 'Una tabla por capas en orden (conversaciones, agenda, asistencia, cierre, entrega) con la cifra del mes, la tasa y si está sana; reembolsos (sano por debajo del 5 %) y tasa de éxito (sana por encima del 30 %); la primera capa que falla, y una sola mejora para el mes que viene.' },
      },
    ],
  },
  {
    n: 8, titulo: 'Escala', lema: 'Ticket, funnel con casos, setter y ads',
    hito: '10.000 € facturados en un mes, y repetido el mes siguiente.',
    clases: [
      {
        id: '8.1', titulo: 'Subir el ticket',
        resumen: 'Con casos y un proceso que cierra igual cada vez, se suben las dos palancas: el ticket y el volumen que ya no depende solo del alumno. Con 3 a 5 casos y la oferta productizada, el precio pasa a 3.000-4.000 €. El precio sube con la prueba, no con el ánimo.',
        haces: 'Fijar tu nuevo precio y probarlo en llamadas.',
        llevas: 'Tu oferta y tu precio nuevos, probados en llamadas.',
        usa: ['1.7', '7.2', '6.3'],
        pide: [
          'Cuántos casos documentados tiene y con qué resultados.',
          'Cuál es su precio actual y su tasa de cierre.',
          'Qué añade la oferta productizada que justifique el nuevo precio.',
        ],
        entregable: { titulo: 'Mi nuevo precio', formato: 'El precio nuevo y el plan de pagos, los casos que lo respaldan, cómo cambia la presentación del precio en la llamada y cómo va a medir la prueba (llamadas, cierres y tasa con el precio nuevo frente al anterior).' },
      },
      {
        id: '8.2', titulo: 'Rehacer el funnel con casos',
        resumen: 'Con casos propios y cifras, se regraba el activo de conversión del funnel y, si el alumno empezó todo por chat, se añade la capa de YouTube.',
        haces: 'Regrabar tu activo de conversión con tus casos.',
        llevas: 'Tu activo regrabado y su conversión comparada con la anterior.',
        usa: ['2.1', '2.2', '6.3'],
        pide: [
          'Qué casos propios y cifras puede enseñar ahora.',
          'Cómo convierte hoy su activo (visionados, agendas).',
          'Si empezó por chat: si está listo para añadir YouTube.',
        ],
        entregable: { titulo: 'Mi activo de conversión con casos', formato: 'El guion del activo regrabado con los casos propios en su sitio, qué cambia respecto a la versión anterior y la tabla para comparar la conversión (antes y después). Si toca, el plan para añadir la capa de YouTube.' },
      },
      {
        id: '8.3', titulo: 'Tu primer setter',
        resumen: 'Tras 10 cierres con el mismo proceso: SOP del setting, formulario de contratación con filtro, pago por comisión y un parte diario que alimenta el tablero.',
        haces: 'Escribir el SOP del setting y contratar a tu primer setter.',
        llevas: 'Tu setter activo y medido.',
        usa: ['4.3', '4.5', '0.3'],
        pide: [
          'Cuántos cierres lleva con el mismo proceso.',
          'Qué partes de las conversaciones puede hacer otra persona.',
          'Qué comisión puede pagar por llamada agendada o por venta.',
        ],
        entregable: { titulo: 'Mi setter', formato: 'El SOP del setting paso a paso (con los guiones de las fases 4 y 5), el formulario de contratación con sus preguntas filtro, el esquema de pago por comisión y el parte diario del setter (mensajes, conversaciones, llamadas agendadas) que alimenta su hoja de seguimiento.' },
      },
      {
        id: '8.4', titulo: 'Anuncios que amplifican',
        resumen: 'Follow me ads sobre un reel que ya trae prospectos orgánicos, con 50 € al día. Los anuncios amplifican lo que funciona; no arreglan lo que no.',
        haces: 'Lanzar tu primera campaña sobre un reel que ya funciona y medir el coste por conversación.',
        llevas: 'Una campaña activa con coste por conversación medido.',
        usa: ['3.3', '3.6'],
        pide: [
          'Qué reel le ha traído más prospectos orgánicos.',
          'Cuánto puede invertir al mes en anuncios.',
          'Cuánto le cuesta hoy una conversación (si lo sabe).',
        ],
        entregable: { titulo: 'Mi campaña de anuncios', formato: 'El reel elegido y por qué, la configuración de la campaña (objetivo, público, 50 € al día), cómo se mide el coste por conversación y el umbral a partir del cual se pausa o se escala.' },
      },
    ],
  },
  // Mentalidad: módulo transversal del índice. M.1, M.2 y M.3 se ven en la
  // semana 1; M.4 antes de la fase 4 y M.5 en la semana 4. No entra en
  // «te toca» (lo marca el recorrido 0-8): se abre cuando hace falta.
  {
    n: 'M', titulo: 'Mentalidad', lema: 'Acompaña todo el recorrido', transversal: true,
    hito: 'Los cinco entregables en el manual del negocio.',
    clases: [
      {
        id: 'M.1', titulo: 'Por qué te boicoteas', cuando: 'Semana 1',
        resumen: 'El cerebro busca seguridad y ahorrar energía: la procrastinación es huir de una emoción, no un problema de agenda. Los patrones del experto: formarse en vez de vender, pulir sin lanzar, bajar el precio por miedo y esperar al perfil perfecto.',
        haces: 'Detectar tus tres patrones de autosabotaje y escribir qué harás cuando aparezcan.',
        llevas: 'Tu mapa de autosabotaje con su plan «si pasa X, hago Y».',
        pide: [
          'Qué tarea importante lleva tiempo aplazando y qué hace en su lugar.',
          'Cuál de los patrones reconoce: formarse en vez de vender, pulir sin lanzar, bajar el precio por miedo, esperar al perfil perfecto.',
          'Qué siente justo antes de aplazar (miedo a qué, vergüenza de qué).',
        ],
        entregable: { titulo: 'Mi mapa de autosabotaje', formato: 'Sus 3 patrones de autosabotaje, cada uno con: cómo aparece (la señal concreta), qué emoción esconde y su plan «si pasa X, hago Y» con una acción de menos de 5 minutos.' },
      },
      {
        id: 'M.2', titulo: 'Disciplina: sistemas, no fuerza de voluntad', cuando: 'Semana 1',
        resumen: 'La motivación llega después de actuar. Lo que sostiene el ritmo es un sistema: un hueco fijo, un entorno que lo pone fácil, un mínimo diario que nunca se rompe y la regla de no fallar dos días seguidos.',
        haces: 'Fijar tu mínimo diario innegociable y empezar tu racha.',
        llevas: 'Tu mínimo diario innegociable y la columna de racha en tu hoja.',
        usa: ['0.3'],
        pide: [
          'Cuál es la acción mínima que, hecha cada día, le acerca a su número (por pequeña que sea).',
          'Qué en su entorno le distrae o le frena y cómo lo va a quitar.',
          'Qué hará el día que no le apetezca nada.',
        ],
        entregable: { titulo: 'Mi mínimo diario', formato: 'El mínimo diario innegociable en una frase, el hueco fijo en el que va, los cambios de entorno, la regla de no fallar dos días seguidos y la columna de racha para su hoja de seguimiento (fecha, hecho sí/no, racha).' },
      },
      {
        id: 'M.3', titulo: 'De experto a empresario', cuando: 'Semana 1',
        resumen: 'Pasar de «soy bueno en mi oficio» a «tengo un negocio que vende mi oficio» y actuar hoy como quien ya factura 10.000 €. La ley de la asunción, traducida siempre a conducta, junto al obstáculo principal y su plan.',
        haces: 'Escribir la carta de tu yo del mes 12 y sacar de ella tres conductas diarias.',
        llevas: 'Tu carta desde el mes 12, en presente, con 3 conductas diarias que empiezas hoy.',
        usa: ['0.1'],
        pide: [
          'Cómo es un día suyo cuando ya factura su objetivo: qué hace, qué ya no hace.',
          'Qué decisiones tomaría hoy esa persona que él todavía no toma.',
          'Cuál es su obstáculo principal y qué haría con él la versión del mes 12.',
        ],
        entregable: { titulo: 'Carta desde el mes 12', formato: 'Una carta en primera persona y en presente, escrita desde el mes 12 con el objetivo cumplido (máximo 250 palabras), y debajo: las 3 conductas diarias que empieza hoy, el obstáculo principal y su plan.' },
      },
      {
        id: 'M.4', titulo: 'Vender sin miedo', cuando: 'Antes de la fase 4',
        resumen: 'El miedo a molestar, al rechazo y a cobrar caro. Vender es ayudar a alguien a decidir: quien no ofrece su ayuda deja a la otra persona con el problema.',
        haces: 'Escribir a 10 personas de tu mercado cálido en 48 horas y decir tu precio en voz alta.',
        llevas: '10 mensajes enviados, lo que temías frente a lo que pasó y tu precio dicho en voz alta.',
        usa: ['1.7'],
        pide: [
          'Qué teme exactamente que pase si escribe o si dice su precio.',
          'A qué 10 personas de su mercado cálido puede escribir.',
          'Cómo dice hoy su precio (y si le tiembla la voz).',
        ],
        entregable: { titulo: 'Vender sin miedo', formato: 'El mensaje para las 10 personas del mercado cálido, una tabla de dos columnas «lo que temía / lo que pasó» para rellenar en las 48 horas, y la frase exacta con la que dirá su precio en voz alta (para grabarla en un audio).' },
      },
      {
        id: 'M.5', titulo: 'El valle', cuando: 'Semana 4',
        resumen: 'Entre las semanas 3 y 8 se trabaja sin ver ventas, y es cuando más alumnos abandonan. Hay indicadores que sí muestran progreso antes de la primera venta.',
        haces: 'Preparar tu plan del valle para no tirar la toalla.',
        llevas: 'Tu plan del valle con la proyección, tus indicadores y tu compañero de aviso.',
        usa: ['0.2'],
        pide: [
          'En qué semana está y qué ha hecho hasta ahora (mensajes, conversaciones, llamadas).',
          'Qué le haría tirar la toalla.',
          'A quién de la comunidad puede avisar antes de abandonar.',
        ],
        entregable: { titulo: 'Mi plan del valle', formato: 'La proyección semana a semana hasta la 8 con el valle marcado, los indicadores de progreso que sí puede medir ya (mensajes, respuestas, conversaciones, llamadas) con su cifra de hoy y su meta, y el compañero al que avisará antes de tirar la toalla y qué le dirá.' },
      },
    ],
  },
]

export const CLASES = FASES.flatMap(f => f.clases.map(c => ({ ...c, fase: f.n, transversal: Boolean(f.transversal) })))
export const claseDe = (id) => CLASES.find(c => c.id === id) || null
// La siguiente dentro de su recorrido: de 8.4 no se salta a Mentalidad.
export const siguienteDe = (id) => {
  const i = CLASES.findIndex(c => c.id === id)
  const sig = i >= 0 ? CLASES[i + 1] || null : null
  return sig && sig.transversal === CLASES[i].transversal ? sig : null
}
// «Fase 3 · Atracción» o, para el módulo transversal, «Mentalidad».
export const nombreFase = (f) => f ? (f.transversal ? f.titulo : `Fase ${f.n} · ${f.titulo}`) : ''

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
  const toca = CLASES.find(c => !c.transversal && !clases[c.id]?.hecha) || null
  const porFase = FASES.map(f => ({
    n: f.n, total: f.clases.length, hechas: f.clases.filter(c => clases[c.id]?.hecha).length,
  }))
  return { hechas: hechas.length, total: CLASES.length, toca, porFase }
}
