// Las etapas con las que nace un perfil o un pipeline nuevo: las 14 de «Lead
// magnet» (antes «School»), las mismas que llevan todos los pipelines de los
// clientes de Silvestre AI desde el 6-dic-2026 (Alex).
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Supabase de mentira: guarda lo que se inserta en crm_pipelines.
const insertados = []
let filasDelPerfil = 0
vi.mock('../src/utils/supabase.js', () => {
  const from = () => {
    let fila = null
    let cuenta = false
    const q = {
      select: (_c, opts) => { cuenta = Boolean(opts?.head); return q },
      eq: () => q,
      insert: (f) => { fila = f; insertados.push(f); return q },
      single: async () => ({ data: { id: `p-${insertados.length}`, ...fila }, error: null }),
      then: (ok, ko) => Promise.resolve(cuenta ? { count: filasDelPerfil, error: null } : { data: null, error: null }).then(ok, ko),
    }
    return q
  }
  return { supabase: { from } }
})

const { DEFAULT_STAGES, DEFAULT_SUBSTAGES, pipelineInicial } = await import('../src/helm/perfilNuevo.js')
const { mapaEtapas } = await import('../src/helm/crm/fases.js')
const pipelineMod = await import('../src/helm/crm/pipeline.js')

const CLAVES = ['acceso_dado', 'lead', 'contactado', 'contactado_2', 'contactado_3', 'interesado', 'llamada_agendada',
  'reagendar', 'seguimiento', 'seguimiento_2', 'seguimiento_3', 'won', 'onboarding', 'lost']

beforeEach(() => { insertados.length = 0; filasDelPerfil = 0 })

describe('las etapas por defecto son las de «Lead magnet»', () => {
  it('las 14 claves, en el orden de School, con su etiqueta y su color', () => {
    expect(DEFAULT_STAGES.map(s => s.key)).toEqual(CLAVES)
    expect(DEFAULT_STAGES.every(s => s.label && s.label === s.label.trim() && typeof s.tone === 'string')).toBe(true)
  })

  it('las subetapas cuelgan de etapas que existen y no repiten clave', () => {
    expect(Object.keys(DEFAULT_SUBSTAGES).length).toBeGreaterThan(0)
    for (const [etapa, lista] of Object.entries(DEFAULT_SUBSTAGES)) {
      expect(CLAVES).toContain(etapa)
      const claves = lista.map(x => x.key)
      expect(new Set(claves).size).toBe(claves.length)
      expect(lista.every(x => x.label && x.label === x.label.trim())).toBe(true)
    }
  })

  it('el motor comercial las entiende: entrada, venta, posventa y perdida', () => {
    const m = mapaEtapas(DEFAULT_STAGES)
    expect(m.get('acceso_dado').fase).toBe('entrada')
    expect(m.get('lead').fase).toBe('entrada')
    expect(m.get('won')).toMatchObject({ fase: 'venta', tipo: 'ganada' })
    expect(m.get('onboarding').tipo).toBe('ganada')
    expect(m.get('lost').tipo).toBe('perdida')
    const abiertas = CLAVES.filter(k => !['won', 'onboarding', 'lost'].includes(k))
    expect(abiertas.filter(k => m.get(k).tipo !== 'abierta')).toEqual([])
  })
})

describe('nacen con ellas', () => {
  it('un perfil nuevo (panel y servidor usan pipelineInicial)', () => {
    expect(pipelineInicial('c-1')).toEqual({
      client_id: 'c-1', name: 'Pipeline', is_default: true, stages: DEFAULT_STAGES, substages: DEFAULT_SUBSTAGES,
    })
  })

  it('un pipeline nuevo de un perfil que ya tiene el suyo: mismas etapas y subetapas', async () => {
    filasDelPerfil = 1
    const p = await pipelineMod.createPipeline('c-1', 'Webinar')
    expect(insertados).toHaveLength(1)
    expect(insertados[0]).toMatchObject({ client_id: 'c-1', name: 'Webinar', is_default: false, stages: DEFAULT_STAGES, substages: DEFAULT_SUBSTAGES })
    expect(p.stages.map(s => s.key)).toEqual(CLAVES)
  })

  it('el pipeline virtual (perfil sin filas) también, y al materializarlo antes del segundo', async () => {
    expect(pipelineMod.PIPELINE_VIRTUAL.stages).toBe(DEFAULT_STAGES)
    await pipelineMod.createPipeline('c-1', 'Webinar')
    expect(insertados).toHaveLength(2)
    expect(insertados[0]).toMatchObject({ is_default: true, stages: DEFAULT_STAGES, substages: DEFAULT_SUBSTAGES })
    expect(insertados[1]).toMatchObject({ is_default: false, stages: DEFAULT_STAGES, substages: DEFAULT_SUBSTAGES })
  })
})
