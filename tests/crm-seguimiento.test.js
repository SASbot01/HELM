// Seguimiento de leads en el CRM (src/helm/crm/seguimiento.js): la fecha corta
// de la tarjeta, el orden por última actualización y el semáforo.
import { describe, it, expect } from 'vitest'
import {
  ultimaActualizacion, haceCuanto, ordenarPorActualizacion, siguienteOrden, ordenValido,
  semaforoDe,
} from '../src/helm/crm/seguimiento.js'

// Hora local del navegador, como en el panel.
const t = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const AHORA = t(2026, 12, 3, 10, 30)

describe('ultimaActualizacion', () => {
  it('la más reciente entre updated_at y last_activity_at', () => {
    expect(ultimaActualizacion({ updated_at: '2026-11-20T10:00:00Z', last_activity_at: '2026-11-25T09:00:00Z' }))
      .toBe(Date.parse('2026-11-25T09:00:00Z'))
    expect(ultimaActualizacion({ updated_at: '2026-11-26T10:00:00Z', last_activity_at: '2026-11-25T09:00:00Z' }))
      .toBe(Date.parse('2026-11-26T10:00:00Z'))
    expect(ultimaActualizacion({ updated_at: null, last_activity_at: '2026-11-25T09:00:00Z' }))
      .toBe(Date.parse('2026-11-25T09:00:00Z'))
  })
  it('sin ninguna de las dos, created_at; sin nada, null', () => {
    expect(ultimaActualizacion({ created_at: '2026-11-01T00:00:00Z' })).toBe(Date.parse('2026-11-01T00:00:00Z'))
    expect(ultimaActualizacion({})).toBeNull()
    expect(ultimaActualizacion({ updated_at: 'no es fecha' })).toBeNull()
  })
})

describe('haceCuanto', () => {
  it('hoy con la hora', () => {
    expect(haceCuanto(t(2026, 12, 3, 9, 5), AHORA)).toBe('hoy 09:05')
    expect(haceCuanto(t(2026, 12, 3, 0, 1), AHORA)).toBe('hoy 00:01')
  })
  it('ayer por día de calendario, no por 24 h', () => {
    expect(haceCuanto(t(2026, 12, 2, 23, 50), AHORA)).toBe('ayer')
    expect(haceCuanto(t(2026, 12, 2, 0, 10), AHORA)).toBe('ayer')
  })
  it('hace N días hasta el mes; después, la fecha', () => {
    expect(haceCuanto(t(2026, 11, 28), AHORA)).toBe('hace 5 días')
    expect(haceCuanto(t(2026, 11, 4), AHORA)).toBe('hace 29 días')
    expect(haceCuanto(t(2026, 10, 12), AHORA)).toBe('12 oct')
    expect(haceCuanto(t(2025, 12, 1), AHORA)).toBe('1 dic 2025')
  })
  it('una fecha futura (reloj adelantado) cuenta como hoy; sin fecha, vacío', () => {
    expect(haceCuanto(t(2026, 12, 4, 8, 0), AHORA)).toBe('hoy 08:00')
    expect(haceCuanto(null, AHORA)).toBe('')
  })
})

describe('ordenarPorActualizacion', () => {
  const a = { id: 'a', updated_at: '2026-11-20T10:00:00Z' }
  const b = { id: 'b', updated_at: '2026-11-10T10:00:00Z', last_activity_at: '2026-11-30T10:00:00Z' }
  const c = { id: 'c', updated_at: '2026-11-15T10:00:00Z' }
  const d = { id: 'd' }                                    // sin fecha
  const e = { id: 'e', updated_at: '2026-11-20T10:00:00Z' } // empata con a
  const lista = [d, a, b, c, e]
  const ids = (l) => l.map(x => x.id).join('')

  it('orden de llegada: no toca nada (ni copia)', () => {
    expect(ordenarPorActualizacion(lista, 'llegada')).toBe(lista)
  })
  it('antiguos primero; los empates guardan el orden de llegada; sin fecha al final', () => {
    expect(ids(ordenarPorActualizacion(lista, 'antiguos'))).toBe('caebd')
  })
  it('recientes primero; sin fecha también al final', () => {
    expect(ids(ordenarPorActualizacion(lista, 'recientes'))).toBe('baecd')
  })
  it('no cambia la lista original', () => {
    ordenarPorActualizacion(lista, 'antiguos')
    expect(ids(lista)).toBe('dabce')
  })
})

describe('orden recordado', () => {
  it('lo guardado que no vale vuelve a «llegada»', () => {
    expect(ordenValido('antiguos')).toBe('antiguos')
    expect(ordenValido(null)).toBe('llegada')
    expect(ordenValido('cualquier cosa')).toBe('llegada')
  })
  it('el botón da la vuelta: llegada → antiguos → recientes → llegada', () => {
    expect(siguienteOrden('llegada')).toBe('antiguos')
    expect(siguienteOrden('antiguos')).toBe('recientes')
    expect(siguienteOrden('recientes')).toBe('llegada')
  })
})

describe('semaforoDe', () => {
  it('solo los tres colores; lo demás, sin semáforo', () => {
    expect(semaforoDe({ cualificacion: 'verde' }).label).toBe('Cualificado')
    expect(semaforoDe({ cualificacion: 'rojo' }).key).toBe('rojo')
    expect(semaforoDe({ cualificacion: null })).toBeNull()
    expect(semaforoDe({ cualificacion: 'azul' })).toBeNull()
    expect(semaforoDe(null)).toBeNull()
  })
})
