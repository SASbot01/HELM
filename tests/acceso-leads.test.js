// AI para todo con aprobación (api/leads.js · solicitar-acceso, comprobar-acceso):
// se pide acceso (nombre y correo) y queda 'pendiente' en el propio contacto;
// no se devuelve ficha hasta que esté 'aprobado'. Sin red ni base: Supabase y el
// aviso van simulados.
import { describe, it, expect, vi, beforeEach } from 'vitest'

process.env.JWT_SECRET = 'secreto-de-prueba-para-los-tests-de-acceso-0123456789'

const ops = []
let existente = null                 // el contacto que ya está en el CRM, si lo hay
let renombrado = false               // School ya se llama «Lead magnet» (6-dic-2026)
const ETAPAS_SCHOOL = [{ key: 'apuntado' }, { key: 'en_skool' }, { key: 'pidio_acceso' }, { key: 'acceso_dado' }]
// Las etapas de School desde el 6-dic-2026 (las de todos los pipelines de Silvestre AI), resumidas.
const ETAPAS_LEAD_MAGNET = [{ key: 'acceso_dado' }, { key: 'lead' }, { key: 'contactado' }, { key: 'won' }, { key: 'lost' }]
function consulta(tabla) {
  const q = {
    tabla, filtros: [],
    select() { return q },
    eq(c, v) { q.filtros.push([c, v]); return q },
    ilike(c, v) { q.filtros.push([c, v]); return q },
    limit() { return q },
    order() { return q },
    insert(fila) { ops.push({ op: 'insert', tabla, fila }); return q },
    update(cambios) { ops.push({ op: 'update', tabla, cambios }); return q },
    single() { return Promise.resolve({ data: { id: 'contacto-nuevo' }, error: null }) },
    maybeSingle() {
      const v = Object.fromEntries(q.filtros)
      if (tabla === 'clients') return Promise.resolve({ data: { id: `id-de-${v.slug}`, active: true }, error: null })
      if (tabla === 'crm_pipelines') {
        // Hasta el 6-dic-2026 silvestre tiene «School» y ningún embudo llamado
        // «Lead magnet»; desde entonces, School se llama «Lead magnet».
        if (v.name === (renombrado ? 'School' : 'Lead magnet')) return Promise.resolve({ data: null, error: null })
        const stages = v.name === 'School' ? ETAPAS_SCHOOL
          : v.name === 'Lead magnet' ? ETAPAS_LEAD_MAGNET
          : [{ key: 'lead_nuevo' }]
        return Promise.resolve({ data: { id: `${v.client_id}/${v.name}`, stages }, error: null })
      }
      return Promise.resolve({ data: null, error: null })
    },
    then(ok) { return Promise.resolve({ data: tabla === 'crm_contacts' && existente ? [existente] : [], error: null }).then(ok) },
  }
  ops.push({ op: 'from', tabla, q })
  return q
}
vi.mock('../api/lib/supabase.js', () => ({ supabase: { from: (t) => consulta(t) } }))
const notificar = vi.hoisted(() => vi.fn(async () => null))
vi.mock('../api/_lib/notificar.js', () => ({ notificar }))

const { default: leads } = await import('../api/leads.js')
const { verifyJwt } = await import('../api/_lib/auth.js')

function respuesta() {
  return {
    statusCode: 0, body: null,
    status(c) { this.statusCode = c; return this },
    json(b) { this.body = b; return this },
    end() { return this }, setHeader() {},
  }
}
let ip = 0
const pide = async (action, body) => {
  const res = respuesta()
  await leads({ method: 'POST', query: { action }, body, headers: { 'x-forwarded-for': `10.1.0.${++ip}` }, socket: {} }, res)
  return res
}
const inserts = () => ops.filter(o => o.op === 'insert' && o.tabla === 'crm_contacts').map(o => o.fila)
const updates = () => ops.filter(o => o.op === 'update' && o.tabla === 'crm_contacts').map(o => o.cambios)

beforeEach(() => { ops.length = 0; existente = null; renombrado = false; notificar.mockClear() })

describe('solicitar-acceso · a qué embudo va', () => {
  const pideAcceso = () => pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Marta', email: 'marta@example.com' })

  it('nuevo: entra en School, en «Pidió acceso»', async () => {
    await pideAcceso()
    expect(inserts()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/School', status: 'pidio_acceso' })
  })

  it('ya estaba en la página de inicio (o en ningún embudo): pasa a School · «Pidió acceso»', async () => {
    existente = { id: 'c1', name: 'Marta', custom_fields: {}, pipeline_id: 'id-de-silvestre/Página de inicio', status: 'lead_nuevo' }
    await pideAcceso()
    expect(updates()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/School', status: 'pidio_acceso' })
    ops.length = 0
    existente = { id: 'c2', name: 'Marta', custom_fields: {}, pipeline_id: null, status: null }
    await pideAcceso()
    expect(updates()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/School', status: 'pidio_acceso' })
  })

  it('de otro embudo (un lead magnet, un cliente): se apunta la solicitud pero no se mueve', async () => {
    existente = { id: 'c3', name: 'Marta', custom_fields: {}, pipeline_id: 'id-de-silvestre/Lead magnet', status: 'cliente' }
    await pideAcceso()
    const u = updates()[0]
    expect(u.custom_fields.aiparatodo.acceso).toBe('pendiente')
    expect(u).not.toHaveProperty('pipeline_id')
    expect(u).not.toHaveProperty('status')
  })
})

describe('solicitar-acceso', () => {
  it('nuevo: queda pendiente en silvestre, no da ficha y avisa a Alex', async () => {
    const r = await pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Marta', email: 'marta@example.com' })
    expect(r.statusCode).toBe(200)
    expect(r.body).toEqual({ estado: 'pendiente' })
    const [fila] = inserts()
    expect(fila.client_id).toBe('id-de-silvestre')
    expect(fila.custom_fields.aiparatodo.acceso).toBe('pendiente')
    expect(notificar).toHaveBeenCalledTimes(1)
    expect(notificar.mock.calls[0][2].cuerpo).toMatch(/marta@example.com/)
  })

  it('si ya estaba aprobado, entra directo (devuelve ficha) y no inserta', async () => {
    existente = { id: 'c-aprobado', name: 'Leo', custom_fields: { aiparatodo: { acceso: 'aprobado' } } }
    const r = await pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Leo', email: 'leo@example.com' })
    expect(r.statusCode).toBe(200)
    expect(r.body.estado).toBe('aprobado')
    const ficha = await verifyJwt(r.body.id)
    expect(ficha).toMatchObject({ kind: 'lead', sub: 'c-aprobado' })
    expect(inserts()).toHaveLength(0)
    expect(notificar).not.toHaveBeenCalled()
  })

  it('si ya estaba pendiente, no vuelve a avisar (solo actualiza)', async () => {
    existente = { id: 'c-pend', name: 'Ada', notes: '', custom_fields: { aiparatodo: { acceso: 'pendiente' } } }
    const r = await pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Ada', email: 'ada@example.com' })
    expect(r.body).toEqual({ estado: 'pendiente' })
    expect(inserts()).toHaveLength(0)
    expect(updates()).toHaveLength(1)
    expect(notificar).not.toHaveBeenCalled()
  })

  it('la trampa (website) y el correo malo se rechazan', async () => {
    expect((await pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Bot', email: 'b@b.com', website: 'http://x' })).statusCode).toBe(400)
    expect((await pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Sin correo', email: 'nop' })).statusCode).toBe(400)
    expect(inserts()).toHaveLength(0)
  })
})

describe('comprobar-acceso', () => {
  it('aprobado devuelve la ficha para entrar', async () => {
    existente = { id: 'c9', custom_fields: { aiparatodo: { acceso: 'aprobado' } } }
    const r = await pide('comprobar-acceso', { comunidad: 'aiparatodo', email: 'ok@example.com' })
    expect(r.body.estado).toBe('aprobado')
    expect((await verifyJwt(r.body.id)).sub).toBe('c9')
  })

  it('no distingue pendiente de desconocido (no deja sondear el CRM)', async () => {
    existente = { id: 'c8', custom_fields: { aiparatodo: { acceso: 'pendiente' } } }
    expect((await pide('comprobar-acceso', { comunidad: 'aiparatodo', email: 'p@example.com' })).body).toEqual({ estado: 'pendiente' })
    existente = null
    expect((await pide('comprobar-acceso', { comunidad: 'aiparatodo', email: 'nadie@example.com' })).body).toEqual({ estado: 'pendiente' })
  })
})

describe('school (formulario de HELM Academy)', () => {
  it('guarda el lead en silvestre con sus datos, con el acceso a AI para todo ya dado, y devuelve su ficha', async () => {
    const r = await pide('school', { nombre: 'Noa', email: 'noa@example.com', dedico: 'diseño', edad: '28', residencia: 'Lorca', telefono: '600111222' })
    expect(r.statusCode).toBe(200)
    expect(r.body.ok).toBe(true)
    expect(await verifyJwt(r.body.id)).toMatchObject({ kind: 'lead', sub: 'contacto-nuevo' })
    const [fila] = inserts()
    expect(fila.client_id).toBe('id-de-silvestre')
    expect(fila.phone).toBe('600111222')
    expect(fila.source).toBe('HELM Academy')
    expect(fila.custom_fields.school).toMatchObject({ dedico: 'diseño', edad: '28', residencia: 'Lorca', telefono: '600111222' })
    expect(fila.custom_fields.aiparatodo).toMatchObject({ acceso: 'aprobado', via: 'helm-academy' })
    expect(fila).toMatchObject({ pipeline_id: 'id-de-silvestre/School', status: 'acceso_dado' })
  })

  it('quien ya estaba: le da el acceso; a School solo si venía de la página de inicio, de ningún embudo o de School', async () => {
    existente = { id: 'c1', name: 'Noa', custom_fields: { aiparatodo: { acceso: 'pendiente' } }, pipeline_id: 'id-de-silvestre/Página de inicio', status: 'lead_nuevo' }
    const r = await pide('school', { nombre: 'Noa', email: 'noa@example.com', dedico: 'diseño', edad: '28', residencia: 'Lorca', telefono: '600111222' })
    expect(await verifyJwt(r.body.id)).toMatchObject({ sub: 'c1' })
    expect(updates()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/School', status: 'acceso_dado' })
    expect(updates()[0].custom_fields.aiparatodo.acceso).toBe('aprobado')
    ops.length = 0
    existente = { id: 'c2', name: 'Cliente', custom_fields: {}, pipeline_id: 'id-de-silvestre/Lead magnet', status: 'cliente' }
    await pide('school', { nombre: 'Cliente', email: 'cli@example.com', dedico: 'x', edad: '40', residencia: 'Murcia', telefono: '600' })
    const u = updates()[0]
    expect(u.custom_fields.aiparatodo.acceso).toBe('aprobado')
    expect(u).not.toHaveProperty('pipeline_id')
  })

  it('después, «comprobar-acceso» con ese correo abre AI para todo', async () => {
    existente = { id: 'c3', name: 'Noa', custom_fields: { aiparatodo: { acceso: 'aprobado', via: 'helm-academy' } } }
    const r = await pide('comprobar-acceso', { comunidad: 'aiparatodo', email: 'noa@example.com' })
    expect(r.body.estado).toBe('aprobado')
    expect(await verifyJwt(r.body.id)).toMatchObject({ sub: 'c3' })
  })

  it('la trampa y el correo malo se rechazan', async () => {
    expect((await pide('school', { nombre: 'Bot', email: 'b@b.com', website: 'x', dedico: 'x', edad: '1', residencia: 'x', telefono: '1' })).statusCode).toBe(400)
    expect((await pide('school', { nombre: 'X', email: 'nop' })).statusCode).toBe(400)
    expect(inserts()).toHaveLength(0)
  })
})

describe('School se llama «Lead magnet» (6-dic-2026)', () => {
  beforeEach(() => { renombrado = true })

  it('el alta de HELM Academy entra en «Lead magnet» · «Acceso dado»', async () => {
    const r = await pide('school', { nombre: 'Noa', email: 'noa@example.com', dedico: 'diseño', edad: '28', residencia: 'Lorca', telefono: '600111222' })
    expect(r.statusCode).toBe(200)
    expect(inserts()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/Lead magnet', status: 'acceso_dado' })
  })

  it('quien ya estaba en otro embudo no se mueve; quien venía de ningún embudo, sí', async () => {
    existente = { id: 'c1', name: 'Cliente', custom_fields: {}, pipeline_id: 'id-de-silvestre/Alumnos', status: 'iniciacion' }
    await pide('school', { nombre: 'Cliente', email: 'cli@example.com', dedico: 'x', edad: '40', residencia: 'Murcia', telefono: '600' })
    expect(updates()[0]).not.toHaveProperty('pipeline_id')
    ops.length = 0
    existente = { id: 'c2', name: 'Noa', custom_fields: {}, pipeline_id: null, status: null }
    await pide('school', { nombre: 'Noa', email: 'noa@example.com', dedico: 'x', edad: '28', residencia: 'Lorca', telefono: '600' })
    expect(updates()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/Lead magnet', status: 'acceso_dado' })
  })

  it('una solicitud de acceso también va a «Lead magnet» (sin «Pidió acceso», a su primera etapa)', async () => {
    await pide('solicitar-acceso', { comunidad: 'aiparatodo', nombre: 'Marta', email: 'marta@example.com' })
    expect(inserts()[0]).toMatchObject({ pipeline_id: 'id-de-silvestre/Lead magnet', status: 'acceso_dado' })
  })
})
