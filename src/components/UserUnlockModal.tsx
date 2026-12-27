"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { SpaceScene } from "@/components/space-home/SpaceScene"
import { ErrorLine, PasswordField, spaceAuthErrorText } from "@/components/space-home/SpaceFields"
import {
  loginSpace,
  resetPasswordWithRecoveryKey,
  verifyRecoveryKey,
  type SpaceAuthError,
} from "@/lib/space-auth"
import {
  currentPathUuid,
  isUserUnlocked,
  setStoredUserToken,
  USER_UNLOCK_EVENT,
  USER_UNLOCK_REQUEST_EVENT,
} from "@/lib/user-token"
import "@/components/space-home/space-home.css"

/**
 * Sblocco proprietario (multi-user): pagina a tutta pagina solo sui path
 * `/u/<uuid>`, stessa scena dell'ingresso (piano space-home, tappa 3).
 *
 * Contratto invariato:
 * - password o chiave di recupero verificate sul server, solo in memoria
 *   di sessione; a ogni refresh si ridigitano;
 * - recovery `#key=<secret>`: consumata in memoria e rimossa dall'URL al
 *   mount, sblocca subito senza schermata. Come oggi, quel percorso **non**
 *   verifica la chiave sul server prima di accettarla;
 * - hard gate senza dismiss: niente X, niente click fuori, niente pill
 *   ospite. L'unica uscita è verso l'ingresso («Non è il tuo spazio?»);
 * - riapertura su richiesta: `USER_UNLOCK_REQUEST_EVENT`;
 * - allo sblocco: `USER_UNLOCK_EVENT`.
 *
 * Comportamento nuovo rispetto alla vecchia finestra: mentre la pagina di
 * sblocco è aperta, l'app dietro è `inert` (prima lo era solo col PIN).
 */
export function UserUnlockModal() {
  const { t } = useT()
  const router = useRouter()
  const [uuid, setUuid] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [, setUnlockTick] = useState(0)
  const [mode, setMode] = useState<"password" | "secret" | "reset">("password")
  const [input, setInput] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [recoverySecret, setRecoverySecret] = useState("")
  const [showInput, setShowInput] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SpaceAuthError | null>(null)

  const unlock = useCallback((id: string) => {
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: id } }))
  }, [])

  useEffect(() => {
    const onUnlock = () => setUnlockTick((n) => n + 1)
    window.addEventListener(USER_UNLOCK_EVENT, onUnlock)
    return () => window.removeEventListener(USER_UNLOCK_EVENT, onUnlock)
  }, [])

  useEffect(() => {
    const onRequest = (e: Event) => {
      const detail = (e as CustomEvent<{ uuid?: string }>).detail
      const id = (typeof detail?.uuid === "string" && detail.uuid) || currentPathUuid()
      if (!id) return
      setUuid(id)
      if (isUserUnlocked(id)) return
      setMode("password")
      setOpen(true)
    }
    window.addEventListener(USER_UNLOCK_REQUEST_EVENT, onRequest)
    return () => window.removeEventListener(USER_UNLOCK_REQUEST_EVENT, onRequest)
  }, [])
  useEffect(() => {
    const syncUuid = () => {
      const id = currentPathUuid()
      setUuid((prev) => (prev === id ? prev : id))
    }
    window.addEventListener("popstate", syncUuid)
    return () => window.removeEventListener("popstate", syncUuid)
  }, [])

  const didInit = useRef(false)
  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    const id = currentPathUuid()
    setUuid(id)
    if (!id) return
    try {
      const hash = window.location.hash
      const m = hash.match(/(?:^#|&)key=([^&]+)/)
      if (m?.[1]) {
        const secret = decodeURIComponent(m[1]).trim()
        if (secret) {
          setStoredUserToken(id, secret)
          window.history.replaceState(null, "", window.location.pathname + window.location.search)
          unlock(id)
          toast.success(t("ui.userKeysSaved"))
          return
        }
      }
    } catch {
      /* URL/hash non disponibili */
    }
    if (isUserUnlocked(id)) return
    setOpen(true)
  }, [t, unlock])

  const fail = (e: SpaceAuthError) => setError(e)

  const savePassword = useCallback(async () => {
    if (!input || !uuid || busy) return
    setBusy(true)
    const res = await loginSpace(uuid, input)
    setBusy(false)
    if (!res.ok) {
      fail(res.error)
      return
    }
    setInput("")
    setError(null)
    setOpen(false)
    unlock(uuid)
    toast.success(t("ui.userKeysSaved"))
  }, [input, uuid, busy, t, unlock])

  const saveSecret = useCallback(async () => {
    const v = input.trim()
    if (!v || !uuid || busy) return
    setBusy(true)
    const res = await verifyRecoveryKey(uuid, v)
    setBusy(false)
    if (!res.ok) {
      fail(res.error)
      return
    }
    setRecoverySecret(v)
    setInput("")
    setError(null)
    setMode("reset")
  }, [input, uuid, busy])

  const finishReset = useCallback(
    async (defer: boolean) => {
      if (!uuid || busy) return
      if (defer) {
        setOpen(false)
        unlock(uuid)
        toast.success(t("ui.userKeysSaved"))
        return
      }
      if (newPassword.trim().length < 8) return
      setBusy(true)
      const res = await resetPasswordWithRecoveryKey(uuid, recoverySecret, newPassword)
      setBusy(false)
      if (!res.ok) {
        fail(res.error)
        return
      }
      setNewPassword("")
      setRecoverySecret("")
      setOpen(false)
      unlock(uuid)
      toast.success(t("ui.userKeysSaved"))
    },
    [uuid, busy, newPassword, recoverySecret, t, unlock],
  )

  if (!uuid) return null
  if (!open) return null

  const shortCode = `${uuid.slice(0, 8)}…${uuid.slice(-4)}`
  const errText =
    mode === "reset"
      ? spaceAuthErrorText(t, error, "create")
      : spaceAuthErrorText(t, error, mode === "secret" ? "recovery" : "password")

  return (
      <SpaceScene
        dialogLabel={t("ui.spaceEnterTitle")}
        footer={
          mode === "reset" ? (
            <div className="space-home-foot">
              <button type="button" className="space-home-b ghost" disabled={busy} onClick={() => void finishReset(true)}>
                {t("ui.spaceLater")}
              </button>
              <span className="sp" />
              <button
                type="submit"
                form="unlock-form"
                className="space-home-b primary"
                disabled={busy || newPassword.trim().length < 8}
              >
                {busy ? t("ui.saving") : t("ui.spaceSaveAndEnter")}
              </button>
            </div>
          ) : (
            <div className="space-home-foot">
              <button
                type="button"
                className="space-home-b ghost"
                onClick={() => {
                  // Solo verso l'ingresso: mai un'uscita dal blocco all'app.
                  router.push("/")
                }}
              >
                {t("ui.spaceNotYours")}
              </button>
              <span className="sp" />
              <button
                type="submit"
                form="unlock-form"
                className="space-home-b primary"
                disabled={!input || busy}
              >
                {busy ? t("ui.saving") : t("ui.spaceEntryEnter")}
              </button>
            </div>
          )
        }
      >
          <form
            id="unlock-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (mode === "password") void savePassword()
              else if (mode === "secret") void saveSecret()
              else void finishReset(false)
            }}
          >
            {mode === "reset" ? (
              <>
                <h1>{t("ui.spaceResetTitle")}</h1>
                <p className="space-home-sub">{t("ui.spaceResetSub")}</p>
                <PasswordField
                  id="unlock-new-password"
                  label={t("ui.spaceNewPasswordLabel")}
                  value={newPassword}
                  onChange={(v) => { setNewPassword(v); setError(null) }}
                  autoComplete="new-password"
                  show={showInput}
                  onToggleShow={() => setShowInput((s) => !s)}
                  autoFocus
                />
                <ErrorLine text={errText} hint={t("ui.spacePasswordHint")} />
              </>
            ) : (
              <>
                <h1>{mode === "secret" ? t("ui.spaceRecoveryTitle") : t("ui.spaceEnterTitle")}</h1>
                <p className="space-home-sub">
                  {mode === "secret" ? t("ui.spaceRecoverySub") : t("ui.spaceEnterSub")}
                </p>
                <input type="text" name="username" autoComplete="username" value={uuid} readOnly hidden aria-hidden="true" tabIndex={-1} />
                <PasswordField
                  id="unlock-credential"
                  label={mode === "secret" ? t("ui.userRecoveryKey") : t("ui.userUnlockPasswordLabel")}
                  value={input}
                  onChange={(v) => { setInput(v); setError(null) }}
                  autoComplete={mode === "secret" ? "off" : "current-password"}
                  show={showInput}
                  onToggleShow={() => setShowInput((s) => !s)}
                  autoFocus
                />
                <ErrorLine text={errText} hint={<>{t("ui.userSpaceUuidLabel")} <span dir="ltr">{shortCode}</span></>} />
                <button
                  type="button"
                  className="space-home-lnk"
                  onClick={() => { setMode((m) => (m === "password" ? "secret" : "password")); setInput(""); setShowInput(false); setError(null) }}
                >
                  {mode === "password" ? t("ui.spaceForgotPassword") : t("ui.spaceUsePassword")}
                </button>
              </>
            )}
          </form>
      </SpaceScene>
  )
}
