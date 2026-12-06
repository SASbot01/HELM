// HELM — el motor comercial del CRM: qué significa cada etapa, qué pasa al
// registrar una actividad guiada y las vistas inteligentes.
import { describe, it, expect } from 'vitest'
import { faseDeEtapa, tipoDeEtapa, probDeEtapa, mapaEtapas, etapaGanadaDe } from '../src/helm/crm/fases.js'
import { recorre, etapaDestino } from '../src/helm/crm/actividad.js'
import { calculaVistas, filtraVista, duplicados, pareceDePrueba, indexaPorContacto } from '../src/helm/crm/vistas.js'
import { faseMov, porComercial } from '../src/helm/comercial/metricas.js'

// El pipeline School de Silvestre AI, tal cual (claves genéricas y una etapa
// renombrada: «1 Contactado» tiene la clave `descartado`).
const SCHOOL = [
  ['acceso_dado', 'Acceso dado skooll'], ['nueva_etapa_12', 'LEAD MAGNED'],
  ['descartado', '1 Contactado '], ['nueva_etapa', '2 Contactado '], ['nueva_etapa_2', '3 Contactado '],
  ['nueva_etapa_11', 'INTERESADOS '], ['nueva_etapa_3', 'Agendado '], ['nueva_etapa_4', 'RE Agendar '],
  ['nueva_etapa_5', '1 Seguimiento '], ['nueva_etapa_6', '2 Seguimiento '], ['nueva_etapa_7', '3 Seguimiento '],
  ['nueva_etapa_8', 'CERRADO'], ['nueva_etapa_9', 'Onboarding '], ['nueva_etapa_10', 'Descartado'],
].map(([key, label]) => ({ key, label, tone: '' }))
const etiqueta = (k) => SCHOOL.find(s => s.key === k)?.label.trim() ?? null

describe('fases: el significado de cada etapa', () => {
  it('lee la etiqueta antes que la clave', () => {
    expect(faseDeEtapa({ key: 'descartado', label: '1 Contactado ' })).toBe('contactado')
    expect(tipoDeEtapa({ key: 'descartado', label: '1 Contactado ' })).toBe('abierta')
    expect(tipoDeEtapa({ key: 'nueva_etapa_8', label: 'CERRADO' })).toBe('ganada')
    expect(faseDeEtapa({ key: 'nueva_etapa_11', label: 'INTERESADOS ' })).toBe('interesado')
    expect(tipoDeEtapa({ key: 'nueva_etapa_10', label: 'Descartado' })).toBe('perdida')
    expect(faseDeEtapa({ key: 'nueva_etapa_9', label: 'Onboarding ' })).toBe('postventa')
  })
  it('lo guardado manda sobre lo deducido', () => {
    expect(faseDeEtapa({ key: 'x', label: 'CERRADO', fase: 'seguimiento' })).toBe('seguimiento')
    expect(probDeEtapa({ key: 'x', label: 'Interesado', prob: 55 })).toBe(55)
  })
  it('las altas gratis valen 0 en el pipeline ponderado', () => {
    expect(probDeEtapa({ key: 'acceso_dado', label: 'Acceso dado skooll' })).toBe(0)
    expect(probDeEtapa({ key: 'nueva_etapa_3', label: 'Agendado ' })).toBe(40)
  })
  it('la etapa ganada de un pipeline con claves genéricas', () => {
    expect(etapaGanadaDe(SCHOOL)?.key).toBe('nueva_etapa_8')
  })
  it('los pipelines por defecto siguen bien', () => {
    const m = mapaEtapas([{ key: 'lead', label: 'Lead' }, { key: 'contactado', label: 'Contactado' }, { key: 'ganado', label: 'Ganado' }, { key: 'perdido', label: 'Perdido' }])
    expect([...m.values()].map(x => x.tipo)).toEqual(['abierta', 'abierta', 'ganada', 'perdida'])
  })
})

describe('registrar actividad: reglas resultado → etapa', () => {
  const destino = (tipo, resp, actual) => etiqueta(etapaDestino(SCHOOL, actual, recorre(tipo, resp).efecto))
  it('«No contesta» cuenta intentos: 1, 2 y 3 Contactado, y no más', () => {
    expect(destino('caller', ['no'], 'acceso_dado')).toBe('1 Contactado')
    expect(destino('caller', ['no'], 'descartado')).toBe('2 Contactado')
    expect(destino('caller', ['no'], 'nueva_etapa')).toBe('3 Contactado')
    expect(destino('caller', ['no'], 'nueva_etapa_2')).toBe(null)
  })
  it('interesado con cita va a Agendado y pide la fecha', () => {
    const r = recorre('caller', ['si', 'si', 'si'])
    expect(r.efecto.cita).toBe('pedir')
    expect(destino('caller', ['si', 'si', 'si'], 'descartado')).toBe('Agendado')
  })
  it('un cierre va a CERRADO y abre la venta', () => {
    const r = recorre('closer', ['si', 'cierra'])
    expect(r.efecto.venta).toBe(true)
    expect(destino('closer', ['si', 'cierra'], 'nueva_etapa_3')).toBe('CERRADO')
  })
  it('un no-show va a RE Agendar; un seguimiento normal, a 1 Seguimiento', () => {
    expect(destino('closer', ['no'], 'nueva_etapa_3')).toBe('RE Agendar')
    expect(destino('closer', ['si', 'seguimiento'], 'nueva_etapa_3')).toBe('1 Seguimiento')
  })
  it('«solo avanza»: un WhatsApp no devuelve atrás a un lead ganado', () => {
    expect(destino('whatsapp', ['si'], 'nueva_etapa_8')).toBe(null)
    expect(destino('whatsapp', ['si'], 'acceso_dado')).toBe('1 Contactado')
  })
  it('falta una respuesta: no hay efecto todavía', () => {
    expect(recorre('caller', ['si']).completo).toBe(false)
    expect(recorre('nota', []).completo).toBe(true)
  })
})

describe('vistas inteligentes', () => {
  const ahora = new Date('2026-12-06T12:00:00').getTime()
  const h = (n) => new Date(ahora - n * 3600_000).toISOString()
  const contactos = [
    { id: 'a', name: 'Ana', status: 'acceso_dado', created_at: h(1), updated_at: h(1), phone: '600111222' },
    { id: 'b', name: 'Beto', status: 'nueva_etapa_11', created_at: h(400), updated_at: h(200), phone: '+34 600 111 222' },
    { id: 'c', name: 'Prueba', status: 'descartado', created_at: h(100), updated_at: h(30), phone: '666666666', proxima_accion_at: h(2) },
    { id: 'd', name: 'Dani', status: 'nueva_etapa_8', created_at: h(100), updated_at: h(3) },
  ]
  const citas = [{ id: 'k1', contact_id: 'b', status: 'agendada', starts_at: h(5), ends_at: h(4.5) }]
  const ctx = {
    ahora, etapas: mapaEtapas(SCHOOL), etapaDe: (c) => c.status, dupes: duplicados(contactos), yo: null,
    ...indexaPorContacto(citas, [], contactos),
  }
  it('cuenta cada vista', () => {
    const n = calculaVistas(contactos, ctx)
    expect(n.todos).toBe(4)
    expect(n.nuevos).toBe(1)
    expect(n.hoy).toBe(1)
    expect(n.sin_resultado).toBe(1)
    expect(n.hot).toBe(1)
    expect(n.sin_venta).toBe(1)
    expect(n.revisar).toBe(3)       // dos con el mismo teléfono y uno de prueba
    expect(n.mios).toBeUndefined()  // sin persona no hay «Míos»
  })
  it('filtra la vista elegida', () => {
    expect(filtraVista(contactos, 'sin_tocar', ctx).map(c => c.id)).toEqual(['b', 'c'])
  })
  it('detecta fichas de prueba', () => {
    expect(pareceDePrueba({ name: 'EJEMPLO Alumno' })).toBeTruthy()
    expect(pareceDePrueba({ name: 'Marta', phone: '666 66 66 66' })).toBeTruthy()
    expect(pareceDePrueba({ name: 'Marta', phone: '+34 611 23 45 67' })).toBe(null)
  })
})

describe('Admin. comercial con las fases del servidor', () => {
  it('usa la fase que manda el servidor y si no, la adivina por la clave', () => {
    expect(faseMov({ a: 'nueva_etapa_11', fase: 'interesado' })).toBe('interesado')
    expect(faseMov({ a: 'interesado' })).toBe('interesado')
    expect(faseMov({ a: 'nueva_etapa_11', fase: null })).toBe(null)
  })
  it('cuenta interesados aunque la clave sea genérica', () => {
    const datos = {
      desde: '2026-12-01', hasta: '2026-12-06',
      equipo: [{ id: 'n', name: 'Nico', role: 'call_caller', active: true }],
      movimientos: [
        { id: 1, at: '2026-12-02T10:00:00Z', dia: '2026-12-02', person_id: 'n', contact_id: 'x', de: 'descartado', a: 'nueva_etapa_11', fase: 'interesado' },
        { id: 2, at: '2026-12-03T10:00:00Z', dia: '2026-12-03', person_id: 'n', contact_id: 'y', de: 'nueva_etapa_11', a: 'nueva_etapa_4', fase: 'seguimiento' },
      ],
      actividades: [], partes: [], ventas: [], pipelines: [],
    }
    const { total } = porComercial(datos, {})
    expect(total.interesados).toBe(1)
    expect(total.contactos).toBe(2)
  })
})
