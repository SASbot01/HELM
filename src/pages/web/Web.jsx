// HELM — la web pública del producto: helmm.app/web (y la raíz del
// dominio del panel para quien entra sin sesión; con sesión, Raiz en main.jsx
// le manda a /admin).
//
// Diciembre de 2026: se viste como el panel de hoy, «mesa de operaciones» en
// claro (src/helm/terminal.css): fondo claro, tarjetas blancas, azul marino de
// marco, un solo azul de acción, cifras en monoespaciada con su ▲▼ y su
// minigráfica, y la cinta EN VIVO bajo la cabecera. Arriba, una maqueta del
// panel con el menú de verdad (HelmApp → MENU).
//
// Todo lo que nombra existe en el panel y aquí no se promete nada que no esté
// hecho. No hay testimonios ni cifras de clientes: las de la cinta y la
// maqueta van marcadas como ejemplo.
// Textos en español, inglés y alemán: textos.js.
//
// Precio: una licencia anual por agencia, 97 € con IVA incluido. La IA la pone
// cada agencia (su clave de Claude o su cuenta por el conector): HELM no cobra
// por uso. El cobro lo hace Stripe (cuenta solo de HELM).
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Wallet, Users, Megaphone, PlaySquare, BookOpen, Bot, ArrowRight, Check, ChevronDown,
  LayoutDashboard, TrendingUp, UserCog, Mail, Rocket,
} from 'lucide-react'
import { IDIOMAS, traductor, idiomaInicial } from './textos.js'
import '../../fonts/inter.css'
import '../../fonts/jetbrains-mono.css'
import './web.css'

const PRECIO_ANUAL = 97

// Los seis apartados del menú del panel, con el tono de su rama.
const APARTADOS = [
  [Wallet, 'dinero', 'oro'],
  [Users, 'clientes', 'azul'],
  [Megaphone, 'captacion', 'verde'],
  [PlaySquare, 'contenido', 'rojo'],
  [BookOpen, 'conocimiento', 'plata'],
  [Bot, 'agentes', 'morado'],
]

// Las herramientas que el conector le da a Claude (api/mcp/[token].js → DEL_CLIENTE).
const HERRAMIENTAS = ['perfiles', 'calendario', 'programar_guiones', 'corpus', 'identidades', 'metricas', 'ordenar_video', 'guardar_memoria']

const LOCALE = { es: 'es-ES', en: 'en-GB', de: 'de-DE' }

// Cifras de EJEMPLO para la cinta y la maqueta (van rotuladas como tales).
const CINTA = [
  { k: 'fact', v: 18420, eur: true, d: 12.4 },
  { k: 'cobr', v: 14960, eur: true, d: 8.1 },
  { k: 'ventas', v: 11, d: 22.2 },
  { k: 'pond', v: 26300, eur: true, d: 5.6 },
  { k: 'leads', v: 14, d: 40 },
  { k: 'citas', v: 6 },
  { k: 'seg', v: 48210, d: 2.3 },
  { k: 'reels', v: 24, d: -4 },
  { k: 'tareas', v: 3, tono: 'ambar' },
]
const KPIS = [
  { k: 'fact', v: 18420, eur: true, d: 12.4, serie: [9, 11, 10, 13, 12, 15, 14, 17, 16, 19] },
  { k: 'cobr', v: 14960, eur: true, d: 8.1, serie: [8, 9, 9, 11, 10, 12, 13, 12, 14, 15] },
  { k: 'leads', v: 312, d: 18.6, serie: [12, 14, 13, 17, 16, 20, 19, 23, 22, 26] },
  { k: 'cierre', v: 23, pct: true, d: -1.8, serie: [27, 26, 27, 25, 26, 24, 25, 24, 23, 23] },
]
const PIPE = [62, 41, 24, 15, 11]
const MENU_DEMO = [
  ['oro', 'dinero', [LayoutDashboard, TrendingUp, Wallet]],
  ['azul', 'clientes', [Users, UserCog]],
  ['verde', 'captacion', [Mail, Megaphone]],
  ['rojo', 'contenido', [PlaySquare]],
  ['plata', 'conocimiento', [Rocket, BookOpen]],
  ['morado', 'agentes', [Bot]],
]

function Logo({ size = 28 }) {
  // El timón blanco sobre azul: el mismo dibujo que /assets/logos/helm-mark.svg.
  const radios = [[50, 20], [50, 80], [20, 50], [80, 50], [28.8, 28.8], [71.2, 71.2], [28.8, 71.2], [71.2, 28.8]]
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="hx-logo">
      <defs>
        <linearGradient id="hxLogoBg" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2F6BFF" /><stop offset="1" stopColor="#1240D0" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="22" fill="url(#hxLogoBg)" />
      <g stroke="#fff" fill="none" strokeWidth="3" strokeLinecap="round">
        <circle cx="50" cy="50" r="23.5" />
        {radios.map(([x, y]) => <line key={`${x}-${y}`} x1="50" y1="50" x2={x} y2={y} />)}
      </g>
      <g fill="#fff">{radios.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.6" />)}</g>
      <circle cx="50" cy="50" r="5.5" fill="#fff" />
    </svg>
  )
}

function Marca({ clase = '' }) {
  return <span className={'hx-marca ' + clase}><Logo /><span>HELM</span></span>
}

function Sparkline({ serie, baja = false }) {
  const W = 100
  const H = 30
  const max = Math.max(...serie)
  const min = Math.min(...serie)
  const rango = max - min || 1
  const pts = serie.map((v, i) => [(i / (serie.length - 1)) * W, H - 3 - ((v - min) / rango) * (H - 6)])
  const linea = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const color = baja ? '#d42a3f' : '#0a8a55'
  const id = baja ? 'hxSpDown' : 'hxSpUp'
  return (
    <svg className="hx-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.28" /><stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${H} ${linea} ${W},${H}`} fill={`url(#${id})`} />
      <polyline points={linea} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}

function Delta({ d, fmt }) {
  if (d == null) return null
  const sube = d >= 0
  return <span className={'hx-delta ' + (sube ? 'up' : 'down')}>{sube ? '▲' : '▼'} {fmt(Math.abs(d))} %</span>
}

export default function Web() {
  const [lang, setLang] = useState(idiomaInicial)
  const T = useMemo(() => traductor(lang), [lang])
  const [menu, setMenu] = useState(false)
  const loc = LOCALE[lang]
  const num = (v, dec = 0) => Number(v).toLocaleString(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: 'always' })
  const eur = (v) => Number(v).toLocaleString(loc, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' })
  const pctFmt = (v) => num(v, 1)
  // El precio grande: la cifra y el símbolo por separado (en mono, el espacio
  // de «97 €» se ve como un hueco), con el símbolo donde lo pone cada idioma.
  const precioPartes = (v) => new Intl.NumberFormat(loc, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
    .formatToParts(v).map(p => [p.type, p.value])
  const lista = (k) => T(k).split('|')

  useEffect(() => {
    document.title = T('meta.titulo')
    document.documentElement.lang = lang
  }, [lang, T])
  useEffect(() => () => { document.documentElement.lang = 'es' }, [])

  // Un ancla en la URL (#precio…) al llegar.
  useEffect(() => {
    if (!window.location.hash) return
    const el = document.getElementById(window.location.hash.slice(1))
    if (el) setTimeout(() => el.scrollIntoView(), 0)
  }, [])

  function cambiaIdioma(l) {
    setLang(l)
    try { localStorage.setItem('helm-web-lang', l) } catch { /* sin almacenamiento */ }
    const u = new URL(window.location.href)
    u.searchParams.set('lang', l)
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash)
  }

  const idiomas = (clase = '') => (
    <div className={'hx-idioma ' + clase} role="group" aria-label={T('nav.idioma')}>
      {IDIOMAS.map(l => (
        <button key={l} type="button" lang={l} aria-pressed={l === lang} onClick={() => cambiaIdioma(l)}>{l.toUpperCase()}</button>
      ))}
    </div>
  )
  const enlaces = [['#como', 'nav.como'], ['#dentro', 'nav.dentro'], ['#claude', 'nav.claude'], ['#precio', 'nav.precio']]

  const itemsCinta = CINTA.map(c => (
    <span key={c.k} className={'hx-cinta-item ' + (c.tono || '')}>
      <span className="hx-cinta-lbl">{T(`cinta.${c.k}`)}</span>
      <span className="hx-cinta-val">{c.eur ? eur(c.v) : num(c.v)}</span>
      {c.d != null && <Delta d={c.d} fmt={pctFmt} />}
    </span>
  ))
  const fases = lista('demo.fases')
  const maxPipe = Math.max(...PIPE)

  return (
    <div className="hx" data-menu={menu ? 'abierto' : undefined}>
      <header className="hx-cab">
        <div className="hx-cab-in">
          <Link to="/web" className="hx-cab-marca" aria-label="HELM"><Marca /></Link>
          <nav className="hx-nav" aria-label="HELM">
            {enlaces.map(([h, k]) => <a key={h} href={h}>{T(k)}</a>)}
          </nav>
          <div className="hx-cab-der">
            {idiomas()}
            <Link to="/login" className="hx-btn hx-btn--sec hx-btn--sm hx-solo-ancho">{T('nav.entrar')}</Link>
            <Link to="/registro" className="hx-btn hx-btn--sm hx-solo-ancho">{T('nav.crear')}</Link>
            <button type="button" className="hx-hamb" aria-expanded={menu} aria-controls="hx-menu" onClick={() => setMenu(m => !m)}>
              <span /><span /><span className="hx-sr">{T('nav.menu')}</span>
            </button>
          </div>
        </div>
        {/* La cinta: el teletipo del panel, con cifras de ejemplo. */}
        <div className="hx-cinta" aria-label={T('cinta.ejemplo')}>
          <span className="hx-cinta-vivo"><i />{T('cinta.vivo')} <b>· {T('cinta.ejemplo')}</b></span>
          <div className="hx-cinta-pista">
            <div className="hx-cinta-rodillo">
              {itemsCinta}
              <span className="hx-cinta-sep" aria-hidden="true" />
              <span className="hx-cinta-copia" aria-hidden="true">{itemsCinta}</span>
              <span className="hx-cinta-sep" aria-hidden="true" />
            </div>
          </div>
        </div>
      </header>

      <div className="hx-menu" id="hx-menu" onClick={(e) => { if (e.target.closest('a')) setMenu(false) }}>
        <nav aria-label="HELM">
          {enlaces.map(([h, k]) => <a key={h} href={h}>{T(k)}</a>)}
        </nav>
        {idiomas()}
        <div className="hx-ctas">
          <Link to="/registro" className="hx-btn">{T('nav.crear')}</Link>
          <Link to="/login" className="hx-btn hx-btn--sec">{T('nav.entrar')}</Link>
        </div>
      </div>

      <main>
        {/* ══ Portada: el mensaje y la maqueta del panel ══ */}
        <section className="hx-hero" id="inicio">
          <div className="hx-envuelve hx-hero-in">
            <div className="hx-hero-txt">
              <p className="hx-badge"><i />{T('hero.badge')}</p>
              <h1>{T('hero.t1')} <span className="hx-azul">{T('hero.t2')}</span></h1>
              <p className="hx-lead">{T('hero.lead')}</p>
              <div className="hx-ctas">
                <Link to="/registro" className="hx-btn hx-btn--xl">{T('hero.cta1')} <ArrowRight size={17} /></Link>
                <a href="#precio" className="hx-btn hx-btn--xl hx-btn--sec">{T('hero.cta2')}</a>
              </div>
              <p className="hx-nota">{T('hero.nota')}</p>
            </div>

            <figure className="hx-demo" aria-label={T('demo.ejemplo')}>
              <div className="hx-demo-barra">
                <i /><i /><i />
                <span>{T('demo.url')}</span>
              </div>
              <div className="hx-demo-cuerpo">
                <aside className="hx-demo-lado">
                  <div className="hx-demo-marca"><Logo size={18} /><b>HELM</b></div>
                  <div className="hx-demo-perfil">{T('demo.perfil')}</div>
                  {MENU_DEMO.map(([tono, k, iconos]) => (
                    <div key={k} className={'hx-demo-grupo t-' + tono}>
                      <span>{T(`demo.g.${k}`)}</span>
                      <div>{iconos.map((I, n) => <I key={n} size={13} strokeWidth={2} aria-hidden="true" />)}</div>
                    </div>
                  ))}
                </aside>
                <div className="hx-demo-main">
                  <div className="hx-demo-tit">
                    <b>{T('demo.titulo')}</b>
                    <span>{T('demo.ejemplo')}</span>
                  </div>
                  <div className="hx-demo-kpis">
                    {KPIS.map(k => (
                      <div key={k.k} className="hx-kpi">
                        <span className="hx-kpi-lbl">{T(`demo.k.${k.k}`)}</span>
                        <span className="hx-kpi-fila">
                          <span className="hx-kpi-val">{k.eur ? eur(k.v) : k.pct ? `${num(k.v)} %` : num(k.v)}</span>
                          <Delta d={k.d} fmt={pctFmt} />
                        </span>
                        <Sparkline serie={k.serie} baja={k.d < 0} />
                      </div>
                    ))}
                  </div>
                  <div className="hx-demo-fila">
                    <div className="hx-demo-caja">
                      <b>{T('demo.pipe')}</b>
                      <ul className="hx-pipe">
                        {PIPE.map((v, i) => (
                          <li key={i}>
                            <span>{fases[i]}</span>
                            <span className="hx-pipe-barra"><i style={{ width: `${(v / maxPipe) * 100}%` }} className={i === PIPE.length - 1 ? 'ok' : ''} /></span>
                            <span className="hx-pipe-n">{v}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="hx-demo-caja">
                      <b>{T('demo.citas')}</b>
                      <ul className="hx-citas">
                        {[['10:30', 'cita1'], ['12:00', 'cita2'], ['17:15', 'cita3']].map(([h, k]) => (
                          <li key={k}><span className="hx-citas-h">{h}</span><span>{T(`demo.${k}`)}</span></li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </figure>
          </div>
        </section>

        {/* ══ Tres cifras ══ */}
        <section className="hx-hechos" aria-label={T('nav.precio')}>
          <div className="hx-envuelve hx-hechos-in">
            {[1, 2, 3].map(i => (
              <div key={i} className="hx-hecho">
                <b>{T(`hechos.${i}.v`)}</b>
                <span>{T(`hechos.${i}.p`)}</span>
              </div>
            ))}
          </div>
        </section>

        {/* ══ Cómo funciona ══ */}
        <section className="hx-sec" id="como">
          <div className="hx-envuelve">
            <div className="hx-cabeza">
              <p className="hx-kicker">{T('pasos.k')}</p>
              <h2>{T('pasos.t')}</h2>
            </div>
            <ol className="hx-pasos">
              {[1, 2, 3, 4].map(i => (
                <li key={i} className="hx-pieza">
                  <span className="hx-paso-n">{String(i).padStart(2, '0')}</span>
                  <h3>{T(`pasos.${i}.t`)}</h3>
                  <p>{T(`pasos.${i}.p`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ══ Lo que hay dentro ══ */}
        <section className="hx-sec hx-sec--blanca" id="dentro">
          <div className="hx-envuelve">
            <div className="hx-cabeza">
              <p className="hx-kicker">{T('dentro.k')}</p>
              <h2>{T('dentro.t')}</h2>
            </div>
            <ul className="hx-apartados">
              {APARTADOS.map(([Icono, k, tono]) => (
                <li key={k} className={'hx-pieza t-' + tono}>
                  <span className="hx-icono"><Icono size={20} strokeWidth={1.9} aria-hidden="true" /></span>
                  <h3>{T(`dentro.${k}.t`)}</h3>
                  <p>{T(`dentro.${k}.p`)}</p>
                  <ul className="hx-etiquetas">{lista(`dentro.${k}.i`).map(x => <li key={x}>{x}</li>)}</ul>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ══ Conector de Claude ══ */}
        <section className="hx-sec" id="claude">
          <div className="hx-envuelve hx-claude">
            <div className="hx-cabeza">
              <p className="hx-kicker">{T('claude.k')}</p>
              <h2>{T('claude.t')}</h2>
              <p>{T('claude.p')}</p>
            </div>
            <div className="hx-terminal" aria-label={T('claude.herr')}>
              <div className="hx-terminal-cab"><i /><i /><i /><span>helm · mcp</span></div>
              <ul>{HERRAMIENTAS.map(h => <li key={h}><span className="hx-ok">●</span><code>{h}</code></li>)}</ul>
            </div>
          </div>
        </section>

        {/* ══ Precio ══ */}
        <section className="hx-sec hx-sec--blanca" id="precio">
          <div className="hx-envuelve">
            <div className="hx-cabeza hx-cabeza--centro">
              <p className="hx-kicker">{T('precio.k')}</p>
              <h2>{T('precio.t')}</h2>
              <p>{T('precio.p')}</p>
            </div>
            <div className="hx-precio">
              <div className="hx-plan">
                <div className="hx-plan-cab">{T('precio.plan')}</div>
                <div className="hx-plan-cuerpo">
                  <p className="hx-plan-precio">
                    <b>{precioPartes(PRECIO_ANUAL).map(([tipo, v], i) => (tipo === 'currency' ? <small key={i}>{v}</small> : tipo === 'literal' ? null : <span key={i} className="hx-plan-cifra">{v}</span>))}</b>
                    <span className="hx-plan-periodo">{T('precio.periodo')}</span>
                  </p>
                  <p className="hx-plan-por">{T('precio.por')}</p>
                  <ul className="hx-plan-incl">
                    {lista('precio.incl').map(x => <li key={x}><Check size={16} strokeWidth={2.6} aria-hidden="true" />{x}</li>)}
                  </ul>
                  <Link to="/registro" className="hx-btn hx-btn--xl hx-btn--ancho">{T('precio.cta')} <ArrowRight size={17} /></Link>
                  <p className="hx-plan-factura">{T('precio.factura')}</p>
                </div>
              </div>

              <div className="hx-tabla-caja">
                <b className="hx-tabla-tit">{T('precio.tabla')}</b>
                <table className="hx-tabla">
                  <thead>
                    <tr><th>{T('precio.c.que')}</th><th>{T('precio.c.quien')}</th><th>{T('precio.c.cuanto')}</th></tr>
                  </thead>
                  <tbody>
                    {[1, 2, 3, 4].map(i => (
                      <tr key={i}>
                        <td>{T(`precio.f${i}.que`)}</td>
                        <td>{T(`precio.f${i}.quien`)}</td>
                        <td className={'hx-num' + (i === 3 ? ' up' : '')}>{T(`precio.f${i}.cuanto`)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* ══ Preguntas ══ */}
        <section className="hx-sec" id="preguntas">
          <div className="hx-envuelve hx-faq-in">
            <div className="hx-cabeza">
              <p className="hx-kicker">{T('faq.k')}</p>
              <h2>{T('faq.t')}</h2>
            </div>
            <div className="hx-faq">
              {[1, 2, 3, 4].map(i => (
                <details key={i} className="hx-pieza">
                  <summary>{T(`faq.${i}.q`)}<ChevronDown size={18} aria-hidden="true" /></summary>
                  <p>{T(`faq.${i}.a`)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ══ Cierre ══ */}
        <section className="hx-sec hx-sec--final">
          <div className="hx-envuelve">
            <div className="hx-final">
              <Logo size={52} />
              <h2>{T('fin.t1')} <span>{T('fin.t2')}</span></h2>
              <p>{T('fin.p')}</p>
              <div className="hx-ctas">
                <Link to="/registro" className="hx-btn hx-btn--xl hx-btn--claro">{T('fin.cta1')} <ArrowRight size={17} /></Link>
                <Link to="/login" className="hx-btn hx-btn--xl hx-btn--fantasma">{T('fin.cta2')}</Link>
              </div>
            </div>
            <p className="hx-puente">
              <b>{T('puente.t')}</b> {T('puente.p')} <a href="https://s4sf.net/empresas">{T('puente.cta')} →</a>
            </p>
          </div>
        </section>
      </main>

      <footer className="hx-pie">
        <div className="hx-envuelve hx-pie-in">
          <Marca clase="hx-marca--pie" />
          <span>{T('pie.hecho')}</span>
          <nav>
            <Link to="/login">{T('nav.entrar')}</Link>
            <Link to="/registro">{T('nav.crear')}</Link>
            <Link to="/legal/condiciones">{T('pie.condiciones')}</Link>
            <Link to="/privacidad">{T('pie.privacidad')}</Link>
            <Link to="/aviso-legal">{T('pie.legal')}</Link>
            <a href="https://s4sf.net">s4sf.net</a>
          </nav>
          {idiomas('hx-idioma--pie')}
        </div>
      </footer>
    </div>
  )
}
