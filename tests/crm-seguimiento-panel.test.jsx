// @vitest-environment jsdom
// El CRM en pantalla (src/helm/views/Crm.jsx) con la base simulada, en un
// pipeline de cold caller de WebSeller:
//   · cada tarjeta lleva la fecha corta de su última actualización;
//   · el botón de orden da la vuelta (llegada → antiguos → recientes), ordena
//     cada columna y se recuerda;
//   · el semáforo de la ficha se guarda al pulsar, sale como punto en la
//     tarjeta, se quita (pulsando el mismo color o la ×) y, si falla, vuelve;
//   · fuera de WebSeller no aparece nada de esto.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react'
import { WEBSELLER_ID, PIPELINE, contactos } from './fixtures-crm-cold-caller.js'

const h = vi.hoisted(() => ({ filas: [], updates: [], falla: null }))

vi.mock('../src/utils/supabase.js', () => ({ supabase: {} }))
vi.mock('../src/helm/lib.js', () => {
  const vacio = () => {
    const q = { select: () => q, eq: () => q, order: () => q, then: (f) => Promise.resolve({ data: [], error: null }).then(f) }
    return q
  }
  return {
    supabase: { from: vacio },
    fetchRows: async () => [],
    fetchAllRows: async () => h.filas.map(r => ({ ...r })),
    fetchRowsOrError: async () => ({ rows: [] }),
    insertRow: async (_t, row) => ({ id: 'nuevo', ...row }),
    updateRow: async (tabla, id, patch) => {
      h.updates.push({ tabla, id, patch })
      if (h.falla) throw h.falla
      return { id, ...patch }
    },
    deleteRow: async () => {},
    fetchActivities: async () => [],
    money: (n) => `${n} €`,
    fmtDate: (d) => String(d || '').slice(0, 10),
    isSaleCancelled: () => false,
    uploadFile: async () => ({}),
    deleteFile: async () => {},
    humanSize: () => '',
    MAX_UPLOAD_MB: 50,
  }
})
vi.mock('../src/helm/crm/pipeline.js', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    loadPipelines: async () => [{
      id: PIPELINE.id, name: PIPELINE.name, stages: PIPELINE.stages, substages: PIPELINE.substages,
      isDefault: true, responsableId: null,
    }],
  }
})

const { default: Crm } = await import('../src/helm/views/Crm.jsx')

const columna = (titulo) => screen.getByText(titulo, { selector: '.helm-col-head b' }).closest('.helm-col')
const nombresEn = (titulo) => [...columna(titulo).querySelectorAll('.helm-kcard-top b')].map(b => b.textContent)
const tarjeta = (nombre) => screen.getByText(nombre, { selector: '.helm-kcard-top b' }).closest('.helm-kcard')

beforeEach(() => {
  localStorage.clear()
  h.filas = contactos()
  h.updates = []
  h.falla = null
})
afterEach(cleanup)

describe('CRM de WebSeller · seguimiento', () => {
  it('cada tarjeta dice cuándo se tocó; la de hoy, con la hora y destacada', async () => {
    render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Barbería El Puerto')
    const hoy = tarjeta('Barbería El Puerto').querySelector('.helm-kcard-act')
    expect(hoy.textContent).toMatch(/^hoy \d\d:\d\d$/)
    expect(hoy.className).toContain('hoy')
    expect(tarjeta('Peluquería Marisa').querySelector('.helm-kcard-act').textContent).toBe('ayer')
    expect(tarjeta('Carnicería Hermanos Ruiz').querySelector('.helm-kcard-act').textContent).toBe('hace 6 días')
    expect(tarjeta('Carnicería Hermanos Ruiz').querySelector('.helm-kcard-act').className).not.toContain('hoy')
  })

  it('una actividad más nueva que updated_at manda', async () => {
    h.filas[3] = { ...h.filas[3], last_activity_at: new Date().toISOString() } // Talleres Ortega
    render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Talleres Ortega')
    expect(tarjeta('Talleres Ortega').querySelector('.helm-kcard-act').textContent).toMatch(/^hoy /)
  })

  it('el botón ordena cada columna y se recuerda', async () => {
    const { unmount } = render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Barbería El Puerto')
    // Orden de llegada: tal como vienen.
    expect(nombresEn('Primer contacto')).toEqual(['Barbería El Puerto', 'Carnicería Hermanos Ruiz', 'Peluquería Marisa', 'Talleres Ortega'])

    fireEvent.click(screen.getByRole('button', { name: /Orden de llegada/ }))
    expect(screen.getByRole('button', { name: /Más antiguos primero/ })).toBeTruthy()
    expect(nombresEn('Primer contacto')).toEqual(['Talleres Ortega', 'Carnicería Hermanos Ruiz', 'Peluquería Marisa', 'Barbería El Puerto'])
    expect(nombresEn('Llamado')).toEqual(['Panadería San Roque', 'Frutería La Huerta', 'Fontanería Morales'])

    fireEvent.click(screen.getByRole('button', { name: /Más antiguos primero/ }))
    expect(nombresEn('Primer contacto')).toEqual(['Barbería El Puerto', 'Peluquería Marisa', 'Carnicería Hermanos Ruiz', 'Talleres Ortega'])
    expect(localStorage.getItem(`helm_crm_orden_${WEBSELLER_ID}`)).toBe('recientes')

    unmount()
    render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Barbería El Puerto')
    expect(screen.getByRole('button', { name: /Más recientes primero/ })).toBeTruthy()
    expect(nombresEn('Primer contacto')[0]).toBe('Barbería El Puerto')

    fireEvent.click(screen.getByRole('button', { name: /Más recientes primero/ }))
    expect(screen.getByRole('button', { name: /Orden de llegada/ })).toBeTruthy()
  })

  it('la lista también lleva la fecha y sigue el orden', async () => {
    localStorage.setItem(`helm_crm_orden_${WEBSELLER_ID}`, 'antiguos')
    render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Barbería El Puerto')
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }))
    const filas = screen.getAllByRole('row').slice(1)
    expect(screen.getByRole('columnheader', { name: 'Actualizado' })).toBeTruthy()
    // Los dos de hace 20 días, primero; los de hoy, al final.
    expect(filas[0].cells[0].textContent).toMatch(/^(Asesoría Campos|Electricidad Navarro)$/)
    expect(filas[0].textContent).toContain('20 días')
    expect(filas.at(-1).textContent).toMatch(/hoy \d\d:\d\d/)
  })

  it('semáforo: se marca en la ficha, sale en la tarjeta y se quita', async () => {
    render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Barbería El Puerto')
    // Los que ya tienen color lo enseñan en la tarjeta.
    expect(tarjeta('Talleres Ortega').querySelector('.helm-semaforo-dot.rojo')).toBeTruthy()
    expect(tarjeta('Frutería La Huerta').querySelector('.helm-semaforo-dot.verde')).toBeTruthy()
    expect(tarjeta('Barbería El Puerto').querySelector('.helm-semaforo-dot')).toBeNull()

    fireEvent.click(tarjeta('Barbería El Puerto'))
    const grupo = await screen.findByRole('group', { name: 'Semáforo de cualificación' })
    expect(within(grupo).queryByRole('button', { name: 'Quitar el semáforo' })).toBeNull()

    fireEvent.click(within(grupo).getByRole('button', { name: 'Cualificado' }))
    await waitFor(() => expect(h.updates).toHaveLength(1))
    expect(h.updates[0]).toMatchObject({ tabla: 'crm_contacts', id: 'c1', patch: { cualificacion: 'verde' } })
    expect(typeof h.updates[0].patch.updated_at).toBe('string')
    // Solo eso: el semáforo no arrastra el resto de la ficha.
    expect(Object.keys(h.updates[0].patch).sort()).toEqual(['cualificacion', 'updated_at'])
    await waitFor(() => expect(tarjeta('Barbería El Puerto').querySelector('.helm-semaforo-dot.verde')).toBeTruthy())
    expect(within(grupo).getByRole('button', { name: 'Cualificado' }).getAttribute('aria-pressed')).toBe('true')

    // Otro color lo cambia.
    fireEvent.click(within(grupo).getByRole('button', { name: 'Dudoso' }))
    await waitFor(() => expect(tarjeta('Barbería El Puerto').querySelector('.helm-semaforo-dot.amarillo')).toBeTruthy())
    expect(h.updates[1].patch.cualificacion).toBe('amarillo')

    // El mismo color otra vez lo quita.
    fireEvent.click(within(grupo).getByRole('button', { name: 'Dudoso' }))
    await waitFor(() => expect(tarjeta('Barbería El Puerto').querySelector('.helm-semaforo-dot')).toBeNull())
    expect(h.updates[2].patch.cualificacion).toBeNull()

    // Y la × también.
    fireEvent.click(within(grupo).getByRole('button', { name: 'No cualificado' }))
    await waitFor(() => expect(tarjeta('Barbería El Puerto').querySelector('.helm-semaforo-dot.rojo')).toBeTruthy())
    fireEvent.click(within(grupo).getByRole('button', { name: 'Quitar el semáforo' }))
    await waitFor(() => expect(tarjeta('Barbería El Puerto').querySelector('.helm-semaforo-dot')).toBeNull())
    expect(h.updates.at(-1).patch.cualificacion).toBeNull()
  })

  it('si no se puede guardar, el semáforo vuelve como estaba y lo dice', async () => {
    render(<Crm clientId={WEBSELLER_ID} />)
    await screen.findByText('Talleres Ortega')
    fireEvent.click(tarjeta('Talleres Ortega'))
    const grupo = await screen.findByRole('group', { name: 'Semáforo de cualificación' })
    h.falla = new Error('sin conexión')
    fireEvent.click(within(grupo).getByRole('button', { name: 'Cualificado' }))
    await screen.findByText(/No se pudo guardar el semáforo: sin conexión/)
    expect(tarjeta('Talleres Ortega').querySelector('.helm-semaforo-dot.rojo')).toBeTruthy()
    expect(tarjeta('Talleres Ortega').querySelector('.helm-semaforo-dot.verde')).toBeNull()
  })

  it('fuera de WebSeller no aparece nada de esto', async () => {
    h.filas = contactos().map(r => ({ ...r, client_id: 'otro-perfil' }))
    render(<Crm clientId="otro-perfil" />)
    await screen.findByText('Barbería El Puerto')
    expect(screen.queryByRole('button', { name: /Orden de llegada/ })).toBeNull()
    expect(document.querySelector('.helm-kcard-act')).toBeNull()
    expect(document.querySelector('.helm-semaforo-dot')).toBeNull()
    fireEvent.click(tarjeta('Barbería El Puerto'))
    await screen.findByText('Servicio activo')
    expect(screen.queryByRole('group', { name: 'Semáforo de cualificación' })).toBeNull()
  })
})
