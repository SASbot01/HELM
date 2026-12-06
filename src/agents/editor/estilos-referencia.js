// HELM — Editor de reels: la biblioteca de estilos de referencia (46).
//
// Cada estilo lleva el NOMBRE DEL PERFIL de donde sale (lo pidió Alex el
// 2026-10-19). En el editor, cada tarjeta tiene dos botones:
//   · «Crear»         → abre el taller con ese estilo: subes tu vídeo y HELM lo
//                       monta con `estilo`, que son parámetros REALES del motor
//                       (los de ./estilo.js: subtítulos, punch-in, corte,
//                       recursos y música). Siempre pasan por normalizaEstilo:
//                       lo que no se dice aquí, va como el de HELM.
//   · «Copiar prompt» → copia `prompt`, para que Claude lo haga por el MCP con
//                       todo lo que el motor no hace (rótulos, gráficos, SFX…).
//
// De dónde sale cada uno:
//   · Los 8 primeros, de mirar FOTOGRAMAS reales de sus reels (los 6 de
//     2026-10-19, marcoalbanny el 2026-10-27 y bellucciproduction el
//     2026-11-02): por eso traen `reels` con su portada
//     (public/agentes/editor-estilos/). Lo que un fotograma no da (el
//     ritmo exacto) va marcado «a ajustar».
//   · ashokreddyai (2026-11-04) y los 13 del final (2026-12-02, reels que
//     mandó Alex como referencia), también de fotogramas reales. Los 13 se
//     midieron además en el navegador: un analizador recorrió cada vídeo cada
//     0,2 s comparando fotogramas para contar los cambios de plano (de ahí
//     los «un cambio cada ~N s» de sus prompts) y sacó 12–24 fotogramas por
//     reel. La música no se oyó: va marcada «no verificada».
//   · Los otros 24, de la investigación de 2026-10-27 (creadores de negocio,
//     marketing e IA en español e inglés, con fuentes públicas en `fuentes`).
//     Ese mismo día se les puso un reel de ejemplo real a cada uno (de su
//     Instagram, salvo Iman Gadzhi y Jeff Su, de YouTube) con su portada a
//     360×640; sin reel, la tarjeta enseñaría la vista previa hecha con CSS a
//     partir de `estilo`. `confianza` dice cuánto está documentado su modo de
//     editar: con «baja», el estilo es aproximado.
//     Lo marcado «[aprox.]» en el prompt no está verificado en una fuente.
//
// Cuáles 30 de la investigación (provisional, A CONFIRMAR CON ALEX): la orden pedía «6 de antes +
// 24 nuevos» y a la vez «los 30 de la investigación sin el Ali Abdaal repetido
// y uno más de habla hispana», que serían 36. Para quedarse en 30, de los 29
// creadores distintos de la investigación salieron 6:
//   · Paddy Galloway: lo suyo es la doctrina de miniaturas (va a Portadas);
//   · cinco de los seis de confianza «baja»: Oscar Feito, Jürgen Klarić y
//     Josef Ajram (en español) y Justin Welsh y Grant Cardone (en inglés).
// No es un criterio limpio: Laura Ribas, también «baja», se quedó, y el
// hispano añadido (Marcos Vázquez) es «baja» también. Si Alex prefiere a
// Feito, Klarić o Ajram, entran en lugar de los de inglés que menos le sirvan.
// Los enlaces van al perfil donde más publica cada uno (Instagram, YouTube, X o
// su web): la tarjeta dice cuál es.
//
// Lo que NUNCA se copia: la cara, la voz, el logo, la marca ni el contenido de
// nadie. Un estilo es solo cómo se edita (y los reels de ejemplo son
// referencias para sacarlo, no para copiarlos).
//
// Qué estilos ve cada perfil (2026-12-02): por defecto, todos. Un perfil puede
// tener su propia lista de claves en `clients.config.editor_estilos_ref`
// (CONFIG_ESTILOS_PERFIL); entonces su galería, la cuenta de su oficina y
// «Crear» (api/editor.js lo comprueba también) se quedan en esos. La lista es
// un dato del perfil, no del código: se pone con una migración o un
// `update clients set config = config || '{"editor_estilos_ref": [...]}'`.
// Elena Fontecha la tiene desde la migración 141.
//
// Uso:
//   import { ESTILOS_REFERENCIA, TEMAS, IDIOMAS, buscaReferencia, estiloDeReferencia } from './editor/estilos-referencia'
//   estiloDeReferencia('hormozi')   // → el estilo completo y válido, listo para el motor
//   referenciasPermitidas(client.config?.editor_estilos_ref)   // → los estilos que ve ese perfil
import { normalizaEstilo } from './estilo.js'

// Lo que se añade a cada prompt: el estilo es la edición, no la persona.
const SOLO_ESTILO = ' Copia solo cómo edita: nunca su cara, su voz, su logo, su marca ni su contenido.'

// Los temas del filtro de la galería (el `nicho` de cada uno es más fino).
export const TEMAS = Object.freeze({
  negocio: 'Negocio y finanzas',
  marketing: 'Marketing y ventas',
  ia: 'IA y tecnología',
  creadores: 'Creadores y marca personal',
  productividad: 'Productividad',
  mentalidad: 'Mentalidad',
  fitness: 'Fitness y salud',
  filmmaking: 'Filmmaking y vídeo',
})

export const IDIOMAS = Object.freeze({ es: 'Español', en: 'Inglés', pt: 'Portugués' })

const ig = (perfil) => `https://www.instagram.com/${perfil}/`

export const ESTILOS_REFERENCIA = [
  // ── Los 7 sacados de fotogramas reales ────────────────────────────────────
  {
    clave: 'rpn',
    nombre: 'rpn',
    nicho: 'noticias de IA / tech',
    tema: 'ia',
    idioma: 'en',
    enlace: ig('rpn'),
    prototipoMiniatura: true, // Dd4WsE-Pd43 vale además de prototipo de portada
    reels: [
      { shortcode: 'DecWaVFJC4v', url: 'https://www.instagram.com/reel/DecWaVFJC4v/', caption: 'Google is releasing Gemini 4 Argon today', likes: 4174 },
      { shortcode: 'Dd4WsE-Pd43', url: 'https://www.instagram.com/reel/Dd4WsE-Pd43/', caption: 'OpenAI just launched dots (GPT-6 Astra)', likes: 19552 },
    ],
    // Pantalla partida (render arriba, persona abajo), mayúsculas de 1–3
    // palabras a media altura con resalte amarillo, cortes cada ~2 s.
    estilo: {
      palabrasPorBloque: 2, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#FFD60A', colorBorde: '#000000',
      tamano: 80, borde: 6, posicion: 52, zoom: true, zoomCada: 3, zoomFactor: 1.08,
      pausaFrase: 0.5, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'arriba', recursoDuracion: 2, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de rpn (divulgación tech). Alterna dos modos: (1) PANTALLA PARTIDA — arriba un render o gráfico 3D que explica el tema con rótulos tipo etiqueta (cajas con línea que señalan cada parte, acentos neón cian/verde); abajo el talking head en estudio, con luz cinematográfica y poca profundidad de campo. (2) B-ROLL a pantalla completa cuando se ilustra algo (capturas de producto, grabaciones de pantalla de la app/web de la que se habla). Subtítulos: blancos, negrita, MAYÚSCULAS, 1–3 palabras por bloque, centrados a media altura; resalta alguna palabra o cifra clave en amarillo. Corte rápido y seco (cambia de plano o b-roll cada ~2 s) con algún punch-in. Paleta oscura, alto contraste. Tono: noticia tech enérgica. [Ritmo exacto de cortes y zoom: ajustar al analizar el audio.]' + SOLO_ESTILO,
  },
  {
    clave: 'austingeorgas',
    nombre: 'austingeorgas',
    nicho: 'motivación / vision board',
    tema: 'mentalidad',
    idioma: 'en',
    enlace: ig('austingeorgas'),
    reels: [
      { shortcode: 'DAzCFqTRxWm', url: 'https://www.instagram.com/reel/DAzCFqTRxWm/', caption: 'Your life can change at any moment', likes: 9589 },
    ],
    // Subtítulo limpio en minúscula a media altura; collages con zoom rápido y
    // música épica por encima (los titulares recortados van por el prompt).
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 64, borde: 3, posicion: 55, zoom: true, zoomCada: 3, zoomFactor: 1.1,
      silencioMax: 0.35, silencioDeja: 0.1, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.22,
    },
    prompt: 'Edita el reel en el estilo de austingeorgas (motivacional, vision board). Las palabras clave aparecen con tipografía RECORTADA tipo revista (ransom note: cada letra en una fuente y color distintos) sobre COLLAGES de fotos (tablero de visión) animados con zoom rápido. Intercala b-roll de vida aspiracional: apartamento con vistas a la ciudad, éxito tranquilo, lifestyle. Subtítulos del discurso en blanco, minúscula, sans-serif limpia, pocas palabras, a media altura (distintos de la tipografía decorativa de los titulares). Música épica en crescendo. Color natural y cálido en el metraje; las letras recortadas de colores son el acento. [Ritmo de cortes: ajustar al audio.]' + SOLO_ESTILO,
  },
  {
    clave: 'pedrobuerbaum',
    nombre: 'pedrobuerbaum',
    nicho: 'negocio / mentalidad',
    tema: 'negocio',
    idioma: 'es',
    enlace: ig('pedrobuerbaum'),
    reels: [
      { shortcode: 'DefGBtXkpLl', url: 'https://www.instagram.com/reel/DefGBtXkpLl/', caption: 'La pregunta detrás de cada decisión que tomo', likes: 6895 },
    ],
    // Una toma cinematográfica y sobria: sin zoom, cortes suaves que respiran,
    // subtítulo pequeño en minúscula y sin resalte.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 58, borde: 2, posicion: 60, zoom: false,
      pausaFrase: 0.8, silencioMax: 0.6, silencioDeja: 0.2, recursosModo: 'corte', recursoDuracion: 3.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de pedrobuerbaum (negocio/mentalidad premium, en español). Una sola toma CINEMATOGRÁFICA y de moda: el protagonista con gafas de sol y ropa negra, en la calle de una ciudad con coches de fondo; cámara con poca profundidad de campo y color desaturado/frío, look caro. Monólogo directo a cámara. Subtítulos blancos, minúscula, sans-serif, pocas palabras, alineados abajo a la izquierda a media altura. Ritmo suave, cortes limpios entre tomas de la misma escena, SIN gráficos ni rótulos. Sobrio y elegante. [Ritmo de cortes: ajustar al audio.]' + SOLO_ESTILO,
  },
  {
    clave: 'samzia',
    nombre: 'samzia',
    nicho: 'mentalidad / grind',
    tema: 'mentalidad',
    idioma: 'en',
    enlace: ig('samzia'),
    reels: [
      { shortcode: 'DeZzFbfPCw-', url: 'https://www.instagram.com/reel/DeZzFbfPCw-/', caption: 'Don’t have time to sit and relax', likes: 32413 },
      { shortcode: 'DdcjzkthTA7', url: 'https://www.instagram.com/reel/DdcjzkthTA7/', caption: 'You know exactly what you need to be doing', likes: 9476 },
    ],
    // Una palabra grande por plano, centrada; todo b-roll y la música manda.
    estilo: {
      palabrasPorBloque: 1, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 96, borde: 3, posicion: 50, zoom: true, zoomCada: 2, zoomFactor: 1.05,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.3,
    },
    prompt: 'Edita el reel en el estilo de samzia (mentalidad, grind hacia el éxito). SOLO b-roll cinematográfico, oscuro y aspiracional, sin talking head: skyline nocturno con luces de ciudad, figura con capucha frente a pantallas de código/trading, interiores de lujo minimalistas. Color frío, oscuro, alto contraste, poca profundidad de campo. Subtítulos blancos, negrita, minúscula, UNA palabra por plano, centrados a media altura, al ritmo de la música. Cada plano dura ~2 s con una sola palabra: muy minimalista. Tono: grind solitario, épico. [Ritmo exacto al audio.]' + SOLO_ESTILO,
  },
  {
    clave: 'felipetambara.ia',
    nombre: 'felipetambara.ia',
    nicho: 'IA / listas de herramientas',
    tema: 'ia',
    idioma: 'pt',
    enlace: ig('felipetambara.ia'),
    // Probado de verdad el 2026-10-19 en el reel 1019 de Alex (render con
    // Pillow + ffmpeg en el server, helm-ops/tmp/edicion-1019/render.py).
    reels: [
      { shortcode: 'Db1JYvvRXxG', url: 'https://www.instagram.com/reel/Db1JYvvRXxG/', caption: 'Salva esse vídeo pra não perder as ferramentas', likes: 12900 },
    ],
    // Talking head fijo (sin zoom), subtítulo en minúscula sobre el pecho,
    // corte seco y la voz a −14 LUFS, como en el reel probado.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 60, borde: 2, posicion: 66, zoom: false,
      silencioMax: 0.35, silencioDeja: 0.1, volumen: -14, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de felipetambara.ia (listas de herramientas). Talking head fijo, sin b-roll. Cada vez que dice «usa esto para X», CORTE SECO a un set nuevo, un fotograma antes de la frase: arriba un TÍTULO en serif blanca (Instrument Serif) curvado en arco, en español («Generar ideas», «Generar vídeos», «Generar imágenes», «Organización», «Automatizaciones»); a la izquierda una COLUMNA de 4 apps de esa categoría (icono de app con esquinas redondeadas + nombre en blanco seminegrita; logos sin tarjeta tal cual), que entra con un pop corto de un fotograma por fila. Ningún nombre puede tapar ojos o boca: si es largo, va en la última fila. Subtítulos en minúscula, blancos, sans medium (Inter), palabra a palabra, abajo a la derecha sobre el pecho, en trozos «usa esto para» + palabra clave, sin pasar del 86 % del ancho (botones de Instagram). Si el fondo es claro, degradado oscuro suave arriba y a la izquierda y sombra doble en los textos. Cierre en «guarda este vídeo»: título «Guárdalo» + icono de guardar. Audio normalizado a −14 LUFS, pico ≤ −2 dBTP. Primer fotograma con el set completo (es la portada por defecto).' + SOLO_ESTILO,
  },
  {
    clave: 'izansimon',
    nombre: 'izansimon',
    nicho: 'fitness',
    tema: 'fitness',
    idioma: 'es',
    enlace: ig('izansimon'),
    reels: [
      { shortcode: 'DeR0RncIjeH', url: 'https://www.instagram.com/reel/DeR0RncIjeH/', caption: 'Comenta “RECOMPOSICIÓN” y te mando el sistema', likes: 725 },
    ],
    // Pódcast con tarjetas insertadas: el motor las pone arriba con la persona
    // abajo (lo más parecido al picture-in-picture); resalte rosa de su borde.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FF6FB5', colorBorde: '#000000',
      tamano: 66, borde: 4, posicion: 70, zoom: true, zoomCada: 5, zoomFactor: 1.05,
      silencioMax: 0.45, silencioDeja: 0.14, recursosModo: 'arriba', recursoDuracion: 3, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de izansimon (fitness, en español, formato pódcast/reacción). Talking head con micrófono de pódcast y fondo de ventana con skyline. Sobre la parte inferior, TARJETAS INSERTADAS (picture-in-picture) con borde de color (rosa) que muestran aquello de lo que habla: fotos de físico antes/después, capturas. Dos tipos de subtítulo: (a) una ETIQUETA de tema en caja negra redondeada con texto blanco en minúscula (p. ej. «el poder de la recomposición corporal»), que aparece cuando toca el punto; y (b) el subtítulo del habla en blanco, palabra a palabra. Ritmo medio; corta a la imagen insertada justo cuando la menciona. Color natural y brillante. [Ritmo de cortes: ajustar al audio.]' + SOLO_ESTILO,
  },
  {
    // Añadido el 2026-10-27 a petición de Alex, de mirar los 59 fotogramas del
    // reel (uno por segundo) y su transcripción en el corpus (marcoalbanny).
    clave: 'marcoalbanny',
    nombre: 'marcoalbanny',
    nicho: 'filmmaking / color y cámara explicados',
    tema: 'filmmaking',
    idioma: 'es',
    enlace: ig('marcoalbanny'),
    reels: [
      { shortcode: 'De9uLd4NiCA', url: 'https://www.instagram.com/reel/De9uLd4NiCA/', caption: '8 bits vs 10 bits: ¿de verdad se nota? 🎨', likes: 828 },
    ],
    // Animación explicativa sin persona a cámara: lo que pone el motor son los
    // subtítulos karaoke abajo (mayúsculas, la cifra clave en cian), sin
    // punch-in, cortes limpios de voz en off y los recursos a pantalla
    // completa; los gráficos y la interfaz técnica van por el prompt.
    estilo: {
      palabrasPorBloque: 4, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#22D3EE', colorBorde: '#000000',
      tamano: 56, borde: 0, posicion: 72, zoom: false,
      pausaFrase: 0.4, silencioMax: 0.25, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de marcoalbanny (explicador técnico de filmmaking, en español). Todo es ANIMACIÓN sobre voz en off, sin persona a cámara: fondo azul noche (#0B1020) con un brillo radial suave y una rejilla muy tenue. Arriba, una cabecera fija de interfaz en monoespaciada pequeña («● REC // TEMA» a la izquierda y «A VS B» a la derecha) y una barra de progreso fina en cian abajo del todo. El vídeo va por CAPÍTULOS numerados en monoespaciada («01 // EL PÍXEL», «02 // TONOS POR CANAL», «03 // COLORES TOTALES»…), uno por idea. Dos colores de marca para la comparación: ÁMBAR (#F5A623) para la opción A y CIAN (#22D3EE) para la B, siempre los mismos. Cada idea se ve con un GRÁFICO que se construye al ritmo de la voz: barras de color, escaleras de tonos que suben, contadores que cuentan hasta la cifra (16.777.216 → 1.073.741.824, «×64»), comparación lado a lado con etiquetas en píldora, deslizadores de un «editor de color» que se mueven, y tarjetas con casillas que se marcan una a una. Remata cada bloque con un SELLO inclinado tipo etiqueta («SE ROMPE» en rojo, «AGUANTA» en cian, «SUFICIENTE» en ámbar, «SIN DUDAR»). Titulares en sans muy gruesa en mayúsculas, grandes y centrados. Subtítulos karaoke abajo, en mayúsculas y negrita: la palabra que suena en blanco, las que vienen en gris y las cifras o palabras clave en el color de su opción. Cierre: «LA REGLA» y la frase final enorme en cian, con una barra arcoíris y una línea pequeña en monoespaciada («A · B · TÚ DECIDES»). Ritmo: un cambio de gráfico por frase (2-4 s), animaciones de entrada rápidas y suaves, sin cortes bruscos; música electrónica muy baja. [Duración de cada animación: ajustar a la voz.]' + SOLO_ESTILO,
  },

  {
    // Añadido el 2026-11-02 a petición de Alex, de mirar el reel fotograma a
    // fotograma (uno por segundo, 36 s) y su transcripción en el corpus.
    clave: 'bellucciproduction',
    nombre: 'bellucciproduction',
    persona: 'Bellucci Brothers',
    nicho: 'productora de vídeo / marca para negocios (Miami)',
    tema: 'filmmaking',
    idioma: 'en',
    enlace: ig('bellucciproduction'),
    reels: [
      { shortcode: 'DeSBBMIuNv5', url: 'https://www.instagram.com/reel/DeSBBMIuNv5/', caption: 'MIAMI ENTREPRENEURS: your brand is EVERYTHING', likes: 2439 },
    ],
    // Lo que pone el motor: UNA palabra blanca a la altura del pecho, sin borde
    // (sobre fondo desenfocado se lee sola), la clave en rosa, frases cortadas
    // a ras y recursos a corte rápidos para el montaje de ciudad. El resto (la
    // palabra gigante detrás del sujeto, los neones, los gráficos y el cierre)
    // va por el prompt.
    estilo: {
      palabrasPorBloque: 1, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FF4FD8', colorBorde: '#000000',
      tamano: 56, borde: 0, posicion: 55, zoom: false,
      pausaFrase: 0.35, silencioMax: 0.25, silencioDeja: 0.06, quitarTomas: true, quitarMuletillas: true,
      recursosModo: 'corte', recursoDuracion: 1.5, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de bellucciproduction (productora de vídeo de Miami: anuncio de marca personal para negocios, en inglés). Talking head CAMINANDO hacia cámara al aire libre, plano medio-largo con mucha profundidad de campo (fondo de ciudad muy desenfocado), y un sitio distinto en cada frase con la misma ropa: calle con tráfico, plaza, un rótulo de neón, el paseo junto al agua y un muelle. Subtítulos de UNA palabra cada vez, en blanco, sans en negrita y pequeña, centrada a la altura del pecho. Las palabras clave se convierten en TÍTULOS gigantes: «your BRAND» en dos tamaños apilados (la pequeña en blanco, la grande en degradado rosa-magenta), «VIDEOS / you need BETTER» con la palabra fuerte en azul, a veces colocadas DETRÁS del sujeto (recorte de la persona por delante del texto). Rótulos en NEÓN manuscrito rosa que se encienden con parpadeo («Miami», «Dale!»). Entre el gancho y el desarrollo, un MONTAJE de ciudad de 6-7 planos de menos de 1 s: dron sobre la playa, macro de las gafas de sol, contrapicado girando entre rascacielos, hiperlapso de calle, vida nocturna con gran angular y el skyline de noche con el neón, unidos con transiciones de barrido y rampas de velocidad. GRÁFICOS animados alrededor del sujeto cuando lo nombra: el año («2026») girando dentro de un anillo, los iconos de las redes (Instagram, YouTube, TikTok, Facebook, Discord, Threads) orbitando a su alrededor en 3D y una curva de crecimiento morado-naranja que sube por detrás. Color cálido y saturado, paleta Miami Vice (rosa, turquesa, cielo azul). Cierre: «SEND US A MESSAGE» enorme en blanco detrás del sujeto y, a negro, el logotipo de la productora. Ritmo: corte en cada frase (2-3 s), música electrónica con pegada y efectos de barrido en las transiciones. [Duración de cada plano del montaje: ajustar a la música.]' + SOLO_ESTILO,
  },

  // ── Negocio y ventas, en inglés ───────────────────────────────────────────
  {
    clave: 'hormozi',
    nombre: 'hormozi',
    persona: 'Alex Hormozi',
    nicho: 'negocio / ventas',
    tema: 'negocio',
    idioma: 'en',
    enlace: ig('hormozi'),
    confianza: 'alta',
    fuentes: [
      'https://www.choppity.com/tools/recreate-video-editing-style/alex-hormozi/',
      'https://riverside.com/blog/hormozi-style-videos',
      'https://quso.ai/blog/how-to-edit-reels-and-shorts-like-alex-hormozi.html',
    ],
    reels: [
      { shortcode: "Ddii_P4BHns", url: "https://www.instagram.com/reel/Ddii_P4BHns/", caption: "Four ways to change human behavior", likes: 127592 },
    ],
    // El más imitado: mayúsculas blancas con borde negro grueso, la palabra que
    // suena en amarillo, 2–4 palabras en el tercio bajo, jump cut cada 1–3 s y
    // punch-in del 10–20 %. Casi sin b-roll y con la música muy baja.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#FFD60A', colorBorde: '#000000',
      tamano: 84, borde: 8, posicion: 68, zoom: true, zoomCada: 2.5, zoomFactor: 1.12,
      pausaFrase: 0.45, silencioMax: 0.25, silencioDeja: 0.06, quitarTomas: true, quitarMuletillas: true, volumen: -14,
      recursosModo: 'corte', recursoDuracion: 1.5, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de Alex Hormozi (@hormozi, negocio y ventas). Una sola persona a cámara sobre fondo oscuro, llenando más del 60 % del cuadro. Jump cut cada 1–3 s alternando plano medio y primer plano, sin pausas ni muletillas; el corte cae en la palabra de énfasis. Punch-in digital frecuente del 10–20 %. Subtítulos desde el primer fotograma: sans muy gruesa en MAYÚSCULAS (tipo Montserrat Black [aprox.]), blancos con contorno negro grueso y sombra ligera, 2–4 palabras visibles, la palabra que suena en AMARILLO, centrados en el tercio inferior, con un pequeño rebote al entrar. B-roll mínimo o nulo. Alto contraste, negros profundos, piel cálida. Voz muy limpia y cercana, música de fondo muy baja, sin efectos en las transiciones. Gancho: una afirmación rotunda o a contracorriente, sin intro ni marca.' + SOLO_ESTILO,
  },
  {
    clave: 'leilahormozi',
    nombre: 'leilahormozi',
    persona: 'Leila Hormozi',
    nicho: 'liderazgo / empresa',
    tema: 'negocio',
    idioma: 'en',
    enlace: ig('leilahormozi'),
    confianza: 'media',
    fuentes: [
      'https://www.choppity.com/tools/recreate-video-editing-style/leila-hormozi/',
      'https://www.choppity.com/tools/recreate-video-editing-style/',
    ],
    reels: [
      { shortcode: "C8K6GUrSGX1", url: "https://www.instagram.com/reel/C8K6GUrSGX1/", caption: "We all have had that one manager that makes things more difficult", likes: 213613 },
    ],
    // El contrapunto calmado: sin subtítulos quemados, tomas de 3–8 s, las
    // pausas se dejan a propósito, sin zoom y casi sin música.
    estilo: {
      subtitulos: false, palabrasPorBloque: 5, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 56, borde: 0, posicion: 72, zoom: false,
      pausaFrase: 1, silencioMax: 1, silencioDeja: 0.35, recursosModo: 'corte', recursoDuracion: 3.5, musicaVolumen: 0.04,
    },
    prompt: 'Edita el reel en el estilo de Leila Hormozi (@leilahormozi, liderazgo y empresa): calma y autoridad. Foco total en quien habla, SIN subtítulos quemados (como mucho los de la plataforma). Tomas largas de 3–8 s, pocos jump cuts y las pausas se dejan a propósito para dar peso. Plano medio centrado de cintura para arriba, encuadre constante, sin zoom. Texto en pantalla raro: si aparece, sans limpia en minúscula normal, blanca y sin contorno. Sin b-roll, gráficos ni emojis. Color neutro cálido y algo desaturado (fondo beige, negros un poco levantados, luz suave). Audio limpio con el aire natural de la sala y, casi siempre, SIN música. Sin transiciones. Gancho: una afirmación directa o una pregunta que reta; la seguridad al decirlo es el gancho.' + SOLO_ESTILO,
  },
  {
    clave: 'imangadzhi',
    nombre: 'imangadzhi',
    persona: 'Iman Gadzhi',
    nicho: 'agencias / emprendimiento',
    tema: 'negocio',
    idioma: 'en',
    enlace: ig('imangadzhi'),
    confianza: 'media',
    fuentes: [
      'https://www.opus.pro/pt-br/blog/how-to-edit-instagram-reels-exactly-like-iman-ghadzi',
      'https://submagic.co/blog/how-to-make-captions-like-iman-gadzhi',
      'https://ark.beehiiv.com/p/iman-gadzhi-broke-youtube-made-millions',
    ],
    reels: [
      { shortcode: "wtDDjBOfTZo", url: "https://www.youtube.com/watch?v=wtDDjBOfTZo", caption: "Give Me 26 minutes, I'll Give You 10,000 hours of Claude Knowledge (YouTube)", likes: 46237 },
    ],
    // Subtítulo de un solo color blanco, en minúscula, sin resalte de color;
    // cambios de ángulo frecuentes con zoom suave y b-roll que marca el ritmo.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 62, borde: 2, posicion: 62, zoom: true, zoomCada: 3, zoomFactor: 1.05,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.14,
    },
    prompt: 'Edita el reel en el estilo de Iman Gadzhi (@imangadzhi, agencias y emprendimiento): cinematográfico y de marca personal. Cambios de ÁNGULO frecuentes para que nunca se pare y zoom-in sutil para dar cercanía. El b-roll marca el ritmo (puede ser metraje antiguo propio, como un flashback). Subtítulos de UN solo color, BLANCO, en minúscula; la palabra que suena pasa de fina a NEGRITA en vez de cambiar de color; nada de colores fosforito ni transiciones llamativas entre líneas. Tipografía sin verificar (Helvetica o Montserrat [aprox.]). Ritmo rápido guiado por el gancho, color cálido y de cine [aprox.]. La historia personal es la columna del vídeo.' + SOLO_ESTILO,
  },
  {
    clave: 'codiesanchez',
    nombre: 'codiesanchez',
    persona: 'Codie Sanchez',
    nicho: 'compra de empresas / inversión',
    tema: 'negocio',
    idioma: 'en',
    enlace: ig('codiesanchez'),
    confianza: 'alta',
    fuentes: [
      'https://www.choppity.com/tools/recreate-video-editing-style/codie-sanchez/',
      'https://builtin.com/job/youtube-video-editor/7340580',
    ],
    reels: [
      { shortcode: "De9yUHXDwQN", url: "https://www.instagram.com/reel/De9yUHXDwQN/", caption: "Do not be afraid.", likes: 8415 },
    ],
    // Subtítulo grande blanco sin contorno (solo una sombra), en minúscula
    // normal, en bloques de varias palabras abajo; ritmo conversacional.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#1A1A1A',
      tamano: 70, borde: 2, posicion: 70, zoom: true, zoomCada: 5, zoomFactor: 1.05,
      pausaFrase: 0.65, silencioMax: 0.45, silencioDeja: 0.14, recursosModo: 'corte', recursoDuracion: 2.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de Codie Sanchez (@codiesanchez, compra de pequeñas empresas e inversión). Plano medio centrado con el estudio a la vista detrás (cálido, cargado de objetos). Ritmo conversacional, de 2 a 5 s por plano, jump cuts entre ángulos y algún inserto de b-roll de vez en cuando. Subtítulos en sans NEGRITA, en minúscula normal, GRANDES, BLANCOS sin contorno y con una sombra ligera, en bloques de varias líneas abajo al centro; a veces una sola palabra en mayúsculas para enfatizar. El gancho va en TEXTO GRANDE en el primer fotograma (ocupa el tercio de abajo): una promesa concreta, una lista numerada o una afirmación rotunda, que se entienda sin sonido. Color cálido y natural, saturación un poco subida, sin etalonaje pesado. Micro directo y limpio, música sutil o ninguna.' + SOLO_ESTILO,
  },
  {
    clave: 'thediaryofaceo',
    nombre: 'thediaryofaceo',
    persona: 'Steven Bartlett (The Diary of a CEO)',
    nicho: 'pódcast de negocio / entrevistas',
    tema: 'negocio',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@TheDiaryOfACEO',
    confianza: 'media',
    fuentes: [
      'https://en.wikipedia.org/wiki/The_Diary_of_a_CEO',
      'https://www.entertainmentcareers.net/flightstory/head-of-youtube-packaging-and-strategy-the-diary-of-a-ceo/job/529232/',
      'https://thenathanbarryshow.transistor.fm/episodes/grace-miller',
    ],
    reels: [
      { shortcode: "DeFSLXCP3t7", url: "https://www.instagram.com/reel/DeFSLXCP3t7/", caption: "Such a beautiful story! (@steven)", likes: 237548 },
    ],
    // Clips de entrevista: subtítulos grandes con la frase fuerte resaltada,
    // cortes que respetan la conversación y algún inserto.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFB020', colorBorde: '#000000',
      tamano: 70, borde: 4, posicion: 66, zoom: true, zoomCada: 6, zoomFactor: 1.06,
      pausaFrase: 0.8, silencioMax: 0.5, silencioDeja: 0.15, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de los clips de The Diary of a CEO (@thediaryofaceo, entrevistas de negocio): un trozo de conversación larga recortado en su momento más fuerte. Look de estudio cinematográfico con luz de contraste [aprox.], plano y contraplano si hay dos cámaras. Subtítulos grandes quemados, con la frase clave resaltada [color: aprox.]. Cortes que respetan el hilo de la conversación (sin dejarla a saltos) y algún inserto o b-roll de apoyo. Gancho: la frase más chocante o contraria del clip, en el primer segundo. El empaquetado manda: el primer fotograma y el texto del gancho se piensan para el CTR.' + SOLO_ESTILO,
  },
  {
    clave: 'gregisenberg',
    nombre: 'gregisenberg',
    persona: 'Greg Isenberg',
    nicho: 'ideas de startups con IA',
    tema: 'negocio',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@GregIsenberg',
    confianza: 'media',
    fuentes: [
      'https://moon.fm/podcasts/786918',
      'https://requestforstartups.substack.com/p/multipreneurship-and-the-future-of',
      'https://www.youtube.com/@GregIsenberg',
    ],
    reels: [
      { shortcode: "DeuNPzXxKqQ", url: "https://www.instagram.com/reel/DeuNPzXxKqQ/", caption: "People keep talking about AI software factories… What are they?", likes: 303 },
    ],
    // Clips de vídeo-pódcast: palabra a palabra con la palabra clave en verde
    // (cifras y dinero), cortes rápidos y zoom a la cara en el remate.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#22C55E', colorBorde: '#000000',
      tamano: 72, borde: 6, posicion: 66, zoom: true, zoomCada: 3.5, zoomFactor: 1.1,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2.5, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de los clips de Greg Isenberg (@gregisenberg, ideas de startups e IA): un trozo de su vídeo-pódcast convertido en vertical. Subtítulos quemados palabra a palabra con las palabras clave resaltadas [color: aprox.], cortes rápidos, zoom a la cara en el remate y b-roll de las webs o cifras que se mencionan (capturas a pantalla completa). Ritmo mucho más agresivo que el del pódcast. Gancho: una frase potente del invitado, con una cifra o una afirmación tajante. Estructura: idea → desarrollo → acción concreta.' + SOLO_ESTILO,
  },

  // ── Negocio y marketing, en español ───────────────────────────────────────
  {
    clave: 'mastermunozoficial',
    nombre: 'mastermunozoficial',
    persona: 'Carlos «Máster» Muñoz',
    nicho: 'emprendimiento / ventas',
    tema: 'negocio',
    idioma: 'es',
    enlace: 'https://www.youtube.com/@mastermunozoficial',
    confianza: 'media',
    fuentes: [
      'https://www.planetadelibros.com/autor/carlos-master-munoz/000055497',
      'https://www.mediotiempo.com/otros-mundos/carlos-master-munoz-se-retira-de-las-redes-sociales',
      'https://www.merca20.com/carlos-munoz-anuncia-su-nueva-estrategia-de-contenido-para-triunfar-en-redes',
    ],
    reels: [
      { shortcode: "De-oJa4xPVo", url: "https://www.instagram.com/reel/De-oJa4xPVo/", caption: "Elon Musk anunció este proyecto en 2018… para lanzarlo en 2028", likes: 97 },
    ],
    // Clip de conferencia: mayúsculas grandes en la franja central-alta con la
    // frase clave resaltada, corte en el remate y punch-in; casi sin música.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#FFD60A', colorBorde: '#000000',
      tamano: 80, borde: 7, posicion: 52, zoom: true, zoomCada: 3.5, zoomFactor: 1.1,
      silencioMax: 0.35, silencioDeja: 0.1, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.04,
    },
    prompt: 'Edita el reel en el estilo de Carlos «Máster» Muñoz (@mastermunozoficial, emprendimiento y ventas, en español): un trozo de conferencia o charla grabada a varias cámaras (plano general y primeros planos) convertido en vertical. El ritmo lo marca su discurso: jump cuts que quitan las pausas y corte justo en el remate. Subtítulos grandes quemados, en MAYÚSCULAS, con la palabra o frase clave resaltada (amarillo o verde [aprox.]), centrados en la franja central-alta. Punch-in en las frases clave. Poco b-roll: pesa la frase provocadora. Sonido de sala y música mínima. Gancho: una afirmación tajante o contraintuitiva sobre dinero o negocio. Estructura: provocación → argumento → ejemplo.' + SOLO_ESTILO,
  },
  {
    clave: 'emprendeaprendiendo',
    nombre: 'emprendeaprendiendo',
    persona: 'Euge Oller (Emprende Aprendiendo)',
    nicho: 'emprendimiento / divulgación de negocios',
    tema: 'negocio',
    idioma: 'es',
    enlace: 'https://www.youtube.com/@EmprendeAprendiendo',
    confianza: 'media',
    fuentes: [
      'https://emprendedores.es/lideres/quien-es-euge-oller-emprende-aprendiendo',
      'https://www.bbva.com/es/innovacion/youtube-para-emprendedores-siete-canales-para-inspirarse-y-hacer-crecer-un-negocio/',
      'https://www.elclubdeinversion.com/entrevista-euge-oller/',
    ],
    reels: [
      { shortcode: "DYFl1ffEym4", url: "https://www.instagram.com/reel/DYFl1ffEym4/", caption: "Grabarse cocinando le cambió la vida", likes: 3767 },
    ],
    // «Value video» rápido: cero tiempos muertos, jump cut constante, mucho
    // b-roll corto y mayúsculas con resalte por palabra; música enérgica baja.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#FFD60A', colorBorde: '#000000',
      tamano: 76, borde: 6, posicion: 66, zoom: true, zoomCada: 2.5, zoomFactor: 1.1,
      pausaFrase: 0.45, silencioMax: 0.25, silencioDeja: 0.06, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.12,
    },
    prompt: 'Edita el reel en el estilo de Euge Oller (Emprende Aprendiendo, divulgación de negocios, en español). Ritmo rápido, cero tiempos muertos, jump cuts constantes y muchos cortes a b-roll que ilustra lo que dice (stock, gráficos, capturas de pantalla). Palabras clave y textos animados que refuerzan el audio, flechas y subrayados animados, iconos y emojis, y efectos de sonido (whoosh, pop, ding) en casi cada transición y texto. Punch-ins para enfatizar. Música enérgica y bajita. Subtítulos sans gruesos en MAYÚSCULAS con resalte por palabra [tipografía y color: aprox.]. Gancho: una promesa de aprendizaje clara. Estructura: promesa → puntos numerados → ejemplo → llamada a la acción.' + SOLO_ESTILO,
  },
  {
    clave: 'morisdieck',
    nombre: 'morisdieck',
    persona: 'Moris Dieck',
    nicho: 'finanzas personales / negocio',
    tema: 'negocio',
    idioma: 'es',
    enlace: 'https://www.youtube.com/@morisdieck',
    confianza: 'media',
    fuentes: [
      'https://financera.mx/finanzas-personales/youtube-aprender-finanzas-personales-en-mexico/',
      'https://expansion.mx/economia/2022/09/30/conoce-una-nueva-forma-de-hablar-del-dinero',
      'https://www.xataka.com.mx/empresas-y-economia/moris-dieck-coach-financiero-eres-1-ciento-mejor-todos-dias-a-larga-vas-a-tener-crecimiento-exponencial-asi-convirtio-formula-matematica-leccion-para-vida',
    ],
    reels: [
      { shortcode: "De7hSTNj9Jg", url: "https://www.instagram.com/reel/De7hSTNj9Jg/", caption: "¿Pagar TODO con tarjeta de crédito?", likes: 654 },
    ],
    // Pulido y didáctico: subtítulo animado de 2 palabras con la cifra en
    // verde dinero, punch-ins y b-roll de cifras.
    estilo: {
      palabrasPorBloque: 2, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#22C55E', colorBorde: '#000000',
      tamano: 80, borde: 6, posicion: 64, zoom: true, zoomCada: 3, zoomFactor: 1.08,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.12,
    },
    prompt: 'Edita el reel en el estilo de Moris Dieck (@morisdieck, finanzas y negocio, en español): producción pulida y moderna. Subtítulos grandes animados palabra a palabra, cifras y animaciones de apoyo para los conceptos, punch-ins, efectos de sonido sutiles y música. Color etalonado y limpio. Ritmo medio-rápido, cortes al grano. Gancho: un dato de dinero sorprendente o una pregunta («¿cuánto necesitas para…?»). Estructura clara y didáctica, lenguaje sencillo. [Tipografía y colores exactos: aprox.]' + SOLO_ESTILO,
  },
  {
    clave: 'romualdfonstv',
    nombre: 'romualdfonstv',
    persona: 'Romuald Fons',
    nicho: 'SEO / marketing digital',
    tema: 'marketing',
    idioma: 'es',
    enlace: 'https://www.youtube.com/@romualdfonstv',
    confianza: 'media',
    fuentes: [
      'https://vidiq.com/youtube-stats/channel/@romualdfonstv/',
      'https://creatordb.app/creatorstats/romualdfons/',
      'https://www.levelup.com/noticias/gana-1-millon-de-euros-en-solo-una-semana-con-curso-para-hackear-algoritmo-de-youtube/',
    ],
    reels: [
      { shortcode: "DezeDf2BBrT", url: "https://www.instagram.com/reel/DezeDf2BBrT/", caption: "Por qué la competencia barata vende más que tú", likes: 1534 },
    ],
    // Hiperdinámico y con humor: zoom brusco cada 2 s, cortes al límite,
    // textos enormes de énfasis (rojo) y capturas a pantalla completa.
    estilo: {
      palabrasPorBloque: 2, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#EF4444', colorBorde: '#000000',
      tamano: 88, borde: 8, posicion: 62, zoom: true, zoomCada: 2, zoomFactor: 1.15,
      pausaFrase: 0.4, silencioMax: 0.2, silencioDeja: 0.05, recursosModo: 'corte', recursoDuracion: 1.5, musicaVolumen: 0.14,
    },
    prompt: 'Edita el reel en el estilo de Romuald Fons (@romualdfonstv, SEO y marketing digital, en español): hiperdinámico y con humor. Cortes muy rápidos, jump cuts, memes, gifs y clips de cultura pop insertados, efectos de sonido marcados y zooms bruscos. Alterna la cámara (mucha energía a cámara) con capturas de Google y de herramientas SEO, con zoom y recuadros o flechas sobre lo que explica. Textos grandes animados para enfatizar; los subtítulos van más como énfasis puntual que palabra a palabra [aprox.]. Música y SFX enérgicos. Gancho: una pregunta o promesa de resultados con un golpe visual.' + SOLO_ESTILO,
  },
  {
    clave: 'vilmanunez',
    nombre: 'vilmanunez',
    persona: 'Vilma Núñez',
    nicho: 'marketing digital / embudos',
    tema: 'marketing',
    idioma: 'es',
    enlace: ig('vilmanunez'),
    confianza: 'media',
    fuentes: [
      'https://motionapp.com/creator/vilma-nuez/',
      'https://creatordb.app/creatorstats/vilmanunez/',
      'https://www.planetadelibros.com/libro-de-invisible-a-invencible/396385',
    ],
    reels: [
      { shortcode: "De-QZt9S6zM", url: "https://www.instagram.com/reel/De-QZt9S6zM/", caption: "Ser CEO no significa tener todo bajo control", likes: 0 },
    ],
    // Talking head profesional: subtítulo grande con la palabra clave en el
    // color de marca, cortes al silencio y punch-in de énfasis.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#F43F8E', colorBorde: '#000000',
      tamano: 70, borde: 4, posicion: 66, zoom: true, zoomCada: 4.5, zoomFactor: 1.06,
      silencioMax: 0.35, silencioDeja: 0.1, recursosModo: 'corte', recursoDuracion: 2.5, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de Vilma Núñez (@vilmanunez, marketing digital y embudos, en español). Talking head profesional, encuadre limpio, fondo de estudio u oficina con la marca a la vista. Subtítulos grandes quemados con la palabra clave resaltada en el color de marca del cliente [el rosa es aprox.]. Ritmo medio-rápido, cortes al silencio, punch-ins para enfatizar. Un titular fijo arriba durante todo el reel con el gancho. Contenido muy estructurado (listas, pasos, frameworks) y marca coherente (logo y paleta del cliente). SFX suaves. Gancho: un problema o beneficio de marketing («deja de…», «3 formas de…»).' + SOLO_ESTILO,
  },
  {
    clave: 'lauraribas',
    nombre: 'laura_ribas_',
    persona: 'Laura Ribas',
    // En octubre de 2026 ya se presenta como terapeuta y coach (@laura_ribas_);
    // el estilo de edición sale de cuando era marketing esencialista.
    nicho: 'marca personal / coaching (antes, marketing esencialista)',
    tema: 'marketing',
    idioma: 'es',
    enlace: ig('laura_ribas_'),
    confianza: 'baja',
    fuentes: [
      'https://latam.casadellibro.com/libro-el-hechizo-de-una-marca/9788418053115/14452182',
      'https://asest.es/story/mentora-de-laura-ribas/',
      'https://www.ivoox.com/en/desarrollo-profesional-personal-laura-ribas-audios-mp3_rf_128655778_1.html',
    ],
    reels: [
      { shortcode: "DeuUv2fE3oK", url: "https://www.instagram.com/reel/DeuUv2fE3oK/", caption: "Cómo acceder a tu adulta interior", likes: 11 },
    ],
    // Cálido y sobrio: subtítulo fino en crema, sin zoom, pausas que respiran.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFF8EE', colorResalte: '#F2C9A0', colorBorde: '#3A2A20',
      tamano: 58, borde: 2, posicion: 70, zoom: false,
      pausaFrase: 0.9, silencioMax: 0.6, silencioDeja: 0.22, recursosModo: 'corte', recursoDuracion: 3.5, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de Laura Ribas (@lauraribas, marca personal y marketing, en español): cálido, sobrio y de mucho valor percibido. Talking head cuidado con luz suave, encuadre limpio y fondo de estudio u hogar elegante. Edición pausada, cortes limpios al silencio, pocos efectos. Textos sutiles y elegantes (tipografía fina [aprox.]) en una paleta neutra y cálida (crema, negro y un acento). Subtítulo limpio y un titular que invita a pensar. Música suave. Gancho: una pregunta o una idea de negocio o mentalidad. [Todo el estilo es aprox.: descrito de forma general.]' + SOLO_ESTILO,
  },

  // ── Marketing y marca personal, en inglés ─────────────────────────────────
  {
    clave: 'garyvee',
    nombre: 'garyvee',
    persona: 'Gary Vaynerchuk',
    nicho: 'marketing de contenidos / marca personal',
    tema: 'marketing',
    idioma: 'en',
    enlace: ig('garyvee'),
    confianza: 'media',
    fuentes: [
      'https://www.garyvaynerchuk.com/make-instagram-videos/',
      'https://www.kapwing.com/resources/how-to-make-videos-like-garyvee/',
    ],
    reels: [
      { shortcode: "DMpuiXeubFY", url: "https://www.instagram.com/reel/DMpuiXeubFY/", caption: "I'm sooooo tired of the clouds and the rain…", likes: 1018382 },
    ],
    // Tarjeta de título + selfie a cámara + subtítulos, todo dentro de la zona
    // segura del centro; la palabra clave enfatizada.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFD60A', colorBorde: '#000000',
      tamano: 68, borde: 5, posicion: 64, zoom: true, zoomCada: 4, zoomFactor: 1.06,
      silencioMax: 0.35, silencioDeja: 0.1, recursosModo: 'corte', recursoDuracion: 2.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de Gary Vaynerchuk (@garyvee, marketing y marca personal), según sus propias directrices: una TARJETA DE TÍTULO en texto arriba + el vídeo a cámara (tipo selfie o trozo de charla) + subtítulos. Los primeros segundos son el gancho. El titular: una frase corta y contundente sacada del propio vídeo, con las palabras clave enfatizadas (a veces en MAYÚSCULAS), números o porcentajes y palabras con emoción, llenando el ancho, sin clickbait descarado. Todo lo importante dentro de la zona segura del centro (1080×1350). Al final, una llamada a comentar o compartir CON un motivo ligado al contenido. [Las medidas son de 2019: aprox.]' + SOLO_ESTILO,
  },
  {
    clave: 'thedankoe',
    nombre: 'thedankoe',
    persona: 'Dan Koe',
    nicho: 'negocio de una persona / escritura',
    tema: 'creadores',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@DanKoeTalks',
    confianza: 'media',
    fuentes: [
      'https://favikon.com/blog/who-is-dan-koe',
      'https://socialblade.com/youtube/handle/dankoetalks/achievements',
      'https://tagabukid.substack.com/p/how-dan-koe-writes-one-newsletter',
    ],
    reels: [
      { shortcode: "DctQEoIq-Hy", url: "https://www.instagram.com/reel/DctQEoIq-Hy/", caption: "Writing isn’t all about grammar and sounding clever", likes: 7214 },
    ],
    // Ensayo minimalista: tipografía grande en el centro con un solo acento,
    // sin zoom, ritmo pausado y música ambiental.
    estilo: {
      palabrasPorBloque: 2, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#F2C14E', colorBorde: '#000000',
      tamano: 78, borde: 0, posicion: 50, zoom: false,
      pausaFrase: 0.9, silencioMax: 0.7, silencioDeja: 0.25, recursosModo: 'corte', recursoDuracion: 4, musicaVolumen: 0.18,
    },
    prompt: 'Edita el reel en el estilo de Dan Koe (@thedankoe, negocio de una sola persona y escritura): formato ensayo, minimalista. Tipografía en movimiento (kinetic typography) y animaciones 2D limpias, a menudo en blanco y negro o con una paleta muy corta y UN acento de color; transiciones suaves, muy poco b-roll y poca aparición a cámara. Ritmo pausado y reflexivo, música ambiental, la voz como narración de un guion escrito. [El estilo visual es aprox.: sale de cómo lo imitan, no de él.]' + SOLO_ESTILO,
  },
  {
    clave: 'kallaway',
    nombre: 'kallaway',
    persona: 'Kane Kallaway',
    nicho: 'short-form / tech e IA',
    tema: 'creadores',
    idioma: 'en',
    enlace: ig('kallaway'),
    confianza: 'alta',
    fuentes: [
      'https://www.favikon.com/blog/who-is-kane-k-aka-kallaway',
      'https://creatordb.app/creatorstats/kallaway/',
      'https://www.castmagic.io/podcast/rhythm-hooks-and-a-billion-views-kane-kallaways-short-form-video-content-secrets',
      'https://www.youtube.com/@kallaway',
    ],
    reels: [
      { shortcode: "DMIRXG-ARnG", url: "https://www.instagram.com/reel/DMIRXG-ARnG/", caption: "This is the most insane tech company in the world… ASML", likes: 386178 },
    ],
    // Su formato: el visual de apoyo en la mitad de ARRIBA y él en la de abajo,
    // cada frase cambia lo de arriba (1,5–3 s); karaoke en mayúsculas encima
    // de su cabeza y cortes pegados al silencio.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#38E07B', colorBorde: '#000000',
      tamano: 74, borde: 6, posicion: 56, zoom: true, zoomCada: 3, zoomFactor: 1.06,
      pausaFrase: 0.45, silencioMax: 0.25, silencioDeja: 0.06, recursosModo: 'arriba', recursoDuracion: 2, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de Kallaway (@kallaway, short-form de tech e IA). Mitad SUPERIOR con un visual inmersivo a pantalla completa (b-roll, interfaz de la app, archivo, animación) y mitad INFERIOR con quien habla; cada frase cambia el visual de arriba (planos de 1,5–3 s). Jump cuts pegados al silencio, cero aire muerto, punch-ins suaves. Subtítulos karaoke palabra a palabra, centrados, sans gruesa (tipo Montserrat o Poppins [aprox.]), en mayúsculas, con la palabra clave en color [color: aprox.], en el centro-bajo, encima de la cabeza. Flechas, subrayados y cajas que entran limpias. Música sutil, whooshes en las transiciones y a veces un silencio antes del remate. Gancho: abre un «curiosity loop» en 2–3 s y siembra micro-ganchos durante todo el vídeo; el final cierra el loop del principio.' + SOLO_ESTILO,
  },
  {
    clave: 'colinandsamir',
    nombre: 'colinandsamir',
    persona: 'Colin and Samir',
    nicho: 'economía de creadores',
    tema: 'creadores',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@ColinandSamir',
    confianza: 'alta',
    fuentes: [
      'https://vidcon.com/anaheim/speaker/230255',
      'https://www.rollingstone.com/culture/culture-features/colin-and-samir-youtube-interview-1342517/',
      'https://podcast.creatorscience.com/colinandsamir/',
    ],
    reels: [
      { shortcode: "De9qKAvJFKY", url: "https://www.instagram.com/reel/De9qKAvJFKY/", caption: "The Future of Instagram according to @mosseri", likes: 70112 },
    ],
    // Documental: ritmo que respira (jump cuts y planos largos), zoom muy
    // suave y espaciado, b-roll narrativo y diseño sonoro con más música.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FBBF24', colorBorde: '#000000',
      tamano: 60, borde: 3, posicion: 70, zoom: true, zoomCada: 7, zoomFactor: 1.04,
      pausaFrase: 0.8, silencioMax: 0.55, silencioDeja: 0.18, recursosModo: 'corte', recursoDuracion: 3.5, musicaVolumen: 0.14,
    },
    prompt: 'Edita el reel en el estilo de Colin and Samir (@colinandsamir, economía de creadores): alta producción de corte documental. Varias cámaras, luz cuidada y color cálido de cine. Equilibrio entre edición de retención y expresión creativa: b-roll narrativo, insertos de archivo y gráficos de datos limpios. Ritmo dinámico que respira: mezcla jump cuts con planos más largos de reportaje. Rótulos inferiores y títulos de sección con su tipografía de marca [aprox.]. Diseño sonoro de documental. Gancho: la tesis o la pregunta del reportaje al principio.' + SOLO_ESTILO,
  },

  // ── Productividad ─────────────────────────────────────────────────────────
  {
    clave: 'aliabdaal',
    nombre: 'aliabdaal',
    persona: 'Ali Abdaal',
    nicho: 'productividad / creación de contenido',
    tema: 'productividad',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@aliabdaal',
    confianza: 'alta',
    fuentes: [
      'https://www.choppity.com/tools/recreate-video-editing-style/ali-abdaal/',
      'https://blog.adobe.com/en/publish/2024/09/05/how-ai-helps-ali-abdaal-save-hours-every-week',
      'https://academy.aliabdaal.com/',
      'https://buffer.com/resources/youtube-thumbnails/',
    ],
    reels: [
      { shortcode: "DeygQOoD8WL", url: "https://www.instagram.com/reel/DeygQOoD8WL/", caption: "At 21, I was making around £3,000 a month while studying medicine", likes: 1434 },
    ],
    // Frase entera por bloque (no palabra a palabra), en minúscula normal, con
    // las palabras clave en amarillo; ritmo moderado y b-roll que ilustra.
    estilo: {
      palabrasPorBloque: 5, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFD60A', colorBorde: '#000000',
      tamano: 60, borde: 2, posicion: 60, zoom: true, zoomCada: 6, zoomFactor: 1.05,
      pausaFrase: 0.7, silencioMax: 0.5, silencioDeja: 0.15, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de Ali Abdaal (@aliabdaal, productividad y creación de contenido). Ritmo moderado, de 2 a 5 s por plano; los cortes caen en los cambios naturales de idea. Subtítulos en letra manuscrita o script, en minúscula normal, blancos con las palabras clave en AMARILLO, en varias líneas a la IZQUIERDA de quien habla (junto a él, no encima), apareciendo frase a frase. Plano medio con la persona un poco descentrada para dejar sitio al texto. Base en blanco y negro o desaturada con el AMARILLO como color selectivo; fondo gris limpio, luz suave. B-roll abundante que ilustra cada punto (capturas de apps con zoom, libros, él usándolas) y gráficos de texto para listas y pasos. Voz limpia y música tranquila (lo-fi). Gancho: una pregunta o un reencuadre que despierta curiosidad, no el susto.' + SOLO_ESTILO,
  },
  {
    clave: 'jeffsu',
    nombre: 'jeffsu',
    persona: 'Jeff Su',
    nicho: 'productividad / herramientas de IA',
    tema: 'productividad',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@JeffSu',
    confianza: 'alta',
    fuentes: [
      'https://socialblade.com/youtube/handle/jeffsu/videos',
      'https://creatordb.app/creatorstats/jeffsu/',
      'https://www.youtube.com/@JeffSu',
    ],
    reels: [
      { shortcode: "sfwax2dVPvI", url: "https://www.youtube.com/shorts/sfwax2dVPvI", caption: "When to use ChatGPT, Gemini, and Claude (YouTube Shorts)", likes: 6220 },
    ],
    // Limpio y gráfico: plano fijo (sin zoom), cortes apretados al silencio y
    // el código de color verde = hacer en el resalte.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#34D399', colorBorde: '#000000',
      tamano: 62, borde: 3, posicion: 68, zoom: false,
      pausaFrase: 0.55, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de Jeff Su (@jeffsu, productividad y herramientas de IA): gráfico, limpio y muy ordenado. Estructura explícita: índice al principio y secciones numeradas con rótulo. Gráficos de texto animados al ritmo de la voz: las palabras clave aparecen junto a él o encima, con un CÓDIGO DE COLOR fijo (verde = hacer, rojo = evitar). Iconos planos, flechas y cajas redondeadas, diseño tipo diapositiva con mucho aire. Talking head en plano medio FIJO + muchos insertos; capturas de pantalla reales con zoom y recuadros amarillos (y desenfoque sobre los datos sensibles). Jump cuts apretados al silencio, sin relleno. Música suave y pequeños «pops» al entrar cada gráfico. Gancho: en los primeros segundos promete el resultado y la estructura. [Tipografía: sans limpia, aprox.]' + SOLO_ESTILO,
  },

  // ── IA y tecnología ───────────────────────────────────────────────────────
  {
    clave: 'mreflow',
    nombre: 'mreflow',
    persona: 'Matt Wolfe',
    nicho: 'noticias y tutoriales de IA',
    tema: 'ia',
    idioma: 'en',
    enlace: 'https://www.youtube.com/@mreflow',
    confianza: 'media',
    fuentes: [
      'https://www.youtube.com/@mreflow',
      'https://blog.hubspot.com/marketing/ai-tips-newsletters-youtube-x',
      'https://www.futuretools.io/',
    ],
    reels: [
      { shortcode: "De4zMX6OP_1", url: "https://www.instagram.com/reel/De4zMX6OP_1/", caption: "Kimi K3.1 Pro appears to be nearly as good as the big lab models", likes: 1051 },
    ],
    // Demo de herramientas: la pantalla arriba y él abajo (lo más parecido a
    // su cámara en una esquina), planos más largos para que se vea la demo.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#7DD3FC', colorBorde: '#000000',
      tamano: 66, borde: 5, posicion: 58, zoom: true, zoomCada: 5, zoomFactor: 1.06,
      silencioMax: 0.4, silencioDeja: 0.12, recursosModo: 'arriba', recursoDuracion: 3.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de Matt Wolfe (@mreflow, noticias y tutoriales de herramientas de IA). Talking head + grabación de pantalla del navegador y de las herramientas, con su cámara en una esquina (picture-in-picture) durante las demos. Jump cuts que quitan las muletillas, ritmo medio-rápido. Punch-in sobre la zona que importa de la pantalla (el cursor, el resultado generado). B-roll: capturas de las herramientas, lo que genera la IA (imágenes, vídeo) y sus logos. Gancho: enseña primero el resultado final y promete lo que se va a ver. Música ligera y transiciones por corte. [Subtítulos: aprox.]' + SOLO_ESTILO,
  },
  {
    clave: 'rileybrown_ai',
    nombre: 'rileybrown_ai',
    persona: 'Riley Brown',
    nicho: 'vibe coding / apps con IA',
    tema: 'ia',
    idioma: 'en',
    enlace: 'https://x.com/rileybrown_ai',
    confianza: 'media',
    fuentes: [
      'https://yespress.io/riley-brown',
      'https://podbay.fm/p/a-new-vibe',
      'https://x.com/rileybrown_ai',
    ],
    reels: [
      { shortcode: "DenOfnPBoVH", url: "https://www.instagram.com/reel/DenOfnPBoVH/", caption: "This was a one shot edit with Opus… after building a scene on Blender", likes: 1502 },
    ],
    // Demo en crudo: grabación de pantalla larga a pantalla completa con su voz
    // encima, sin zoom, subtítulo automático tipo CapCut y casi sin música.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FACC15', colorBorde: '#000000',
      tamano: 64, borde: 6, posicion: 64, zoom: false,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 4.5, musicaVolumen: 0.03,
    },
    prompt: 'Edita el reel en el estilo de Riley Brown (@rileybrown_ai, vibe coding: apps hechas describiéndoselas a una IA). Demo en crudo: grabación de la pantalla del móvil u ordenador mientras cuenta en voz alta lo que quiere y la IA lo construye, del prompt al resultado en directo, con el suspense de «¿funcionará?». Mucha grabación de pantalla con su voz encima, cortes rápidos al silencio. Estética cruda y auténtica (selfie + pantalla), no ultra pulida. Subtítulos automáticos palabra a palabra tipo TikTok/CapCut. Transiciones por corte y música mínima. Gancho: algo concreto y asombroso en los primeros segundos («hice esta app en 5 minutos con el móvil»). Estructura: promesa → construcción en directo → resultado funcionando.' + SOLO_ESTILO,
  },
  {
    clave: 'rowancheung',
    nombre: 'rowancheung',
    persona: 'Rowan Cheung (The Rundown AI)',
    nicho: 'noticias de IA',
    tema: 'ia',
    idioma: 'en',
    enlace: 'https://x.com/rowancheung',
    confianza: 'media',
    fuentes: [
      'https://thestudententrepreneur.org/?p=11573',
      'https://www.therundown.ai/ai-university',
      'https://therundownai.beehiiv.com/authors/rowan-cheung',
    ],
    reels: [
      { shortcode: "DPo6Y-zCQlN", url: "https://www.instagram.com/reel/DPo6Y-zCQlN/", caption: "Sam Altman on Sora and why OpenAI releases AI video tools early", likes: 6906 },
    ],
    // Noticia de IA: palabra a palabra, cortes al silencio y b-roll de la
    // herramienta o empresa a pantalla completa.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#60A5FA', colorBorde: '#000000',
      tamano: 68, borde: 5, posicion: 64, zoom: true, zoomCada: 4, zoomFactor: 1.06,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de Rowan Cheung (@rowancheung, The Rundown AI, noticias de IA). Talking head + capturas de demos y productos de IA. Subtítulos quemados palabra a palabra, cortes rápidos al silencio y b-roll de la herramienta o la empresa de la que habla (logo, interfaz, lo que genera). Gancho: el titular de la noticia en los primeros segundos («X acaba de lanzar…»). Estructura: noticia → qué hace → por qué importa → qué puedes hacer tú. [Ritmo, tipografía y animación: aprox.; su fuerte es la newsletter.]' + SOLO_ESTILO,
  },
  {
    clave: 'jonhernandezia',
    nombre: 'jonhernandezia',
    persona: 'Jon Hernández',
    nicho: 'divulgación de IA',
    tema: 'ia',
    idioma: 'es',
    enlace: ig('jonhernandezia'),
    confianza: 'media',
    fuentes: [
      'https://www.planetadelibros.com/autor/jon-hernandez/000067038',
      'https://www.merca2.es/2026/04/17/inteligencia-artificial-usar-a-ti-2369661/',
      'https://creatordb.app/creatorstats/jonhernandezia/',
    ],
    reels: [
      { shortcode: "DehjY8chUrp", url: "https://www.instagram.com/reel/DehjY8chUrp/", caption: "Nuevo pódcast: el fin del envejecimiento", likes: 670 },
    ],
    // Noticias de IA en español: la captura de la herramienta arriba y él abajo,
    // mayúsculas con la palabra clave en azul tech y cortes al grano.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#38BDF8', colorBorde: '#000000',
      tamano: 74, borde: 6, posicion: 56, zoom: true, zoomCada: 3.5, zoomFactor: 1.07,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'arriba', recursoDuracion: 3, musicaVolumen: 0.07,
    },
    prompt: 'Edita el reel en el estilo de Jon Hernández (@jonhernandezia, divulgación de IA, en español): noticia y análisis. Él a cámara combinado con muchas capturas de pantalla (webs, herramientas, demos) con punch-in y recuadros o flechas sobre lo que señala. Ritmo ágil, cortes al grano. Subtítulos grandes quemados palabra a palabra y un titular fijo arriba con el nombre de la herramienta o el dato clave. B-roll de la interfaz del producto. SFX moderados. Gancho: «esto que acaba de salir…» + el nombre del modelo o la novedad + por qué importa. [Colores: aprox.]' + SOLO_ESTILO,
  },
  {
    clave: 'dotcsv',
    nombre: 'dotcsv',
    persona: 'Carlos Santana (Dot CSV)',
    nicho: 'divulgación de IA',
    tema: 'ia',
    idioma: 'es',
    enlace: 'https://www.youtube.com/@DotCSV',
    confianza: 'alta',
    fuentes: [
      'https://creatordb.app/creatorstats/dotcsv/',
      'https://blogthinkbig.com/?p=212413',
      'https://www.youtube.com/@DotCSV',
    ],
    reels: [
      { shortcode: "DdmFiB1Dyy4", url: "https://www.instagram.com/reel/DdmFiB1Dyy4/", caption: "¿Qué es Jev?", likes: 1433 },
    ],
    // Divulgación enérgica: mayúsculas con el término técnico resaltado, zooms
    // y gráficos explicativos a pantalla completa.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#A78BFA', colorBorde: '#000000',
      tamano: 72, borde: 6, posicion: 64, zoom: true, zoomCada: 3.5, zoomFactor: 1.08,
      silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de Dot CSV (@dotcsv, divulgación de IA, en español). Talking head enérgico y entusiasta + muchos gráficos y animaciones que explican (esquemas de redes neuronales, diagramas), capturas de papers y demos de modelos. Ritmo dinámico con zooms y texto en pantalla que destaca los términos técnicos clave. B-roll: demos de los modelos, lo que generan y clips de archivo. Gancho: la novedad de IA + «esto lo cambia todo». Estructura: contexto → explicación visual paso a paso → qué implica. [Sonido, transiciones y colores: aprox.]' + SOLO_ESTILO,
  },

  // ── Fitness (infoproductor de habla hispana, añadido en lugar del duplicado) ─
  {
    clave: 'fitness.revolucionario',
    nombre: 'fitness.revolucionario',
    persona: 'Marcos Vázquez (Fitness Revolucionario)',
    nicho: 'fitness y salud basados en ciencia',
    tema: 'fitness',
    idioma: 'es',
    enlace: ig('fitness.revolucionario'),
    // Verificado: sus programas online (Momentum, Fundamentos, Strongvo), su
    // pódcast y sus libros. Su modo de editar NO está documentado: el estilo es
    // una aproximación a lo que se ve en su cuenta (divulgación sobria).
    confianza: 'baja',
    fuentes: [
      'https://www.fitnessrevolucionario.com/',
      'https://fitgeneration.es/mejores-cuentas-de-instagram-de-fitness-y-nutricion/',
      'https://www.podengine.ai/podcasts/radio-fitness-revolucionario',
    ],
    reels: [
      { shortcode: "Del-7ZouYfo", url: "https://www.instagram.com/reel/Del-7ZouYfo/", caption: "Tu salud depende en buena medida de la calidad de tus mitocondrias", likes: 2726 },
    ],
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#F97316', colorBorde: '#000000',
      tamano: 64, borde: 4, posicion: 68, zoom: true, zoomCada: 6, zoomFactor: 1.05,
      pausaFrase: 0.7, silencioMax: 0.45, silencioDeja: 0.14, recursosModo: 'corte', recursoDuracion: 3.5, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de Marcos Vázquez (@fitness.revolucionario, fitness y salud basados en ciencia, en español): divulgación sobria, que cuestiona los dogmas con datos. Talking head limpio, cortes al silencio sin prisa, subtítulos en minúscula normal con la palabra clave resaltada [color: aprox.]. Cuando cita un estudio o un dato, entra a pantalla completa una infografía o una captura sencilla (de las que publica en su cuenta) durante unos segundos. Poca música y sin efectos llamativos: la autoridad la pone el contenido. Gancho: una creencia de fitness que se cae («no necesitas…», «lo que dice la ciencia de…»). [Todo el estilo es aprox.: su forma de editar no está documentada.]' + SOLO_ESTILO,
  },

  // ── Collage estilo Vox (añadido el 2026-11-04 a petición de Alex) ───────────
  {
    // Visto fotograma a fotograma en el navegador. El reel de ashokreddyai es
    // mitad demo de ANIMACIONES DE COLLAGE estilo Vox (hechas con Claude) y
    // mitad patrocinio de invideo; el ESTILO que se copia es solo el collage.
    clave: 'ashokreddyai',
    nombre: 'ashokreddyai',
    persona: 'Ashok Reddy',
    nicho: 'IA / explicadores con collage estilo Vox',
    tema: 'ia',
    idioma: 'en',
    enlace: ig('ashokreddyai'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DePNgrmToh9', url: 'https://www.instagram.com/reel/DePNgrmToh9/', caption: 'So you can now make Vox-style collage animations like this using Claude', likes: 9402 },
    ],
    // El motor pone el collage como inserto ARRIBA mientras habla (o a pantalla
    // completa cuando ilustra) y el subtítulo como chip: MAYÚSCULAS, blanco,
    // borde negro grueso, a media altura. El collage (papel, recortes, sellos,
    // etiquetas) va por el prompt.
    estilo: {
      palabrasPorBloque: 3, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#E8B33D', colorBorde: '#000000',
      tamano: 58, borde: 7, posicion: 58, zoom: true, zoomCada: 4, zoomFactor: 1.06,
      pausaFrase: 0.4, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'arriba', recursoDuracion: 2.5, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de ashokreddyai (explicador de IA, en inglés, formato «collage animado estilo Vox»). La mitad superior —o a pantalla completa cuando ilustra algo— es una ANIMACIÓN DE COLLAGE estilo Vox/revista; abajo, el talking head en su estudio. El collage: fondos de PAPEL o cartón envejecido, mapas antiguos, planos y esquemas técnicos a línea fina; encima, RECORTES de fotos de archivo (muchas en blanco y negro o duotono) con borde blanco rasgado o de polaroid, sombra marcada y ligera inclinación; sellos de correos, recortes de periódico con titulares reales, marcos de cuadro y objetos recortados (un animal, un trasto antiguo) que a veces llevan un CONTORNO rojo o naranja. Anotaciones dibujadas por encima: LÍNEAS y rutas de puntos rojas, flechas, círculos y chinchetas con su etiqueta (una ciudad: «MUMBAI»). Etiquetas y cifras en SERIF condensada para fechas y datos («1952», «c. 850», «1650s») y cajitas de RESALTADOR amarillo para los rótulos. Letras tipo recorte (ransom note) sobre TARJETAS de color plano (rojo, naranja) para las palabras fuerza, y siluetas vectoriales planas (un skyline). Titulares grandes en SERIF blanca tipo Times, a veces junto a una sans redondeada gruesa. Paleta vintage: crema/hueso, kraft, negro, amarillo mostaza y un acento ROJO/NARANJA potente; el metraje de archivo, con grano. Movimiento: cada pieza del collage ENTRA por separado (pop o deslizamiento de recorte de papel, aire de stop-motion) con algo de parallax, al ritmo de la voz; ágil pero que respira, con algún zoom suave. Subtítulos del habla en MAYÚSCULAS, blancos, en MONOESPACIADA, dentro de una CAJA NEGRA redondeada (chip), de pocas palabras, a media altura; en los planos de solo collage, el rótulo puede ir en serif cursiva sobre una banda negra (letterbox). Música documental baja. [Ritmo de cortes y de las entradas del collage: ajustar al audio.]' + SOLO_ESTILO,
  },

  // ── Las referencias de Alex del 2026-12-02 (13 reels, 13 perfiles) ─────────
  // Vistos con un analizador en el navegador (cambios de plano cada 0,2 s +
  // 12–24 fotogramas por reel). Van agrupados en cinco FAMILIAS de montaje,
  // que también dice su `nicho` tras el «·»:
  //   1. Pantalla partida para enseñar: nateherkai, sanji.chien,
  //      kallawaymarketing y jp.remoto (primos de rpn y kallaway).
  //   2. Interfaces flotantes sobre plano real: nels_ysng, mirkovgna y
  //      matturbann.
  //   3. Cinematográfico sobrio: markbrazil (clip de pódcast) y kevinyern.
  //   4. Tipografía protagonista: guille.colladomk y ramiro.contenido.
  //   5. Nativo, casi sin edición: shelby.sapp y soybedia.
  // Lo que el motor no sabe hacer (titulares detrás del sujeto, tarjetas,
  // gráficos, el vídeo enmarcado sobre negro…) va en el prompt; el `estilo`
  // es lo más cercano que da el motor. Donde el subtítulo va más arriba del
  // 50 % de la altura, el motor se queda en su tope (50) y el prompt lo dice.

  // ── Familia 1 · Pantalla partida para enseñar ─────────────────────────────
  {
    clave: 'nateherkai',
    nombre: 'nateherkai',
    persona: 'Nate Herk',
    nicho: 'tutoriales de IA con Claude · pantalla partida',
    tema: 'ia',
    idioma: 'en',
    enlace: ig('nateherkai'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DeuZ4BnhCqA', url: 'https://www.instagram.com/reel/DeuZ4BnhCqA/', caption: 'Comment "Blender" for the free guide and prompts' },
    ],
    // 31 s y ~21 cambios de plano: uno cada ~1,5 s. Subtítulo de 2 palabras en
    // mayúsculas justo en la costura de la pantalla partida, palabra clave en
    // verde; recursos arriba y cortos.
    estilo: {
      palabrasPorBloque: 2, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#4ADE80', colorBorde: '#000000',
      tamano: 60, borde: 5, posicion: 50, zoom: true, zoomCada: 3, zoomFactor: 1.06,
      pausaFrase: 0.4, silencioMax: 0.25, silencioDeja: 0.06, recursosModo: 'arriba', recursoDuracion: 1.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de nateherkai (tutorial de IA rápido, en inglés). PANTALLA PARTIDA casi todo el rato: arriba, la prueba de lo que cuenta (el render 3D que salió, grabaciones de pantalla de Blender, Veo o la app, y VENTANAS DE CÓDIGO recreadas: editor oscuro con los tres puntos de macOS, nombre de archivo en la pestaña —scene.py, timeline.py, encode.py— y 4-6 líneas en monoespaciada que se escriben solas); abajo, él en su estudio con micro de pódcast y un rótulo de neón detrás. Cada 2-4 cambios, un plano suyo a PANTALLA COMPLETA más cerrado (punch-in) o el recurso a pantalla completa (la terminal, la cuadrícula de 360 fotogramas renderizados). Subtítulos de 1-3 palabras en MAYÚSCULAS, sans muy gruesa, blancos dentro de un CHIP negro redondeado, justo en la COSTURA entre las dos mitades; la palabra clave en VERDE (#4ADE80), la negación o el «sin» en ROJO y las cifras de tiempo en AMARILLO. Ritmo: un cambio de plano cada ~1,5 s (31 s, ~21 cambios), sin aire muerto. Gancho en 3 s: una afirmación que suena imposible y la prueba arriba a la vez («esto no es de Veo ni de Seedance: lo hice sin abrir Blender»). Cierre: las páginas de la guía en PDF que regala, en scroll, y el CTA «comenta BLENDER y te la mando». [Música: no verificada; el audio es original.]' + SOLO_ESTILO,
  },
  {
    clave: 'sanji.chien',
    nombre: 'sanji.chien',
    nicho: 'desmontar a un creador con IA · pantalla partida',
    tema: 'ia',
    idioma: 'en',
    enlace: ig('sanji.chien'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DgOekWNAErA', url: 'https://www.instagram.com/reel/DgOekWNAErA/', caption: 'Comment "ZACK" and I’ll DM you the custom Claude Skill', likes: 6406 },
    ],
    // 73 s y ~35 cambios: uno cada ~2 s, con ráfagas de 0,3–0,5 s cuando
    // enseña datos. Subtítulo pequeño en mayúsculas, sin resalte, en la costura.
    estilo: {
      palabrasPorBloque: 2, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 52, borde: 3, posicion: 50, zoom: true, zoomCada: 4, zoomFactor: 1.05,
      pausaFrase: 0.45, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'arriba', recursoDuracion: 2.5, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de sanji.chien (desmonto el método de un creador famoso y lo copio con IA, en inglés). Gancho: TITULAR en dos líneas, sans gruesa blanca en mayúsculas («I REVERSE ENGINEERED» pequeña, «ZACK D FILMS» grande), encima de la captura del canal del que habla, con él debajo. Casi todo en PANTALLA PARTIDA: arriba las pruebas —capturas del canal, analíticas con cifras grandes (ranking, ingresos estimados), los clips del estilo que analiza, la interfaz de Claude con el «skill» y su hoja de personaje— y abajo él a cámara en un estudio cálido (gorra, micro de pódcast en brazo, pósteres y una pantalla de color detrás). Intercala planos suyos a PANTALLA COMPLETA cuando opina y GRÁFICOS PROPIOS sobre degradado AZUL: tarjetas de móvil que flotan en 3D, un contador («3 a day»), etiquetas en píldora («Animation», «Motion capture»). Cuando cita un clip ajeno se ve a pantalla completa con sus propios subtítulos. Subtítulos de 1-3 palabras en MAYÚSCULAS, PEQUEÑOS, blancos con contorno fino, en la costura, sin resalte. Ritmo: un cambio cada ~2 s (73 s, ~35 cambios) y ráfagas de 0,3-0,5 s al enseñar datos. Cierre: el resultado propio hecho con IA y el CTA «comenta ZACK y te mando el skill». [Música: no verificada; el audio es original.]' + SOLO_ESTILO,
  },
  {
    // Mismo creador que `kallaway`, pero ese estilo salió de la investigación
    // (2026-10-27); este, de un reel suyo de @kallawaymarketing visto entero.
    clave: 'kallawaymarketing',
    nombre: 'kallawaymarketing',
    persona: 'Kane Kallaway',
    nicho: 'estrategia de contenido · gráficos negros arriba, él abajo',
    tema: 'creadores',
    idioma: 'en',
    enlace: ig('kallawaymarketing'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DfR434rRxcI', url: 'https://www.instagram.com/reel/DfR434rRxcI/', caption: 'If you want to grow faster with content, this is the best quality vs quantity strategy', likes: 5101 },
    ],
    // 127 s y ~25 cambios de modo (uno cada ~5 s): o él a pantalla completa o
    // el gráfico arriba con él pequeño abajo. UNA palabra cada vez.
    estilo: {
      palabrasPorBloque: 1, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 64, borde: 2, posicion: 66, zoom: true, zoomCada: 4, zoomFactor: 1.05,
      pausaFrase: 0.45, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'arriba', recursoDuracion: 4, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de kallawaymarketing (estrategia de contenido, en inglés, vídeo largo de ~2 min). Dos modos que se alternan cada ~5 s: (1) él a PANTALLA COMPLETA, primer plano en un estudio oscuro con neones fríos de fondo (gorra, sudadera negra); (2) un GRÁFICO animado sobre NEGRO con una rejilla de puntos muy tenue en los 2/3 de arriba y él más pequeño en una tarjeta de esquinas redondeadas abajo. El gráfico es de una marca muy corta: negro, blanco y ROJO. Cabecera de capítulo arriba en una caja gris con una barra roja a la izquierda («01 | Skill Acquisition», «02 | From Reps 40–100», «03 | High Quality High Quantity»); titulares en sans gruesa blanca con la frase clave en una caja roja o subrayada en rojo; maquetas de móvil con la cuadrícula de Instagram y etiquetas rojas («40 Post»), barras que crecen comparando cantidad y calidad, organigramas de cajas con líneas («Quality → Better Ideas / Better Hooks / Better Scripts / Better Editing»), tarjetas por semanas que se deslizan. Todo entra con animaciones suaves y algo de brillo rojo. Subtítulos de UNA palabra, blancos, sans negrita, en minúscula tal como se dice, con sombra suave, centrados a ~2/3 de la altura (encima de su tarjeta en el modo 2). Gancho: autoridad + promesa en 3 s («tengo 2 M de seguidores y esto es lo que funciona»). Cierre: «Comment "Quality" To Get The Full Breakdown» con el móvil y un círculo rojo. [Música: no verificada; el audio es original.]' + SOLO_ESTILO,
  },
  {
    clave: 'jp.remoto',
    nombre: 'jp.remoto',
    nicho: 'reto de ideas de negocio por capítulos · libreta crema y naranja',
    tema: 'negocio',
    idioma: 'es',
    enlace: ig('jp.remoto'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DeH5AplpLez', url: 'https://www.instagram.com/reel/DeH5AplpLez/', caption: 'Hoy elegí la Idea N°1: Dropshipping local, con solo 120 dólares', likes: 1247 },
    ],
    // 78 s y ~38 cambios: uno cada ~2 s. Karaoke: la palabra que suena en
    // blanco y el resto del bloque en gris (lo más cercano a su «lo que viene
    // en gris»); los gráficos arriba con él en una tarjeta abajo.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#9A9A9A', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 62, borde: 0, posicion: 74, zoom: true, zoomCada: 5, zoomFactor: 1.05,
      pausaFrase: 0.5, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'arriba', recursoDuracion: 3, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de jp.remoto (serie «pruebo ideas para ganar dinero», en español; cada reel es una parte). Plano principal: él a cámara desde ARRIBA, gran angular, sentado en una silla gamer en un cuarto cálido (lámpara, plantas, monitor de colores), con un micro de mano. Encima, una PÍLDORA fija arriba a la izquierda («• IDEA N°1 · PARTE 1») y, a veces, una línea de progreso con nodos (los pasos del reto). Las explicaciones van en pantallas de LIBRETA: fondo CREMA (#F4EEE4), cabecera de documento en monoespaciada pequeña con una línea fina («IDEA N°1 · PARTE 1 — LA RUTA», «PRESUPUESTO $0 / $120» que se va gastando), NARANJA (#F07A1A) y negro como únicos colores; con él en una TARJETA redondeada en la mitad de abajo. Gráficos: iconos 3D isométricos (cajas naranjas, casas) con etiquetas de precio, árboles de decisión con ramas curvas y nodos (la opción elegida en naranja), titulares en sans gruesa negra con la palabra clave en naranja cursiva gruesa, la maqueta de una tienda online o de una búsqueda en YouTube. Pantallas OSCURAS con un brillo radial naranja para los momentos clave (el prompt de ChatGPT, «envío»), y CIFRAS gigantes naranjas detrás de su cabeza («$0», «$20», «$99»). Subtítulos en minúscula, blancos, sans negrita, 2-3 palabras, abajo; karaoke: lo que dice en blanco y lo que viene en gris; las cifras y palabras clave en naranja. Ritmo: un cambio cada ~2 s (78 s, ~38 cambios). Cierre: dos botones «gané / perdí» y la tarjeta de su perfil con «Seguir» para la parte 2. [Música: no verificada; el audio es original.]' + SOLO_ESTILO,
  },

  // ── Familia 2 · Interfaces flotantes sobre plano real ─────────────────────
  {
    clave: 'nels_ysng',
    nombre: 'nels_ysng',
    nicho: 'vibe coding / apps con IA · escritorio acogedor con tarjetas flotantes',
    tema: 'ia',
    idioma: 'en',
    enlace: ig('nels_ysng'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DgLWpzsOIcW', url: 'https://www.instagram.com/reel/DgLWpzsOIcW/', caption: 'have an app idea but don’t know where to start?', likes: 3489 },
    ],
    // 81 s y ~22 cambios de plano: uno cada ~3,7 s (calmado; lo que se mueve
    // son las tarjetas). UNA palabra diminuta en mayúsculas, abajo.
    estilo: {
      palabrasPorBloque: 1, mayusculas: true, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 48, borde: 0, posicion: 74, zoom: false,
      pausaFrase: 0.6, silencioMax: 0.5, silencioDeja: 0.15, recursosModo: 'corte', recursoDuracion: 3.5, musicaVolumen: 0.18,
    },
    prompt: 'Edita el reel en el estilo de nels_ysng (vibe coding y apps con IA, en inglés). Es un VLOG DE ESCRITORIO acogedor: luz cálida rosa-naranja de lámpara, habitación ordenada, monitor curvo con código, teclado mecánico; planos a mano por encima del hombro, detalles de las manos tecleando y del móvil; él habla a cámara solo al principio y al final (selfie en la silla) y el resto es VOZ EN OFF sobre esos planos. Encima flotan INTERFACES RECREADAS, limpias y con sombra suave: iconos de apps en tarjetas blancas redondeadas que orbitan a su alrededor en el gancho (Claude, Supabase, React, Expo, Firebase, GitHub), cajas de comando tipo terminal de Claude Code («/superpowers:brainstorming») con un cursor que escribe, tarjetas de preguntas con viñetas naranjas, un historial de commits con nodos, la maqueta de la app en un móvil y barras de compilación («EAS BUILD», «TESTFLIGHT», «APP STORE»). Una MASCOTA pixel naranja dentro de un círculo crema hace de guía (con «?» cuando hay una duda) y hay esquemas de agentes con líneas («MAIN AGENT» → subagentes). Titulares en tipografía de TIZA dibujada a mano, en blanco, con chispas («SUPERPOWERS», «PRODUCT REQUIREMENTS DOCUMENT», «SOURCE OF TRUTH», «AI-GENERATED?» tachado). Subtítulos de UNA palabra, diminutos, en mayúsculas espaciadas, blancos, abajo del centro. Ritmo calmado: un plano cada ~3,7 s (81 s, ~22 cambios) y las tarjetas entran y salen con muelle suave. Gancho: «So, you have an APP IDEA but where to start?» con la palabra clave resaltada en una caja. Cierre: una barra de búsqueda que escribe «App» y la palabra en pixel grande, para el CTA «comenta App». [Música: no verificada; parece lo-fi suave.]' + SOLO_ESTILO,
  },
  {
    clave: 'mirkovgna',
    nombre: 'mirkovgna',
    persona: 'Mirko Vigna',
    nicho: 'IA para creadores · interfaces de cristal y degradado oscuro',
    tema: 'ia',
    idioma: 'es',
    enlace: ig('mirkovgna'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DgYZ5kKo3aw', url: 'https://www.instagram.com/reel/DgYZ5kKo3aw/', caption: '¿Puede Claude ayudarte con los efectos de sonido?', likes: 497 },
    ],
    // 56 s y ~26 cambios: uno cada ~2 s. Subtítulo pequeño en minúscula hacia
    // el centro, sin resalte; los recursos a pantalla completa.
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 50, borde: 0, posicion: 56, zoom: true, zoomCada: 4, zoomFactor: 1.06,
      pausaFrase: 0.45, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2.5, musicaVolumen: 0.15,
    },
    prompt: 'Edita el reel en el estilo de mirkovgna (IA para creadores, en español de España). Talking head en un estudio de creador con luz de ambiente AZUL y NARANJA (prácticos de neón, pósteres, mucho bokeh), jersey claro y un micro de pódcast grande delante. Alrededor de él flotan elementos de interfaz con BRILLO y aberración cromática: chips verde lima con la forma de onda de un sonido, clips de una línea de tiempo. Las explicaciones van a PANTALLA COMPLETA sobre un DEGRADADO oscuro de negro a ámbar/marrón: el logo de la herramienta que brilla, una línea que se convierte en forma de onda, tarjetas que caen en perspectiva 3D, y la interfaz RECREADA paso a paso (el modal de «Agregar conector personalizado» con la URL del MCP, el chat con el prompt, el botón que se pulsa) con un CURSOR grande que hace clic y zooms suaves que siguen al cursor; todo en paneles de cristal esmerilado con esquinas redondeadas. Subtítulos de 2-4 palabras en minúscula, blancos, sans fina-media, pequeños, hacia el centro (a la altura del pecho), sin resalte. Ritmo: un cambio cada ~2 s (56 s, ~26 cambios) y un punch-in fuerte al final. Cierre: la ficha de su perfil con el enlace rodeado en rojo y, si hay patrocinio, las tarjetas de precios en cristal. Música: una pista con licencia por debajo. [Volumen y cortes a la música: ajustar.]' + SOLO_ESTILO,
  },
  {
    clave: 'matturbann',
    nombre: 'matturbann',
    nicho: 'consejos de filmmaking · HUD de cámara y una palabra',
    tema: 'filmmaking',
    idioma: 'en',
    enlace: ig('matturbann'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DgaXbc8iwAB', url: 'https://www.instagram.com/reel/DgaXbc8iwAB/', caption: 'I bet you’re making at least one of these 5 video mistakes', likes: 80 },
    ],
    // 61 s y ~17 cambios: uno cada ~3,5 s; un sitio distinto por cada error.
    // UNA palabra grande en blanco, a la altura del pecho.
    estilo: {
      palabrasPorBloque: 1, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 66, borde: 2, posicion: 70, zoom: true, zoomCada: 3, zoomFactor: 1.06,
      pausaFrase: 0.4, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 2, musicaVolumen: 0.1,
    },
    prompt: 'Edita el reel en el estilo de matturbann (errores de vídeo para filmmakers, en inglés). Lista numerada («5 errores») y UN SITIO DISTINTO por cada punto (el sofá, la mesa de la cocina, fuera, el salón con el gimbal), siempre con la misma ropa; planos con GRAN ANGULAR, a veces en contrapicado, y primeros planos a mano cuando enseña algo (los dedos marcan el número). El primer plano lleva un HUD de VISOR de cámara: esquinas de encuadre, «● REC» y el código de tiempo arriba, y abajo «S-Log3 · ISO 800 · 1/50 · F 2.8 · 24p». Cada concepto se ENSEÑA con un panel oscuro translúcido de esquinas redondeadas, pequeño y arriba: falso color encima de la imagen, «tu cámara S-Log3 → tu LUT» con una línea, barras de degradado 8-bit contra 10-bit, marcas de 30 fps contra 24 fps, tres filas de marcas para «Foreground / Subject / Background» en verde-amarillo, y una tarjeta con un plano de ejemplo en el centro. Subtítulos de UNA palabra, grandes, blancos, sans negrita, en minúscula, con sombra suave, a la altura del pecho. Ritmo: un cambio cada ~3,5 s (61 s, ~17 cambios). Color natural y luminoso, interiores claros. [Música: no verificada; el audio es original.]' + SOLO_ESTILO,
  },

  // ── Familia 3 · Cinematográfico sobrio ────────────────────────────────────
  {
    // El reel es un CLIP del pódcast Open Residency con Dan Martell, montado por
    // @markbrazil: el estilo que se copia es el del clip.
    clave: 'markbrazil',
    nombre: 'markbrazil',
    nicho: 'clips de pódcast de negocio · cine oscuro y rótulos en monoespaciada',
    tema: 'negocio',
    idioma: 'en',
    enlace: ig('markbrazil'),
    confianza: 'alta',
    reels: [
      { shortcode: 'Df44JnMNUl7', url: 'https://www.instagram.com/reel/Df44JnMNUl7/', caption: 'Comment “DAN” for the full episode', likes: 1491 },
    ],
    // 27 s y ~4 cambios de plano: uno cada ~6 s. Subtítulo pequeño en
    // minúscula; karaoke con lo que viene en gris; las cifras en rojo van por
    // el prompt. El subtítulo real va al ~33 % de la altura: el motor, al 50.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#9A9A9A', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 48, borde: 0, posicion: 50, zoom: true, zoomCada: 6, zoomFactor: 1.04,
      pausaFrase: 0.7, silencioMax: 0.5, silencioDeja: 0.15, recursosModo: 'corte', recursoDuracion: 4, musicaVolumen: 0.06,
    },
    prompt: 'Edita el reel en el estilo de markbrazil (clip de pódcast de negocio, en inglés). Plató OSCURO y sobrio: fondo gris liso, luz lateral dura, sombras profundas, color frío y desaturado, aspecto de cine. Planos cerrados del invitado con micro de pódcast en brazo, alternando dos ángulos (tres cuartos y perfil) con un acercamiento lento casi imperceptible; un plano GENERAL simétrico de los dos en la mesa con un charco de luz en el suelo y mucho aire encima. Rótulos de presentación tipo LOWER THIRD: una barra vertical ROJA fina y, a su lado, el nombre en MONOESPACIADA en mayúsculas con espaciado («DAN MARTELL») y el cargo en monoespaciada pequeña debajo; luego el mismo rótulo con el nombre del pódcast y «Full Conversation on YouTube». Cuando enumera pasos, aparecen en el aire del plano general como una LISTA con viñetas y una línea vertical que crece («• Click the button», «• Pay», y el último en rojo). Subtítulos PEQUEÑOS, en minúscula normal, sans limpia, a la altura del pecho o del micro (más arriba que el centro), en karaoke: lo dicho en blanco y lo que viene en gris; las cifras de dinero en ROJO («$60 million»). Ritmo pausado: un cambio de plano cada ~6 s (27 s, ~4 cambios), cortes limpios sin efectos. Cierre: CTA «comenta DAN para el episodio completo». [Música: no verificada; si la hay, muy baja.]' + SOLO_ESTILO,
  },
  {
    clave: 'kevinyern',
    nombre: 'kevinyern',
    nicho: 'convertir tu habilidad en negocio · una toma a contraluz',
    tema: 'negocio',
    idioma: 'es',
    enlace: ig('kevinyern'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DcYwofgOm_z', url: 'https://www.instagram.com/reel/DcYwofgOm_z/', caption: '3 sencillos pasos para hacer de tu habilidad un negocio', likes: 140 },
    ],
    // 64 s y ~6 cortes: uno cada ~10 s, entre dos encuadres. Subtítulo
    // diminuto sobre el pecho; los titulares de dos pesos van por el prompt.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 48, borde: 0, posicion: 57, zoom: true, zoomCada: 8, zoomFactor: 1.08,
      pausaFrase: 0.7, silencioMax: 0.5, silencioDeja: 0.15, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.08,
    },
    prompt: 'Edita el reel en el estilo de kevinyern (negocio para freelancers, en español). UNA sola escena cinematográfica: él de pie, plano medio, delante de una ventana con cortinas finas a CONTRALUZ (fondo quemado y suave, cara bien expuesta), camiseta negra lisa, manos que acompañan; color oscuro y contrastado, piel cálida. Sin b-roll ni gráficos: solo se corta entre DOS ENCUADRES (medio y algo más cerrado) cada ~10 s (64 s, ~6 cortes). Subtítulos DIMINUTOS en minúscula normal, sans fina blanca, a la altura del pecho, discretos. En las frases fuerza, un TITULAR de dos pesos encima del pecho: una línea grande en sans muy gruesa (en mayúsculas para la etiqueta, «#1 HACK», «TODO EL PAQUETE», o en negrita normal, «Sube el precio») y una línea pequeña y fina debajo o encima («deja de vender un vídeo», «con el siguiente», «Estas cobrando»). Ritmo pausado, cortes limpios, nada de zoom brusco. Estructura en pasos numerados. [Música: no verificada; si la hay, muy baja.]' + SOLO_ESTILO,
  },

  // ── Familia 4 · Tipografía protagonista ───────────────────────────────────
  {
    clave: 'guille.colladomk',
    nombre: 'guille.colladomk',
    nicho: 'equipo para crear contenido · titulares gigantes detrás de la cabeza',
    tema: 'creadores',
    idioma: 'es',
    enlace: ig('guille.colladomk'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DdRsQsdEVIT', url: 'https://www.instagram.com/reel/DdRsQsdEVIT/', caption: 'Comenta equipo y te envío la lista completa y una alternativa más barata', likes: 952 },
    ],
    // 9,4 s y UNA sola toma, sin cortes. El texto es el montaje: palabras
    // grandes en amarillo, de una en una. Los titulares de arriba y el texto
    // detrás de la cabeza van por el prompt (el motor no baja del 50 %).
    estilo: {
      palabrasPorBloque: 1, mayusculas: true, colorTexto: '#FFD43B', colorResalte: '#FFD43B', colorBorde: '#000000',
      tamano: 110, borde: 0, posicion: 50, zoom: false,
      pausaFrase: 0.4, silencioMax: 0.3, silencioDeja: 0.08, recursosModo: 'corte', recursoDuracion: 1.5, musicaVolumen: 0.12,
    },
    prompt: 'Edita el reel en el estilo de guille.colladomk (equipo para crear contenido, en español; reel muy corto, ~9 s, que lleva a un carrusel). UNA sola toma, sin cortes: cámara en mano MUY cerca y con GRAN ANGULAR (la cara un poco deformada), él hablando y enseñando el equipo con las manos; colores cálidos y saturados (camiseta naranja, salón con muebles naranjas y alfombra de rayas). El texto ES el montaje: TITULARES enormes en sans condensada muy gruesa, en MAYÚSCULAS y AMARILLO (#FFD43B), en el tercio de arriba, que se van APILANDO palabra a palabra al ritmo de la voz («CON / QUE / GRABO / MIS / VIDEOS») y se colocan DETRÁS DE SU CABEZA (recorte de la persona por delante del texto). Acentos: una palabra en letra MANUSCRITA blanca cruzada encima («creación de», «esta») y una segunda línea pequeña en blanco condensado («DE LOS PRODUCTOS»). Al final, «DESLIZA →» grande en amarillo con una raya, para que pasen al carrusel. Sin subtítulo palabra a palabra aparte: los titulares lo cubren. Gancho en 1 s: el tema en grande («EQUIPO creación de CONTENIDO»). CTA en el texto de la publicación: «comenta EQUIPO». [Música: no verificada.]' + SOLO_ESTILO,
  },
  {
    clave: 'ramiro.contenido',
    nombre: 'ramiro.contenido',
    nicho: 'mentalidad emocional · vídeo en tarjeta sobre negro con clips de cine',
    tema: 'mentalidad',
    idioma: 'es',
    enlace: ig('ramiro.contenido'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DgRIsv5KLvM', url: 'https://www.instagram.com/reel/DgRIsv5KLvM/', caption: 'Sin texto en la publicación (gancho en pantalla: «que dice… que un hombre…»)', likes: 13000 },
    ],
    // 46 s; corta entre él y un plano de cine cada ~3–4 s. Subtítulo blanco
    // en minúscula centrado en la tarjeta; la palabra emocional en rojo (la
    // cursiva manuscrita y la tarjeta sobre negro van por el prompt).
    estilo: {
      palabrasPorBloque: 3, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#E3141B', colorBorde: '#000000',
      tamano: 64, borde: 0, posicion: 52, zoom: false,
      pausaFrase: 0.6, silencioMax: 0.4, silencioDeja: 0.12, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0.25,
    },
    prompt: 'Edita el reel en el estilo de ramiro.contenido (mentalidad y emoción, en español rioplatense). El vídeo NO llena la pantalla: va dentro de una TARJETA casi cuadrada (~85 % del ancho, esquinas redondeadas) centrada sobre NEGRO puro. Dentro se alternan dos cosas: él a cámara, sentado a una mesa con las manos juntas, fondo oscuro azulado y polo oscuro; y PLANOS DE CINE dramáticos (escenas íntimas, alguien al teléfono, un coche, un pasillo) que ilustran cada frase, uno cada ~3-4 s (46 s). Usa planos propios o de stock con licencia: los de películas tienen derechos. Los subtítulos son la pieza fuerte: sans negrita blanca con el interletraje apretado, centrados en la tarjeta, en DOS TAMAÑOS apilados (la palabra pequeña encima de la grande: «que / dice», «que un / hombre», «todos / los días»); la palabra EMOCIONAL de cada frase en ROJO (#E3141B) y en CURSIVA MANUSCRITA grande que se monta encima del texto blanco («alguien», «vago», «importe», «familia», «presión», «explicar»); las palabras golpe en MAYÚSCULAS gigantes («ROTO», «HERMANO»). Tono íntimo: color apagado, sin zoom, cortes suaves al ritmo de una música emotiva por debajo de la voz. [Música: no verificada; el audio es original.]' + SOLO_ESTILO,
  },

  // ── Familia 5 · Nativo, casi sin edición ──────────────────────────────────
  {
    clave: 'shelby.sapp',
    nombre: 'shelby.sapp',
    nicho: 'finanzas personales · plano fijo con rótulos de capítulo',
    tema: 'negocio',
    idioma: 'en',
    enlace: ig('shelby.sapp'),
    confianza: 'alta',
    reels: [
      { shortcode: 'De2bgpmgdeQ', url: 'https://www.instagram.com/reel/De2bgpmgdeQ/', caption: 'the girls are using AI to do all of this in 2027 btw…', likes: 25000 },
    ],
    // 142 s en UN plano fijo con ~20 jump cuts para quitar pausas. Sin
    // subtítulos quemados ni música: solo el título y los rótulos de cada
    // capítulo (van por el prompt).
    estilo: {
      subtitulos: false, zoom: false,
      pausaFrase: 0.8, silencioMax: 0.5, silencioDeja: 0.15, quitarTomas: true, quitarMuletillas: true,
      recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0,
    },
    prompt: 'Edita el reel en el estilo de shelby.sapp (finanzas personales, en inglés; formato «charla entre amigas», largo, ~2:20). UN solo plano FIJO y abierto: ella sentada con las piernas cruzadas en la cama de un dormitorio muy cuidado (dosel de tela, lámparas de mesilla, cuadros), el portátil en las piernas y el micro inalámbrico en la mano, como si fuera un micro de mano. Luz natural suave, color cálido y limpio. La única edición: JUMP CUTS para quitar pausas (~20 en 142 s, sin cambiar el encuadre) y texto mínimo en NEGRO en el tercio de arriba, sobre la pared clara: al principio, el TÍTULO en sans gruesa negra en minúscula, grande y en dos líneas («rich girl habits») con una línea pequeña debajo («to take into 2027»); luego, un RÓTULO por capítulo en letra normal pequeña y centrada («Habit 1: Know your monthly keep #», «Habit 2: Cut recurring charges»…), que se queda mientras habla de ese punto. SIN subtítulos palabra a palabra, sin música, sin zoom, sin b-roll: lo que vende es la naturalidad. Cuando enseña algo, gira el portátil hacia la cámara en el mismo plano. CTA hablado y en el texto de la publicación. [Si hay música, no se ha verificado.]' + SOLO_ESTILO,
  },
  {
    clave: 'soybedia',
    nombre: 'soybedia',
    nicho: 'negocio para filmmakers · clip de videollamada sobre negro',
    tema: 'filmmaking',
    idioma: 'es',
    enlace: ig('soybedia'),
    confianza: 'alta',
    reels: [
      { shortcode: 'DgXQbQANGQJ', url: 'https://www.instagram.com/reel/DgXQbQANGQJ/', caption: 'Comenta GALEOTE y te envío el video donde te cuento cómo escalar tu negocio como filmmaker', likes: 8 },
    ],
    // 41 s y ni un corte: la grabación de la llamada tal cual. Subtítulo
    // pequeño en blanco, justo debajo de la llamada; sin música.
    estilo: {
      palabrasPorBloque: 4, mayusculas: false, colorTexto: '#FFFFFF', colorResalte: '#FFFFFF', colorBorde: '#000000',
      tamano: 48, borde: 0, posicion: 62, zoom: false,
      pausaFrase: 0.8, silencioMax: 0.6, silencioDeja: 0.2, recursosModo: 'corte', recursoDuracion: 3, musicaVolumen: 0,
    },
    prompt: 'Edita el reel en el estilo de soybedia (mentoría de negocio para filmmakers, en español; testimonio de una llamada). Lienzo vertical NEGRO y, en el centro, la GRABACIÓN horizontal de una VIDEOLLAMADA (16:9, las dos ventanas lado a lado: el alumno con cascos y él en su estudio) a todo el ancho y con las esquinas redondeadas. Encima de la llamada, un TITULAR fijo en dos líneas, blanco, sans limpia, con las CIFRAS en negrita («Filmmaker: de **300 EUR** a **1.700 EUR**/mes en 3 meses»). Debajo, los subtítulos PEQUEÑOS en minúscula, blancos, de 3-5 palabras. Sin cortes (41 s de una sola tirada: el momento más fuerte de la llamada), sin música, sin zoom: la credibilidad está en que es una conversación real. CTA en el texto de la publicación con palabra clave («comenta GALEOTE»).' + SOLO_ESTILO,
  },
]

/** El estilo de referencia con esa clave, o null. */
export const buscaReferencia = (clave) => (clave ? ESTILOS_REFERENCIA.find(e => e.clave === clave) || null : null)

/** El estilo completo y válido para el motor (el de HELM si la clave no existe). */
export const estiloDeReferencia = (clave) => normalizaEstilo(buscaReferencia(clave)?.estilo || {})

/** Dónde guarda un perfil su lista de estilos: `clients.config[CONFIG_ESTILOS_PERFIL]`. */
export const CONFIG_ESTILOS_PERFIL = 'editor_estilos_ref'

/**
 * La lista de un perfil, limpia: las claves que existen, sin repetir, o null
 * si el perfil no tiene lista (o la tiene vacía), que es «todos».
 */
export function clavesDePerfil(lista) {
  if (!Array.isArray(lista) || !lista.length) return null
  const quiere = new Set(lista.map(String))
  return ESTILOS_REFERENCIA.filter(e => quiere.has(e.clave)).map(e => e.clave)
}

/** Los estilos que ve un perfil con esa lista, en el orden de la galería. */
export function referenciasPermitidas(lista) {
  const claves = clavesDePerfil(lista)
  if (!claves) return ESTILOS_REFERENCIA
  const si = new Set(claves)
  return ESTILOS_REFERENCIA.filter(e => si.has(e.clave))
}
