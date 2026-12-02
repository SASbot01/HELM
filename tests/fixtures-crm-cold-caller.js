// Un pipeline como el de un cold caller de WebSeller (las etapas y subetapas
// reales del de Nicolás, 3-dic-2026) con leads inventados. Lo usan
// tests/crm-seguimiento-panel.test.jsx y la demo local del CRM.
export const WEBSELLER_ID = 'eac2511a-3dda-47a5-88d4-a5550596b53f'
export const PIPELINE_ID = 'pp-cold-caller'

export const PIPELINE = {
  id: PIPELINE_ID, name: 'Nicolás', is_default: false, responsable_id: null,
  stages: [
    { key: 'entrada', tone: '', label: 'Nuevo lead' },
    { key: 'primer_contacto', tone: 'cyan', label: 'Primer contacto' },
    { key: 'contactado', tone: 'cyan', label: 'Llamado' },
    { key: 'interesado', tone: 'violet', label: 'Cualificado / Interesado' },
    { key: 'demo_preparacion', tone: 'violet', label: 'Demo en preparación' },
    { key: 'demo_enviada', tone: 'amber', label: 'Demo enviada' },
    { key: 'negociacion', tone: 'amber', label: 'Negociación' },
    { key: 'ganado', tone: 'green', label: 'Venta ganada' },
    { key: 'descartado', tone: 'red', label: 'Perdido / No interesa' },
  ],
  substages: {
    entrada: [{ key: 'pendiente_de_primera_lla', label: 'Pendiente de primera llamada' }],
    primer_contacto: [
      { key: 'no_contesta', label: 'No contesta' },
      { key: 'telefono_incorrecto', label: 'Teléfono incorrecto' },
      { key: 'no_esta_disponible', label: 'No está disponible' },
      { key: 'llamar_en_otro_momento', label: 'Llamar en otro momento' },
    ],
    contactado: [
      { key: 'habla_con_empleado', label: 'Habla con empleado' },
      { key: 'decisor_identificado', label: 'Decisor identificado' },
      { key: 'decisor_ausente', label: 'Decisor ausente' },
    ],
  },
}

const iso = (ahora, dias, h = 11, min = 0) => {
  const d = new Date(ahora)
  d.setDate(d.getDate() - dias)
  d.setHours(h, min, 0, 0)
  return d.toISOString()
}

// [nombre, etapa, subetapas, días desde la última actualización, cualificación]
const FILAS = [
  ['Barbería El Puerto', 'primer_contacto', ['no_contesta'], 0, null],
  ['Carnicería Hermanos Ruiz', 'primer_contacto', ['llamar_en_otro_momento'], 6, 'amarillo'],
  ['Peluquería Marisa', 'primer_contacto', ['no_esta_disponible'], 1, null],
  ['Talleres Ortega', 'primer_contacto', ['no_contesta'], 13, 'rojo'],
  ['Frutería La Huerta', 'contactado', ['decisor_identificado'], 2, 'verde'],
  ['Panadería San Roque', 'contactado', ['habla_con_empleado'], 9, null],
  ['Fontanería Morales', 'contactado', ['decisor_ausente'], 0, 'amarillo'],
  ['Estética Lucía', 'interesado', [], 4, 'verde'],
  ['Asesoría Campos', 'entrada', [], 20, null],
  ['Electricidad Navarro', 'entrada', [], 20, null],
]

export function contactos(ahora = Date.now()) {
  return FILAS.map(([name, status, substages, dias, cualificacion], i) => ({
    id: `c${i + 1}`,
    client_id: WEBSELLER_ID,
    pipeline_id: PIPELINE_ID,
    name, company: `${name} S.L.`, status, substages, cualificacion,
    phone: `6${String(10000000 + i * 1111111).slice(0, 8)}`,
    tags: [],
    deal_value: 0,
    custom_fields: {},
    created_at: iso(ahora, 25, 9, i),
    updated_at: iso(ahora, dias, 9 + (i % 8), 5 * i),
    last_activity_at: null,
  }))
}
