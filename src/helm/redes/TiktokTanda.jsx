// HELM — la pantalla de publicar de TikTok, para una TANDA de vídeos.
//
// Lo que exigen las normas de la Content Posting API (Direct Post), punto por
// punto, y dónde está aquí:
//   1. Datos del creador (creator_info) antes de publicar: avatar y nombre de la
//      cuenta a la que va, arriba («Vas a publicar en…»). Se piden al abrir la
//      pantalla y otra vez en el servidor al aprobar.
//   2. Privacidad SIN valor por defecto: el desplegable empieza en «Elige…» y
//      solo ofrece las opciones que devuelve creator_info.
//   3. Comentarios, duo y stitch: interruptores apagados de inicio; si la cuenta
//      los tiene desactivados, salen apagados y bloqueados.
//   4. Aviso de contenido comercial: apagado de inicio; al encenderlo hay que
//      marcar «Tu marca» y/o «Contenido de marca», se enseña la etiqueta que
//      pondrá TikTok y, con contenido de marca, no se deja «Solo yo».
//   5. Vista previa del vídeo y del texto (editable) de cada uno, y aviso si dura
//      más de lo que deja la cuenta.
//   6. Consentimiento: el texto de la Music Usage Confirmation (o la Branded
//      Content Policy) junto al botón, que es quien da el consentimiento.
// «Aplicar a todos» rellena los mismos valores en toda la tanda, pero solo
// después de que el usuario los elija: nada sale elegido por defecto.
import { PRIVACIDAD_TT } from './tiktok.js'

function Interruptor({ label, value, onChange, bloqueado, nota }) {
  return (
    <label className={'rd-sw' + (bloqueado ? ' off' : '')} title={bloqueado ? nota : undefined}>
      <input type="checkbox" checked={Boolean(value) && !bloqueado} disabled={bloqueado} onChange={e => onChange(e.target.checked)} />
      <span className="rd-sw-pista" aria-hidden />
      <span>{label}{bloqueado && <small> · {nota}</small>}</span>
    </label>
  )
}

/** Las opciones de TikTok de UN vídeo. */
export function OpcionesTiktok({ op, setOp, info }) {
  const set = (k, v) => setOp({ ...op, [k]: v })
  const marca = op.comercial && op.contenidoDeMarca
  return (
    <div className="rd-tt">
      <label className="rd-campo">
        <span>¿Quién puede ver este vídeo?</span>
        <select className="helm-input" value={op.privacidad} onChange={e => set('privacidad', e.target.value)}>
          <option value="" disabled>Elige…</option>
          {(info?.privacidades || []).map(p => (
            <option key={p} value={p} disabled={marca && p === 'SELF_ONLY'}>
              {PRIVACIDAD_TT[p] || p}{marca && p === 'SELF_ONLY' ? ' (no con contenido de marca)' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="rd-tt-sw">
        <span className="rd-mini-tit">Permitir que la gente…</span>
        <Interruptor label="Comente" value={op.comentarios} onChange={v => set('comentarios', v)} bloqueado={info?.comentariosApagados} nota="desactivado en la cuenta" />
        <Interruptor label="Haga duo" value={op.duo} onChange={v => set('duo', v)} bloqueado={info?.duoApagado} nota="desactivado en la cuenta" />
        <Interruptor label="Haga stitch" value={op.stitch} onChange={v => set('stitch', v)} bloqueado={info?.stitchApagado} nota="desactivado en la cuenta" />
      </div>
      <div className="rd-tt-com">
        <Interruptor label="Revelar contenido comercial" value={op.comercial} onChange={v => setOp({ ...op, comercial: v, ...(v ? {} : { marcaPropia: false, contenidoDeMarca: false }) })} />
        <small className="rd-nota">Actívalo si este vídeo promociona una marca, un producto o un servicio (tuyo o de otro).</small>
        {op.comercial && (
          <div className="rd-tt-com-op">
            <label className="rd-check"><input type="checkbox" checked={op.marcaPropia} onChange={e => set('marcaPropia', e.target.checked)} />
              <span><b>Tu marca</b> · promocionas tu propio negocio. TikTok lo etiquetará como «Contenido promocional».</span></label>
            <label className="rd-check"><input type="checkbox" checked={op.contenidoDeMarca} onChange={e => setOp({ ...op, contenidoDeMarca: e.target.checked, privacidad: e.target.checked && op.privacidad === 'SELF_ONLY' ? '' : op.privacidad })} />
              <span><b>Contenido de marca</b> · promocionas a un tercero a cambio de algo. TikTok lo etiquetará como «Colaboración pagada».</span></label>
            {!op.marcaPropia && !op.contenidoDeMarca && <small className="rd-err">Marca al menos una de las dos.</small>}
          </div>
        )}
      </div>
      <label className="rd-check"><input type="checkbox" checked={op.ia} onChange={e => set('ia', e.target.checked)} />
        <span>Contenido generado con IA (TikTok lo etiqueta)</span></label>
    </div>
  )
}

/** Cabecera con los datos del creador, obligatoria antes de publicar. */
export function CreadorTiktok({ info, error }) {
  if (error) return <div className="rd-error">TikTok: {error}</div>
  if (!info) return <div className="rd-nota">Consultando la cuenta de TikTok…</div>
  return (
    <div className="rd-creador">
      {info.avatar && <img src={info.avatar} alt="" />}
      <div>
        <b>Vas a publicar en TikTok como {info.nombre || 'la cuenta'}{info.usuario ? ` (@${info.usuario})` : ''}</b>
        <small>
          Duración máxima de esta cuenta: {info.maxSegundos ? `${info.maxSegundos} s` : '—'}.
          {' '}Después de publicar, el vídeo puede tardar unos minutos en procesarse y aparecer en el perfil.
        </small>
      </div>
    </div>
  )
}

/** El texto de consentimiento que va junto al botón de aprobar. */
export function ConsentimientoTiktok({ marca }) {
  return marca ? (
    <p className="rd-consent">
      Al publicar, aceptas la <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer">Branded Content Policy</a> y
      la <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a> de TikTok.
    </p>
  ) : (
    <p className="rd-consent">
      Al publicar, aceptas la <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a> de TikTok.
    </p>
  )
}
