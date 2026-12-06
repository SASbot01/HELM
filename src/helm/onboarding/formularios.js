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
// Los dos de ahora (6-dic-2026) salen de cinco vídeos que pasó Alex: el
// cliente ideal (Lorenzo Self Publish y Wilson Acero) y la oferta (tres
// resúmenes de «$100M Offers» de Alex Hormozi). Estudio y transcripciones en
// ~/code/onboarding-oferta-avatar (Mac de Alex). 30 preguntas cada uno.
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

const AVATAR = {
  key: 'avatar',
  titulo: 'Tu cliente ideal',
  desc: 'A quién le vendes, qué le duele, qué quiere y cómo habla. Va antes que la oferta: la oferta se construye para alguien concreto.',
  minutos: 15,
  secciones: [
    {
      titulo: 'A quién ayudas',
      desc: 'El nicho. Si hablas a todo el mundo, no le hablas a nadie.',
      preguntas: [
        {
          key: 'quien', tipo: 'linea', desdeAlta: 'sector',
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
  minutos: 15,
  secciones: [
    {
      titulo: 'Qué vendes',
      desc: 'El producto es lo que entregas. La oferta es cómo lo vendes: esa la construimos después.',
      preguntas: [
        {
          key: 'producto', tipo: 'texto', desdeAlta: 'estrella',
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
          key: 'precio', tipo: 'linea', desdeAlta: 'ticket',
          label: '¿Cuánto cuesta?',
          ejemplo: '«690 €/mes con compromiso de 3 meses».',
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
          key: 'faq', tipo: 'texto',
          label: '¿Qué te preguntan siempre antes de comprar, y qué contestas?',
          ayuda: 'De 3 a 5 preguntas, cada una con tu respuesta.',
          ejemplo: '«¿Tengo que salir yo en los vídeos? Sí, pero te lo damos guionizado» · «¿Hay permanencia? 3 meses» · «¿Funciona en un pueblo? Sí, con anuncios a 10 km».',
        },
      ],
    },
  ],
}

// Las preguntas en una sola lista, para guardar, contar y leer.
const conPreguntas = (f) => ({ ...f, preguntas: f.secciones.flatMap(s => s.preguntas) })

export const FORMULARIOS_ONBOARDING = [conPreguntas(AVATAR), conPreguntas(OFERTA)]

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
  if (form.key === 'oferta') {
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
