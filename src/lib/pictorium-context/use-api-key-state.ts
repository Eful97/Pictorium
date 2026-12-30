"use client"

import { useState, useEffect } from "react"
import { currentPathUuid, fetchWithUserAuthRetry, userAuthHeaders, USER_UNLOCK_EVENT } from "../user-token"

/**
 * API key state of the session: browser keys (TMDB, MDBList, TVDB), the
 * instance and namespace key presence booleans, and the namespace user id
 * kept in sync with the URL. Key values never come from the server here.
 */
export function useApiKeyState() {
  const [tmdbKey, setTmdbKeyState] = useState("")
  // True se l'istanza ha una chiave TMDB env (booleano pubblico da
  // /api/defaults): la home funziona anche senza chiave nel browser.
  // Chiave TMDB env d'istanza (booleano pubblico da /api/defaults), separata
  // da quella del namespace: l'effettivo è l'OR dei due (vedi sotto) così la
  // rimozione della chiave profilo riazzera il flag invece di restare latchato.
  const [instanceHasTmdbKey, setInstanceHasTmdbKey] = useState(false)
  // Finché le sonde di presenza chiave non hanno risposto non si sa se la home
  // sia quella piena o il benvenuto: mostrarne una e poi l'altra fa saltare il layout.
  const [instanceKeysLoaded, setInstanceKeysLoaded] = useState(false)
  const [userKeysLoaded, setUserKeysLoaded] = useState(false)
  // Presenza MDBList lato istanza (store d'istanza o env): serve solo a
  // omettere `mdblist_key` dal template, MAI a mettere valori nel client.
  const [instanceHasMdblistKey, setInstanceHasMdblistKey] = useState(false)
  const [instanceHasOmdbKey, setInstanceHasOmdbKey] = useState(false)
  // Namespace utente (multi-user): uuid dal path /u/<uuid> (o ?u=). Mai
  // catturato una volta sola: back/forward e navigazioni SPA che riusano
  // l'albero lascerebbero lo stato stantio (listener post-unlock mai
  // riattaccati, template AIO sull'uuid sbagliato) — si risincronizza a ogni
  // unlock e a ogni popstate.
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => currentPathUuid())
  useEffect(() => {
    const syncPathUser = () => {
      const id = currentPathUuid()
      setCurrentUserId((prev) => (prev === id ? prev : id))
    }
    syncPathUser()
    window.addEventListener(USER_UNLOCK_EVENT, syncPathUser)
    window.addEventListener("popstate", syncPathUser)
    return () => {
      window.removeEventListener(USER_UNLOCK_EVENT, syncPathUser)
      window.removeEventListener("popstate", syncPathUser)
    }
  }, [])
  // Presenza chiavi server-side del namespace (solo booleani, mai valori):
  // con token valido, il template AIO omette le chiavi (le risolve il server).
  const [serverKeyStatus, setServerKeyStatus] = useState<{ tmdb: boolean; mdblist: boolean; tvdb: boolean; omdb: boolean } | null>(null)
  useEffect(() => {
    if (!currentUserId) return
    let cancelled = false
    const load = () => {
      // Secret oppure password (di memoria): senza credenziale niente status.
      const headers = userAuthHeaders(currentUserId)
      if (Object.keys(headers).length === 0) {
        if (!cancelled) {
          setServerKeyStatus(null)
          setUserKeysLoaded(true)
        }
        return
      }
      // Retry anti secret-stantio: un secret marcio in storage oscurerebbe la
      // password fresca e il gate poster (serverHasTmdbKey) resterebbe chiuso
      // fino al refresh — mentre gli altri loader (chiavi, identity) si
      // riprendevano da soli. Stesso idioma di UserKeysSection.
      fetchWithUserAuthRetry(currentUserId, `/api/users/${currentUserId}/keys`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d) return
          setServerKeyStatus({ tmdb: d.tmdb === true, mdblist: d.mdblist === true, tvdb: d.tvdb === true, omdb: d.omdb === true })
        })
        .catch(() => null)
        .finally(() => { if (!cancelled) setUserKeysLoaded(true) })
    }
    load()
    window.addEventListener(USER_UNLOCK_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(USER_UNLOCK_EVENT, load)
    }
  }, [currentUserId])
  // Chiave TMDB di sessione = env d'istanza OPPURE namespace: con una
  // chiave profilo salvata, ricerca/trending/hero partono anche senza chiave
  // nel browser (il server la risolve da `?u=`). Derivato (non latchato) così
  // rimozione chiave / forget dello spazio spengono davvero i gate.
  const serverHasTmdbKey = instanceHasTmdbKey || serverKeyStatus?.tmdb === true
  const keyStateReady = instanceKeysLoaded && (!currentUserId || userKeysLoaded)
  const [mdblistApiKey, setMdblistApiKey] = useState("")
  const [tvdbApiKey, setTvdbApiKey] = useState("")
  const [tmdbKeyInput, setTmdbKeyInput] = useState("")
  const [showKey, setShowKey] = useState(false)
  return {
    tmdbKey, instanceHasTmdbKey, instanceHasMdblistKey, instanceHasOmdbKey, currentUserId, serverKeyStatus, serverHasTmdbKey,
    mdblistApiKey, setMdblistApiKey, tvdbApiKey, setTvdbApiKey, tmdbKeyInput, setTmdbKeyInput, showKey,
    setShowKey, keyStateReady, setInstanceKeysLoaded, setTmdbKeyState, setInstanceHasTmdbKey, setInstanceHasMdblistKey, setInstanceHasOmdbKey,
  }
}
