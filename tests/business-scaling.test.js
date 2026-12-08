// Business Scaling (api/scaling.js, src/helm/scaling/*): las calculadoras, el
// progreso, el markdown de los PDF (que escapa el HTML), el título de los
// documentos y que solo la plataforma toque el material y las revisiones.
// Sin red ni base: Supabase, la sesión y la IA van simulados.
import { describe, it, expect, vi } from 'vitest'

const { sesion } = vi.hoisted(() => ({ sesion: { actual: { plataforma: false, email: 'alumno@x.es' } } }))

vi.mock('../api/lib/supabase.js', () => {
  const q = () => {
    const o = {
      select: () => o, eq: () => o, in: () => o, order: () => o, limit: () => o,
      update: () => o, insert: () => o, upsert: () => o,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      single: () => Promise.resolve({ data: { id: 'x' }, error: null }),
      then: (ok, mal) => Promise.resolve({ data: [], error: null }).then(ok, mal),
    }
    return o
  }
  return { supabase: { from: q, storage: { from: () => ({ upload: async () => ({}), getPublicUrl: () => ({ data: { publicUrl: 'u' } }), remove: async () => ({}) }) } } }
})
vi.mock('../api/_lib/auth.js', () => ({
  applyCors: () => {},
  rateLimit: () => ({ ok: true }),
  validateAuth: async () => sesion.actual,
}))
vi.mock('../api/_lib/access.js', () => ({
  requireProfileAccess: async () => sesion.actual,
  puedeVerSeccion: async () => true,
}))
vi.mock('../api/_lib/llm.js', () => ({ llmChat: async () => 'TÍTULO: hazme el pdf porfa\n\n## Hola' }))

const { calcNumero, calcPrecio, progresoDe, CLASES, claseDe, siguienteDe } = await import('../src/helm/scaling/curso.js')
const { mdAHtml } = await import('../src/helm/scaling/pdf.js')
const { default: handler, _interno } = await import('../api/scaling.js')

function llamada({ action, method = 'POST', body, headers = {} }) {
  const res = {
    statusCode: 200, cuerpo: null, cabeceras: {},
    status(c) { this.statusCode = c; return this },
    json(o) { this.cuerpo = o; return this },
    setHeader(k, v) { this.cabeceras[k] = v },
    end() { return this },
  }
  return handler({ method, query: { action }, body, headers }, res).then(() => res)
}

describe('curso', () => {
  it('las claves de clase son únicas y siguen el orden', () => {
    const ids = CLASES.map(c => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.slice(0, 4)).toEqual(['0.1', '0.2', '0.3', '1.1'])
    expect(siguienteDe('0.3').id).toBe('1.1')
    expect(claseDe('9.9')).toBe(null)
  })
  it('las nueve fases (0 a 8) y Mentalidad tienen clases, en orden y con su hito', async () => {
    const { FASES } = await import('../src/helm/scaling/curso.js')
    expect(FASES.map(f => f.n)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 'M'])
    for (const f of FASES) {
      expect(f.pendiente).toBeFalsy()
      expect(f.hito).toBeTruthy()
      f.clases.forEach((c, i) => expect(c.id).toBe(`${f.n}.${i + 1}`))
    }
    expect(CLASES.length).toBe(45)
  })
  it('Mentalidad no entra en «te toca» ni se encadena tras la 8.4', () => {
    const todas = Object.fromEntries(CLASES.filter(c => !c.transversal).map(c => [c.id, { hecha: true }]))
    expect(progresoDe({ clases: todas }).toca).toBe(null)
    expect(siguienteDe('8.4')).toBe(null)
    expect(siguienteDe('M.1').id).toBe('M.2')
  })
  it('cada clase trae lo que necesita Laurent A.I', () => {
    for (const c of CLASES) {
      expect(c.pide.length).toBeGreaterThan(0)
      expect(c.entregable.formato).toBeTruthy()
      for (const u of c.usa || []) expect(claseDe(u)).not.toBe(null)
    }
  })
  it('la matemática inversa sale del objetivo', () => {
    const r = calcNumero({ objetivo: 10000, precio: 2000, cierre: 25, agenda: 50, respuesta: 10, dias: 20 })
    expect(r).toMatchObject({ ventas: 5, llamadas: 20, conversaciones: 40, mensajes: 400, mensajesDia: 20 })
  })
  it('el precio por hora real cuenta las horas extra', () => {
    expect(calcPrecio({ precio: 3000, horas: 25, fijas: 5, valor: 30000 })).toEqual({ porHora: 100, proporcion: 10 })
  })
  it('el progreso dice la clase que toca', () => {
    const p = progresoDe({ clases: { '0.1': { hecha: true }, '0.2': { hecha: true } } })
    expect(p.hechas).toBe(2)
    expect(p.toca.id).toBe('0.3')
  })
})

describe('PDF', () => {
  it('escapa el HTML que escriba la IA o el alumno', () => {
    const html = mdAHtml('<script>alert(1)</script> **ok**')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('<b>ok</b>')
  })
  it('pinta tablas, pasos numerados y huecos', () => {
    const html = mdAHtml('| A | B |\n|---|---|\n| 1 | 2 |\n\n1. Uno\n2. Dos\n\n[por definir: precio]')
    expect(html).toContain('<table>')
    expect(html).toContain('<td>1</td>')
    expect(html).toContain('class="num">2<')
    expect(html).toContain('class="hueco"')
  })
})

describe('api/scaling', () => {
  it('el título nunca es la petición del alumno', () => {
    expect(_interno.separaTitulo('TÍTULO: hazme el pdf de las historas\n\ntexto', 'Mi oferta').titulo).toBe('Mi oferta')
    expect(_interno.separaTitulo('TÍTULO: Guía de historias destacadas\n\ntexto', 'X')).toEqual({ titulo: 'Guía de historias destacadas', texto: 'texto' })
  })
  it('la conversación empieza por el alumno y alterna', () => {
    const m = _interno.alternados(_interno.mensajesLimpios([
      { role: 'assistant', content: 'hola' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'system', content: 'x' },
    ]))
    expect(m).toEqual([{ role: 'user', content: 'a\n\nb' }])
  })
  it('un alumno no puede subir audios, tocar el material ni revisar', async () => {
    sesion.actual = { plataforma: false, superadmin: true }
    for (const action of ['audio', 'material', 'revisar']) {
      const r = await llamada({ action, body: { clase: '0.1', nota: 'x' } })
      expect(r.statusCode).toBe(403)
    }
    const r = await llamada({ action: 'alumnos', method: 'GET' })
    expect(r.statusCode).toBe(403)
  })
  it('la plataforma sí guarda la nota de una clase, pero no de una que no existe', async () => {
    sesion.actual = { plataforma: true, email: 'laurent@x.es' }
    expect((await llamada({ action: 'material', body: { clase: '0.1', nota: 'Escucha esto dos veces' } })).statusCode).toBe(200)
    expect((await llamada({ action: 'material', body: { clase: '7.7', nota: 'x' } })).statusCode).toBe(400)
  })
  it('las acciones del perfil piden clientId', async () => {
    sesion.actual = { plataforma: false }
    const r = await llamada({ action: 'chat', body: { clase: '0.1' } })
    expect(r.statusCode).toBe(400)
  })
})
