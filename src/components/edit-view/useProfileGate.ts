"use client"

import { useState, useEffect } from "react"
import { currentPathUuid, USER_UNLOCK_EVENT } from "@/lib/user-token"
import { isMultiUserServer } from "@/lib/guest-guard"

export function useProfileGate() {
  // Gate profili stile AIO: con multi-user attivo e senza UUID nel path, la
  // home diventa creazione/selezione spazio — ricerca ed editor restano
  // bloccati finché non apri il tuo spazio (/u/<uuid>/configure). Il gate
  // NON dipende da `selected`: una selezione arrivata da altre viste
  // (Cataloghi, I Miei Poster) non deve sbloccare l'editor da sola.
  const [pathUuid, setPathUuid] = useState<string | null>(null)
  const [multiUserOn, setMultiUserOn] = useState(false)
  const [gateKnown, setGateKnown] = useState(false)
  useEffect(() => {
    // Risincronizza a ogni unlock/popstate: back/forward e SPA che riusano
    // l'albero lascerebbero il gate su un path vecchio (bloccato per sempre
    // fino al refresh).
    const syncPath = () => setPathUuid(currentPathUuid())
    syncPath()
    let live = true
    isMultiUserServer()
      .then((v) => { if (live) setMultiUserOn(v) })
      .catch(() => { if (live) setMultiUserOn(false) })
      .finally(() => { if (live) setGateKnown(true) })
    window.addEventListener(USER_UNLOCK_EVENT, syncPath)
    window.addEventListener("popstate", syncPath)
    return () => {
      live = false
      window.removeEventListener(USER_UNLOCK_EVENT, syncPath)
      window.removeEventListener("popstate", syncPath)
    }
  }, [])
  const profileGate = multiUserOn && !pathUuid
  return { profileGate, multiUserOn, gateKnown }
}
