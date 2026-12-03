// La iniciación de los alumnos (api/leads.js · alumno): la academia
// (academy.helmm.app/iniciacion) manda cada formulario con la clave que comparten;
// el contacto va al embudo «Alumnos» de silvestre, las respuestas al formulario
// «Iniciación de alumnos» de Formularios, y hay actividad y aviso. Sin red ni
// base: Supabase y el aviso van simulados.
import { describe, it, expect, vi, beforeEach } from 'vitest'

process.env.JWT_SECRET = 'secreto-de-prueba-para-los-tests-de-alumnos-0123456789'
const CLAVE = 'clave-de-prueba-de-los-alumnos-0123456789abcdef'

const ETAPAS = ['pendiente', 'iniciacion', 'uno_a_uno', 'formacion', 'terminado', 'baja'].map(key => ({ key }))
const ops = []
const estado = { contacto: null, formulario: null, respuestaYa: false, sinEmbudo: false }
function consulta(tabla) {
  const q = {
    tabla, filtros: {}, op: 'select',
    select() { return q },
    eq(c, v) { q.filtros[c] = v; return q },
    ilike(c, v) { q.filtros[c] = v; return q },
    limit() { return q },
    order() { return q },
    insert(fila) { q.op = 'insert'; ops.push({ op: 'insert', tabla, fila }); return q },
    update(cambios) { q.op = 'update'; ops.push({ op: 'update', tabla, cambios }); return q },
    single() { return Promise.resolve({ data: { id: tabla === 'helm_forms' ? 'form-nuevo' : 'contacto-nuevo' }, error: null }) },
    maybeSingle() {
      if (tabla === 'clients') return Promise.resolve({ data: { id: `id-de-${q.filtros.slug}`, active: true }, error: null })
      if (tabla === 'crm_pipelines') {
        if (estado.sinEmbudo) return Promise.resolve({ data: null, error: null })
        return Promise.resolve({ data: { id: `${q.filtros.client_id}/${q.filtros.name}`, stages: q.filtros.name === 'Alumnos' ? ETAPAS : [{ key: 'lead' }] }, error: null })
      }
      if (tabla === 'helm_forms') return Promise.resolve({ data: estado.formulario, error: null })
      return Promise.resolve({ data: null, error: null })
    },
    then(ok, ko) {
      let r = { error: null }
      if (q.op === 'select' && tabla === 'crm_contacts') r = { data: estado.contacto ? [estado.contacto] : [], error: null }
      if (q.op === 'select' && tabla === 'helm_form_responses') r = { data: estado.respuestaYa ? [{ id: 'r1' }] : [], error: null }
      return Promise.resolve(r).then(ok, ko)
    },
  }
  ops.push({ op: 'from', tabla, q })
  return q
}
vi.mock('../api/lib/supabase.js', () => ({ supabase: { from: (t) => consulta(t) } }))
const notificar = vi.hoisted(() => vi.fn(async () => null))
vi.mock('../api/_lib/notificar.js', () => ({ notificar }))
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('sin red en los tests') }))

const { default: leads } = await import('../api/leads.js')

function respuesta() {
  return { statusCode: 0, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this }, end() { return this }, setHeader() {} }
}
let ip = 0
const pide = async (body, clave = CLAVE) => {
  const res = respuesta()
  await leads({ method: 'POST', query: { action: 'alumno' }, body, headers: { 'x-forwarded-for': `10.2.0.${++ip}`, ...(clave ? { 'x-academia-secreto': clave } : {}) }, socket: {} }, res)
  return res
}
const CAMPOS = [
  { key: 'negocio', type: 'text', label: 'Datos · Negocio o marca', required: false },
  { key: 'horas_dia', type: 'select', label: 'Tiempo y experiencia · ¿Cuántas horas al día puedes dedicarle de verdad?', options: ['Menos de 1 hora', '1 – 2 horas'], required: false },
  { key: 'consume', type: 'multi', label: 'Contenido · ¿Qué tipo de contenido consumes más?', options: ['Reels y TikToks', 'Pódcast'], required: false },
  { key: 'algo_mas', type: 'long', label: 'Tus sesiones uno a uno · ¿Algo más?', required: false },
]
const envio = (extra = {}) => ({
  iniciacion_id: 'a1b2c3d4e5f60718', nombre: 'Lucía Pérez', email: 'lucia@example.com', telefono: '+34611223344',
  negocio: 'Clínica Sonrisa', redes: '@sonrisa', campos: CAMPOS,
  respuestas: { negocio: 'Clínica Sonrisa', horas_dia: '1 – 2 horas', consume: ['Pódcast', 'Inventada', 'Pódcast'], algo_mas: 'Por la tarde', colada: 'no entra' },
  ...extra,
})
const de = (op, tabla) => ops.filter(o => o.op === op && o.tabla === tabla).map(o => o.fila || o.cambios)

beforeEach(() => {
  ops.length = 0; notificar.mockClear()
  Object.assign(estado, { contacto: null, formulario: null, respuestaYa: false, sinEmbudo: false })
  process.env.ACADEMY_ALUMNOS_SECRETO = CLAVE
})

describe('alumno · la clave de la academia', () => {
  it('sin la clave configurada en HELM no entra nada (503)', async () => {
    delete process.env.ACADEMY_ALUMNOS_SECRETO
    const r = await pide(envio())
    expect(r.statusCode).toBe(503)
    expect(de('insert', 'crm_contacts')).toHaveLength(0)
  })
  it('sin clave o con otra: 403 y no se toca el CRM', async () => {
    for (const clave of [null, 'otra-clave-cualquiera-0123456789abcdef-xx']) {
      const r = await pide(envio(), clave)
      expect(r.statusCode).toBe(403)
    }
    expect(ops.filter(o => o.op !== 'from')).toHaveLength(0)
  })
})

describe('alumno · el contacto, las respuestas, la actividad y el aviso', () => {
  it('nuevo: entra en Alumnos · «Iniciación rellenada», con su negocio de empresa', async () => {
    const r = await pide(envio())
    expect(r.statusCode).toBe(200)
    const fila = de('insert', 'crm_contacts')[0]
    expect(fila).toMatchObject({
      client_id: 'id-de-silvestre', name: 'Lucía Pérez', email: 'lucia@example.com', phone: '+34611223344', company: 'Clínica Sonrisa',
      pipeline_id: 'id-de-silvestre/Alumnos', status: 'iniciacion', source: 'HELM Academy · Iniciación',
    })
    expect(fila.custom_fields.iniciacion).toMatchObject({ id: 'a1b2c3d4e5f60718', negocio: 'Clínica Sonrisa', redes: '@sonrisa' })
    expect(fila.notes).toMatch(/rellenó la iniciación/)
  })

  it('crea el formulario «Iniciación de alumnos» apagado (solo se rellena desde la academia) y guarda las respuestas limpias', async () => {
    await pide(envio())
    const form = de('insert', 'helm_forms')[0]
    expect(form).toMatchObject({ client_id: 'id-de-silvestre', slug: 'iniciacion', title: 'Iniciación de alumnos', active: false, pipeline_id: 'id-de-silvestre/Alumnos', stage_key: 'iniciacion' })
    expect(form.fields.map(f => f.key)).toEqual(['negocio', 'horas_dia', 'consume', 'algo_mas'])
    const resp = de('insert', 'helm_form_responses')[0]
    expect(resp).toMatchObject({ client_id: 'id-de-silvestre', form_id: 'form-nuevo', contact_id: 'contacto-nuevo', respondent: 'Lucía Pérez <lucia@example.com>' })
    // Solo opciones que existen, sin repetir, y nada que no sea una pregunta.
    expect(resp.answers).toEqual({ negocio: 'Clínica Sonrisa', horas_dia: '1 – 2 horas', consume: ['Pódcast'], algo_mas: 'Por la tarde' })
    expect(resp.meta.iniciacion_id).toBe('a1b2c3d4e5f60718')
    expect(de('insert', 'crm_activities')[0]).toMatchObject({ type: 'note', title: 'Rellenó el formulario de iniciación', contact_id: 'contacto-nuevo' })
    expect(notificar).toHaveBeenCalledTimes(1)
    expect(notificar.mock.calls[0][2]).toMatchObject({ destino: 'crm', clave: 'alumnos:iniciacion' })
    expect(notificar.mock.calls[0][2].titulo).toMatch(/Lucía Pérez/)
  })

  it('si el formulario ya existe con las mismas preguntas no se reescribe; si cambian, sí', async () => {
    // jsonb cambia el orden de las claves: eso no cuenta como cambio.
    estado.formulario = { id: 'form-1', fields: CAMPOS.map(({ key, type, label, options, required }) => ({ required, label, key, type, ...(options ? { options } : {}) })) }
    await pide(envio())
    expect(de('update', 'helm_forms')).toHaveLength(0)
    expect(de('insert', 'helm_form_responses')[0].form_id).toBe('form-1')
    ops.length = 0
    estado.formulario = { id: 'form-1', fields: CAMPOS.slice(0, 2) }
    await pide(envio({ iniciacion_id: 'b1b2c3d4e5f60718' }))
    expect(de('update', 'helm_forms')[0].fields).toHaveLength(4)
  })

  it('ya estaba en School (o en ningún embudo): pasa a Alumnos; ya en Alumnos y más adelante: no retrocede', async () => {
    estado.contacto = { id: 'c1', name: 'Lucía', company: null, phone: null, notes: 'antes', custom_fields: { school: { quiero: 'x' } }, pipeline_id: 'id-de-silvestre/School', status: 'nueva_etapa_8' }
    await pide(envio())
    let u = de('update', 'crm_contacts')[0]
    expect(u).toMatchObject({ pipeline_id: 'id-de-silvestre/Alumnos', status: 'iniciacion', company: 'Clínica Sonrisa', phone: '+34611223344' })
    expect(u.custom_fields.school).toEqual({ quiero: 'x' })
    expect(u.notes).toMatch(/^antes\nHELM Academy · rellenó la iniciación/)
    expect(u).not.toHaveProperty('name')

    ops.length = 0
    estado.contacto = { id: 'c2', name: 'Lucía', custom_fields: {}, pipeline_id: 'id-de-silvestre/Alumnos', status: 'formacion' }
    await pide(envio({ iniciacion_id: 'c1b2c3d4e5f60718' }))
    u = de('update', 'crm_contacts')[0]
    expect(u).not.toHaveProperty('pipeline_id')
    expect(u).not.toHaveProperty('status')
    expect(de('insert', 'helm_form_responses')[0].contact_id).toBe('c2')
  })

  it('un reintento de la academia (el mismo envío) no repite respuesta, actividad ni aviso', async () => {
    estado.formulario = { id: 'form-1', fields: CAMPOS }
    estado.respuestaYa = true
    const r = await pide(envio())
    expect(r.statusCode).toBe(200)
    expect(r.body).toMatchObject({ ok: true, repetido: true })
    expect(de('insert', 'helm_form_responses')).toHaveLength(0)
    expect(de('insert', 'crm_activities')).toHaveLength(0)
    expect(notificar).not.toHaveBeenCalled()
  })

  it('sin el embudo Alumnos el alumno entra igual (sin embudo) y queda aviso en el registro', async () => {
    estado.sinEmbudo = true
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await pide(envio())
    expect(r.statusCode).toBe(200)
    expect(de('insert', 'crm_contacts')[0]).not.toHaveProperty('pipeline_id')
    expect(aviso).toHaveBeenCalled()
    aviso.mockRestore()
  })

  it('lo que no vale: sin id del envío, sin preguntas, preguntas raras o correo malo → 400', async () => {
    for (const malo of [{ iniciacion_id: 'x' }, { campos: [] }, { campos: [{ key: 'Mayúsculas', type: 'select' }] }, { campos: [CAMPOS[0], CAMPOS[0]] }, { email: 'no-es-correo' }, { nombre: '' }]) {
      const r = await pide(envio(malo))
      expect(r.statusCode, JSON.stringify(malo)).toBe(400)
    }
    expect(de('insert', 'crm_contacts')).toHaveLength(0)
  })
})
