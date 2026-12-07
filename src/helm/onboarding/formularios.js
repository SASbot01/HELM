// HELM — los formularios de Onboarding cuyas respuestas van DIRECTAS a la
// Biblioteca (helm_library), en contexto: lo que la IA del perfil lee siempre.
//
// Cada uno sale en Onboarding › Formularios. Al guardarlo se crea (o se
// actualiza) un documento de la Biblioteca con el título del formulario y las
// respuestas en texto, con las etiquetas `onboarding` y `onboarding:<key>`.
// Además, al generar la Biblia (api/onboarding.js, action=generate) estos
// documentos entran en el dossier, así que llegan a todos los agentes que leen
// la Biblia (setter, guionista, portadas, trial reels, noticias…).
//
// Son cinco y van en orden (7-dic-2026): De dónde partes → Qué vas a vender →
// Tu cliente ideal → Tu oferta → Tu estrategia de contenido. El cliente ideal
// y la oferta (6-dic) salen de cinco vídeos que pasó Alex: Lorenzo Self
// Publish y Wilson Acero, y tres resúmenes de «$100M Offers» de Alex Hormozi
// (estudio en ~/code/onboarding-oferta-avatar). Los otros tres se añadieron
// al preparar la primera sesión de un alumno de HELM Academy: los dos
// formularios daban por hecho que el alumno ya sabe qué vende y a quién.
//
// Formato:
//   {
//     key, titulo, desc, minutos,
//     secciones: [{ titulo, desc, preguntas: [pregunta…] }],
//   }
//   pregunta = {
//     key, label, tipo, ayuda?, ejemplo?, opciones?,
//     desdeAlta?: 'clave'          // se rellena con esa respuesta del Alta si está vacía
//     desde?: { form, key }        // o con la de otro formulario de aquí
//     ia?: 'instrucción'           // tipo 'ia': lo que se le pide al modelo (solo lo lee el servidor)
//   }
// Tipos: 'linea' (una línea), 'texto' (varias líneas), 'opciones' (elegir una),
// 'varias' (elegir varias), 'escala' (del 1 al 5) e 'ia' (texto que propone la IA
// y el cliente corrige). Las respuestas se guardan como texto plano (aTexto) y
// se leen de vuelta con deTexto; el título de cada apartado es la `label`, así
// que cambiar una `label` deja sin leer la respuesta guardada con la anterior.
//
// Módulo de datos puro (sin React): lo importa también el servidor.

const SEP = ' · '

// Las tres opciones del formulario «Qué vas a vender»: las mismas preguntas
// para cada una, con la etiqueta numerada (deTexto lee por etiqueta y cada
// una tiene que ser distinta).
const opcionFoco = (n) => ([
  {
    key: `op${n}`, tipo: 'linea',
    label: `Opción ${n}: qué venderías, a quién y a cuánto`,
    ayuda: n === 1 ? 'Una frase: producto o servicio + tipo de cliente + precio aproximado.' : 'Déjala en blanco si solo tienes una o dos opciones.',
    ejemplo: n === 1 ? '«Automatizar la entrada de facturas a gestorías de 3 a 15 empleados · 2.500 € el proyecto»' : '«Agente de WhatsApp para clínicas de fisioterapia · 500 € + 90 €/mes»',
  },
  {
    key: `op${n}_dolor`, tipo: 'escala',
    label: `Opción ${n} · del 1 al 5: ¿cuánto les duele el problema?`,
    ayuda: '1 = es un capricho. 5 = les cuesta dinero o sueño cada semana.',
  },
  {
    key: `op${n}_dinero`, tipo: 'escala',
    label: `Opción ${n} · del 1 al 5: ¿pueden pagarlo sin problema?`,
    ayuda: '1 = les cuesta mucho. 5 = es poco para lo que facturan.',
  },
  {
    key: `op${n}_llegar`, tipo: 'escala',
    label: `Opción ${n} · del 1 al 5: ¿sabes dónde encontrarlos y cómo llegar a ellos?`,
    ayuda: '1 = ni idea. 5 = tengo una lista, un grupo o una asociación donde están todos.',
  },
  {
    key: `op${n}_tu`, tipo: 'escala',
    label: `Opción ${n} · del 1 al 5: ¿tienes ventaja aquí y te ves haciéndolo 2 años?`,
    ayuda: 'Experiencia, contactos, pruebas o algo ya construido, y que no te aburra. 1 = no. 5 = es lo mío.',
  },
  {
    key: `op${n}_entrega`, tipo: 'escala',
    label: `Opción ${n} · del 1 al 5: ¿puedes entregarlo a 10 clientes a la vez sin ahogarte?`,
    ayuda: '1 = cada cliente es un proyecto nuevo desde cero. 5 = casi todo se repite igual.',
  },
])

// ── 1 · De dónde partes ───────────────────────────────────────────────────
// Antes de decidir qué vender hay que saber con qué se cuenta: dinero real,
// clientes reales, tiempo, contactos y lo que frena. Sin esto, el cliente
// ideal y la oferta se escriben para una persona que no existe.
const PARTIDA = {
  key: 'partida',
  titulo: 'De dónde partes',
  desc: 'Tu situación real hoy: lo que vendes, lo que tienes, lo que te frena y a dónde quieres llegar. Es el punto de partida de todo lo demás.',
  minutos: 12,
  secciones: [
    {
      titulo: 'Quién eres',
      desc: 'Tu historia es la mitad de tu ventaja. Cuéntala sin modestia.',
      preguntas: [
        {
          key: 'historia', tipo: 'texto',
          label: 'Tu historia en pocas líneas: de dónde vienes y cómo has llegado hasta aquí.',
          ejemplo: '«10 años de programador industrial y jefe de calidad en fábricas. En 2024 monté mi empresa para llevar lo que hacía en la industria a pymes».',
        },
        {
          key: 'habilidad', tipo: 'texto',
          label: '¿Qué sabes hacer mejor que la mayoría?',
          ayuda: 'Lo que te piden los demás, lo que te sale fácil y a otros les cuesta.',
          ejemplo: '«Ver en una hora dónde pierde tiempo una empresa y montarle el proceso que lo arregla».',
        },
        {
          key: 'por_que', tipo: 'texto',
          label: '¿Por qué haces esto y no otra cosa?',
          ejemplo: '«Porque he visto a empresas tirar horas copiando datos a mano y me parece absurdo».',
        },
      ],
    },
    {
      titulo: 'Dónde estás hoy',
      desc: 'Números reales, no los del mejor mes. Nadie lo va a ver salvo tu IA y tu mentor.',
      preguntas: [
        {
          key: 'facturacion', tipo: 'opciones',
          label: '¿Cuánto has facturado de media al mes en los últimos 3 meses?',
          opciones: ['Nada todavía', 'Menos de 1.000 €', '1.000–3.000 €', '3.000–10.000 €', '10.000–30.000 €', 'Más de 30.000 €'],
        },
        {
          key: 'clientes_hoy', tipo: 'linea',
          label: '¿Cuántos clientes te pagan ahora mismo?',
          ejemplo: '«1, y otros 2 que me pagaron una vez».',
        },
        {
          key: 'vendido', tipo: 'texto',
          label: '¿Qué has vendido en los últimos 12 meses? Qué, a quién, a cuánto y cómo te llegó cada cliente.',
          ayuda: 'Una línea por venta. Si no has vendido nada, dilo: también es un dato.',
          ejemplo: '«Anonimizador de facturas · gestoría de Murcia · 1.200 € · me la presentó un amigo».',
        },
        {
          key: 'mejor_mes', tipo: 'linea',
          label: '¿Cuál ha sido tu mejor mes, cuánto vendiste y de qué?',
          ejemplo: '«Marzo: 6.000 € haciendo de setter para un infoproductor».',
        },
        {
          key: 'origen', tipo: 'varias',
          label: '¿De dónde han venido los clientes que has tenido?',
          opciones: ['Amigos, familia o conocidos', 'Recomendaciones de clientes', 'Redes sin pagar', 'Anuncios', 'Mensajes o llamadas en frío', 'Eventos o en persona', 'Google o mi web', 'Todavía no he tenido'],
        },
      ],
    },
    {
      titulo: 'Con qué cuentas',
      desc: 'Lo que puedes poner de verdad cada semana.',
      preguntas: [
        {
          key: 'horas', tipo: 'opciones',
          label: '¿Cuántas horas a la semana puedes dedicarle al negocio de verdad?',
          opciones: ['Menos de 10', '10–20', '20–30', '30–40', 'Más de 40'],
        },
        {
          key: 'invertir', tipo: 'opciones',
          label: '¿Cuánto puedes invertir al mes (herramientas, anuncios, ayuda)?',
          opciones: ['Nada', 'Menos de 100 €', '100–500 €', '500–1.500 €', 'Más de 1.500 €'],
        },
        {
          key: 'contactos', tipo: 'texto',
          label: '¿A cuántas personas que podrían comprarte o recomendarte puedes escribir mañana?',
          ayuda: 'Antiguos compañeros, clientes, proveedores, grupos, tu agenda, tus seguidores, tu lista de correo. Di cuántos y de dónde.',
          ejemplo: '«Unos 150 contactos del sector industrial en LinkedIn, 40 en el móvil que tienen empresa, 600 seguidores en Instagram».',
        },
        {
          key: 'tengo', tipo: 'texto',
          label: '¿Qué tienes ya hecho que pueda servir?',
          ayuda: 'Productos, plantillas, web, casos, contenido, un CRM, procesos escritos.',
          ejemplo: '«Una web con formulario, 30 automatizaciones hechas, un CRM propio y los procesos por escrito».',
        },
        {
          key: 'equipo_hoy', tipo: 'linea',
          label: '¿Trabajas solo o te ayuda alguien? ¿En qué?',
          ejemplo: '«Solo yo. Un amigo me hace los diseños a veces».',
        },
      ],
    },
    {
      titulo: 'Lo que te frena',
      desc: 'Lo que no se nombra no se arregla. Aquí no hay respuestas malas.',
      preguntas: [
        {
          key: 'intentado', tipo: 'texto',
          label: '¿Qué has intentado ya para conseguir clientes o ingresos, y qué pasó?',
          ejemplo: '«Lancé un producto barato por WhatsApp y Telegram: entraron llamadas y no las cogí».',
        },
        {
          key: 'frenos', tipo: 'varias',
          label: '¿Qué te frena de verdad ahora mismo?',
          opciones: ['Miedo a vender o a llamar', 'Salir en cámara o exponerme', 'No sé qué ofrecer exactamente', 'Tengo demasiadas ideas a la vez', 'Perfeccionismo: nunca está listo', 'No sé cómo conseguir clientes', 'Falta de tiempo', 'Falta de dinero', 'La parte técnica'],
        },
        {
          key: 'cuesta_vender', tipo: 'escala',
          label: 'Del 1 al 5: ¿cuánto te cuesta ofrecer lo tuyo y pedir que te paguen?',
          ayuda: '1 = nada, lo hago a diario. 5 = lo evito siempre que puedo.',
        },
        {
          key: 'patron', tipo: 'texto',
          label: '¿Qué sueles hacer cuando algo se pone difícil o da miedo?',
          ayuda: 'Ser sincero aquí ahorra meses. Tu mentor lo usará para ayudarte, no para juzgarte.',
          ejemplo: '«Me pongo a construir otra cosa en vez de vender la que tengo».',
        },
      ],
    },
    {
      titulo: 'A dónde vas',
      desc: 'Metas con número y fecha. Sin número no se puede saber si vas bien.',
      preguntas: [
        {
          key: 'minimo', tipo: 'linea',
          label: '¿Cuánto necesitas facturar al mes para estar tranquilo?',
          ejemplo: '«3.000 €».',
        },
        {
          key: 'meta_90', tipo: 'linea',
          label: '¿Qué quieres haber conseguido en 90 días? Con número.',
          ejemplo: '«4 clientes nuevos a 2.000 € y 10.000 € facturados».',
        },
        {
          key: 'meta_12', tipo: 'linea',
          label: '¿Y en 12 meses?',
          ejemplo: '«10.000 €/mes estables y un setter que me pase las llamadas».',
        },
        {
          key: 'dejar', tipo: 'texto',
          label: '¿Qué estás dispuesto a dejar de hacer para conseguirlo?',
          ejemplo: '«Aceptar proyectos sueltos que no tienen que ver con mi oferta» · «Empezar productos nuevos cada semana».',
        },
        {
          key: 'resumen_partida', tipo: 'ia',
          label: 'Tu punto de partida en tres líneas',
          ayuda: 'Pulsa «Proponer con IA». Léelo: si no te reconoces, corrige lo que haga falta.',
          ia: 'Resume el punto de partida en 3 líneas, sin adornos: 1) dónde está hoy (ingresos y clientes reales), 2) con qué cuenta (tiempo, dinero, contactos, lo que ya tiene), 3) qué le frena y cuál es su meta a 90 días. Directo y honesto, como lo diría un mentor.',
        },
      ],
    },
  ],
}

// ── 2 · Qué vas a vender ─────────────────────────────────────────────────
// El paso que los otros formularios dan por hecho: elegir UNA cosa que vender
// a UN tipo de cliente durante 90 días. Las escalas son las de elegir mercado
// de «$100M Offers» (dolor, poder de compra, fácil de encontrar) más dos de
// encaje con quien vende (ventaja propia y si se puede entregar a varios).
const FOCO = {
  key: 'foco',
  titulo: 'Qué vas a vender',
  desc: 'Pones sobre la mesa lo que podrías vender, lo puntúas y eliges UNA cosa para UN tipo de cliente durante 90 días. Va antes del cliente ideal y la oferta.',
  minutos: 12,
  secciones: [
    {
      titulo: 'Todo lo que podrías vender',
      desc: 'Primero, vaciar la cabeza. Aquí cabe todo.',
      preguntas: [
        {
          key: 'todo', tipo: 'texto',
          label: 'Apunta todo lo que podrías vender, una cosa por línea.',
          ayuda: 'Productos, servicios, ideas a medias. Si sabes a quién y a cuánto, añádelo.',
          ejemplo: '«Anonimizador de facturas para gestorías» · «Agentes de WhatsApp» · «Webs 3D» · «Consultoría de procesos para pymes»…',
        },
        {
          key: 'piden', tipo: 'texto',
          label: '¿Qué te han pedido o pagado ya sin que tú lo ofrecieras?',
          ayuda: 'Lo que el mercado ya te ha comprado vale más que lo que a ti te gustaría vender.',
          ejemplo: '«Dos gestorías me preguntaron si podía hacer que las facturas entraran solas en su programa».',
        },
      ],
    },
    {
      titulo: 'Tus tres mejores opciones, puntuadas',
      desc: 'Como mucho tres. Puntúa rápido y con honestidad: la que más sume suele ser la buena.',
      preguntas: [...opcionFoco(1), ...opcionFoco(2), ...opcionFoco(3)],
    },
    {
      titulo: 'La decisión',
      desc: 'Una cosa, un cliente, 90 días. Lo demás no se tira: se aparca.',
      preguntas: [
        {
          key: 'elegida', tipo: 'linea',
          label: 'Durante 90 días vendo esto:',
          ayuda: 'Solo el producto o servicio, tal cual lo entregas.',
          ejemplo: '«Automatizar la entrada de facturas en el programa de la gestoría».',
        },
        {
          key: 'elegido_cliente', tipo: 'linea',
          label: 'A este cliente:',
          ayuda: 'Tipo de persona o empresa + tamaño o situación. Pasará solo a «Tu cliente ideal».',
          ejemplo: '«Gestorías de 3 a 15 empleados en España».',
        },
        {
          key: 'por_que_esta', tipo: 'texto',
          label: '¿Por qué esta y no las otras?',
          ejemplo: '«Es la que más sumó, ya tengo una venta y sé dónde están las gestorías: colegios y asociaciones».',
        },
        {
          key: 'aparcado', tipo: 'texto',
          label: '¿Qué aparcas, y hasta cuándo?',
          ejemplo: '«Webs 3D y agentes de WhatsApp: hasta marzo, salvo que un cliente de gestorías me lo pida».',
        },
        {
          key: 'ideas_nuevas', tipo: 'linea',
          label: '¿Qué vas a hacer cuando se te ocurra una idea nueva en estos 90 días?',
          ayuda: 'Una regla sencilla para no dispersarte.',
          ejemplo: '«Apuntarla en la lista de “después” y comentarla en la sesión del lunes, nunca empezarla esa semana».',
        },
        {
          key: 'conversaciones', tipo: 'linea',
          label: '¿Cuántas conversaciones de venta te comprometes a tener cada semana?',
          ayuda: 'Llamadas, reuniones o mensajes con alguien que podría comprar. Es lo que más predice tus primeras ventas.',
          ejemplo: '«10 a la semana».',
        },
        {
          key: 'frase_foco', tipo: 'ia',
          label: 'Tu foco en una frase',
          ayuda: 'Pulsa «Proponer con IA» y quédate con una. Ponla donde la veas cada día.',
          ia: 'Escribe 3 versiones de una frase de foco con la forma «Durante 90 días vendo [qué] a [quién] y mi meta es [número]». Una por línea, numeradas, de menos de 25 palabras. Usa la meta a 90 días de «De dónde partes» si está; si no, [poner aquí la meta].',
        },
      ],
    },
  ],
}

const AVATAR = {
  key: 'avatar',
  titulo: 'Tu cliente ideal',
  desc: 'A quién le vendes, qué le duele, qué quiere y cómo habla. Va antes que la oferta: la oferta se construye para alguien concreto.',
  minutos: 20,
  secciones: [
    {
      titulo: 'A quién ayudas',
      desc: 'El nicho. Si hablas a todo el mundo, no le hablas a nadie.',
      preguntas: [
        {
          key: 'quien', tipo: 'linea', desde: { form: 'foco', key: 'elegido_cliente' }, desdeAlta: 'sector',
          label: '¿A quién ayudas? Dilo lo más concreto que puedas.',
          ayuda: 'Tipo de persona o empresa más la situación en la que está.',
          ejemplo: '«Dueños de gimnasios pequeños, de menos de 200 socios, en ciudades medianas». No vale «gente que quiere ponerse en forma».',
        },
        {
          key: 'tipo_cliente', tipo: 'opciones',
          label: '¿Vendes a particulares o a empresas?',
          opciones: ['Particulares', 'Empresas o autónomos', 'Las dos'],
        },
        {
          key: 'empresa_datos', tipo: 'linea',
          label: 'Si vendes a empresas: ¿de qué sector, de qué tamaño y quién decide la compra?',
          ayuda: 'Déjalo en blanco si vendes a particulares.',
          ejemplo: '«Clínicas dentales de 3 a 10 empleados. Decide el dueño, que también es el dentista».',
        },
        {
          key: 'paga_usa', tipo: 'linea',
          label: '¿Quien paga es la misma persona que lo usa? Si no, ¿quién paga y quién lo usa?',
          ayuda: 'Los anuncios y los mensajes se escriben para quien decide.',
          ejemplo: '«Lo usan niños de 3 a 6 años; pagan y deciden los padres, normalmente la madre».',
        },
        {
          key: 'ind_dolor', tipo: 'escala',
          label: 'Del 1 al 5: ¿cuánto les duele de verdad el problema que resuelves?',
          ayuda: '1 = es un capricho. 5 = les quita el sueño.',
        },
        {
          key: 'ind_dinero', tipo: 'escala',
          label: 'Del 1 al 5: ¿pueden pagar lo que cobras sin problema?',
          ayuda: '1 = les cuesta mucho. 5 = les sobra.',
        },
        {
          key: 'ind_facil', tipo: 'escala',
          label: 'Del 1 al 5: ¿es fácil encontrarlos y llegar a ellos?',
          ayuda: 'Redes, grupos, listas, asociaciones, ferias… 1 = no sé dónde están. 5 = sé exactamente dónde.',
        },
        {
          key: 'ind_crece', tipo: 'escala',
          label: 'Del 1 al 5: ¿su mercado va a más?',
          ayuda: '1 = cada año hay menos. 5 = está creciendo mucho.',
        },
      ],
    },
    {
      titulo: 'La persona',
      desc: 'Descríbelo como si fuera alguien real. Ponerle nombre ayuda a que todos le hablen a la misma persona.',
      preguntas: [
        {
          key: 'nombre', tipo: 'linea',
          label: 'Ponle un nombre inventado a tu cliente ideal.',
          ejemplo: '«Carlos».',
        },
        {
          key: 'edad', tipo: 'linea',
          label: '¿Qué edad tiene, más o menos?',
          ejemplo: '«Entre 38 y 50 años».',
        },
        {
          key: 'genero', tipo: 'opciones',
          label: '¿Son sobre todo hombres, mujeres o da igual?',
          opciones: ['Sobre todo hombres', 'Sobre todo mujeres', 'Mitad y mitad'],
        },
        {
          key: 'donde_vive', tipo: 'linea',
          label: '¿Dónde vive?',
          ayuda: 'País, ciudad o tipo de zona.',
          ejemplo: '«España, en ciudades medianas de 50.000 a 200.000 habitantes».',
        },
        {
          key: 'trabajo', tipo: 'linea',
          label: '¿A qué se dedica?',
          ejemplo: '«Es dueño de un gimnasio de barrio y además da clases».',
        },
        {
          key: 'familia', tipo: 'linea',
          label: '¿Cuál es su situación familiar?',
          ejemplo: '«Casado, con 2 hijos en el colegio».',
        },
        {
          key: 'dinero', tipo: 'opciones',
          label: '¿Cuánto dinero maneja?',
          ayuda: 'Ingresos al mes si es un particular, o facturación al año si es una empresa.',
          opciones: [
            'Particular: menos de 1.500 €/mes', 'Particular: 1.500–3.000 €/mes', 'Particular: 3.000–6.000 €/mes', 'Particular: más de 6.000 €/mes',
            'Empresa: menos de 100.000 €/año', 'Empresa: 100.000–500.000 €/año', 'Empresa: 500.000–2 M€/año', 'Empresa: más de 2 M€/año',
          ],
        },
        {
          key: 'dinero_senal', tipo: 'linea',
          label: '¿Qué tiene, compra o hace que te dice que puede pagarte?',
          ejemplo: '«Paga un programa de reservas, tiene 2 entrenadores en plantilla y cambió las máquinas hace poco».',
        },
        {
          key: 'dia', tipo: 'texto',
          label: '¿Cómo es su día a día y qué le importa?',
          ayuda: 'Rutina, aficiones, valores y qué le hace sentir orgulloso.',
          ejemplo: '«Abre a las 7 y cierra a las 22: vive en el gimnasio. Le importa que sus socios le recomienden y no quiere parecer una cadena barata».',
        },
      ],
    },
    {
      titulo: 'Lo que le duele y lo que quiere',
      desc: 'Con sus palabras, no con las tuyas. Si lo has oído en una llamada o en un mensaje, pégalo tal cual.',
      preguntas: [
        {
          key: 'fuente', tipo: 'opciones',
          label: '¿De dónde sale lo que vas a contestar aquí?',
          ayuda: 'Sé sincero: cambia cuánto te puedes fiar de todo lo demás. Si es lo que tú crees, la tarea es hablar con 5 clientes así esta semana.',
          opciones: ['Lo he oído a 5 clientes o más', 'Lo he oído a 1–4 clientes', 'Es lo que yo creo, todavía no lo he preguntado'],
        },
        {
          key: 'dolor', tipo: 'texto', desdeAlta: 'problema',
          label: '¿Qué problema le quita el sueño? Escríbelo como lo diría él.',
          ayuda: 'El principal primero. Si quieres, añade otros dos o tres debajo.',
          ejemplo: '«En enero se me apunta mucha gente y en marzo ya se ha borrado la mitad». También: «No tengo tiempo para redes».',
        },
        {
          key: 'deseo', tipo: 'texto', desdeAlta: 'resultado',
          label: '¿Qué quiere conseguir de verdad, y para cuándo?',
          ejemplo: '«Llegar a 300 socios fijos antes del verano sin depender de enero».',
        },
        {
          key: 'momento', tipo: 'texto',
          label: '¿Qué le pasa justo antes de buscar una solución como la tuya?',
          ayuda: 'El día en que dice «hasta aquí». De aquí salen los mejores ganchos y anuncios.',
          ejemplo: '«Cierra el trimestre, se pasa tres noches metiendo facturas a mano y se le escapa un error que le cuesta una multa».',
        },
        {
          key: 'motivo', tipo: 'varias',
          label: '¿Qué hay detrás de lo que quiere?',
          opciones: ['Más dinero', 'Más tiempo libre', 'Tranquilidad', 'Estatus o reconocimiento', 'Salud', 'Familia', 'Libertad', 'Seguridad'],
        },
        {
          key: 'probado', tipo: 'texto',
          label: '¿Qué ha probado ya y por qué no le funcionó?',
          ejemplo: '«Contrató a un sobrino para las redes: subía fotos pero no traía socios. Probó una agencia de anuncios de 600 €/mes que no medía nada».',
        },
        {
          key: 'gastado', tipo: 'linea',
          label: '¿Cuánto dinero o tiempo ha gastado ya intentando resolverlo?',
          ayuda: 'Si ya ha pagado por intentarlo, pagará por resolverlo.',
          ejemplo: '«Una persona a media jornada (900 €/mes) y un programa de 60 €/mes que no usa».',
        },
        {
          key: 'creencias', tipo: 'texto',
          label: '¿Qué cree que es la causa de su problema, y cuál es la causa de verdad?',
          ayuda: 'Las creencias equivocadas de tu cliente son el mejor material para tu contenido.',
          ejemplo: '«Cree que necesita contratar a otra persona. En realidad el 70 % de lo que hace esa persona se puede automatizar».',
        },
        {
          key: 'coste_no_hacer', tipo: 'texto',
          label: '¿Qué le pasa si no lo resuelve en los próximos 6 meses?',
          ayuda: 'En dinero, en tiempo y en cómo se siente. Es lo que da urgencia a tu oferta.',
          ejemplo: '«Sigue pagando 1.800 €/mes a una persona para copiar datos, pierde clientes por errores y no se coge vacaciones en abril».',
        },
        {
          key: 'objeciones', tipo: 'varias',
          label: '¿Qué te dice antes de comprar?',
          opciones: ['Es caro', 'No tengo tiempo', 'Ya lo probé y no funcionó', 'Tengo que consultarlo', 'No es el momento', 'No me fío', 'No sé si es para mí'],
        },
        {
          key: 'objecion_frase', tipo: 'linea', desdeAlta: 'objeciones',
          label: '¿Cuál es la pega que más te repiten, tal cual te la dicen?',
          ejemplo: '«Otra agencia más que me va a sacar el dinero».',
        },
      ],
    },
    {
      titulo: 'Cómo habla y dónde está',
      desc: 'Para sonar como ellos y aparecer donde ya están.',
      preguntas: [
        {
          key: 'palabras', tipo: 'texto',
          label: '¿Qué palabras y expresiones usa?',
          ayuda: 'Cómo llama a sus cosas. Lo mejor es pegar 3 o 4 mensajes, comentarios o reseñas reales de clientes.',
          ejemplo: '«socios» (nunca «clientes») · «la cuota» · «el bajón de febrero» · «los de 19 €».',
        },
        {
          key: 'redes', tipo: 'varias',
          label: '¿Dónde pasa el tiempo?',
          opciones: ['Instagram', 'TikTok', 'YouTube', 'Facebook', 'LinkedIn', 'WhatsApp', 'Google', 'Ferias o eventos', 'Asociaciones o grupos'],
        },
        {
          key: 'sigue', tipo: 'linea', desdeAlta: 'donde_esta',
          label: '¿Qué cuentas, creadores, webs, grupos o eventos sigue?',
          ejemplo: '«Va a la feria Fitness Expo y está en el grupo de Facebook “Dueños de gimnasios España”».',
        },
        {
          key: 'canal', tipo: 'varias',
          label: '¿Cómo te llegan hoy los mejores clientes?',
          opciones: ['Recomendación', 'Instagram', 'TikTok', 'Anuncios', 'Google', 'Llamada o mensaje en frío', 'Eventos', 'Todavía no tengo clientes'],
        },
      ],
    },
    {
      titulo: 'Para quién NO es',
      desc: 'Decir a quién no quieres también atrae a los buenos.',
      preguntas: [
        {
          key: 'no_cliente', tipo: 'texto', desdeAlta: 'no_cliente',
          label: '¿A quién NO quieres como cliente?',
          ejemplo: '«Cadenas con más de 3 centros» · «Gente que busca resultados en una semana» · «Quien solo compara precios».',
        },
        {
          key: 'mejor_cliente', tipo: 'texto',
          label: '¿Quién es el mejor cliente que has tenido y por qué?',
          ayuda: 'Uno real. Sin nombre si prefieres.',
          ejemplo: '«Un gimnasio de Lorca: hizo todo lo que le dijimos, pagó sin regatear y nos trajo a dos más».',
        },
        {
          key: 'dolor_central', tipo: 'ia',
          label: 'Su problema número uno, en una frase',
          ayuda: 'Pulsa «Proponer con IA». Es el problema alrededor del que se construye la oferta y el contenido: si no te convence, el cliente ideal aún no está claro.',
          ia: 'Escribe 3 versiones del problema número uno del cliente ideal en una sola frase, como lo diría él en voz alta (primera persona, sus palabras), de menos de 20 palabras. Una por línea, numeradas. Debajo, una línea que empiece por «Lo que de verdad le cuesta:» con el coste en dinero, tiempo o tranquilidad, solo con datos de las respuestas.',
        },
        {
          key: 'frase', tipo: 'ia',
          label: 'Tu frase del cliente ideal',
          ayuda: 'Pulsa «Proponer con IA» y HELM la escribe con lo que has contestado. Quédate con una y corrígela hasta que suene a ti.',
          ejemplo: '«Ayudo a dueños de gimnasios de barrio que quieren llegar a 300 socios fijos a conseguirlo sin depender de enero ni competir en precio».',
          ia: 'Escribe 3 versiones de la frase «Ayudo a [quién] que quiere(n) [resultado] a conseguirlo [cómo o sin qué]». Cada una en una línea, numeradas, de menos de 30 palabras, con las palabras del cliente ideal.',
        },
      ],
    },
  ],
}

const OFERTA = {
  key: 'oferta',
  titulo: 'Tu oferta',
  desc: 'Qué vendes, qué consigue tu cliente y por qué es una tontería decirte que no. Método de «$100M Offers» de Alex Hormozi.',
  minutos: 20,
  secciones: [
    {
      titulo: 'Qué vendes',
      desc: 'El producto es lo que entregas. La oferta es cómo lo vendes: esa la construimos después.',
      preguntas: [
        {
          key: 'producto', tipo: 'texto', desde: { form: 'foco', key: 'elegida' }, desdeAlta: 'estrella',
          label: '¿Qué vendes, tal cual?',
          ayuda: 'Sin adornos: lo que entregas.',
          ejemplo: '«Gestión de redes y anuncios para gimnasios: 12 reels al mes, campañas y un informe mensual».',
        },
        {
          key: 'tipo', tipo: 'opciones',
          label: '¿Qué tipo de producto o servicio es?',
          opciones: ['Lo hacemos por ti (servicio)', 'Acompañamiento o mentoría', 'Formación o curso', 'Producto físico', 'Software o app', 'Local o tienda', 'Otro'],
        },
        {
          key: 'para_quien', tipo: 'linea', desde: { form: 'avatar', key: 'quien' },
          label: '¿Para quién es?',
          ayuda: 'Si ya rellenaste «Tu cliente ideal», viene puesto.',
          ejemplo: '«Dueños de gimnasios de barrio».',
        },
        {
          key: 'situacion', tipo: 'opciones',
          label: '¿Ya lo estás vendiendo?',
          opciones: ['Sí, y tengo clientes', 'Lo he vendido poco', 'Todavía no lo he vendido'],
        },
      ],
    },
    {
      titulo: 'El resultado y por qué te creen',
      desc: 'La parte de arriba de la ecuación del valor: el resultado soñado y la probabilidad de lograrlo.',
      preguntas: [
        {
          key: 'resultado', tipo: 'texto', desde: { form: 'avatar', key: 'deseo' }, desdeAlta: 'resultado',
          label: '¿Qué resultado consigue tu cliente? Medible, si puedes.',
          ejemplo: '«Ganar entre 40 y 80 socios nuevos en 90 días sin bajar la cuota».',
        },
        {
          key: 'antes', tipo: 'texto',
          label: '¿Cómo está tu cliente ANTES de trabajar contigo?',
          ejemplo: '«Depende de enero, no sabe de dónde vienen los socios y sube historias cuando se acuerda».',
        },
        {
          key: 'despues', tipo: 'texto',
          label: '¿Y cómo queda DESPUÉS?',
          ayuda: 'La transformación vale más que la información: «antes era esto, ahora soy esto».',
          ejemplo: '«Le entran altas cada semana, sabe cuánto le cuesta cada socio y no toca el móvil para eso».',
        },
        {
          key: 'tiempo', tipo: 'linea',
          label: '¿En cuánto tiempo ve el primer resultado? ¿Y el resultado completo?',
          ayuda: 'Cuanto antes note algo, más vale la oferta.',
          ejemplo: '«Las primeras altas en 14 días; el resultado completo en 90».',
        },
        {
          key: 'pruebas', tipo: 'varias',
          label: '¿Por qué te van a creer? Marca las pruebas que tienes.',
          opciones: ['Testimonios en vídeo', 'Testimonios escritos o capturas', 'Casos con cifras', 'Tú mismo tienes el resultado', 'Años de experiencia', 'Títulos o certificados', 'Has salido en medios', 'Todavía ninguna'],
        },
        {
          key: 'n_clientes', tipo: 'linea',
          label: '¿A cuántos clientes has ayudado ya?',
          ejemplo: '«23».',
        },
        {
          key: 'mejor_caso', tipo: 'texto', desdeAlta: 'casos',
          label: 'Tu mejor caso de éxito, en una o dos frases.',
          ejemplo: '«Gym Fit Lorca pasó de 140 a 260 socios en 5 meses».',
        },
        {
          key: 'metodo', tipo: 'texto',
          label: '¿Cómo lo consigues? Tu método en 3 a 5 pasos.',
          ejemplo: '«1. Grabamos un día al mes. 2. Publicamos 12 reels. 3. Anuncios a 5 km del gimnasio. 4. El setter cierra la clase de prueba. 5. Informe y ajuste».',
        },
        {
          key: 'diferencia', tipo: 'texto', desdeAlta: 'diferencia',
          label: '¿Por qué tú y no otro?',
          ejemplo: '«Solo trabajamos con gimnasios: los anuncios ya están probados en 23 centros».',
        },
      ],
    },
    {
      titulo: 'Lo que le ahorras',
      desc: 'La parte de abajo de la ecuación: menos tiempo y menos esfuerzo = más valor.',
      preguntas: [
        {
          key: 'esfuerzo', tipo: 'escala',
          label: 'Del 1 al 5: ¿cuánto esfuerzo le pides a tu cliente?',
          ayuda: '1 = no hace casi nada, lo hacéis todo vosotros. 5 = lo hace todo él.',
        },
        {
          key: 'hecho', tipo: 'texto',
          label: '¿Qué le das hecho para que no tenga que hacerlo él?',
          ayuda: 'Plantillas, guiones, anuncios ya probados, procesos, herramientas ya configuradas.',
          ejemplo: '«Guiones de los 12 reels» · «Campañas montadas y probadas en otros gimnasios» · «Mensajes de WhatsApp para recuperar bajas».',
        },
        {
          key: 'pesado', tipo: 'texto',
          label: '¿Qué es lo que más pereza le da del proceso, y cómo se lo quitas?',
          ejemplo: '«Grabar. Vamos un día al mes con guion y cámara: él solo habla 40 minutos».',
        },
      ],
    },
    {
      titulo: 'Qué incluye y cuánto cuesta',
      desc: 'Desglosado se ve más valor que todo junto. El precio, contra lo que le cuesta la alternativa.',
      preguntas: [
        {
          key: 'incluye', tipo: 'texto',
          label: '¿Qué incluye exactamente? Una línea por cosa y para qué sirve.',
          ejemplo: '«12 reels al mes → que te vean» · «Anuncios → que te escriban» · «Setter por WhatsApp → que reserven la prueba» · «Informe → saber cuánto te cuesta cada socio».',
        },
        {
          key: 'problema_solucion', tipo: 'texto', desde: { form: 'avatar', key: 'dolor' },
          label: 'Problema por problema: ¿qué parte de lo que incluyes resuelve cada uno?',
          ayuda: 'Una línea por problema de tu cliente: «problema → lo que lo resuelve». Si un problema no tiene solución en tu oferta, o una parte de tu oferta no resuelve ninguno, sobra algo o falta algo.',
          ejemplo: '«Pierde 3 noches cada trimestre metiendo facturas → las facturas entran solas en su programa» · «Le dan miedo los errores → revisión automática y aviso antes de presentar».',
        },
        {
          key: 'valor_resultado', tipo: 'linea',
          label: '¿Cuánto vale en euros el resultado para tu cliente, en un año?',
          ayuda: 'Lo que gana o deja de perder. El precio se mira contra esto, no contra lo que te cuesta a ti.',
          ejemplo: '«Se ahorra media persona: unos 12.000 € al año, más las multas por errores».',
        },
        {
          key: 'precio', tipo: 'linea', desdeAlta: 'ticket',
          label: '¿Cuánto cuesta?',
          ejemplo: '«690 €/mes con compromiso de 3 meses».',
        },
        {
          key: 'coste_entrega', tipo: 'linea',
          label: '¿Cuánto te cuesta entregarlo a un cliente, en horas y en dinero?',
          ayuda: 'Para saber tu margen y cuántos clientes caben en tu semana.',
          ejemplo: '«Unas 20 horas el primer mes y 2 al mes después; 30 €/mes de herramientas».',
        },
        {
          key: 'pago', tipo: 'opciones',
          label: '¿Cómo se paga?',
          opciones: ['Pago único', 'Mensual', 'A plazos', 'Por resultados', 'Otro'],
        },
        {
          key: 'versiones', tipo: 'linea',
          label: '¿Tienes una versión más barata o una más cara?',
          ayuda: 'Déjalo en blanco si solo tienes una.',
          ejemplo: '«Solo reels: 390 €/mes. Con eventos y web: 1.200 €/mes».',
        },
        {
          key: 'alternativa', tipo: 'texto',
          label: '¿Con qué te compara tu cliente, y cuánto le cuesta esa alternativa?',
          ayuda: 'Hacerlo él, contratar a alguien o no hacer nada. Sirve para que tu precio parezca lo que es.',
          ejemplo: '«Un community manager (1.100 €/mes) más una agencia de anuncios (600 €/mes), o seguir perdiendo 30 socios al año: 13.000 € de cuotas».',
        },
      ],
    },
    {
      titulo: 'Lo que la hace irresistible',
      desc: 'Bonus contra los frenos, una garantía contra el miedo y escasez y urgencia de verdad.',
      preguntas: [
        {
          key: 'frenos', tipo: 'texto', desde: { form: 'avatar', key: 'objecion_frase' }, desdeAlta: 'objeciones',
          label: '¿Qué le frena para comprar o le hace fallar después?',
          ayuda: 'Hasta tres. De aquí salen los bonus y la garantía.',
          ejemplo: '«Miedo a otra agencia que no cumple» · «No sabe grabar» · «No tiene tiempo para contestar a los que escriben».',
        },
        {
          key: 'bonus', tipo: 'ia',
          label: 'Bonus: un regalo contra cada freno',
          ayuda: 'Pulsa «Proponer con IA»: HELM propone un bonus por cada freno. Quita, cambia o añade lo que quieras.',
          ejemplo: '«Sesión de grabación en tu gimnasio (para el que no sabe grabar) · valor 300 €» · «Respuestas automáticas en WhatsApp (para el que no tiene tiempo) · valor 400 €».',
          ia: 'Propón un bonus por cada freno de la oferta (como mucho 4). Cada uno en una línea: «nombre del bonus — qué freno quita — valor aproximado en €». Que sean cosas que el negocio pueda entregar de verdad con lo que ya hace; nada de regalos al azar.',
        },
        {
          key: 'garantia_tipo', tipo: 'opciones',
          label: '¿Qué tipo de garantía das?',
          ayuda: 'Cuanto más seguro estés de tu método, más fuerte puede ser. Si estás empezando, la condicional te deja cobrar más sin miedo.',
          opciones: ['Ninguna', 'Devolución sin preguntas en unos días', 'Condicional: si haces lo que te digo y no funciona, te devuelvo el dinero', 'Sigo trabajando gratis hasta que lo consigas', 'Otra'],
        },
        {
          key: 'garantia', tipo: 'linea', desdeAlta: 'garantia',
          label: 'Escribe tu garantía en una frase.',
          ejemplo: '«Si en 90 días no tienes 40 socios nuevos y has grabado lo que te pedimos, seguimos gratis hasta que los tengas».',
        },
        {
          key: 'plazas', tipo: 'linea',
          label: '¿Cuántos clientes nuevos puedes atender al mes, de verdad?',
          ayuda: 'Escasez honesta: si solo puedes con 4, se dice. Nada de plazas inventadas.',
          ejemplo: '«4 al mes».',
        },
        {
          key: 'primeros', tipo: 'opciones',
          label: 'Si todavía tienes pocas pruebas: ¿harías un precio especial a los primeros a cambio de su testimonio?',
          ayuda: 'Es la forma más rápida de conseguir casos para vender después al precio completo.',
          opciones: ['Sí, a los 3 primeros', 'Sí, a los 5 primeros', 'No, ya tengo pruebas suficientes', 'No'],
        },
        {
          key: 'urgencia', tipo: 'opciones',
          label: '¿Hay un motivo real para decidir ya?',
          opciones: ['Abro por convocatorias o grupos', 'El precio sube en una fecha', 'Bonus solo para los que entren antes de una fecha', 'Es temporada (verano, enero…)', 'No hay'],
        },
      ],
    },
    {
      titulo: 'Cómo se presenta',
      desc: 'Casi todo lo escribe la IA con lo que has contestado. Tú eliges y corriges.',
      preguntas: [
        {
          key: 'promesa', tipo: 'ia',
          label: 'Tu promesa en una frase',
          ayuda: 'La prueba de la boda: te sientan en una mesa llena de tus clientes ideales y te presentas. Si la frase es buena, te dicen «siéntate y cuéntanos». Quédate con una.',
          ejemplo: '«Ayudo a gimnasios de barrio a ganar 40 socios nuevos en 90 días sin bajar la cuota ni pasarse el día en el móvil».',
          ia: 'Escribe 3 versiones de la promesa con la forma «Ayudo a [quién] a [resultado] en [tiempo] sin [lo que más odia]». Cada una en una línea, numeradas, de menos de 30 palabras. Que enganche, no que lo explique todo. Usa solo cifras que aparezcan en las respuestas.',
        },
        {
          key: 'nombre_oferta', tipo: 'ia',
          label: 'El nombre de la oferta',
          ayuda: 'Opcional. Que diga el resultado o para quién es.',
          ejemplo: '«Gimnasio Lleno 90».',
          ia: 'Propón 3 nombres cortos para la oferta (de 2 a 4 palabras), uno por línea, numerados. Que digan el resultado, para quién es o el plazo. Nada de palabras en inglés si el cliente no las usa.',
        },
        {
          key: 'siguiente_paso', tipo: 'opciones',
          label: '¿Qué tiene que hacer alguien interesado para comprarte?',
          ayuda: 'Un solo camino. Es la llamada a la acción de todo tu contenido y tus anuncios.',
          opciones: ['Reservar una llamada', 'Escribir por WhatsApp', 'Mandarme un mensaje en Instagram', 'Rellenar un formulario', 'Comprar directamente en la web', 'Venir en persona'],
        },
        {
          key: 'oferta_frase', tipo: 'ia',
          label: 'Tu oferta completa en un párrafo',
          ayuda: 'Pulsa «Proponer con IA». Es lo que dirías en 30 segundos a tu cliente ideal. Si no cabe en un párrafo, la oferta todavía no está clara.',
          ia: 'Escribe la oferta en un solo párrafo de menos de 70 palabras, en segunda persona, dirigido al cliente ideal: para quién es, el resultado con plazo, cómo se consigue (el método en pocas palabras), lo que le das hecho, la garantía, el precio si lo hay y el siguiente paso. Sin adjetivos vacíos. Si falta un dato, [poner aquí …].',
        },
        {
          key: 'faq', tipo: 'texto',
          label: '¿Qué te preguntan siempre antes de comprar, y qué contestas?',
          ayuda: 'De 3 a 5 preguntas, cada una con tu respuesta.',
          ejemplo: '«¿Tengo que salir yo en los vídeos? Sí, pero te lo damos guionizado» · «¿Hay permanencia? 3 meses» · «¿Funciona en un pueblo? Sí, con anuncios a 10 km».',
        },
        {
          key: 'encaje', tipo: 'ia',
          label: 'Revisión: ¿tu oferta resuelve el problema de tu cliente ideal?',
          ayuda: 'Pulsa «Proponer con IA» cuando tengas el resto. La IA compara tu oferta con tu cliente ideal y te dice dónde flojea. No es para copiarlo: es para arreglar lo que diga.',
          ia: 'Actúa como un estratega exigente. Compara esta oferta con el cliente ideal (en «LO QUE YA TIENE EN OTROS FORMULARIOS»). Responde en 5 líneas, cada una empezando por ✅ o ⚠️: 1) ¿resuelve su problema número uno, con sus palabras?, 2) ¿el resultado es medible y con plazo?, 3) ¿cada problema tiene su solución y cada parte de la oferta resuelve algo?, 4) ¿el precio es pequeño frente a lo que vale el resultado y lo que cuesta no hacer nada?, 5) ¿hay pruebas, garantía y un siguiente paso claros? Termina con una línea «Lo primero que arreglaría:» y una sola acción concreta.',
        },
      ],
    },
  ],
}

// ── 5 · Tu estrategia de contenido ──────────────────────────────────────
// El cierre: con el cliente ideal y la oferta ya escritos, qué contenido se
// hace, dónde, de qué y con qué ritmo. La clave es `estrategia`, no
// `contenido`: ese nombre ya lo usa el onboarding de contenido antiguo
// (getOnboarding(clientId, 'contenido')).
const ESTRATEGIA = {
  key: 'estrategia',
  titulo: 'Tu estrategia de contenido',
  desc: 'Con tu cliente ideal y tu oferta ya definidos: para qué haces contenido, dónde, de qué hablas, cómo suena y cuánto publicas. Va el último.',
  minutos: 15,
  secciones: [
    {
      titulo: 'Para qué',
      desc: 'El contenido es la parte de arriba de tu embudo: tiene que llevar a la oferta, no solo a los «me gusta».',
      preguntas: [
        {
          key: 'objetivo', tipo: 'opciones',
          label: '¿Qué tiene que conseguir tu contenido en los próximos 90 días?',
          opciones: ['Conversaciones y llamadas de venta', 'Ventas directas', 'Que me conozcan y confíen en mí', 'Crecer en seguidores', 'Una lista de correo o comunidad'],
        },
        {
          key: 'accion', tipo: 'linea', desde: { form: 'oferta', key: 'siguiente_paso' },
          label: '¿Qué quieres que haga quien ve tu contenido?',
          ayuda: 'Una sola acción, la misma en todo. Lo normal: comentar una palabra, escribirte o reservar.',
          ejemplo: '«Comentar FACTURAS para recibir la guía y que le escriba por mensaje».',
        },
        {
          key: 'gancho_regalo', tipo: 'texto',
          label: '¿Qué le das a cambio de esa acción?',
          ayuda: 'Una guía, una plantilla, un vídeo, un diagnóstico gratis… Algo que resuelva un trocito del problema y lleve a tu oferta.',
          ejemplo: '«Una lista de 10 tareas de una gestoría que se pueden automatizar esta semana».',
        },
        {
          key: 'exito_90', tipo: 'linea',
          label: '¿Qué número dirá en 90 días que el contenido funciona?',
          ejemplo: '«10 conversaciones de venta al mes que vienen de Instagram».',
        },
      ],
    },
    {
      titulo: 'Dónde y cómo',
      desc: 'Lo que puedes sostener todas las semanas, no lo que harías en una semana buena.',
      preguntas: [
        {
          key: 'red', tipo: 'opciones',
          label: '¿Cuál es tu red principal?',
          ayuda: 'Donde está tu cliente ideal. Una principal; las demás, reciclando.',
          opciones: ['Instagram', 'TikTok', 'YouTube', 'LinkedIn', 'Facebook', 'Newsletter o correo'],
        },
        {
          key: 'otras_redes', tipo: 'varias',
          label: '¿Dónde más vas a publicar lo mismo?',
          opciones: ['Instagram', 'TikTok', 'YouTube Shorts', 'YouTube largo', 'LinkedIn', 'Facebook', 'Newsletter o correo', 'Ninguna más'],
        },
        {
          key: 'camara', tipo: 'opciones',
          label: '¿Cómo vas a salir en el contenido?',
          opciones: ['Hablando a cámara', 'Solo mi voz, con imágenes y texto (B-roll)', 'Sin voz: imágenes y texto', 'Una mezcla'],
        },
        {
          key: 'formatos', tipo: 'varias',
          label: '¿Qué formatos vas a hacer?',
          opciones: ['Reels hablando a cámara', 'Reels B-roll con texto', 'Carruseles', 'Vídeos largos de YouTube', 'Stories', 'Directos', 'Correos'],
        },
        {
          key: 'horas_contenido', tipo: 'opciones',
          label: '¿Cuántas horas a la semana le puedes dar al contenido?',
          opciones: ['Menos de 2', '2–4', '4–8', 'Más de 8'],
        },
        {
          key: 'ritmo', tipo: 'opciones',
          label: '¿Cuántas publicaciones a la semana puedes sostener 3 meses seguidos?',
          ayuda: 'Mejor 3 todas las semanas que 10 una semana y ninguna la siguiente.',
          opciones: ['1–2', '3–4', '5–7', 'Más de 7'],
        },
        {
          key: 'quien_hace', tipo: 'opciones',
          label: '¿Quién graba y edita?',
          opciones: ['Yo todo', 'Yo grabo y edita otro', 'Me lo hace la IA de HELM y yo reviso', 'Un equipo o un editor'],
        },
      ],
    },
    {
      titulo: 'De qué hablas',
      desc: 'Sale de tu cliente ideal y de tu oferta: sus dolores, sus creencias equivocadas, sus preguntas y tus casos.',
      preguntas: [
        {
          key: 'temas_dolor', tipo: 'texto', desde: { form: 'avatar', key: 'dolor' },
          label: '¿Qué problemas de tu cliente vas a tratar?',
          ayuda: 'Viene de «Tu cliente ideal». Añade los que falten.',
        },
        {
          key: 'mitos', tipo: 'texto', desde: { form: 'avatar', key: 'creencias' },
          label: '¿Qué creencias equivocadas de tu cliente vas a desmontar?',
          ayuda: 'Cada una es un vídeo: «Crees que X, pero en realidad Y».',
        },
        {
          key: 'preguntas_cliente', tipo: 'texto', desde: { form: 'oferta', key: 'faq' },
          label: '¿Qué preguntas te hacen siempre que puedas contestar en un vídeo?',
        },
        {
          key: 'historias', tipo: 'texto',
          label: '¿Qué historias tuyas o de clientes puedes contar?',
          ayuda: 'Errores, aprendizajes, casos, antes y después. Las historias venden sin parecer que vendes.',
          ejemplo: '«Cuando en la fábrica automatizamos el control de calidad y pasamos de 3 días a 2 horas» · «La gestoría que tardaba una semana en cerrar el trimestre».',
        },
        {
          key: 'opinion', tipo: 'texto',
          label: '¿En qué no estás de acuerdo con lo que dice tu sector?',
          ayuda: 'Una opinión clara te diferencia más que cualquier truco.',
          ejemplo: '«No necesitas una IA carísima: el 80 % se arregla con procesos y una hoja bien hecha».',
        },
        {
          key: 'pilares', tipo: 'ia',
          label: 'Tus pilares de contenido',
          ayuda: 'Pulsa «Proponer con IA»: 3 o 4 temas fijos sobre los que gira todo tu contenido. Quédate con los que te veas haciendo cada semana.',
          ia: 'Propón 4 pilares de contenido para este negocio, uno por línea, numerados, con la forma «Nombre del pilar — de qué va — para qué sirve en la venta (atraer, generar confianza o vender)». Que salgan de los dolores, las creencias equivocadas, las preguntas y las historias. Al menos uno tiene que llevar a la oferta.',
        },
        {
          key: 'ganchos', tipo: 'ia',
          label: 'Tus diez primeros ganchos',
          ayuda: 'Las primeras palabras de 10 vídeos. Pulsa «Proponer con IA» y corrige hasta que suenen a ti.',
          ia: 'Escribe 10 ganchos para los primeros 3 segundos de vídeos cortos, uno por línea, numerados, de menos de 15 palabras, con las palabras del cliente ideal. Mezcla: dolor, creencia equivocada, resultado con cifra (solo cifras que aparezcan en las respuestas), historia y pregunta. Nada de «¿Sabías que…?».',
        },
      ],
    },
    {
      titulo: 'Cómo suena',
      desc: 'Para que tu contenido, y lo que escriba la IA, suene a ti.',
      preguntas: [
        {
          key: 'tono', tipo: 'linea', desdeAlta: 'tono',
          label: 'Tres palabras para cómo quieres sonar.',
          ejemplo: '«Directo, técnico pero claro, cercano».',
        },
        {
          key: 'referentes', tipo: 'texto',
          label: '¿Qué creadores te gustan por CÓMO hacen el contenido, aunque no sean de tu sector?',
          ayuda: 'Pega su @ o un enlace y di qué te gusta: el ritmo, el formato, el humor, la edición…',
          ejemplo: '«@kallaway: visual arriba y él hablando abajo» · «@hormozi: frases cortas y cifras».',
        },
        {
          key: 'nunca', tipo: 'texto',
          label: '¿Qué no quieres hacer nunca en tu contenido?',
          ejemplo: '«Bailes y tendencias sin sentido» · «Prometer dinero rápido» · «Hablar mal de otros».',
        },
      ],
    },
    {
      titulo: 'Cómo lo mides',
      desc: 'Sin números no se sabe qué repetir.',
      preguntas: [
        {
          key: 'metricas', tipo: 'varias',
          label: '¿Qué números vas a mirar?',
          ayuda: 'Si no sabes cuáles, marca los tres primeros: son los que más dicen al empezar.',
          opciones: ['Retención de los primeros 3 segundos', 'Guardados y compartidos', 'Mensajes o comentarios con la palabra clave', 'Visualizaciones', 'Seguidores nuevos', 'Llamadas o ventas que vienen del contenido'],
        },
        {
          key: 'revision', tipo: 'opciones',
          label: '¿Cada cuánto vas a revisar qué funciona?',
          opciones: ['Cada semana', 'Cada dos semanas', 'Cada mes'],
        },
        {
          key: 'plan_semana', tipo: 'ia',
          label: 'Tu semana de contenido',
          ayuda: 'Pulsa «Proponer con IA»: una semana tipo con lo que has contestado. Es el punto de partida de tu calendario en HELM.',
          ia: 'Propón una semana tipo de contenido, día a día, solo con los días que quepan en el ritmo elegido. Cada línea: «Día — formato — pilar — idea concreta del vídeo o publicación — llamada a la acción». Respeta el ritmo, los formatos, cómo sale en cámara y las horas que tiene. Al final, una línea con cuándo graba todo de una vez.',
        },
      ],
    },
  ],
}

// Las preguntas en una sola lista, para guardar, contar y leer.
const conPreguntas = (f) => ({ ...f, preguntas: f.secciones.flatMap(s => s.preguntas) })

// En el orden en que se rellenan: cada uno rellena huecos del siguiente.
export const FORMULARIOS_ONBOARDING = [PARTIDA, FOCO, AVATAR, OFERTA, ESTRATEGIA].map(conPreguntas)

export const formularioPorClave = (key) => FORMULARIOS_ONBOARDING.find(f => f.key === key) || null

/** ¿Está contestada? */
export function respondida(v) {
  if (Array.isArray(v)) return v.length > 0
  return String(v ?? '').trim() !== ''
}

/** Un valor, en el texto que se guarda. */
function valorATexto(p, v) {
  if (p.tipo === 'varias') return (Array.isArray(v) ? v : []).join(SEP)
  if (p.tipo === 'escala') return v ? `${v}/5` : ''
  return String(v ?? '').trim()
}

/** De vuelta: el texto guardado → el valor del campo. */
function textoAValor(p, s) {
  const t = String(s ?? '').trim()
  if (p.tipo === 'varias') return t ? t.split(SEP).map(x => x.trim()).filter(Boolean) : []
  if (p.tipo === 'escala') { const n = parseInt(t, 10); return n >= 1 && n <= 5 ? n : '' }
  return t
}

/** Las respuestas de un formulario, en el texto que leerá la IA. */
export function aTexto(form, respuestas = {}) {
  const lineas = [`# ${form.titulo}`, form.desc ? `\n${form.desc}` : '']
  for (const p of form.preguntas || []) {
    const v = valorATexto(p, respuestas[p.key])
    if (!v) continue
    lineas.push(`\n## ${p.label}\n${v}`)
  }
  return lineas.filter(Boolean).join('\n').trim()
}

/** De vuelta: el texto guardado en la Biblioteca → respuestas, para editar. */
export function deTexto(form, texto = '') {
  const out = {}
  const partes = String(texto).split(/\n## /).slice(1)
  for (const parte of partes) {
    const [cab, ...resto] = parte.split('\n')
    const p = (form.preguntas || []).find(x => x.label === cab.trim())
    if (p) out[p.key] = textoAValor(p, resto.join('\n'))
  }
  return out
}

/**
 * Lo que falta rellenar con lo ya contestado en otro sitio: el Alta
 * (`alta`, sus respuestas tal cual) y los otros formularios de aquí (`otros`,
 * key → respuestas). Solo toca preguntas de texto vacías. Devuelve las
 * respuestas nuevas y las claves que se han rellenado, para marcarlas.
 */
export function rellenar(form, respuestas = {}, { alta = {}, otros = {} } = {}) {
  const out = { ...respuestas }
  const puestas = []
  for (const p of form.preguntas || []) {
    if (p.tipo !== 'linea' && p.tipo !== 'texto') continue
    if (respondida(out[p.key])) continue
    const deOtro = p.desde ? otros[p.desde.form]?.[p.desde.key] : null
    const deAlta = p.desdeAlta ? alta[p.desdeAlta] : null
    const v = typeof deOtro === 'string' && deOtro.trim() ? deOtro : deAlta
    if (typeof v !== 'string' || !v.trim()) continue
    out[p.key] = v.trim()
    puestas.push(p.key)
  }
  return { respuestas: out, puestas }
}

/**
 * Avisos de la ficha: lo que, según el método, flojea. Se enseñan al
 * terminar y no se guardan (se recalculan con las respuestas).
 */
export function avisos(form, r = {}) {
  const out = []
  const vacia = (k) => !respondida(r[k])
  if (form.key === 'avatar') {
    const ind = { ind_dolor: 'el dolor', ind_dinero: 'el dinero que tienen', ind_facil: 'lo fácil que es encontrarlos', ind_crece: 'lo que crece su mercado' }
    for (const [k, txt] of Object.entries(ind)) {
      if (r[k] && Number(r[k]) < 3) out.push(`Has puntuado bajo ${txt} (${r[k]}/5). Merece la pena afinar el nicho antes de invertir en anuncios.`)
    }
    if (vacia('dolor')) out.push('Falta el problema principal: es la base de los ganchos de los reels y del primer mensaje del setter.')
    if (vacia('palabras')) out.push('Faltan sus palabras: pega 3 o 4 mensajes o reseñas reales. Es lo que hace que los textos no suenen a IA.')
    if (vacia('no_cliente')) out.push('No has dicho para quién NO es. Sin eso, el setter y la prospección traen de todo.')
  }
  if (form.key === 'partida') {
    if (r.facturacion === 'Nada todavía' && vacia('vendido')) out.push('Todavía no has vendido: tu primera meta no es el contenido, son 10 conversaciones de venta con tus contactos.')
    if (r.cuesta_vender && Number(r.cuesta_vender) >= 4) out.push(`Te cuesta mucho ofrecer lo tuyo (${r.cuesta_vender}/5). Trabájalo con tu mentor antes de lanzar nada grande: una oferta perfecta que no ofreces no vende.`)
    const fr = Array.isArray(r.frenos) ? r.frenos : []
    if (fr.includes('Tengo demasiadas ideas a la vez')) out.push('Demasiadas ideas: el siguiente formulario («Qué vas a vender») es para quedarte con una.')
    if (vacia('meta_90')) out.push('Falta la meta a 90 días con número. Sin ella no se puede saber si vas bien.')
  }
  if (form.key === 'foco') {
    const sumas = [1, 2, 3].map(n => ({ n, op: r[`op${n}`], total: ['dolor', 'dinero', 'llegar', 'tu', 'entrega'].reduce((t, k) => t + (Number(r[`op${n}_${k}`]) || 0), 0) }))
      .filter(x => respondida(x.op) && x.total > 0).sort((a, b) => b.total - a.total)
    if (sumas.length > 1) out.push(`La que más suma es la opción ${sumas[0].n} (${sumas[0].total}/25): «${String(sumas[0].op).slice(0, 80)}».`)
    for (const x of sumas) {
      for (const [k, txt] of [['dolor', 'el dolor'], ['dinero', 'lo que pueden pagar']]) {
        const v = Number(r[`op${x.n}_${k}`])
        if (v && v < 3) out.push(`La opción ${x.n} puntúa bajo en ${txt} (${v}/5): es difícil vender ahí por mucho que se trabaje.`)
      }
    }
    if (vacia('elegida') || vacia('elegido_cliente')) out.push('Falta la decisión: qué vendes y a quién durante 90 días. Sin ella, el cliente ideal y la oferta quedan en el aire.')
    if (vacia('conversaciones')) out.push('No has dicho cuántas conversaciones de venta tendrás a la semana. Es lo que más adelanta las primeras ventas.')
  }
  if (form.key === 'estrategia') {
    if (vacia('accion')) out.push('Falta la acción que quieres que hagan. Sin ella el contenido entretiene pero no trae clientes.')
    if (r.horas_contenido === 'Menos de 2' && (r.ritmo === '5–7' || r.ritmo === 'Más de 7')) out.push('Muchas publicaciones para tan pocas horas: baja el ritmo o graba todo en un solo bloque a la semana con guiones de HELM.')
    if (vacia('historias')) out.push('Sin historias propias el contenido suena a cualquiera. Apunta 3: un error, un caso y por qué empezaste.')
    if (vacia('exito_90')) out.push('No has dicho qué número dirá que funciona. Sin él, a las 4 semanas solo mirarás las visualizaciones.')
  }
  if (form.key === 'avatar') {
    if (vacia('momento')) out.push('Falta el momento en que busca solución: de ahí salen los mejores ganchos y anuncios.')
    if (vacia('creencias')) out.push('Faltan sus creencias equivocadas: cada una es un vídeo que desmontar.')
  }
  if (form.key === 'oferta') {
    if (vacia('siguiente_paso')) out.push('Falta qué tiene que hacer el interesado para comprarte. Un solo camino, el mismo en todo tu contenido.')
    if (vacia('valor_resultado')) out.push('No has dicho cuánto vale el resultado para tu cliente. Es contra lo que se mide tu precio.')
    const pr = Array.isArray(r.pruebas) ? r.pruebas : []
    if (!pr.length || pr.includes('Todavía ninguna')) out.push('No tienes pruebas: consigue 3 testimonios (aunque sea con un precio especial a los primeros) antes de subir el precio.')
    else if (!pr.includes('Testimonios en vídeo')) out.push('No tienes testimonios en vídeo: graba 2. Es la prueba que más sube la probabilidad de que te crean.')
    if (r.esfuerzo && Number(r.esfuerzo) >= 4) out.push(`Le pides mucho esfuerzo al cliente (${r.esfuerzo}/5). Piensa qué más le puedes dar hecho.`)
    if (vacia('hecho')) out.push('No le das nada hecho. Plantillas, guiones o procesos listos bajan el tiempo y el esfuerzo, y suben el valor.')
    if (vacia('garantia_tipo') || r.garantia_tipo === 'Ninguna') out.push('Sin garantía. Una condicional («si haces X y no consigues Y…») quita el miedo sin arriesgar mucho.')
    if (vacia('alternativa')) out.push('Falta con qué te compara el cliente: sin eso, el precio no tiene contra qué medirse.')
    if (vacia('plazas')) out.push('No has dicho cuántos clientes puedes atender al mes. Sin ese número no hay escasez honesta.')
  }
  return out
}
