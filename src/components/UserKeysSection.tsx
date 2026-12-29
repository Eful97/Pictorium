"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { Check, Copy, Eye, EyeOff, Power, PowerOff, ShieldCheck } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { copyText } from "@/lib/clipboard"
import {
  currentPathUuid,
  fetchWithUserAuthRetry,
  getStoredUserPassword,
  getStoredUserToken,
  isUserUnlocked,
  USER_UNLOCK_EVENT,
} from "@/lib/user-token"
import type { UserKeyKind } from "@/lib/user-keys"
import { KeyLine } from "@/components/settings/KeyLine"
import { Group, IconButton, Notice } from "@/components/settings/SettingsRows"
import { DEVICE_KEY_NAMES, clearDeviceKey, writePersonalDeviceKey } from "@/lib/device-keys"

const KINDS: readonly UserKeyKind[] = ["tmdb", "mdblist", "tvdb", "simkl", "fanart", "omdb"]

// Contratto token col resto dell'app (ri-esportato per compatibilità):
// secret di sessione, MAI in URL/query/log.


function safeGetItem(key: string): string {
  try {
    if (typeof window === "undefined" || !window.localStorage) return ""
    return window.localStorage.getItem(key) || ""
  } catch {
    return ""
  }
}

const KIND_LABELS: Record<UserKeyKind, string> = {
  tmdb: "TMDB",
  mdblist: "MDBList",
  tvdb: "TVDB",
  simkl: "Simkl Client ID",
  fanart: "Fanart.tv Project Key",
  omdb: "OMDb",
}

/**
 * Chiavi API server-side del namespace (`/u/<uuid>/configure`).
 * Null fuori dai path utente. Di default i valori non tornano mai dal server
 * (solo booleani di presenza): gli input si precompilano dalle chiavi già presenti
 * su questo dispositivo (localStorage) quando sul server non c'è nulla.
 * L'occhio/copia su riga salvata ma vuota usa il reveal autenticato
 * (`POST .../keys/reveal`), mai un elenco.
 * Il PUT viaggia con `x-user-token` e invia solo i campi modificati
 * (svuotare un campo modificato = cancellare la chiave server-side).
 */
export function UserKeysSection() {
  const { t } = useT()
  // The row whose field is open.
  const [editing, setEditing] = useState<UserKeyKind | null>(null)
  const idBase = useId()
  const [uuid, setUuid] = useState<string | null>(null)
  const [token, setToken] = useState("")
  const [status, setStatus] = useState<Record<UserKeyKind, boolean> | null>(null)
  // Soft-disable server-side: il materiale resta cifrato a riposo ma non viene
  // usato (né risoluzione né preview) finché non si riattiva.
  const [disabledKeys, setDisabledKeys] = useState<Record<UserKeyKind, boolean> | null>(null)
  // Decifrabilità con la PROFILE_ENCRYPTION_KEY corrente (health dal server):
  // presente ma non decifrabile = chiave inutilizzabile (env mancante/ruotata),
  // il badge deve dirlo invece di un verde bugiardo.
  const [healthy, setHealthy] = useState<Record<UserKeyKind, boolean> | null>(null)
  const [values, setValues] = useState<Record<UserKeyKind, string>>({ tmdb: "", mdblist: "", tvdb: "", simkl: "", fanart: "", omdb: "" })
  const [dirty, setDirty] = useState<Record<UserKeyKind, boolean>>({ tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false })
  const [busy, setBusy] = useState(false)
  const [unauthorized, setUnauthorized] = useState(false)
  // Mostra/copia: valori digitati oppure rivelati dal server su richiesta
  // esplicita (reveal autenticato, mai in elenco). Dopo refresh/restart una
  // chiave salvata si rivela così, senza ridigitarla.
  const [show, setShow] = useState<Record<UserKeyKind, boolean>>({ tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false })
  const [copiedKind, setCopiedKind] = useState<UserKeyKind | null>(null)
  const [revealingKind, setRevealingKind] = useState<UserKeyKind | null>(null)
  const [verifyingKind, setVerifyingKind] = useState<UserKeyKind | null>(null)
  const [verifiedKind, setVerifiedKind] = useState<UserKeyKind | null>(null)
  const [deactivatingKind, setDeactivatingKind] = useState<UserKeyKind | null>(null)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const verifiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
      if (verifiedTimerRef.current) clearTimeout(verifiedTimerRef.current)
    }
  }, [])

  const refresh = useCallback((id: string) => {
    const stored = getStoredUserToken(id) || ""
    setToken(stored)
    // Riuso chiavi del dispositivo: precompila solo a status noto e assente.
    const prefill: Record<UserKeyKind, string> = { tmdb: "", mdblist: "", tvdb: "", simkl: "", fanart: "", omdb: "" }
    for (const kind of KINDS) prefill[kind] = safeGetItem(DEVICE_KEY_NAMES[kind])
    // Auth: secret oppure password di sessione (stile AIO). Il retry interno
    // copre il secret stantio che oscura la password fresca (niente refresh
    // pagina per farlo sparire).
    fetchWithUserAuthRetry(id, `/api/users/${id}/keys`)
      .then((r) => {
        if (r.status === 401) {
          setUnauthorized(true)
          setStatus(null)
          return null
        }
        if (!r.ok) return null
        return r.json()
      })
      .then((data) => {
        if (!data) return
        setUnauthorized(false)
        const next: Record<UserKeyKind, boolean> = { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
        for (const kind of KINDS) next[kind] = data[kind] === true
        setStatus(next)
        const dis = data.disabled
        if (dis && typeof dis === "object") {
          const d: Record<UserKeyKind, boolean> = { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
          for (const kind of KINDS) d[kind] = dis[kind] === true
          setDisabledKeys(d)
        } else {
          setDisabledKeys(null)
        }
        const dec = data.health?.decryptable
        if (dec && typeof dec === "object") {
          const h: Record<UserKeyKind, boolean> = { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
          for (const kind of KINDS) h[kind] = dec[kind] === true
          setHealthy(h)
        } else {
          setHealthy(null)
        }
        // Mai eco di segreti dal server; mai cancellare il digitato: riempi
        // solo i vuoti quando il server non ha nulla (prefill dispositivo).
        // Così il save (che scatena questo refresh via evento) non vaporizza
        // la chiave appena salvata, ora visibile/copiabile.
        setValues((prev) => {
          const vals = { ...prev }
          for (const kind of KINDS) {
            if (!next[kind] && !vals[kind]) vals[kind] = prefill[kind]
          }
          return vals
        })
        setDirty({ tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false })
      })
      .catch(() => null)
  }, [])

  useEffect(() => {
    const id = currentPathUuid()
    setUuid(id)
    if (!id) return
    refresh(id)
    // Ricarica dopo lo sblocco (unlock modal / #key= recovery). L'id si
    // rilegge a ogni evento (non quello del mount): back/forward e SPA che
    // riusano l'albero lascerebbero la sezione sullo spazio precedente.
    const onUnlock = (e: Event) => {
      const detail = (e as CustomEvent<{ uuid?: string }>).detail
      const target = detail?.uuid || currentPathUuid() || id
      if (!target) return
      setUuid(target)
      refresh(target)
    }
    const onPop = () => {
      const liveId = currentPathUuid()
      setUuid(liveId)
      if (liveId) refresh(liveId)
    }
    window.addEventListener(USER_UNLOCK_EVENT, onUnlock)
    window.addEventListener("popstate", onPop)
    return () => {
      window.removeEventListener(USER_UNLOCK_EVENT, onUnlock)
      window.removeEventListener("popstate", onPop)
    }
  }, [refresh])

  const toggleShow = useCallback((kind: UserKeyKind) => {
    setShow((prev) => ({ ...prev, [kind]: !prev[kind] }))
  }, [])

  const copyValue = useCallback(async (kind: UserKeyKind, value: string) => {
    if (!value) return
    if (!(await copyText(value))) return
    setCopiedKind(kind)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopiedKind(null), 2000)
  }, [])

  // Riempie values[kind] dal server se manca (reveal autenticato + mostralo).
  // Ritorna il valore o "" (401/404/errore già notificati qui).
  const ensureValue = useCallback(async (kind: UserKeyKind): Promise<string> => {
    if (values[kind]) return values[kind]
    if (!uuid || !status?.[kind]) return ""
    setRevealingKind(kind)
    try {
      // Retry anti secret-stantio come il refresh (stesso 401 fantasma).
      const res = await fetchWithUserAuthRetry(uuid, `/api/users/${uuid}/keys/reveal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      })
      if (res.status === 401) {
        setUnauthorized(true)
        toast.error(t("ui.userKeysAuthError"))
        return ""
      }
      if (!res.ok) {
        if (res.status !== 404) toast.error(t("ui.userKeysSaveError"))
        return ""
      }
      const data = await res.json().catch(() => null)
      const v = typeof data?.value === "string" ? data.value : ""
      if (v) {
        setValues((prev) => ({ ...prev, [kind]: v }))
        setShow((prev) => ({ ...prev, [kind]: true }))
      }
      return v
    } catch {
      toast.error(t("ui.userKeysConnError"))
      return ""
    } finally {
      setRevealingKind(null)
    }
  }, [values, uuid, status, t])

  // Prova la chiave contro l'upstream reale (POST /api/validate-key).
  // Chiave mascherata già salvata: ensureValue la recupera senza ridigitarla.
  const verifyKey = useCallback(async (kind: UserKeyKind) => {
    if (verifyingKind) return
    const value = values[kind] || (await ensureValue(kind))
    if (!value) return
    setVerifyingKind(kind)
    try {
      const res = await fetch("/api/validate-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: kind, key: value }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.valid === true) {
        toast.success(t("ui.keyValid", { provider: KIND_LABELS[kind] || kind }))
        setVerifiedKind(kind)
        if (verifiedTimerRef.current) clearTimeout(verifiedTimerRef.current)
        verifiedTimerRef.current = setTimeout(() => setVerifiedKind(null), 3000)
      } else {
        const reason = typeof data?.message === "string" && data.message
          ? data.message
          : t("ui.userKeysConnError")
        toast.error(t("ui.keyInvalid", { provider: KIND_LABELS[kind] || kind }), { description: reason })
      }
    } catch {
      toast.error(t("ui.keyInvalid", { provider: KIND_LABELS[kind] || kind }), { description: t("ui.userKeysConnError") })
    } finally {
      setVerifyingKind(null)
    }
  }, [values, verifyingKind, ensureValue, t])

  // Toggle soft-disable: disattiva senza cancellare il materiale (resta
  // cifrato sul server), riattiva senza ridigitare (reveal + refill chiave
  // dispositivo). Il save degli input non tocca mai il flag (merge).
  const toggleKeyEnabled = useCallback(async (kind: UserKeyKind) => {
    if (!uuid || deactivatingKind) return
    const isDisabled = !!disabledKeys?.[kind]
    const hasServer = !!status?.[kind]
    const hasLocal = !!values[kind].trim()
    if (!hasServer && !hasLocal) return
    // Bozza solo locale mai salvata: si azzera e basta, niente PUT.
    if (!hasServer) {
      setValues((prev) => ({ ...prev, [kind]: "" }))
      setDirty((prev) => ({ ...prev, [kind]: false }))
      toast.success(t("ui.keyDeactivated", { provider: KIND_LABELS[kind] || kind }))
      return
    }
    setDeactivatingKind(kind)
    try {
      const res = await fetchWithUserAuthRetry(uuid, `/api/users/${uuid}/keys`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [kind]: { disabled: !isDisabled } }),
      })
      if (res.status === 401) {
        setUnauthorized(true)
        toast.error(t("ui.userKeysAuthError"))
        return
      }
      if (!res.ok) {
        toast.error(t("ui.userKeysSaveError"))
        return
      }
      setDisabledKeys((prev) => {
        const base = prev ?? { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
        return { ...base, [kind]: !isDisabled }
      })
      if (!isDisabled) {
        // Deactivation: the device key leaves the scene (otherwise the editor
        // would use it bypassing the server flag). The provenance marker goes
        // too: re-import will require explicit re-entry.
        clearDeviceKey(window.localStorage, kind)
        setValues((prev) => ({ ...prev, [kind]: "" }))
        setDirty((prev) => ({ ...prev, [kind]: false }))
        setShow((prev) => ({ ...prev, [kind]: false }))
        window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid } }))
        toast.success(t("ui.keyDeactivated", { provider: KIND_LABELS[kind] || kind }))
        return
      }
      // Reactivation: refill value + device key from the server. A space key
      // is the user's own (explicit action): stamp the marker so a future
      // export recognizes it.
      const v = await ensureValue(kind)
      if (!v) {
        toast.error(t("ui.userKeysSaveError"))
        return
      }
      writePersonalDeviceKey(window.localStorage, kind, v)
      window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid } }))
      toast.success(t("ui.keyReactivated", { provider: KIND_LABELS[kind] || kind }))
    } catch {
      toast.error(t("ui.userKeysConnError"))
    } finally {
      setDeactivatingKind(null)
    }
  }, [uuid, deactivatingKind, disabledKeys, status, values, ensureValue, t])

  if (!uuid || !isUserUnlocked(uuid)) return null

  const save = async () => {
    if (!uuid || busy) return
    const payload: Partial<Record<UserKeyKind, string>> = {}
    for (const kind of KINDS) {
      if (dirty[kind]) payload[kind] = values[kind].trim()
    }
    if (Object.keys(payload).length === 0) return
    setBusy(true)
    try {
      // Retry anti secret-stantio: senza, un secret marcio + password fresca
      // farebbe fallire il save con toast d'errore ingiusto.
      const res = await fetchWithUserAuthRetry(uuid, `/api/users/${uuid}/keys`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (res.status === 401) {
        setUnauthorized(true)
        toast.error(t("ui.userKeysAuthError"))
        return
      }
      if (res.status === 503) {
        toast.error(t("ui.userKeysEncryptionError"))
        return
      }
      if (!res.ok) {
        toast.error(t("ui.userKeysSaveError"))
        return
      }
      const data = await res.json().catch(() => null)
      if (data?.keys) {
        const next = { ...status, ...data.keys } as Record<UserKeyKind, boolean>
        setStatus(next)
        if (data.disabled && typeof data.disabled === "object") {
          setDisabledKeys((prev) => {
            const base = prev ?? { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
            const merged = { ...base }
            for (const kind of KINDS) {
              if (typeof data.disabled[kind] === "boolean") merged[kind] = data.disabled[kind]
            }
            return merged
          })
        }
        // I valori restano negli input dopo il save (occhio/copia devono
        // funzionare anche a chiave salvata: il server non li restituisce
        // mai). Si azzerano solo al refresh — da lì serve ridigitarli.
        setDirty({ tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false })
        // Riallinea lo status chiavi del context (gate ricerca/hero): senza,
        // resterebbe stantio fino al refresh e i poster non partirebbero.
        // Stesso idioma del cambio password in UserSpaceSection.
        window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid } }))
      }
      // Successful save = explicit re-entry (dirty fires on typing even when
      // the value is identical to the previous one): pin to the device with a
      // personal marker, or clear on deletion ("").
      for (const kind of Object.keys(payload) as UserKeyKind[]) {
        writePersonalDeviceKey(window.localStorage, kind, payload[kind] ?? "")
      }
      toast.success(t("ui.userKeysSaved"))
    } catch {
      toast.error(t("ui.userKeysConnError"))
    } finally {
      setBusy(false)
    }
  }

  const hasDirty = Object.values(dirty).some(Boolean)
  // Sblocco via secret salvato sul dispositivo oppure password di sessione
  // (unlock modal). Il secret si incolla solo nel modal, mai qui.
  const hasCredential = !!token.trim() || (!!uuid && !!getStoredUserPassword(uuid))

  const saveRow = KINDS.filter((kind) => dirty[kind]).at(-1) ?? editing
  return (
    <Group title={t("ui.userKeysTitle")} note={t("ui.userKeysDesc")}>
      {(unauthorized || !hasCredential) && <Notice>{t("ui.userKeysTokenHint")}</Notice>}
      {KINDS.map((kind) => {
        const label = KIND_LABELS[kind]
        const saved = !!status?.[kind]
        const broken = saved && healthy !== null && !healthy[kind]
        const off = saved && !broken && !!disabledKeys?.[kind]
        const has = saved || !!values[kind]
        const open = editing === kind || dirty[kind] || (show[kind] && !!values[kind])
        const rowBusy = verifyingKind === kind || deactivatingKind === kind || revealingKind === kind
        return (
          <KeyLine
            key={kind}
            kind={kind}
            label={label}
            inputId={`${idBase}-${kind}-key`}
            saved={saved}
            state={broken ? t("ui.userKeysNeedsReset") : off ? t("ui.userKeysDisabled") : undefined}
            open={open}
            onOpen={() => setEditing(kind)}
            onCancel={() => {
              setEditing(null)
              setShow((prev) => ({ ...prev, [kind]: false }))
              if (!dirty[kind]) return
              setValues((prev) => ({ ...prev, [kind]: "" }))
              setDirty((prev) => ({ ...prev, [kind]: false }))
            }}
            hasVerify={has}
            actions={has && (
              <>
                <IconButton
                  label={`${t(show[kind] ? "ui.hideKey" : "ui.showKey")} ${label}`}
                  busy={revealingKind === kind}
                  disabled={revealingKind === kind}
                  onClick={() => {
                    if (values[kind] || !saved) toggleShow(kind)
                    else void ensureValue(kind)
                  }}
                >
                  {show[kind] ? <EyeOff /> : <Eye />}
                </IconButton>
                <IconButton
                  label={`${t("ui.settingsCopy")} ${label}`}
                  disabled={revealingKind === kind}
                  onClick={() => {
                    void (async () => {
                      const v = values[kind] || (await ensureValue(kind))
                      if (v) void copyValue(kind, v)
                    })()
                  }}
                >
                  {copiedKind === kind ? <Check className="tick-draw" /> : <Copy />}
                </IconButton>
                <IconButton
                  label={`${t("ui.verifyKey")} ${label}`}
                  busy={verifyingKind === kind}
                  disabled={rowBusy}
                  onClick={() => void verifyKey(kind)}
                >
                  {verifiedKind === kind ? <Check /> : <ShieldCheck />}
                </IconButton>
                <IconButton
                  label={`${t(off ? "ui.activateKey" : "ui.deactivateKey")} ${label}`}
                  busy={deactivatingKind === kind}
                  disabled={rowBusy || !hasCredential}
                  onClick={() => void toggleKeyEnabled(kind)}
                >
                  {off ? <Power /> : <PowerOff />}
                </IconButton>
              </>
            )}
            value={values[kind]}
            shown={show[kind]}
            // An emptied field deletes the saved key on Save: say so while it is empty.
            placeholder={t(saved && dirty[kind] ? "ui.userKeysUnset" : "ui.instanceKeysPlaceholder")}
            onChange={(v) => {
              setEditing(kind)
              setValues((prev) => ({ ...prev, [kind]: v }))
              setDirty((prev) => ({ ...prev, [kind]: true }))
            }}
            onVerify={() => void verifyKey(kind)}
            verifying={verifyingKind === kind}
            verified={verifiedKind === kind}
            onErase={saved && !(dirty[kind] && !values[kind]) ? () => {
              setEditing(kind)
              setValues((prev) => ({ ...prev, [kind]: "" }))
              setDirty((prev) => ({ ...prev, [kind]: true }))
            } : undefined}
            save={saveRow === kind ? { busy, disabled: !hasDirty || busy || !hasCredential, onSave: () => void save().then(() => setEditing(null)) } : undefined}
          />
        )
      })}
    </Group>
  )
}
