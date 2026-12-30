"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy, Download } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { copyText } from "@/lib/clipboard"
import { ELFHOSTED_URL, useElfHostedMenu } from "@/components/ElfHostedMenu"
import { SpaceLogo, SpaceScene } from "@/components/space-home/SpaceScene"
import { ErrorLine, PasswordField, spaceAuthErrorText } from "@/components/space-home/SpaceFields"
import {
  createSpace,
  downloadSpaceAccessFile,
  extractSpaceUuid,
  loginSpace,
  resetPasswordWithRecoveryKey,
  verifyRecoveryKey,
  type SpaceAuthError,
} from "@/lib/space-auth"
import { APP_VERSION } from "@/generated/app-version"
import { UI_LANGUAGES } from "@/lib/utils"
import { usePSelector } from "@/lib/context"
import { isUserUnlocked, USER_UNLOCK_EVENT } from "@/lib/user-token"
import "@/components/space-home/space-home.css"

type Step = "start" | "hi" | "new" | "keep" | "enter" | "reset"

/**
 * Ingresso a tutta pagina agli spazi personali (solo multi-user).
 * Sostituisce `ProfileGate`: stessa condizione (`useProfileGate` vive in
 * EditView), nuova scena. Le chiamate sono quelle condivise di
 * `lib/space-auth`; gli errori stanno sotto i campi, mai nei toast.
 */
export function SpaceEntry() {
  const { t } = useT()
  const router = useRouter()
  const [step, setStep] = useState<Step>("start")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SpaceAuthError | "incomplete" | "foreign" | null>(null)
  const [errorContext, setErrorContext] = useState<"password" | "recovery" | "create">("password")
  const [showPw, setShowPw] = useState(false)
  const [password, setPassword] = useState("")
  const [link, setLink] = useState("")
  const [credential, setCredential] = useState("")
  const [recovery, setRecovery] = useState(false)
  const [recoveryTarget, setRecoveryTarget] = useState<string | null>(null)
  const [recoverySecret, setRecoverySecret] = useState("")
  const [saved, setSaved] = useState<"download" | "copy" | null>(null)
  const [created, setCreated] = useState<{ uuid: string; secret: string } | null>(null)
  const [sessionSpace, setSessionSpace] = useState<string | null>(null)
  const [serviceState, setServiceState] = useState<"checking" | "ok" | "down">("checking")
  const elfHosted = useElfHostedMenu("desktop")
  const lang = usePSelector((v) => v.lang)
  const pickLang = usePSelector((v) => v.pickLang)

  const fail = (e: SpaceAuthError, ctx: "password" | "recovery" | "create") => {
    setError(e)
    setErrorContext(ctx)
  }
  const clearError = () => setError(null)

  // Spazio già sbloccato in sessione: la schermata «è pronto» senza ridigitare.
  const readSessionSpace = useCallback((): string | null => {
    let id: string | null = null
    try {
      id = window.sessionStorage?.getItem("pictorium_active_space")
    } catch {
      id = null
    }
    id = id?.trim().toLowerCase() || null
    if (!id || !/^[0-9a-f-]{1,36}$/.test(id)) return null
    return isUserUnlocked(id) ? id : null
  }, [])

  useEffect(() => {
    const id = readSessionSpace()
    if (id) {
      setSessionSpace(id)
      setStep("hi")
    }
    let last: string | null = null
    try {
      last = window.sessionStorage?.getItem("pictorium_active_space")
    } catch {
      last = null
    }
    const trimmed = last?.trim().toLowerCase() || null
    if (trimmed && /^[0-9a-f-]{1,36}$/.test(trimmed)) setLink((prev) => prev || trimmed)
    const resync = () => {
      const next = readSessionSpace()
      setSessionSpace(next)
      if (next) setStep((s) => (s === "start" ? "hi" : s))
    }
    window.addEventListener(USER_UNLOCK_EVENT, resync)
    window.addEventListener("popstate", resync)
    return () => {
      window.removeEventListener(USER_UNLOCK_EVENT, resync)
      window.removeEventListener("popstate", resync)
    }
  }, [readSessionSpace])

  // Stato servizi per il footer (stessa sonda della home: /api/status).
  useEffect(() => {
    let cancelled = false
    fetch("/api/status")
      .then((r) => {
        if (!cancelled) setServiceState(r.ok ? "ok" : "down")
      })
      .catch(() => {
        if (!cancelled) setServiceState("down")
      })
    return () => {
      cancelled = true
    }
  }, [])

  const go = (next: Step) => {
    setStep(next)
    clearError()
    setShowPw(false)
    if (next !== "keep" && next !== "reset") {
      setCredential("")
      setRecovery(false)
    }
    if (next !== "reset") setRecoverySecret("")
  }

  const openSpace = (uuid: string) => {
    router.push(`/u/${uuid}/configure`)
  }

  const submitCreate = async () => {
    if (busy || password.trim().length < 8) return
    setBusy(true)
    const res = await createSpace(password)
    setBusy(false)
    if (!res.ok) {
      fail(res.error, "create")
      return
    }
    setCreated(res.created)
    setPassword("")
    clearError()
    setSaved(null)
    setStep("keep")
  }

  const submitEnter = async () => {
    if (busy) return
    const extracted = extractSpaceUuid(link)
    if (extracted.incomplete || !extracted.uuid) {
      setError("incomplete")
      return
    }
    if (extracted.foreignHost) {
      setError("foreign")
      return
    }
    if (!credential) return
    setBusy(true)
    if (recovery) {
      const res = await verifyRecoveryKey(extracted.uuid, credential)
      setBusy(false)
      if (!res.ok) {
        fail(res.error, "recovery")
        return
      }
      setRecoveryTarget(extracted.uuid)
      setRecoverySecret(credential.trim())
      setCredential("")
      clearError()
      setStep("reset")
      return
    }
    const res = await loginSpace(extracted.uuid, credential)
    setBusy(false)
    if (!res.ok) {
      fail(res.error, "password")
      return
    }
    clearError()
    openSpace(extracted.uuid)
  }

  const submitReset = async (defer: boolean) => {
    if (busy || !recoveryTarget) return
    if (defer) {
      openSpace(recoveryTarget)
      return
    }
    if (password.trim().length < 8) return
    setBusy(true)
    const res = await resetPasswordWithRecoveryKey(recoveryTarget, recoverySecret, password)
    setBusy(false)
    if (!res.ok) {
      fail(res.error, "create")
      return
    }
    setPassword("")
    setRecoverySecret("")
    openSpace(recoveryTarget)
  }

  const authError = error === "incomplete" || error === "foreign" ? null : error
  const canEnter = link.trim().length > 0 && credential.length > 0 && !busy
  const entryFooter = (
    <footer className="space-home-entry-foot">
      <select aria-label={t("ui.chooseLanguage")} value={lang} onChange={(ev) => pickLang(ev.target.value)}>
        {UI_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </select>
      <a href="/status">
        <span className={`space-home-status-dot${serviceState === "ok" ? " ok" : serviceState === "down" ? " down" : ""}`} aria-hidden="true" />
        {t("ui.statusTitle")}
      </a>
      <a href="https://github.com/Eful97/Pictorium" target="_blank" rel="noreferrer">
        GitHub
      </a>
      <a href="https://discord.gg/sYfWyXYVUp" target="_blank" rel="noreferrer">
        Discord
      </a>
      {elfHosted.visible && (
        <a href={ELFHOSTED_URL} target="_blank" rel="noreferrer">
          {t("ui.hostedByElfhosted")}
        </a>
      )}
      <span dir="ltr">v{APP_VERSION}</span>
      <p className="space-home-cr">
        <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </a>{" "}
        <a href="https://www.imdb.com/" target="_blank" rel="noreferrer">
          Information courtesy of IMDb. Used with permission.
        </a>
      </p>
    </footer>
  )

  if (step === "start" || step === "hi") {
    return (
      <SpaceScene home footer={entryFooter}>
        <SpaceLogo />
        {step === "start" ? (
          <>
            <h1>{t("ui.spaceEntryTitle")}</h1>
            <p className="space-home-sub">{t("ui.spaceEntrySub")}</p>
            <div className="space-home-act">
              <button type="button" className="space-home-b light" onClick={() => go("new")}>
                {t("ui.spaceEntryCreate")}
              </button>
              <button type="button" className="space-home-b quiet" onClick={() => go("enter")}>
                {t("ui.spaceEntryHave")}
              </button>
            </div>
          </>
        ) : (
          <>
            <h1>{t("ui.spaceReadyTitle")}</h1>
            <p className="space-home-sub">{t("ui.spaceReadySub")}</p>
            <div className="space-home-act">
              <button
                type="button"
                className="space-home-b light"
                disabled={!sessionSpace}
                onClick={() => sessionSpace && openSpace(sessionSpace)}
              >
                {t("ui.spaceEntryEnter")}
              </button>
              <button type="button" className="space-home-b quiet" onClick={() => go("enter")}>
                {t("ui.spaceUseAnother")}
              </button>
            </div>
          </>
        )}
      </SpaceScene>
    )
  }

  const heading = (
    <>
      <h1>
        {step === "new" && t("ui.spaceNewTitle")}
        {step === "keep" && t("ui.spaceKeepTitle")}
        {step === "enter" && t("ui.spaceEnterTitle")}
        {step === "reset" && t("ui.spaceResetTitle")}
      </h1>
      <p className="space-home-sub">
        {step === "new" && t("ui.spaceNewSub")}
        {step === "keep" && t("ui.spaceKeepSub")}
        {step === "enter" && (recovery ? t("ui.spaceRecoverySub") : t("ui.spaceEnterSub"))}
        {step === "reset" && t("ui.spaceResetSub")}
      </p>
    </>
  )

  const form = (
    <form
      key={step}
      className="space-home-step"
      id="space-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (step === "new") void submitCreate()
        else if (step === "enter") void submitEnter()
        else if (step === "reset") void submitReset(false)
      }}
    >
      {heading}
      {step === "new" && (
        <>
          <PasswordField
            id="space-new-password"
            label={t("ui.spaceNewPasswordLabel")}
            value={password}
            onChange={(v) => { setPassword(v); clearError() }}
            autoComplete="new-password"
            show={showPw}
            onToggleShow={() => setShowPw((s) => !s)}
            autoFocus
          />
          <ErrorLine text={spaceAuthErrorText(t, authError, errorContext)} hint={t("ui.spacePasswordHint")} />
        </>
      )}
      {step === "enter" && (
        <>
          <label className="f" htmlFor="space-link">{t("ui.spaceLinkLabel")}</label>
          <input
            id="space-link"
            type="text"
            autoComplete="username"
            autoFocus
            dir="ltr"
            placeholder={t("ui.spaceLinkPlaceholder")}
            value={link}
            maxLength={512}
            onChange={(e) => { setLink(e.target.value); clearError() }}
          />
          <input type="text" name="username" autoComplete="username" value={extractSpaceUuid(link).uuid ?? ""} readOnly hidden aria-hidden="true" tabIndex={-1} />
          <PasswordField
            id="space-credential"
            label={recovery ? t("ui.userRecoveryKey") : t("ui.userUnlockPasswordLabel")}
            value={credential}
            onChange={(v) => { setCredential(v); clearError() }}
            autoComplete={recovery ? "off" : "current-password"}
            show={showPw}
            onToggleShow={() => setShowPw((s) => !s)}
          />
          <ErrorLine
            text={
              error === "incomplete"
                ? t("ui.spaceLinkIncomplete")
                : error === "foreign"
                  ? t("ui.spaceForeignHost")
                  : spaceAuthErrorText(t, error, errorContext)
            }
          />
          <button
            type="button"
            className="space-home-lnk"
            onClick={() => { setRecovery((r) => !r); setCredential(""); setShowPw(false); clearError() }}
          >
            {recovery ? t("ui.spaceUsePassword") : t("ui.spaceForgotPassword")}
          </button>
        </>
      )}
      {step === "reset" && (
        <>
          <PasswordField
            id="space-reset-password"
            label={t("ui.spaceNewPasswordLabel")}
            value={password}
            onChange={(v) => { setPassword(v); clearError() }}
            autoComplete="new-password"
            show={showPw}
            onToggleShow={() => setShowPw((s) => !s)}
            autoFocus
          />
          <ErrorLine text={spaceAuthErrorText(t, authError, errorContext)} hint={t("ui.spacePasswordHint")} />
        </>
      )}
      {step === "keep" && created && (
        <>
          <div className="space-home-keep">
            <div>
              <span>
                <b>{t("ui.spaceYourAddress")}</b>
                <code dir="ltr">{`${window.location.origin}/u/${created.uuid}`}</code>
              </span>
            </div>
            <div>
              <span>
                <b>{t("ui.userRecoveryKey")}</b>
                <code dir="ltr">{created.secret}</code>
              </span>
            </div>
          </div>
          <div className="space-home-save">
            <button
              type="button"
              className="space-home-b primary"
              onClick={() => {
                downloadSpaceAccessFile(`${window.location.origin}/u/${created.uuid}`, created.secret)
                setSaved("download")
              }}
            >
              <Download className="space-home-ic" aria-hidden="true" />
              {t("ui.spaceDownload")}
            </button>
            <button
              type="button"
              className="space-home-b quiet"
              onClick={() => {
                void copyText(`${window.location.origin}/u/${created.uuid}\n${created.secret}`).then((okCopy) => {
                  if (okCopy) setSaved("copy")
                })
              }}
            >
              {saved === "copy" ? <Check className="space-home-ic" aria-hidden="true" /> : <Copy className="space-home-ic" aria-hidden="true" />}
              {t("ui.spaceCopyAll")}
            </button>
          </div>
          <ErrorLine
            ok
            text={saved === "download" ? t("ui.spaceSavedDownload") : saved === "copy" ? t("ui.spaceSavedCopy") : ""}
            hint={t("ui.spaceKeepHint")}
          />
          <p className="space-home-msg">{t("ui.spaceExpiryNote")}</p>
        </>
      )}
    </form>
  )

  const foot =
    step === "keep" ? (
      <div className="space-home-foot">
        {!saved && created && (
          <button type="button" className="space-home-b ghost" onClick={() => openSpace(created.uuid)}>
            {t("ui.spaceEnterWithoutSaving")}
          </button>
        )}
        <span className="sp" />
        <button
          type="button"
          className="space-home-b primary"
          disabled={!saved || !created}
          onClick={() => created && openSpace(created.uuid)}
        >
          {t("ui.spaceEntryEnter")}
        </button>
      </div>
    ) : step === "reset" ? (
      <div className="space-home-foot">
        <button type="button" className="space-home-b ghost" disabled={busy} onClick={() => void submitReset(true)}>
          {t("ui.spaceLater")}
        </button>
        <span className="sp" />
        <button
          type="submit"
          form="space-form"
          className="space-home-b primary"
          disabled={busy || password.trim().length < 8}
        >
          {busy ? t("ui.saving") : t("ui.spaceSaveAndEnter")}
        </button>
      </div>
    ) : (
      <div className="space-home-foot">
        <button type="button" className="space-home-b ghost" onClick={() => go("start")}>
          {t("ui.spaceBack")}
        </button>
        <span className="sp" />
        <button
          type="submit"
          form="space-form"
          className="space-home-b primary"
          disabled={step === "new" ? busy || password.trim().length < 8 : !canEnter}
        >
          {busy
            ? t("ui.saving")
            : step === "new"
              ? t("ui.spaceCreateSpace")
              : t("ui.spaceEntryEnter")}
        </button>
      </div>
    )

  return (
    <SpaceScene footer={foot}>
      {form}
    </SpaceScene>
  )
}
