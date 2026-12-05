// Operaciones · el director (api/_lib/departamentos/director.js): el parte del
// día. Dos cosas que probar: que `parteDelDia` arma los bloques con cifras y
// omite los vacíos (y no devuelve nada si no hay nada), y que `corre` agrega lo
// que hay en la base simulada, calcula la cuota prevista de hoy y solo avisa
// cuando hay algo que contar. Y el bloque de los agentes: la lista roja del
// Latido, que solo lleva el perfil con el ajuste config.latido.
import { describe, it, expect, vi } from 'vitest'
import parte, { parteDelDia, diaMadrid, resumenLatido, LATIDO_VIEJO_MS } from '../api/_lib/departamentos/director.js'

// Una base en memoria mínima con lo que lee el director: filtros encadenados y
// un await que devuelve las filas que pasan todos los filtros.
function fakeSupabase(tablas = {}) {
  const store = {}
  for (const [k, rows] of Object.entries(tablas)) store[k] = rows.map((r) => ({ client_id: 'c1', ...r }))
  return {
    from(tabla) {
      const filtros = []
      let tope = null
      let desde = 0
      const q = {
        select() { return q },
        limit(n) { tope = n; return q },
        order() { return q },
        range(a, b) { desde = a; tope = b - a + 1; return q },
        eq(c, v) { filtros.push((r) => r[c] === v); return q },
        gt(c, v) { filtros.push((r) => r[c] != null && r[c] > v); return q },
        gte(c, v) { filtros.push((r) => r[c] != null && r[c] >= v); return q },
        lt(c, v) { filtros.push((r) => r[c] != null && r[c] < v); return q },
        lte(c, v) { filtros.push((r) => r[c] != null && r[c] <= v); return q },
        not(c, op, v) { filtros.push((r) => (op === 'is' && v === null ? r[c] != null : true)); return q },
        then(res, rej) {
          try {
            let out = (store[tabla] || []).filter((r) => filtros.every((f) => f(r)))
            if (tope != null) out = out.slice(desde, desde + tope)
            return Promise.resolve({ data: out, error: null }).then(res, rej)
          } catch (e) {
            return Promise.resolve({ data: null, error: e }).then(res, rej)
          }
        },
      }
      return q
    },
  }
}

const HOY = new Date('2026-10-28T06:00:00Z') // miércoles; en Madrid, 28-10-2026

const datosLlenos = () => ({
  perfil: 'Silvestre AI',
  fecha: '2026-10-28',
  entra: { cobros: { n: 2, importe: 390 }, llamadas: 3, leads: 5 },
  vence: { cuotas: { n: 4, importe: 720 }, tareas: 2 },
  atascado: { leads: 6, piezas: 3, propuestas: 1 },
  hecho: { ventas: { n: 2, importe: 500 }, piezas: 1, propuestas: 3 },
  aprobacion: { total: 4, porAgente: [{ agente: 'cobrador', n: 2 }, { agente: 'limpieza-crm', n: 1 }, { agente: 'seguimiento', n: 1 }] },
})

describe('parteDelDia · los cinco bloques', () => {
  it('arma cabecera y los cinco bloques con sus cifras', () => {
    const t = parteDelDia(datosLlenos())
    expect(t).toContain('Silvestre AI')
    expect(t).toContain('2026-10-28')
    expect(t).toContain('📥 Entra hoy')
    expect(t).toContain('2 cobros previstos (390 €)')
    expect(t).toContain('3 llamadas agendadas')
    expect(t).toContain('5 leads nuevos ayer')
    expect(t).toContain('⏳ Vence')
    expect(t).toContain('4 cuotas esta semana (720 €)')
    expect(t).toContain('2 tareas con plazo')
    expect(t).toContain('🚧 Atascado')
    expect(t).toContain('6 leads parados')
    expect(t).toContain('3 piezas de contenido paradas')
    expect(t).toContain('1 propuesta caducada')
    expect(t).toContain('✅ Hecho ayer')
    expect(t).toContain('2 ventas cobradas (500 €)')
    expect(t).toContain('1 pieza publicada')
    expect(t).toContain('3 propuestas aplicadas')
    expect(t).toContain('🟡 Espera tu aprobación: 4')
    expect(t).toContain('cobrador 2 · limpieza-crm 1 · seguimiento 1')
  })

  it('un bloque sin datos no sale; el singular se escribe bien', () => {
    const t = parteDelDia({
      perfil: 'X', fecha: '2026-10-28',
      entra: { cobros: { n: 1, importe: 90 }, llamadas: 0, leads: 0 },
      vence: { cuotas: { n: 0, importe: 0 }, tareas: 0 },
      atascado: { leads: 0, piezas: 0, propuestas: 0 },
      hecho: { ventas: { n: 0, importe: 0 }, piezas: 0, propuestas: 0 },
      aprobacion: { total: 0, porAgente: [] },
    })
    expect(t).toContain('📥 Entra hoy')
    expect(t).toContain('1 cobro previsto (90 €)')
    expect(t).not.toContain('llamada')
    expect(t).not.toContain('⏳ Vence')
    expect(t).not.toContain('🚧 Atascado')
    expect(t).not.toContain('✅ Hecho ayer')
    expect(t).not.toContain('aprobación')
  })

  it('sin nada que contar, no devuelve texto', () => {
    expect(parteDelDia({})).toBe('')
    expect(parteDelDia({ perfil: 'X', fecha: '2026-10-28', entra: { cobros: { n: 0 }, llamadas: 0, leads: 0 } })).toBe('')
  })
})

describe('corre · agrega de la base y solo avisa si hay algo', () => {
  const ctxCon = (tablas, extra = {}) => {
    const avisar = vi.fn(async () => {})
    return {
      ctx: {
        supabase: fakeSupabase(tablas), clientId: 'c1',
        perfil: { id: 'c1', slug: 'silvestre', name: 'Silvestre AI' },
        hoy: HOY, avisar, log: () => {}, proponer: vi.fn(), ...extra,
      },
      avisar,
    }
  }

  it('base vacía: no manda nada y el resumen va vacío', async () => {
    const { ctx, avisar } = ctxCon({})
    const r = await parte.corre(ctx)
    expect(avisar).not.toHaveBeenCalled()
    expect(r).toEqual({ propuestas: 0, resumen: '' })
  })

  it('con datos: cuenta cada bloque, calcula la cuota de hoy y avisa una vez', async () => {
    const tablas = {
      // Un fraccionado al que le toca cuota HOY (alta el día 28, 0 cobradas) y
      // otro cuya próxima cae dentro de la semana (día 30).
      sales: [
        { date: '2026-10-28', plan_start: '2026-10-28', revenue: 600, status: 'activa', installments_total: 6, installments_paid: 0, installment_amount: 100 },
        { date: '2026-09-30', plan_start: '2026-09-30', revenue: 600, status: 'activa', installments_total: 6, installments_paid: 1, installment_amount: 100 },
        // Venta cobrada AYER (entra en «hecho»).
        { date: '2026-10-27', cash_collected: 250, status: 'activa' },
      ],
      helm_calls: [
        { id: 'k1', starts_at: '2026-10-28T10:00:00Z', status: 'agendada' },
        { id: 'k2', starts_at: '2026-10-28T12:00:00Z', status: 'cancelada' },
      ],
      crm_contacts: [
        { id: 'l1', created_at: '2026-10-27T09:00:00Z' }, // lead de ayer
        { id: 'l2', created_at: '2026-10-28T01:00:00Z' }, // de hoy: no cuenta
        { id: 'p1', status: 'lead', last_activity_at: '2026-10-01T00:00:00Z' }, // parado
        { id: 'p2', status: 'won', last_activity_at: '2026-10-01T00:00:00Z' }, // cerrado: no cuenta
      ],
      crm_tasks: [{ id: 't1', completed: false, due_date: '2026-10-29T12:00:00Z' }],
      helm_content_calendar: [
        { id: 'c-parada', status: 'planned', date: '2026-10-20' }, // atascada (fecha pasada)
        { id: 'c-pub', status: 'published', date: '2026-10-27' }, // publicada ayer
      ],
      helm_propuestas: [
        { id: 'pr1', estado: 'caducada', caduca: '2026-10-27T07:00:00Z' },
        { id: 'pr2', estado: 'aplicada', decidida_en: '2026-10-27T18:00:00Z' },
        { id: 'pr3', estado: 'pendiente', agente: 'cobrador', caduca: '2026-10-30T07:00:00Z' },
        { id: 'pr4', estado: 'pendiente', agente: 'cobrador', caduca: '2026-10-30T07:00:00Z' },
        { id: 'pr5', estado: 'pendiente', agente: 'limpieza-crm', caduca: '2026-10-30T07:00:00Z' },
      ],
    }
    const { ctx, avisar } = ctxCon(tablas)
    const r = await parte.corre(ctx)
    expect(avisar).toHaveBeenCalledTimes(1)
    const t = avisar.mock.calls[0][0]
    expect(r.resumen).toBe(t)
    expect(t).toContain('1 cobro previsto (100 €)')
    expect(t).toContain('1 llamada agendada')           // la cancelada no cuenta
    expect(t).toContain('1 lead nuevo ayer')
    expect(t).toContain('1 cuota esta semana (100 €)')
    expect(t).toContain('1 tarea con plazo')
    expect(t).toContain('1 lead parado')
    expect(t).toContain('1 pieza de contenido parada')
    expect(t).toContain('1 propuesta caducada')
    expect(t).toContain('1 venta cobrada (250 €)')
    expect(t).toContain('1 pieza publicada')
    expect(t).toContain('1 propuesta aplicada')
    expect(t).toContain('🟡 Espera tu aprobación: 3')
    expect(t).toContain('cobrador 2 · limpieza-crm 1')
  })

  it('el día del parte es el de Madrid', () => {
    expect(diaMadrid(HOY)).toBe('2026-10-28')
  })
})

describe('el Latido · la lista roja de los agentes en el parte', () => {
  const AHORA = new Date('2026-12-05T05:50:00Z') // 06:50 en Madrid
  const MIRADO = '2026-12-05T05:40:30Z'
  const fila = (unidad, estado, texto = '', extra = {}) => ({
    unidad, estado, texto, mirado: MIRADO, detalle: { nombre: `Unidad ${unidad}` }, ...extra,
  })
  const ctxCon = (tablas, extra = {}) => {
    const avisar = vi.fn(async () => {})
    return {
      ctx: {
        supabase: fakeSupabase(tablas), clientId: 'c1',
        perfil: { id: 'c1', slug: 'silvestre', name: 'Silvestre AI' },
        hoy: AHORA, avisar, log: () => {}, proponer: vi.fn(), ...extra,
      },
      avisar,
    }
  }

  it('resumenLatido: las que no van bien, de peor a menos malo; «bien» y «trabajando» no salen', () => {
    const r = resumenLatido([
      fila('P3', 'bien', 'Publicó hace 5 min'),
      fila('I3', 'aviso', 'No le llega a nadie'),
      fila('G4', 'sin_senal', 'Aún sin latido'),
      fila('P1', 'falla', 'Algo falló hace 2 h en las portadas'),
      fila('M1', 'trabajando', 'Reparte'),
      fila('C1', 'aviso', 'Sin próxima vez'),
    ], AHORA)
    expect(r.mudo).toBe(false)
    expect(r.total).toBe(6)
    expect(r.mal.map((u) => u.unidad)).toEqual(['P1', 'C1', 'I3', 'G4'])
    expect(r.mal[0]).toEqual({ unidad: 'P1', nombre: 'Unidad P1', estado: 'falla', texto: 'Algo falló hace 2 h en las portadas' })
  })

  it('resumenLatido: sin un veredicto reciente, mudo (y desde cuándo)', () => {
    const viejo = new Date(AHORA.getTime() - LATIDO_VIEJO_MS - 60_000).toISOString()
    expect(resumenLatido([fila('I2', 'bien', '', { mirado: viejo })], AHORA)).toEqual({ mudo: true, desde: viejo })
    expect(resumenLatido([], AHORA)).toEqual({ mudo: true, desde: null })
    expect(resumenLatido(null, AHORA)).toEqual({ mudo: true, desde: null, ilegible: true })
  })

  it('parteDelDia: lo que no va bien sale arriba del todo, con nombre y código', () => {
    const t = parteDelDia({
      ...datosLlenos(),
      latido: resumenLatido([fila('P1', 'falla', 'Algo falló hace 2 h en las portadas'), fila('I3', 'aviso', 'No le llega a nadie'), fila('P3', 'bien')], AHORA),
    })
    const lineas = t.split('\n')
    expect(lineas[2]).toBe('🫀 Agentes: 2 de 3 no van bien')
    expect(lineas[3]).toBe('• Unidad P1 (P1): Algo falló hace 2 h en las portadas')
    expect(lineas[4]).toBe('• Unidad I3 (I3): No le llega a nadie')
    expect(t.indexOf('🫀')).toBeLessThan(t.indexOf('📥 Entra hoy'))
    // Sin nombre, solo el código; sin texto, lo que le pasa.
    const sinNombre = parteDelDia({ perfil: 'X', fecha: '2026-12-05', latido: resumenLatido([fila('G2', 'falla', '', { detalle: {} })], AHORA) })
    expect(sinNombre).toContain('• G2: falla')
  })

  it('parteDelDia: si van todos bien, una línea al final; con uno, en singular', () => {
    const bien = parteDelDia({ ...datosLlenos(), latido: resumenLatido([fila('P1', 'bien'), fila('I3', 'trabajando')], AHORA) })
    expect(bien.split('\n').at(-1)).toBe('🫀 Agentes: los 2 van bien')
    const uno = parteDelDia({ perfil: 'X', fecha: '2026-12-05', latido: resumenLatido([fila('P1', 'aviso', 'Sin próxima vez'), fila('I3', 'bien')], AHORA) })
    expect(uno).toContain('🫀 Agentes: 1 de 2 no va bien')
  })

  it('parteDelDia: si el Latido calla o no se puede leer, lo dice (con la hora de Madrid)', () => {
    const dia = { perfil: 'X', fecha: '2026-12-05' }
    expect(parteDelDia({ ...dia, latido: { mudo: true, desde: '2026-12-05T04:40:30Z' } }))
      .toContain('🫀 Agentes: el Latido no mira desde las 05:40, así que no sé cómo van')
    expect(parteDelDia({ ...dia, latido: { mudo: true, desde: '2026-12-04T22:50:00Z' } }))
      .toContain('el Latido no mira desde el 4/12 a las 23:50')
    expect(parteDelDia({ ...dia, latido: { mudo: true, desde: null } })).toContain('el Latido aún no ha mirado')
    expect(parteDelDia({ ...dia, latido: { mudo: true, desde: null, ilegible: true } })).toContain('no puedo leer el Latido')
  })

  it('parteDelDia: como mucho 8 unidades y textos cortos', () => {
    const muchas = Array.from({ length: 10 }, (_, i) => fila(`X${i}`, 'aviso', 'a'.repeat(400)))
    const t = parteDelDia({ perfil: 'X', fecha: '2026-12-05', latido: resumenLatido(muchas, AHORA) })
    expect(t.split('\n').filter((l) => l.startsWith('• Unidad'))).toHaveLength(8)
    expect(t).toContain('• y 2 más')
    expect(t.split('\n').every((l) => l.length <= 200)).toBe(true)
    expect(t.length).toBeLessThan(4096) // el tope de un mensaje de Telegram
  })

  it('corre: sin el ajuste no mira el Latido; con él, lo cuenta aunque no haya nada más', async () => {
    const tablas = { helm_latido_unidades: [fila('P1', 'falla', 'Algo falló'), fila('I3', 'bien')] }
    const sin = ctxCon(tablas)
    await parte.corre(sin.ctx)
    expect(sin.avisar).not.toHaveBeenCalled()
    const con = ctxCon(tablas, { config: { latido: true } })
    const r = await parte.corre(con.ctx)
    expect(con.avisar).toHaveBeenCalledTimes(1)
    expect(r.resumen).toContain('🫀 Agentes: 1 de 2 no va bien')
    expect(r.resumen).toContain('• Unidad P1 (P1): Algo falló')
  })

  it('corre: si la tabla del Latido no se puede leer, el parte lo dice y sigue', async () => {
    const base = fakeSupabase({})
    const supabase = { from: (t) => { if (t === 'helm_latido_unidades') throw new Error('no existe'); return base.from(t) } }
    const { ctx, avisar } = ctxCon({}, { supabase, config: { latido: true } })
    const r = await parte.corre(ctx)
    expect(avisar).toHaveBeenCalledTimes(1)
    expect(r.resumen).toContain('🫀 Agentes: no puedo leer el Latido, así que no sé cómo van')
  })
})
