// HELM — los formularios de Onboarding cuyas respuestas van DIRECTAS a la
// Biblioteca (helm_library), en contexto: lo que la IA del perfil lee siempre.
//
// Alex los mandará (6-dic-2026): cada uno se añade aquí como un objeto y sale
// solo en Onboarding › Formularios. Al guardarlo, se crea (o se actualiza) un
// documento de la Biblioteca con el título del formulario y las respuestas en
// texto, con las etiquetas `onboarding` y la clave del formulario.
//
// Formato de cada formulario:
//   {
//     key: 'oferta',                       // único; va en la etiqueta del documento
//     titulo: 'Tu oferta',                 // título del documento en la Biblioteca
//     desc: 'Qué vendes, a quién y a qué precio.',
//     preguntas: [
//       { key: 'que', label: '¿Qué vendes exactamente?', tipo: 'texto', ayuda: '…', obligatoria: true },
//       { key: 'precio', label: 'Precio', tipo: 'linea' },
//       { key: 'formato', label: 'Formato', tipo: 'opciones', opciones: ['1 a 1', 'Grupal', 'Curso'] },
//     ],
//   }
// Tipos: 'linea' (una línea), 'texto' (varias líneas) y 'opciones' (elegir una).

export const FORMULARIOS_ONBOARDING = []

/** Las respuestas de un formulario, en el texto que leerá la IA. */
export function aTexto(form, respuestas = {}) {
  const lineas = [`# ${form.titulo}`, form.desc ? `\n${form.desc}` : '']
  for (const p of form.preguntas || []) {
    const v = String(respuestas[p.key] ?? '').trim()
    if (!v) continue
    lineas.push(`\n## ${p.label}\n${v}`)
  }
  return lineas.filter(Boolean).join('\n').trim()
}

/** De vuelta: el texto guardado en la Biblioteca → respuestas, para editar. */
export function deTexto(form, texto = '') {
  const out = {}
  const partes = String(texto).split(/\n## /).slice(1)
  for (const parte of partes) {
    const [cab, ...resto] = parte.split('\n')
    const p = (form.preguntas || []).find(x => x.label === cab.trim())
    if (p) out[p.key] = resto.join('\n').trim()
  }
  return out
}
