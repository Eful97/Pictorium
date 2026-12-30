"use client"

import { useEffect, useCallback, useRef } from "react"
import { userFetch } from "../http"
import { writePersonalDeviceKey } from "../device-keys"

/**
 * API key actions: user edits (stamped as personal device keys), the one-time
 * init from storage and /api/defaults, and the instance key presence refresh.
 */
export function useApiKeyActions({ safeGetItem, setTheme, setTmdbKeyState, setTmdbKeyInput, setMdblistApiKey, setTvdbApiKey, setInstanceHasTmdbKey, setInstanceHasMdblistKey, setInstanceHasOmdbKey, setInstanceKeysLoaded }: {
  safeGetItem: (key: string) => string | null
  setTheme: (theme: "dark" | "light") => void
  setTmdbKeyState: (v: string) => void
  setTmdbKeyInput: (v: string) => void
  setMdblistApiKey: (v: string) => void
  setTvdbApiKey: (v: string) => void
  setInstanceHasTmdbKey: (v: boolean) => void
  setInstanceKeysLoaded: (v: boolean) => void
  setInstanceHasMdblistKey: (v: boolean) => void
  setInstanceHasOmdbKey: (v: boolean) => void
}) {
  const keyInit = useRef(false)
  const setTmdbKey = useCallback((val: string) => {
    setTmdbKeyState(val)
    setTmdbKeyInput(val)
    // Explicit user edit: stamp personal provenance for future export. Empty clears.
    try { writePersonalDeviceKey(localStorage, "tmdb", val) } catch { /* localStorage unavailable */ }
  }, [setTmdbKeyInput, setTmdbKeyState])

  const setMdblistApiKeyFn = useCallback((val: string) => {
    setMdblistApiKey(val)
    try { writePersonalDeviceKey(localStorage, "mdblist", val) } catch { /* localStorage unavailable */ }
  }, [setMdblistApiKey])

  const setTvdbApiKeyFn = useCallback((val: string) => {
    setTvdbApiKey(val)
    try { writePersonalDeviceKey(localStorage, "tvdb", val) } catch { /* localStorage unavailable */ }
  }, [setTvdbApiKey])

  useEffect(() => {
    if (keyInit.current) return
    keyInit.current = true
    const savedTmdb = safeGetItem("tmdb_key") || ""
    setTmdbKeyState(savedTmdb)
    setTmdbKeyInput(savedTmdb)
    const savedMdblist = safeGetItem("mdblist_key") || ""
    setMdblistApiKey(savedMdblist)
    const savedTvdb = safeGetItem("tvdb_key") || ""
    setTvdbApiKey(savedTvdb)
    const savedTheme = safeGetItem("pictorium_theme")
    if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme)

    // Instance keys: memory only, NEVER localStorage. Persisting here would
    // label an operator key as a device key and a future export would leak it
    // (fail-closed provenance, see device-keys.ts). In-memory state is enough:
    // the server still resolves via its instance fallback.
    // userFetch: su path /u/<uuid> legge i defaults del namespace (token da storage).
    userFetch("/api/defaults")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.hasInstanceKeys?.tmdbKey) setInstanceHasTmdbKey(true)
        if (data?.hasInstanceKeys?.mdblistKey) setInstanceHasMdblistKey(true)
        if (data?.hasInstanceKeys?.omdbKey) setInstanceHasOmdbKey(true)
        if (!data?.serverKeys) return
        const { tmdbKey, mdblistApiKey: mdblistKey, tvdbApiKey: tvdbKey } = data.serverKeys
        if (!savedTmdb && tmdbKey) {
          setTmdbKeyState(tmdbKey)
          setTmdbKeyInput(tmdbKey)
        }
        if (!savedMdblist && mdblistKey) {
          setMdblistApiKey(mdblistKey)
        }
        if (!savedTvdb && tvdbKey) {
          setTvdbApiKey(tvdbKey)
        }
      })
      .catch(() => {
        /* ignore network errors on init */
      })
      .finally(() => setInstanceKeysLoaded(true))
  }, [safeGetItem, setInstanceHasMdblistKey, setInstanceHasOmdbKey, setInstanceHasTmdbKey, setInstanceKeysLoaded, setMdblistApiKey, setTheme, setTmdbKeyInput, setTmdbKeyState, setTvdbApiKey])

  // Presence refresh after an instance-keys save (Settings → Data): the same
  // /api/defaults signal the init load reads, so env + encrypted store stay
  // combined and a cleared store key with an env fallback does not flip the
  // gate off. Only booleans enter state; values are never requested.
  const refreshInstanceKeyPresence = useCallback(async () => {
    try {
      const res = await userFetch("/api/defaults", { cache: "no-store" })
      if (!res.ok) return
      const data = (await res.json().catch(() => null)) as
        | { hasInstanceKeys?: { tmdbKey?: boolean; mdblistKey?: boolean; omdbKey?: boolean } }
        | null
      if (!data?.hasInstanceKeys) return
      setInstanceHasTmdbKey(data.hasInstanceKeys.tmdbKey === true)
      setInstanceHasMdblistKey(data.hasInstanceKeys.mdblistKey === true)
      setInstanceHasOmdbKey(data.hasInstanceKeys.omdbKey === true)
    } catch {
      /* best-effort: the save already succeeded, presence is advisory */
    }
  }, [setInstanceHasMdblistKey, setInstanceHasOmdbKey, setInstanceHasTmdbKey])
  return { setTmdbKey, setMdblistApiKeyFn, setTvdbApiKeyFn, refreshInstanceKeyPresence }
}
