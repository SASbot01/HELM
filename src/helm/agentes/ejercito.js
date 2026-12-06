// HELM — el ejército de agentes de Silvestre AI: las 15 unidades aprobadas el
// 3-dic-2026, en 5 batallones. Cada unidad junta a los agentes que antes iban
// sueltos (78 en la orden de batalla) y dice qué hace, cuándo, dónde corre y
// dónde se ve su trabajo dentro de HELM.
//
// Fuente: ~/Desktop/ejercito-agentes/plano/unidades.json (la orden de batalla y
// el plano 3D). Si cambia una unidad allí, se cambia aquí. El estado en vivo de
// cada una sale del Latido (I2) por api/ejercito.js.

export const BATALLONES = [
  { id: 'mando', nombre: 'Mando', txt: 'Decide y reparte. Tú priorizas y apruebas; el jefe manda cada encargo a la máquina más libre, lo vigila y lo reanuda.' },
  { id: 'intel', nombre: 'Inteligencia', txt: 'Saber qué pasa, dentro y fuera: los números de cada reel, si cada unidad ha trabajado y un parte cada mañana.' },
  { id: 'cont', nombre: 'Contenido', txt: 'Hacer y sacar los reels: colas con gancho y portada, lo que se monta en el Taller y publicar en todas las cuentas.' },
  { id: 'com', nombre: 'Comercial', txt: 'Convertir leads en clientes y que el dinero cuadre: ventas, atención, finanzas y anuncios. Proponen; tú apruebas.' },
  { id: 'guard', nombre: 'Guardia', txt: 'Que nada se caiga y que los avisos lleguen: conmutador, copias, transmisiones y ciberseguridad.' },
]

// `ir` es la sección de HELM donde se ve lo que hace la unidad.
export const UNIDADES = [
  {
    id: 'M1', b: 'mando', nombre: 'Jefe', donde: 'Glorlin',
    mision: 'Recibe tus encargos desde el Mac o el móvil, mira qué máquina está libre, lanza allí la sesión, la vigila, la reanuda si se corta y apunta el avance en la Fábrica.',
    cuando: 'Siempre: mira las máquinas cada minuto.',
    agentes: ['Claude Code (Mac)', 'Remote Control de Glorlin', 'Conector de Claude (MCP)', 'Vigía de sesiones'],
    ir: { seccion: 'fabrica', label: 'Fábrica' },
  },
  {
    id: 'I1', b: 'intel', nombre: 'Métricas', donde: 'minipc · motor de HELM',
    mision: 'Trae los números: las visitas de Instagram y de cada reel, y marca «funciona» con la regla de las 48 h.',
    cuando: 'Varias veces al día; la cola de reels, cada hora.',
    agentes: ['Métricas de Instagram', 'Sincronización de la cola de reels'],
    ir: { seccion: 'metricas', label: 'Instagram · Informe' },
  },
  {
    id: 'I2', b: 'intel', nombre: 'Latido', donde: 'minipc',
    mision: 'Sabe si cada unidad ha trabajado a su hora: cada una apunta cuándo empieza, cuándo acaba y si ha ido bien.',
    cuando: 'Cada 10 minutos.',
    agentes: ['Latido'],
  },
  {
    id: 'I3', b: 'intel', nombre: 'Parte del día', donde: 'minipc · motor de HELM',
    mision: 'Un mensaje cada mañana: lo que entra, lo que vence, lo que espera tu «Aprobar» y lo que está en rojo.',
    cuando: 'Cada mañana, al acabar la pasada de departamentos.',
    agentes: ['Director (el parte del día)'],
  },
  {
    id: 'P1', b: 'cont', nombre: 'Producción diaria', donde: 'minipc + sesiones en la VPS',
    mision: 'Deja las colas de cada perfil listas para publicar: rellena, ordena, programa, escribe el gancho con Claude y pone la portada.',
    cuando: 'A las 06:30 la tanda grande; las portadas, cada 2 h si falta alguna.',
    agentes: ['Rutina diaria de reels', 'Portadas automáticas', 'Ordenar la cola de pruebas', 'Relleno de pruebas', 'Automático diario'],
    ir: { seccion: 'reels', label: 'Instagram · Reels' },
  },
  {
    id: 'P2', b: 'cont', nombre: 'Taller', donde: 'VPS → minipc',
    mision: 'Trae de la VPS lo que montan las sesiones (vídeos, textos y veredictos) y sirve el Taller de reels.',
    cuando: 'Cada 5 o 10 minutos; el túnel, siempre.',
    agentes: ['Recoge-taller', 'Espejo del taller', 'Taller remoto y túnel'],
    ir: { seccion: 'reels', label: 'Instagram · Reels (Taller)' },
  },
  {
    id: 'P3', b: 'cont', nombre: 'Publicador', donde: 'minipc (relevo en la VPS)',
    mision: 'Publica en todas las cuentas con un solo horario: normales a las 07:00 y 13:00, pruebas en goteo y redes 10 minutos después.',
    cuando: 'Según el horario de cada perfil.',
    agentes: ['Normales y pruebas de silvestre.ai', 'Normales y pruebas de DDC', 'Pruebas y redes de Hugo', 'Redes de Alfonso'],
    ir: { seccion: 'reels', label: 'Instagram · Reels' },
  },
  {
    id: 'C1', b: 'com', nombre: 'Ventas', donde: 'minipc · motor de HELM',
    mision: 'Que ningún lead se quede parado: limpia duplicados, propone el seguimiento, prepara las llamadas y el primer mensaje a negocios.',
    cuando: 'Cada mañana, desde las 06:45.',
    agentes: ['Limpieza del CRM', 'Seguimiento', 'Preparador de llamadas', 'Prospector'],
    ir: { seccion: 'crm', label: 'CRM' },
  },
  {
    id: 'C2', b: 'com', nombre: 'Atención', donde: 'minipc · motor de HELM',
    mision: 'Cuidar a quien ya compró: bienvenida, postventa y testimonios, reseña en Google y, en asesorías, los papeles.',
    cuando: 'Cada mañana.',
    agentes: ['Bienvenida', 'Postventa', 'Reseñas', 'Documentación'],
    ir: { seccion: 'crm', label: 'CRM' },
  },
  {
    id: 'C3', b: 'com', nombre: 'Finanzas', donde: 'minipc · motor de HELM',
    mision: 'Que el dinero cuadre: cuotas que tocan, ventas sin apunte, caja de los próximos 90 días y comisiones del mes.',
    cuando: 'Cada mañana; las comisiones, una vez al mes.',
    agentes: ['Cobrador', 'Conciliación', 'Previsión de caja', 'Comisiones'],
    ir: { seccion: 'finanzas', label: 'Finanzas' },
  },
  {
    id: 'C4', b: 'com', nombre: 'Anuncios y atribución', donde: 'minipc · motor de HELM',
    mision: 'Saber qué reel y qué anuncio traen ventas: mide, lleva las campañas de Meta y vigila el gasto.',
    cuando: 'Cada mañana; el gasto, cada 30 minutos.',
    agentes: ['Guionista de ventas', 'Anuncios', 'Media buyer', 'Vigilante de gasto de Meta', 'Test de anuncios'],
    ir: { seccion: 'ads', label: 'Ads' },
  },
  {
    id: 'G1', b: 'guard', nombre: 'Conmutador', donde: 'minipc + VPS',
    mision: 'Que helmm.app no se caiga: decide si sirve el minipc o la VPS y mantiene la copia de reserva al día.',
    cuando: 'Siempre; el espejo, cada 5 minutos.',
    agentes: ['Árbitro', 'Vigía', 'Espejo'],
  },
  {
    id: 'G2', b: 'guard', nombre: 'Copias', donde: 'minipc + VPS',
    mision: 'Copia la base y los ficheros, y trae las copias de la VPS.',
    cuando: 'Varias veces al día.',
    agentes: ['Copias de seguridad'],
  },
  {
    id: 'G3', b: 'guard', nombre: 'Transmisiones', donde: 'minipc',
    mision: 'Todo lo que sale hacia personas: la campana del panel, Telegram, el WhatsApp de leads y los avisos de academy.',
    cuando: 'Al momento; los leads, cada 20 segundos.',
    agentes: ['Avisos de leads por WhatsApp', 'Notificaciones', 'Avisos de academy'],
  },
  {
    id: 'G4', b: 'guard', nombre: 'Ciberseguridad', donde: 'minipc',
    mision: 'Mantiene al día el catálogo de vulnerabilidades recientes (NVD, CISA KEV, EPSS y GitHub).',
    cuando: 'Cada día.',
    agentes: ['vuln-intel'],
  },
]

// Fuera de servicio, para que se sepa que existen y por qué no trabajan.
export const RESERVA = [
  { id: 'R1', nombre: 'Setter de Instagram', txt: 'Contestaría los DM y mandaría el enlace a quien comente la palabra del reel. Vuelve cuando Meta dé el permiso de mensajes.' },
]

export const ESTADOS = {
  bien: { label: 'Bien', tono: 'up' },
  trabajando: { label: 'Trabajando', tono: 'oro' },
  aviso: { label: 'Aviso', tono: 'ambar' },
  falla: { label: 'Falla', tono: 'down' },
  sin_senal: { label: 'Sin señal', tono: 'gris' },
}
