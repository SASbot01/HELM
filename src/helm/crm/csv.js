// HELM — CRM · descargar contactos en CSV (lo marcado, o lo que se ve).
import { exportCSV } from '../lib'

/** Las columnas del CSV del CRM (las mismas para lote y para «todo»). */
export function columnasCSV({ stages, services, pipelines }) {
  const etapa = (r) => stages.find(s => s.key === r.status)?.label || r.status || ''
  return [
    { label: 'Nombre', value: 'name' },
    { label: 'Empresa', value: 'company' },
    { label: 'Email', value: 'email' },
    { label: 'Teléfono', value: 'phone' },
    { label: 'WhatsApp', value: 'whatsapp' },
    { label: 'Instagram', value: 'instagram' },
    { label: 'Pipeline', value: (r) => pipelines?.find(p => p.id === r.pipeline_id)?.name || (pipelines?.find(p => p.isDefault)?.name ?? '') },
    { label: 'Etapa', value: etapa },
    { label: 'Valor (€)', value: (r) => Number(r.deal_value) || 0 },
    { label: 'Responsable', value: 'assigned_to' },
    { label: 'Caller', value: 'assigned_cold_caller' },
    { label: 'Setter', value: 'assigned_setter' },
    { label: 'Closer', value: 'assigned_closer' },
    { label: 'Servicio', value: (r) => services?.find(s => s.id === r.service_id)?.name || '' },
    { label: 'Origen', value: 'source' },
    { label: 'Etiquetas', value: (r) => (Array.isArray(r.tags) ? r.tags.join(', ') : '') },
    { label: 'Próxima acción', value: 'proxima_accion' },
    { label: 'Próxima acción (fecha)', value: (r) => (r.proxima_accion_at ? new Date(r.proxima_accion_at).toLocaleString('es-ES') : '') },
    { label: 'Alta', value: (r) => (r.created_at ? new Date(r.created_at).toLocaleString('es-ES') : '') },
    { label: 'UTM source', value: 'utm_source' },
    { label: 'UTM campaign', value: 'utm_campaign' },
  ]
}

export function descargaCSV(filas, ctx, nombre = 'contactos') {
  const fecha = new Date().toISOString().slice(0, 10)
  exportCSV(`${nombre}-${fecha}.csv`, columnasCSV(ctx), filas)
}
