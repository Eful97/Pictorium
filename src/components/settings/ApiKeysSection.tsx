"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { Loader2 } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePSelector } from "@/lib/context"
import { adminAuthHeaders } from "@/lib/admin-token"
import { copyText } from "@/lib/clipboard"
import { KeyLine } from "@/components/settings/KeyLine"
import { Group, LINK_BUTTON, Notice } from "@/components/settings/SettingsRows"
import {
  DEVICE_KEY_KINDS,
  clearDeviceKey,
  isPersonalDeviceKey,
  readPersonalDeviceKey,
  writePersonalDeviceKey,
  type DeviceKeyKind,
} from "@/lib/device-keys"

/** Same wire kinds as the namespace store and `USER_KEY_KINDS` (server). */
type InstanceKeyKind = DeviceKeyKind

interface InstanceStatus {
  tmdb: boolean
  mdblist: boolean
  tvdb: boolean
  simkl: boolean
  fanart: boolean
  omdb: boolean
  disabled: Record<InstanceKeyKind, boolean>
  storage: "kv" | "file"
  writable: boolean
  decryptable: boolean
}

const KIND_LABELS: Record<InstanceKeyKind, string> = {
  tmdb: "TMDB",
  mdblist: "MDBList",
  tvdb: "TVDB",
  simkl: "Simkl Client ID",
  fanart: "Fanart.tv Project Key",
  omdb: "OMDb",
}

function emptyBooleans(): Record<InstanceKeyKind, boolean> {
  return { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
}

function emptyValues(): Record<InstanceKeyKind, string> {
  return { tmdb: "", mdblist: "", tvdb: "", simkl: "", fanart: "", omdb: "" }
}

function statusFrom(data: unknown): InstanceStatus | null {
  if (!data || typeof data !== "object") return null
  const d = data as Record<string, unknown>
  const off = (d.disabled && typeof d.disabled === "object" ? d.disabled : {}) as Record<string, unknown>
  const disabled = emptyBooleans()
  for (const kind of DEVICE_KEY_KINDS) disabled[kind] = off[kind] === true
  return {
    disabled,
    tmdb: d.tmdb === true,
    mdblist: d.mdblist === true,
    tvdb: d.tvdb === true,
    simkl: d.simkl === true,
    fanart: d.fanart === true,
    omdb: d.omdb === true,
    storage: d.storage === "kv" ? "kv" : "file",
    writable: d.writable === true,
    // Older/missing fields: fail open on the display only (never invents a
    // value). The save path still fails closed server-side.
    decryptable: d.decryptable !== false,
  }
}

/**
 * Instance-level API keys (single-user deployments, Settings → Data).
 *
 * Values are write-only by default: the server answers presence booleans plus
 * `{storage, writable, decryptable}`, and after a successful save the inputs
 * are cleared so no key stays in the DOM. A saved key can be shown again only
 * through the explicit per-row reveal (`POST /api/instance-keys/reveal`,
 * admin/PIN + same-origin): the value arrives in a JSON body, fills the input
 * once and marks it dirty for the normal Save path. Nothing is revealed
 * automatically (no fetch on mount, no value in the DOM before the click).
 *
 * Saves require an admin token or a valid PIN session (server-side
 * `checkAdminToken`, fail-closed); 401 and the 503 storage failure each get
 * their own explicit state instead of a generic error.
 */
export function ApiKeysSection({ multiUser, onSavedCount }: {
  multiUser: boolean | null
  onSavedCount?: (n: number) => void
}) {
  const { t } = useT()
  // The row whose field is open.
  const [editing, setEditing] = useState<InstanceKeyKind | null>(null)
  const idBase = useId()
  const refreshInstanceKeyPresence = usePSelector((v) => v.refreshInstanceKeyPresence)
  const [status, setStatus] = useState<InstanceStatus | null>(null)
  const [values, setValues] = useState<Record<InstanceKeyKind, string>>(emptyValues)
  const [dirty, setDirty] = useState<Record<InstanceKeyKind, boolean>>(emptyBooleans)
  const [show, setShow] = useState<Record<InstanceKeyKind, boolean>>(emptyBooleans)
  const [browserKeys, setBrowserKeys] = useState<Record<InstanceKeyKind, boolean>>(emptyBooleans)
  const [busy, setBusy] = useState(false)
  const [removingKind, setRemovingKind] = useState<InstanceKeyKind | null>(null)
  const [togglingKind, setTogglingKind] = useState<InstanceKeyKind | null>(null)
  const [verifyingKind, setVerifyingKind] = useState<InstanceKeyKind | null>(null)
  const [revealingKind, setRevealingKind] = useState<InstanceKeyKind | null>(null)
  const [verifiedKind, setVerifiedKind] = useState<InstanceKeyKind | null>(null)
  const [copiedKind, setCopiedKind] = useState<InstanceKeyKind | null>(null)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [unauthorized, setUnauthorized] = useState(false)
  const [saveBlocked, setSaveBlocked] = useState(false)
  const verifiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (verifiedTimerRef.current) clearTimeout(verifiedTimerRef.current)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
  }, [])

  const readBrowserProvenance = useCallback(() => {
    const next = emptyBooleans()
    try {
      for (const kind of DEVICE_KEY_KINDS) next[kind] = isPersonalDeviceKey(window.localStorage, kind)
    } catch {
      /* storage unavailable: everything stays absent */
    }
    setBrowserKeys(next)
  }, [])

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/instance-keys", { cache: "no-store" })
      if (!res.ok) return
      const next = statusFrom(await res.json().catch(() => null))
      if (next) setStatus(next)
    } catch {
      /* keep the last known presence: the section stays usable */
    }
  }, [])

  useEffect(() => {
    if (multiUser === true) return
    readBrowserProvenance()
    void loadStatus()
  }, [multiUser, readBrowserProvenance, loadStatus])

  useEffect(() => {
    if (status) onSavedCount?.(DEVICE_KEY_KINDS.filter((kind) => status[kind]).length)
  }, [status, onSavedCount])

  const applyStatus = useCallback((data: unknown) => {
    const next = statusFrom(data)
    if (next) setStatus(next)
  }, [])

  const sendPatch = useCallback(async (body: Partial<Record<InstanceKeyKind, string | { disabled: boolean }>>): Promise<Response | null> => {
    try {
      return await fetch("/api/instance-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...adminAuthHeaders() },
        body: JSON.stringify(body),
      })
    } catch {
      toast.error(t("ui.userKeysConnError"))
      return null
    }
  }, [t])

  const savableKinds = DEVICE_KEY_KINDS.filter((kind) => dirty[kind] && values[kind].trim().length > 0)
  const anyBrowser = DEVICE_KEY_KINDS.some((kind) => browserKeys[kind])

  const save = async () => {
    if (busy || savableKinds.length === 0) return
    setBusy(true)
    setUnauthorized(false)
    setSaveBlocked(false)
    const payload: Partial<Record<InstanceKeyKind, string>> = {}
    for (const kind of savableKinds) payload[kind] = values[kind].trim()
    const res = await sendPatch(payload)
    if (!res) {
      setBusy(false)
      return
    }
    if (res.status === 401) {
      setUnauthorized(true)
      toast.error(t("ui.userKeysAuthError"))
      setBusy(false)
      return
    }
    if (res.status === 503) {
      setSaveBlocked(true)
      setBusy(false)
      return
    }
    if (!res.ok) {
      toast.error(t("ui.userKeysSaveError"))
      setBusy(false)
      return
    }
    const data = await res.json().catch(() => null)
    applyStatus(data)
    // Values are write-only: never keep a saved secret in the DOM/state.
    setValues(emptyValues())
    setDirty(emptyBooleans())
    setShow(emptyBooleans())
    setEditing(null)
    toast.success(t("ui.userKeysSaved"))
    void refreshInstanceKeyPresence()
    setBusy(false)
  }

  const removeKey = async (kind: InstanceKeyKind) => {
    if (busy) return
    setBusy(true)
    setRemovingKind(kind)
    setUnauthorized(false)
    setSaveBlocked(false)
    const res = await sendPatch({ [kind]: "" })
    if (res) {
      if (res.status === 401) {
        setUnauthorized(true)
        toast.error(t("ui.userKeysAuthError"))
      } else if (res.status === 503) {
        setSaveBlocked(true)
      } else if (!res.ok) {
        toast.error(t("ui.userKeysSaveError"))
      } else {
        applyStatus(await res.json().catch(() => null))
        clearDeviceKey(window.localStorage, kind)
        setEditing(null)
        setValues((prev) => ({ ...prev, [kind]: "" }))
        setDirty((prev) => ({ ...prev, [kind]: false }))
        setShow((prev) => ({ ...prev, [kind]: false }))
        readBrowserProvenance()
        toast.success(t("ui.userKeysSaved"))
        void refreshInstanceKeyPresence()
      }
    }
    setRemovingKind(null)
    setBusy(false)
  }

  /** Soft-disable: the key stays on the server but is not used; same button brings it back. */
  const toggleKey = async (kind: InstanceKeyKind) => {
    if (busy || !status) return
    const off = !status.disabled[kind]
    setBusy(true)
    setTogglingKind(kind)
    setUnauthorized(false)
    setSaveBlocked(false)
    const res = await sendPatch({ [kind]: { disabled: off } })
    if (res) {
      if (res.status === 401) {
        setUnauthorized(true)
        toast.error(t("ui.userKeysAuthError"))
      } else if (res.status === 503) {
        setSaveBlocked(true)
      } else if (!res.ok) {
        toast.error(t("ui.userKeysSaveError"))
      } else {
        applyStatus(await res.json().catch(() => null))
        if (off) {
          // Otherwise the editor would keep using the device copy.
          clearDeviceKey(window.localStorage, kind)
          setValues((prev) => ({ ...prev, [kind]: "" }))
          setDirty((prev) => ({ ...prev, [kind]: false }))
          setShow((prev) => ({ ...prev, [kind]: false }))
        } else {
          const value = await ensureValue(kind)
          if (value) writePersonalDeviceKey(window.localStorage, kind, value)
        }
        toast.success(t(off ? "ui.keyDeactivated" : "ui.keyReactivated", { provider: KIND_LABELS[kind] }))
        readBrowserProvenance()
        void refreshInstanceKeyPresence()
      }
    }
    setTogglingKind(null)
    setBusy(false)
  }

  const testKey = async (kind: InstanceKeyKind) => {
    if (verifyingKind) return
    const key = values[kind].trim() || (await ensureValue(kind))
    if (!key) return
    setVerifyingKind(kind)
    try {
      const res = await fetch("/api/validate-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: kind, key }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.valid === true) {
        toast.success(t("ui.keyValid", { provider: KIND_LABELS[kind] }))
        setVerifiedKind(kind)
        if (verifiedTimerRef.current) clearTimeout(verifiedTimerRef.current)
        verifiedTimerRef.current = setTimeout(() => setVerifiedKind(null), 3000)
      } else {
        const description = typeof data?.message === "string" && data.message
          ? data.message
          : t("ui.userKeysConnError")
        toast.error(t("ui.keyInvalid", { provider: KIND_LABELS[kind] }), { description })
      }
    } catch {
      toast.error(t("ui.keyInvalid", { provider: KIND_LABELS[kind] }), { description: t("ui.userKeysConnError") })
    } finally {
      setVerifyingKind(null)
    }
  }

  /**
   * Explicit reveal of ONE stored key (never automatic: eye, copy, verify or
   * reactivate). The value arrives in a JSON body only and fills the input. 401 is
   * the same admin/PIN hint as the save path, a 404 means nothing is stored
   * (race with another tab/instance) and is reported as a reveal error.
   */
  const ensureValue = async (kind: InstanceKeyKind): Promise<string> => {
    if (values[kind]) return values[kind]
    if (revealingKind || !status?.[kind]) return ""
    setRevealingKind(kind)
    setUnauthorized(false)
    try {
      const res = await fetch("/api/instance-keys/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminAuthHeaders() },
        body: JSON.stringify({ kind }),
        cache: "no-store",
      })
      if (res.status === 401) {
        setUnauthorized(true)
        toast.error(t("ui.userKeysAuthError"))
        return ""
      }
      if (!res.ok) {
        toast.error(t("ui.instanceKeysRevealError"))
        return ""
      }
      const data = await res.json().catch(() => null)
      const value = typeof data?.value === "string" ? data.value : ""
      if (!value) {
        toast.error(t("ui.instanceKeysRevealError"))
        return ""
      }
      setValues((prev) => ({ ...prev, [kind]: value }))
      return value
    } catch {
      toast.error(t("ui.userKeysConnError"))
      return ""
    } finally {
      setRevealingKind(null)
    }
  }

  const copyKey = async (kind: InstanceKeyKind) => {
    const value = await ensureValue(kind)
    if (!value || !(await copyText(value))) return
    setCopiedKind(kind)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopiedKind(null), 2000)
  }

  const importFromBrowser = () => {
    if (busy) return
    const imported: Partial<Record<InstanceKeyKind, string>> = {}
    try {
      for (const kind of DEVICE_KEY_KINDS) {
        // Personal provenance only (device-keys marker): an instance value
        // copied to localStorage in the past is never re-imported.
        const value = readPersonalDeviceKey(window.localStorage, kind)
        if (value) imported[kind] = value
      }
    } catch {
      return
    }
    const kinds = Object.keys(imported) as InstanceKeyKind[]
    if (kinds.length === 0) return
    setValues((prev) => ({ ...prev, ...imported }))
    setDirty((prev) => {
      const next = { ...prev }
      for (const kind of kinds) next[kind] = true
      return next
    })
    toast.success(t("ui.instanceKeysImported"))
  }

  if (multiUser === true) {
    return <Notice data-testid="instance-keys-multiuser-off">{t("ui.instanceKeysMultiUserOff")}</Notice>
  }
  if (multiUser === null) {
    return (
      <div
        data-testid="instance-keys-loading"
        aria-busy="true"
        className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 flex items-center gap-2 text-[11px] text-muted"
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>{t("ui.loading")}</span>
      </div>
    )
  }

  const storageLabel = status
    ? status.storage === "kv"
      ? t("ui.instanceKeysStorageKv")
      : status.writable
        ? t("ui.instanceKeysStorageFile")
        : t("ui.instanceKeysStorageUnavailable")
    : null

  const saveRow = savableKinds.at(-1) ?? editing
  return (
    <div role="group" data-testid="instance-keys-section" aria-label={t("ui.configureKeys")}>
      {status && !status.writable && (
        <Notice role={saveBlocked ? "alert" : undefined} data-testid={saveBlocked ? "instance-keys-save-error" : "instance-keys-storage-hint"}>
          {t("ui.instanceKeysNotWritableHint")}
        </Notice>
      )}
      {status?.writable && saveBlocked && <Notice role="alert" data-testid="instance-keys-save-error">{t("ui.instanceKeysNotWritableHint")}</Notice>}
      {status && !status.decryptable && <Notice data-testid="instance-keys-decrypt-error">{t("ui.instanceKeysDecryptError")}</Notice>}
      {unauthorized && <Notice role="alert" data-testid="instance-keys-unauthorized">{t("ui.instanceKeysAuthHint")}</Notice>}
      <Group boxed note={<>{t("ui.settingsKeysHint")}{storageLabel && <span data-testid="instance-keys-storage" className="block">{storageLabel}</span>}</>}>
        {DEVICE_KEY_KINDS.map((kind) => {
          const label = KIND_LABELS[kind]
          const saved = status?.[kind] === true
          const off = saved && status?.disabled[kind] === true
          const open = editing === kind || dirty[kind] || (show[kind] && !!values[kind])
          // A stored value the server cannot return: nothing to show, copy or test.
          const sealed = !values[kind] && (status?.writable !== true || !status.decryptable || unauthorized || revealingKind !== null)
          return (
            <KeyLine
              key={kind}
              kind={kind}
              label={label}
              inputId={`${idBase}-${kind}-key`}
              saved={saved}
              state={off ? t("ui.userKeysDisabled") : !saved && browserKeys[kind] ? t("ui.instanceKeysSourceBrowser") : undefined}
              open={open}
              onOpen={() => setEditing(kind)}
              onCancel={() => {
                setEditing(null)
                setValues((prev) => ({ ...prev, [kind]: "" }))
                setDirty((prev) => ({ ...prev, [kind]: false }))
                setShow((prev) => ({ ...prev, [kind]: false }))
              }}
              off={off}
              busy={removingKind === kind ? "remove" : togglingKind === kind ? "toggle" : verifyingKind === kind ? "verify" : revealingKind === kind ? "reveal" : null}
              locked={busy}
              sealed={sealed}
              copied={copiedKind === kind}
              onEye={() => {
                if (values[kind] || !saved) setShow((prev) => ({ ...prev, [kind]: !prev[kind] }))
                else void ensureValue(kind).then((v) => { if (v) setShow((prev) => ({ ...prev, [kind]: true })) })
              }}
              onCopy={() => void copyKey(kind)}
              onToggle={() => void toggleKey(kind)}
              onRemove={() => void removeKey(kind)}
              value={values[kind]}
              shown={show[kind]}
              placeholder={t("ui.instanceKeysPlaceholder")}
              onChange={(v) => {
                setEditing(kind)
                setValues((prev) => ({ ...prev, [kind]: v }))
                setDirty((prev) => ({ ...prev, [kind]: v.trim().length > 0 }))
              }}
              onVerify={() => void testKey(kind)}
              verified={verifiedKind === kind}
              save={saveRow === kind
                ? { busy, disabled: busy || savableKinds.length === 0, onSave: () => void save(), testId: "instance-keys-save" }
                : undefined}
            />
          )
        })}
      </Group>
      {anyBrowser && (
        <button type="button" data-testid="instance-keys-import-browser" className={LINK_BUTTON} disabled={busy} onClick={importFromBrowser}>
          {t("ui.instanceKeysImportBrowser")}
        </button>
      )}
    </div>
  )
}
