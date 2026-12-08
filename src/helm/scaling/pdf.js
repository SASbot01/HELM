// HELM — Business Scaling: los PDF con la marca (blanco, timón negro con el
// pomo naranja). Como el resto de PDF de HELM (views/pdfGuiones.js), se abre
// una ventana con el HTML maquetado y se lanza la impresión del navegador
// («Guardar como PDF»): sin librerías.
import { MARCA } from './curso.js'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

export const TIMON_SVG = (tam = 40, color = '#111111') => `<svg viewBox="0 0 100 100" width="${tam}" height="${tam}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g stroke="${color}" fill="none" stroke-width="6" stroke-linecap="round"><circle cx="50" cy="50" r="25"/><line x1="50" y1="25" x2="50" y2="12"/><line x1="50" y1="75" x2="50" y2="90"/><line x1="25" y1="50" x2="10" y2="50"/><line x1="75" y1="50" x2="90" y2="50"/><line x1="32" y1="32" x2="22" y2="22"/><line x1="68" y1="68" x2="78" y2="78"/><line x1="32" y1="68" x2="22" y2="78"/><line x1="68" y1="32" x2="78" y2="22"/></g><circle cx="50" cy="50" r="8" fill="${color}"/><circle cx="50" cy="9" r="7" fill="${MARCA.naranja}"/><g fill="${color}"><circle cx="50" cy="91" r="5"/><circle cx="9" cy="50" r="5"/><circle cx="91" cy="50" r="5"/><circle cx="20" cy="20" r="5"/><circle cx="80" cy="80" r="5"/><circle cx="20" cy="80" r="5"/><circle cx="80" cy="20" r="5"/></g></svg>`

// Markdown sencillo → HTML: títulos, listas, negrita, cursiva, citas, tablas y
// separadores. Basta para lo que escribe Laurent A.I.
export function mdAHtml(md) {
  const lineas = String(md || '').replace(/\r/g, '').split('\n')
  const inline = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[(por definir[^\]]*|poner aquí[^\]]*)\]/gi, '<span class="hueco">[$1]</span>')
  const out = []
  let lista = null
  let tabla = null
  const cierra = () => {
    if (lista) { out.push(`</${lista}>`); lista = null }
    if (tabla) {
      const [cab, ...filas] = tabla.filter(f => !/^\s*\|?\s*:?-{2,}/.test(f))
      const celdas = (f) => f.replace(/^\s*\||\|\s*$/g, '').split('|').map(c => c.trim())
      out.push(`<table><thead><tr>${celdas(cab).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${celdas(f).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
      tabla = null
    }
  }
  let paso = 0
  for (const l of lineas) {
    if (/^\s*\|.*\|\s*$/.test(l)) { if (lista) { out.push(`</${lista}>`); lista = null } (tabla ||= []).push(l); continue }
    if (tabla) cierra()
    let m
    if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) { cierra(); const n = Math.min(4, m[1].length + 1); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) {
      if (lista !== 'ol') { cierra(); out.push('<ol class="pasos">'); lista = 'ol'; paso = 0 }
      paso += 1
      out.push(`<li><span class="num">${paso}</span><div>${inline(m[1])}</div></li>`); continue
    }
    if ((m = /^\s*[-*·•]\s+(.*)$/.exec(l))) {
      if (lista !== 'ul') { cierra(); out.push('<ul>'); lista = 'ul' }
      out.push(`<li>${inline(m[1])}</li>`); continue
    }
    if ((m = /^>\s?(.*)$/.exec(l))) { cierra(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { cierra(); out.push('<hr>'); continue }
    if (!l.trim()) { cierra(); continue }
    cierra()
    out.push(`<p>${inline(l)}</p>`)
  }
  cierra()
  return out.join('\n')
}

const CSS = `
@page { size: A4; margin: 18mm 16mm 20mm; }
* { box-sizing: border-box; }
body { font-family: Inter, -apple-system, 'Segoe UI', system-ui, sans-serif; color: #111; margin: 0; font-size: 11pt; line-height: 1.55; }
.portada { height: 250mm; display: flex; flex-direction: column; justify-content: center; gap: 14px; page-break-after: always; }
.portada .marca { font-size: 10pt; letter-spacing: 3px; font-weight: 700; text-transform: uppercase; }
.portada .autor { font-size: 9.5pt; color: #555; letter-spacing: 1px; }
.portada .raya { width: 60px; height: 3px; background: #111; }
.portada h1 { font-size: 30pt; line-height: 1.1; margin: 10px 0 0; letter-spacing: -.5px; }
.portada .sub { color: #555; font-size: 11pt; }
.portada .franja { width: 90px; height: 6px; background: ${MARCA.naranja}; border-radius: 3px; }
.cab { display: flex; align-items: center; gap: 8px; font-size: 8.5pt; letter-spacing: 1.5px; text-transform: uppercase; color: #444; border-bottom: 1px solid #ddd; padding-bottom: 6px; margin-bottom: 14px; }
h2 { font-size: 15pt; margin: 18px 0 6px; } h3 { font-size: 12.5pt; margin: 14px 0 4px; } h4 { font-size: 11pt; margin: 10px 0 2px; }
h2.clase { border-top: 2px solid #111; padding-top: 10px; margin-top: 26px; }
p { margin: 6px 0; }
ul { padding-left: 18px; } li { margin: 3px 0; }
ol.pasos { list-style: none; padding: 0; } ol.pasos li { display: flex; gap: 10px; align-items: flex-start; margin: 8px 0; }
ol.pasos .num { flex: 0 0 22px; height: 22px; border-radius: 50%; background: #111; color: #fff; display: grid; place-items: center; font-size: 9pt; font-weight: 700; }
blockquote { margin: 8px 0; padding: 6px 12px; border-left: 3px solid ${MARCA.naranja}; color: #333; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 10pt; }
th, td { border: 1px solid #ddd; padding: 5px 7px; text-align: left; vertical-align: top; } th { background: #f4f4f4; }
code { font-family: 'JetBrains Mono', monospace; font-size: 9.5pt; background: #f4f4f4; padding: 0 3px; border-radius: 3px; }
.hueco { color: ${MARCA.naranja}; }
hr { border: 0; border-top: 1px solid #ddd; margin: 14px 0; }
.pie { margin-top: 28px; font-size: 8.5pt; color: #777; border-top: 1px solid #ddd; padding-top: 6px; }
`

/**
 * Abre el PDF de uno o varios documentos.
 * @param {{ titulo: string, sub?: string, partes: { titulo?: string, md: string }[] }} doc
 */
export function abrirPDF({ titulo, sub = '', partes = [] }) {
  const w = window.open('', '_blank')
  if (!w) { alert('El navegador ha bloqueado la ventana del PDF: permite las ventanas emergentes de HELM.'); return }
  const fecha = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
  const cuerpo = partes.map(p => `${p.titulo ? `<h2 class="clase">${esc(p.titulo)}</h2>` : ''}${mdAHtml(p.md)}`).join('\n')
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(`${MARCA.nombre} - ${titulo}`)}</title><style>${CSS}</style></head><body>
<section class="portada">${TIMON_SVG(64)}<div class="marca">${esc(MARCA.nombre)}</div><div class="autor">por ${esc(MARCA.autor)}</div><div class="raya"></div><h1>${esc(titulo)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}<div class="franja"></div><div class="autor">${esc(fecha)}</div></section>
<div class="cab">${TIMON_SVG(16)} ${esc(MARCA.firma)}</div>
${cuerpo}
<div class="pie">${esc(MARCA.firma)}</div>
<script>window.onload = () => setTimeout(() => window.print(), 250)</script>
</body></html>`)
  w.document.close()
}
