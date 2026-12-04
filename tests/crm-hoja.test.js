// La hoja de Google de un perfil, copiada en su CRM (api/_lib/crm-hoja.js).
// Lo que importa: que una segunda pasada sin cambios no escriba nada, que una
// celda vacía no borre lo que HELM ya sabe y que una fila se enganche al
// contacto que ya existía en vez de duplicarlo.
import { describe, it, expect } from 'vitest'
import {
  leerCSV, tablaDe, planificar, importeDe, fechaDe, telDe, telefonoDe, emailDe, etapaDe, hoyMadrid,
} from '../api/_lib/crm-hoja.js'

const STAGES = [
  { key: 'lead', label: 'Lead' }, { key: 'contacted', label: 'Contactado' },
  { key: 'interesado', label: 'Interesado' }, { key: 'won', label: 'Ganado' }, { key: 'lost', label: 'Perdido' },
]
const CONF = {
  activo: true, hoja: 'HOJA1', pestana: '123',
  columnas: { Nombre: 'name', Email: 'email', 'Teléfono': 'phone', Estado: 'status', Fecha: 'created_at', Objetivo: 'notes', Lesiones: 'notes' },
  etapas: { 'Llamado': 'contacted', 'Cliente': 'won' },
}
const AHORA = new Date('2026-12-03T20:00:00Z')
const CSV = [
  'Nombre,Email,Teléfono,Estado,Fecha,Objetivo,Lesiones,Comercial',
  'Ana Ruiz,ANA@x.com ,612 345 678,Llamado,15/11/2026,Perder 5 kg,,Pepe',
  ',,,,,,,',
  'Luis Gil,,+34 699 111 222,Cliente,03/12/2026,"Ganar músculo, sin prisa",Rodilla,',
  'Sin datos,,,Nuevo,,,,',
].join('\n')

const tabla = (csv = CSV) => tablaDe(leerCSV(csv))
let ids = 0
/** Aplica el plan como lo haría la base, para encadenar pasadas. */
function aplicar(contactos, plan) {
  const porId = new Map(contactos.map(c => [c.id, { ...c }]))
  for (const c of plan.crear) { const id = `c${++ids}`; porId.set(id, { id, created_at: AHORA.toISOString(), ...c.datos }) }
  for (const a of [...plan.actualizar, ...plan.marcarFuera]) porId.set(a.id, { ...porId.get(a.id), ...a.patch })
  return [...porId.values()]
}
const plan = (contactos, t = tabla(), conf = CONF, ahora = AHORA) =>
  planificar({ tabla: t, contactos, conf, stages: STAGES, clientId: 'cli', ahora })

describe('crm-hoja · lectura', () => {
  it('guarda el número de fila de la hoja aunque haya filas vacías en medio', () => {
    const t = tabla()
    expect(t.registros.map(r => r.fila)).toEqual([2, 4, 5])
    expect(t.registros[1].valores.Objetivo).toBe('Ganar músculo, sin prisa')
  })
  it('dos columnas con el mismo título no se pisan', () => {
    expect(tablaDe(leerCSV('Notas,Notas,\n a , b ,c')).titulos).toEqual(['Notas', 'Notas (2)', 'Columna 3'])
  })
  it('importes, teléfonos y correos como los escribe una persona', () => {
    expect(importeDe('1.200,50 €')).toBe(1200.5)
    expect(importeDe('1200.50')).toBe(1200.5)
    expect(importeDe('1.200')).toBe(1200)
    expect(importeDe('97')).toBe(97)
    expect(importeDe('gratis')).toBe(null)
    expect(telDe('+34 612 34 56 78')).toBe('612345678')
    expect(telDe('612')).toBe(null)
    expect(emailDe(' Ana@X.com ')).toBe('ana@x.com')
    expect(emailDe('ana@')).toBe(null)
  })
  it('fechas en hora de Madrid, con y sin horario de verano', () => {
    expect(fechaDe('15/07/2026').iso).toBe('2026-07-15T10:00:00.000Z')
    expect(fechaDe('15/01/2026').iso).toBe('2026-01-15T11:00:00.000Z')
    expect(fechaDe('15/01/2026 18:30').iso).toBe('2026-01-15T17:30:00.000Z')
    expect(fechaDe('2026-11-15').dia).toBe('2026-11-15')
    expect(fechaDe('5-3-26').dia).toBe('2026-03-05')
    expect(fechaDe('31/02/x')).toBe(null)
    expect(hoyMadrid(new Date('2026-12-03T23:30:00Z'))).toBe('2026-12-04')
  })
  it('etapas por la tabla de la config o por el nombre de la etapa', () => {
    expect(etapaDe('llamado', CONF.etapas, STAGES)).toBe('contacted')
    expect(etapaDe('GANADO', {}, STAGES)).toBe('won')
    expect(etapaDe('Nuevo', {}, STAGES)).toBe(null)
    expect(etapaDe('x', { x: 'no-existe' }, STAGES)).toBe(null)
  })
})

describe('crm-hoja · plan', () => {
  it('primera pasada: crea lo nuevo y deja fuera la fila sin correo ni teléfono', () => {
    const p = plan([])
    expect(p.resumen).toMatchObject({ filas: 3, nuevos: 2, actualizados: 0, sinClave: 1 })
    const ana = p.crear.find(c => c.clave === 'email:ana@x.com').datos
    expect(ana).toMatchObject({ client_id: 'cli', name: 'Ana Ruiz', email: 'ana@x.com', phone: '612 345 678', status: 'contacted', source: 'Hoja de Google', notes: 'Objetivo: Perder 5 kg' })
    expect(ana.created_at).toBe('2026-11-15T11:00:00.000Z') // de otro día: entra con su fecha
    expect(ana.custom_fields.hoja).toMatchObject({ hoja: 'HOJA1', fila: 2, clave: 'email:ana@x.com' })
    // Lo que no va a un campo se ve en «Info» con su título (la fecha también: solo se usa al crear).
    expect(ana.custom_fields.datos_de_la_hoja).toEqual({ Fecha: '15/11/2026', Comercial: 'Pepe' })
    const luis = p.crear.find(c => c.clave === 'tel:699111222')
    expect(luis.datos.status).toBe('won')
    expect(luis.datos.notes).toBe('Objetivo: Ganar músculo, sin prisa\nLesiones: Rodilla')
    expect(luis.historico).toBe(false) // es de hoy: entra con la hora de ahora
    expect(luis.datos.created_at).toBeUndefined()
    expect(p.avisos.join(' ')).toMatch(/sin correo ni teléfono.*5/)
  })

  it('una segunda pasada sin cambios no escribe nada', () => {
    const tras1 = aplicar([], plan([]))
    const p2 = plan(tras1)
    expect(p2.crear).toHaveLength(0)
    expect(p2.actualizar).toHaveLength(0)
    expect(p2.marcarFuera).toHaveLength(0)
    expect(p2.iguales).toBe(2)
  })

  it('si cambia una celda, solo se actualiza ese campo', () => {
    const tras1 = aplicar([], plan([]))
    const p2 = plan(tras1, tabla(CSV.replace('Llamado,15/11', 'Cliente,15/11')))
    expect(p2.actualizar).toHaveLength(1)
    expect(p2.actualizar[0]).toMatchObject({ campos: ['status'], etapa: { de: 'contacted', a: 'won' }, enlazaAhora: false })
    expect(p2.actualizar[0].patch.updated_at).toBeDefined()
  })

  it('una celda vaciada en la hoja no borra el dato en HELM', () => {
    const tras1 = aplicar([], plan([]))
    const p2 = plan(tras1, tabla(CSV.replace('612 345 678', '')))
    expect(p2.actualizar).toHaveLength(1)
    expect(p2.actualizar[0].campos).toEqual([])
    expect(p2.actualizar[0].patch.phone).toBeUndefined()
  })

  it('una fila se engancha al contacto que ya estaba en HELM (por correo o teléfono) en vez de duplicarlo', () => {
    const existentes = [
      { id: 'viejo1', email: 'ana@x.com', name: 'ANA', status: 'lead', source: 'stripe', tags: ['vip'], custom_fields: {}, created_at: '2026-08-01' },
      { id: 'viejo2', email: 'otro@y.com', phone: '699111222', name: 'Luis', status: 'won', custom_fields: { maps_url: 'm' }, created_at: '2026-08-02' },
    ]
    const p = plan(existentes)
    expect(p.crear).toHaveLength(0)
    const ana = p.actualizar.find(a => a.id === 'viejo1')
    expect(ana).toMatchObject({ enlazaAhora: true, etapa: { de: 'lead', a: 'contacted' } })
    expect(ana.patch).toMatchObject({ name: 'Ana Ruiz', status: 'contacted' })
    expect(ana.patch.source).toBeUndefined() // la hoja no trae origen: se queda el que tenía
    const luis = p.actualizar.find(a => a.id === 'viejo2')
    expect(luis.patch.custom_fields).toMatchObject({ maps_url: 'm', hoja: { clave: 'tel:699111222' } })
    expect(luis.etapa).toBe(null)
  })

  it('si se corrige el correo de una fila, sigue siendo el mismo contacto (se reconoce por el teléfono)', () => {
    const tras1 = aplicar([], plan([]))
    const p2 = plan(tras1, tabla(CSV.replace('ANA@x.com', 'ana.ruiz@x.com')))
    expect(p2.crear).toHaveLength(0)
    expect(p2.actualizar).toHaveLength(1)
    expect(p2.actualizar[0]).toMatchObject({ campos: ['email'], clave: 'email:ana.ruiz@x.com' })
    expect(p2.marcarFuera).toHaveLength(0)
  })

  it('una fila que desaparece no se borra: se marca una sola vez y vuelve si reaparece', () => {
    const tras1 = aplicar([], plan([]))
    const sinLuis = CSV.split('\n').filter(l => !l.startsWith('Luis')).join('\n')
    const p2 = plan(tras1, tabla(sinLuis))
    expect(p2.marcarFuera).toHaveLength(1)
    const tras2 = aplicar(tras1, p2)
    expect(plan(tras2, tabla(sinLuis)).marcarFuera).toHaveLength(0)
    const p4 = plan(tras2)
    expect(p4.actualizar).toHaveLength(1)
    expect(p4.actualizar[0].patch.custom_fields.hoja.fuera).toBeUndefined()
  })

  it('si un correo se repite en la hoja, manda la fila de más abajo', () => {
    const csv = 'Nombre,Email,Estado\nAna vieja,ana@x.com,Llamado\nAna nueva,ana@x.com,Cliente'
    const p = plan([], tabla(csv))
    expect(p.crear).toHaveLength(1)
    expect(p.crear[0].datos).toMatchObject({ name: 'Ana nueva', status: 'won' })
    expect(p.avisos.join(' ')).toMatch(/repiten/)
  })

  it('una etapa que no existe no mueve al contacto y se avisa', () => {
    const tras1 = aplicar([], plan([]))
    const p2 = plan(tras1, tabla(CSV.replace('Llamado,15/11', 'En el limbo,15/11')))
    expect(p2.actualizar[0].campos).toEqual([])
    expect(p2.avisos.join(' ')).toMatch(/«En el limbo» sin equivalente/)
  })

  it('las etiquetas de la hoja se suman a las que ya tenía', () => {
    const conf = { ...CONF, columnas: { Email: 'email', Etiquetas: 'tags' } }
    const existentes = [{ id: 'v', email: 'ana@x.com', tags: ['vip'], custom_fields: {} }]
    const p = plan(existentes, tabla('Email,Etiquetas\nana@x.com,"reto, madrid"'), conf)
    expect(p.actualizar[0].patch.tags).toEqual(['vip', 'reto', 'madrid'])
  })

  it('sin columna de correo ni teléfono no se toca nada', () => {
    expect(() => plan([], tabla(), { ...CONF, columnas: { Nombre: 'name' } })).toThrow(/correo ni teléfono/)
  })

  it('una config que apunta a un campo que no se puede rellenar se rechaza', () => {
    expect(() => plan([], tabla(), { ...CONF, columnas: { ...CONF.columnas, Comercial: 'client_id' } })).toThrow(/no es un campo/)
  })

  it('ignora columnas, trata «Desconocida» como vacío y deja fuera las filas excluidas', () => {
    const csv = [
      'Nombre,Teléfono,Estado,Fuente,Días sin contacto,Primer contacto,Último mensaje',
      'Ana,612345678,Posible,Instagram,3,10/11/2026,01/12/2026',
      'Pepe,699111222,Colaborador,Desconocida,9,,',
      'Eva,655000111,Posible,Desconocida,1,,20/11/2026',
    ].join('\n')
    const conf = {
      hoja: 'H', origen: 'WhatsApp',
      columnas: { Nombre: 'name', 'Teléfono': ['phone', 'whatsapp'], Estado: 'status', Fuente: 'source', 'Primer contacto': 'created_at', 'Último mensaje': 'created_at' },
      etapas: { Posible: 'interesado' },
      ignorar: ['Días sin contacto'], vacios: ['Desconocida'], excluir: { estado: ['colaborador'] },
    }
    const p = plan([], tabla(csv), conf)
    expect(p.resumen).toMatchObject({ filas: 2, nuevos: 2, excluidas: 1 })
    const [ana, eva] = p.crear.map(c => c.datos)
    expect(ana).toMatchObject({ phone: '612345678', whatsapp: '612345678', source: 'Instagram', status: 'interesado', created_at: fechaDe('10/11/2026').iso })
    expect(eva).toMatchObject({ source: 'WhatsApp', created_at: fechaDe('20/11/2026').iso }) // sin primer contacto: la otra fecha
    expect(ana.custom_fields.datos_de_la_hoja).toEqual({ 'Primer contacto': '10/11/2026', 'Último mensaje': '01/12/2026' })
    // «Días sin contacto» cambia cada día: ni se guarda ni cuenta para la huella.
    const tras = aplicar([], p)
    expect(plan(tras, tabla(csv.replace(',3,', ',4,')), conf).iguales).toBe(2)
  })

  it('el origen que HELM ya conoce (Stripe, la landing) no lo pisa la hoja', () => {
    const conf = { hoja: 'H', columnas: { 'Teléfono': 'phone', Fuente: 'source' } }
    const existentes = [
      { id: 's', phone: '+34 612 345 678', source: 'stripe', custom_fields: {} },
      { id: 'v', phone: '699111222', source: '', custom_fields: {} },
    ]
    const p = plan(existentes, tabla('Teléfono,Fuente\n612345678,Instagram\n699111222,TikTok'), conf)
    expect(p.actualizar.find(a => a.id === 's').patch.source).toBeUndefined()
    expect(p.actualizar.find(a => a.id === 'v').patch.source).toBe('TikTok')
  })

  it('cuenta (sin enganchar) las filas nuevas con el nombre de alguien que ya estaba sin teléfono', () => {
    const conf = { hoja: 'H', columnas: { Nombre: 'name', 'Teléfono': 'phone' } }
    const existentes = [{ id: 'st', name: 'Ana Ruiz', email: 'ana@x.com', source: 'stripe', custom_fields: {} }]
    const p = plan(existentes, tabla('Nombre,Teléfono\nAna  Ruiz,612345678\nAna,699111222'), conf)
    expect(p.resumen).toMatchObject({ nuevos: 2, posiblesDuplicados: 1 })
    expect(p.avisos.join(' ')).toMatch(/Filas: 2\./) // el número de fila, nunca el nombre
    expect(p.avisos.join(' ')).not.toMatch(/Ruiz/)
  })

  it('avisa de las columnas de la config que ya no están en la hoja', () => {
    const p = plan([], tabla(), { ...CONF, columnas: { ...CONF.columnas, Presupuesto: 'deal_value' } })
    expect(p.avisos.join(' ')).toMatch(/«Presupuesto»/)
  })
})

describe('crm-hoja · primera carga y ventas', () => {
  const conf = { hoja: 'H', columnas: { 'Teléfono': 'phone', Estado: 'status', Fecha: 'created_at' }, etapas: { Posible: 'interesado', Cliente: 'won' } }
  const pl = (contactos, csv, extra = {}) =>
    planificar({ tabla: tabla(csv), contactos, conf: { ...conf, ...extra.conf }, stages: STAGES, clientId: 'cli', ahora: AHORA, sinFecha: extra.sinFecha ?? null })

  it('en la primera carga, una fila sin ninguna fecha entra con la de creación de la hoja, marcada', () => {
    const csv = 'Teléfono,Estado,Fecha\n612345678,Posible,\n699111222,Posible,15/11/2026'
    const p = pl([], csv, { sinFecha: '2026-11-08T16:34:24.161Z' })
    const [sinF, conF] = p.crear
    expect(sinF).toMatchObject({ historico: true, sinFecha: true })
    expect(sinF.datos.created_at).toBe('2026-11-08T16:34:24.161Z')
    expect(sinF.datos.custom_fields.hoja.sinFecha).toBe(true)
    expect(conF.datos.created_at).toBe(fechaDe('15/11/2026').iso) // la suya manda
    expect(conF.datos.custom_fields.hoja.sinFecha).toBeUndefined()
    expect(p.resumen.sinFecha).toBe(1)
    // Fuera de la primera carga (sin sinFecha), una fila sin fecha es un lead de hoy.
    expect(pl([], csv).crear[0].datos.created_at).toBeUndefined()
    // Y si la hoja se creó hoy, tampoco: sería hacerla pasar por un lead de hoy a otra hora.
    expect(pl([], csv, { sinFecha: '2026-12-03T08:00:00Z' }).crear[0].datos.created_at).toBeUndefined()
  })

  it('un «Ganado» que no puso la hoja (Stripe) no lo baja la hoja; el resto de campos sí entra', () => {
    const stripe = { id: 'st', phone: '612345678', status: 'won', source: 'stripe', deal_value: 0.99, custom_fields: {} }
    const p = pl([stripe], 'Teléfono,Estado,Fecha\n+34 612 345 678,Posible,15/11/2026')
    const a = p.actualizar[0]
    expect(a.patch.status).toBeUndefined()
    expect(a.etapa).toBe(null)
    expect(a.patch.custom_fields.hoja.etapa).toBe('interesado') // lo que dijo la hoja, para la próxima vez
    expect(a.patch.phone).toBe('+34 612 345 678') // como está escrito en la hoja
    expect(p.resumen.protegidos).toBe(1)
    expect(p.avisos.join(' ')).toMatch(/se quedan en Ganado.*Filas: 2\./)
    // Con protegerGanados: false, manda la hoja.
    expect(pl([stripe], 'Teléfono,Estado\n612345678,Posible', { conf: { protegerGanados: false } }).actualizar[0].patch.status).toBe('interesado')
  })

  it('si fue la propia hoja la que dijo «ganado», puede corregirlo', () => {
    const p1 = pl([], 'Teléfono,Estado\n612345678,Cliente')
    expect(p1.crear[0].datos.status).toBe('won')
    expect(p1.crear[0].datos.custom_fields.hoja.etapa).toBe('won')
    const tras = aplicar([], p1)
    const p2 = pl(tras, 'Teléfono,Estado\n612345678,Posible')
    expect(p2.actualizar[0].patch.status).toBe('interesado')
    expect(p2.resumen.protegidos).toBe(0)
    // Y un contacto que la hoja ya vio en otra etapa y luego pagó por Stripe sigue protegido.
    const pagado = aplicar(tras, { crear: [], actualizar: [{ id: tras[0].id, patch: { status: 'won' } }], marcarFuera: [] })
    const conMeta = pagado.map(c => ({ ...c, custom_fields: { ...c.custom_fields, hoja: { ...c.custom_fields.hoja, etapa: 'interesado' } } }))
    const p3 = pl(conMeta, 'Teléfono,Estado\n612345678,Posible\n')
    expect(p3.actualizar[0]?.patch.status).toBeUndefined()
  })

  it('la hoja no acorta un nombre que HELM tiene más completo; uno distinto o más largo, sí entra', () => {
    const c = (id, phone, name) => ({ id, phone, name, status: 'lead', source: 'stripe', custom_fields: {} })
    const existentes = [c('a', '612345678', 'Ana Ruiz López'), c('b', '699111222', 'pepe'), c('d', '677000111', 'Luis'), c('e', '655000222', 'maría')]
    const csv = 'Teléfono,Nombre\n612345678,Ana\n699111222,José García\n677000111,Luis Gómez\n655000222,María'
    const p = pl(existentes, csv, { conf: { columnas: { 'Teléfono': 'phone', Nombre: 'name' } } })
    const nombre = (id) => p.actualizar.find(a => a.id === id).patch.name
    expect(nombre('a')).toBeUndefined() // «Ana» es un trozo de «Ana Ruiz López»: se queda el de HELM
    expect(nombre('b')).toBe('José García') // otro nombre: manda la hoja
    expect(nombre('d')).toBe('Luis Gómez') // más largo: manda la hoja
    expect(nombre('e')).toBe('María') // solo cambian mayúsculas o acentos: manda la hoja
    expect(p.resumen.nombresConservados).toBe(1)
    expect(p.avisos.join(' ')).toMatch(/nombre más completo.*Filas: 2\./)
    expect(p.avisos.join(' ')).not.toMatch(/Ruiz/)
  })

  it('con prefijo, el teléfono de la hoja entra con el país delante; sin él, tal cual', () => {
    expect(telefonoDe('612345678', '+34')).toBe('+34 612 345 678')
    expect(telefonoDe(' 612 34 56 78 ', '34')).toBe('+34 612 345 678')
    expect(telefonoDe('34612345678', '+34')).toBe('+34 612 345 678') // el país pegado, sin «+»
    expect(telefonoDe('+44 7700 900123', '+34')).toBe('+44 7700 900123') // ya trae su país
    expect(telefonoDe('0044 7700 900123', '+34')).toBe('0044 7700 900123')
    expect(telefonoDe('447700900123', '+34')).toBe('447700900123') // no es de 9 cifras: no se adivina
    expect(telefonoDe('612345678')).toBe('612345678') // sin prefijo en la config
  })

  it('el mismo teléfono escrito de otra forma no pisa el de HELM, salvo que la hoja traiga el país', () => {
    const tel = { conf: { columnas: { 'Teléfono': ['phone', 'whatsapp'] } } }
    const c = (id, phone, whatsapp) => ({ id, phone, whatsapp, status: 'lead', custom_fields: {} })
    const existentes = [c('landing', '+34 612 345 678', '+34 612 345 678'), c('corto', '699 111 222', null)]
    const csv = 'Teléfono\n612345678\n699111222\n677000111'
    // Sin prefijo: el de la landing se queda como está; al otro se le rellena el WhatsApp.
    const p = pl(existentes, csv, tel)
    const patch = (id) => p.actualizar.find(a => a.id === id).patch
    expect(patch('landing').phone).toBeUndefined()
    expect(patch('landing').whatsapp).toBeUndefined()
    expect(patch('corto').phone).toBeUndefined()
    expect(patch('corto').whatsapp).toBe('699111222')
    expect(p.crear[0].datos.phone).toBe('677000111')
    // Con prefijo: los nuevos y el que no tenía país entran con «+34 …»; el de la landing, igual.
    const q = pl(existentes, csv, { conf: { ...tel.conf, prefijo: '+34' } })
    const patchQ = (id) => q.actualizar.find(a => a.id === id).patch
    expect(patchQ('landing').phone).toBeUndefined()
    expect(patchQ('corto')).toMatchObject({ phone: '+34 699 111 222', whatsapp: '+34 699 111 222' })
    expect(q.crear[0].datos).toMatchObject({ phone: '+34 677 000 111', whatsapp: '+34 677 000 111' })
    // La clave no cambia con el formato: la siguiente pasada no duplica ni reescribe.
    const tras = aplicar(existentes, q)
    expect(pl(tras, csv, { conf: { ...tel.conf, prefijo: '+34' } }).resumen).toMatchObject({ nuevos: 0, actualizados: 0, iguales: 3 })
  })
})
