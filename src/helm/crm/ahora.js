// HELM — la hora de «ahora» para pintar (vencida, sin resultado…).
//
// Leer Date.now() mientras se pinta hace que el mismo componente dé cosas
// distintas en cada render. Aquí se guarda en estado y se refresca cada minuto.
import { useEffect, useState } from 'react'

export function useAhora(cadaMs = 60_000) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), cadaMs)
    return () => clearInterval(id)
  }, [cadaMs])
  return ahora
}
