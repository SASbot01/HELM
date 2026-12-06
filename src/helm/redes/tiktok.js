// HELM — lo que no es componente de la pantalla de TikTok (TiktokTanda.jsx):
// etiquetas, opciones vacías, la validación de cada vídeo y el hook que pide
// creator_info.
import { useEffect, useState } from 'react'
import { redesApi } from '../lib'

export const PRIVACIDAD_TT = {
  PUBLIC_TO_EVERYONE: 'Todo el mundo',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos (seguidores mutuos)',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  SELF_ONLY: 'Solo yo',
}

export const opcionesVacias = () => ({
  privacidad: '', comentarios: false, duo: false, stitch: false,
  comercial: false, marcaPropia: false, contenidoDeMarca: false, ia: false,
})

/** ¿Están completas las opciones de un vídeo? Devuelve el motivo si no. */
export function faltaEnTiktok(op, info, duracion) {
  if (!op.privacidad) return 'Elige quién puede verlo'
  if (info?.privacidades?.length && !info.privacidades.includes(op.privacidad)) return 'Esa privacidad no está disponible'
  if (op.comercial && !op.marcaPropia && !op.contenidoDeMarca) return 'Indica de quién es la promoción'
  if (op.comercial && op.contenidoDeMarca && op.privacidad === 'SELF_ONLY') return 'El contenido de marca no puede ser «Solo yo»'
  if (info?.maxSegundos && duracion && duracion > info.maxSegundos) return `Dura ${Math.round(duracion)} s y la cuenta admite ${info.maxSegundos} s`
  return null
}

export function useCreatorInfo(clientId, activo) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!activo || !clientId) return
    redesApi.tiktokCreator(clientId).then(setInfo).catch(e => setError(e.message))
  }, [clientId, activo])
  return { info, error }
}


// La hora de ahora (aparte para que la vista no llame a Date.now al pintar).
export const ahora = () => Date.now()
