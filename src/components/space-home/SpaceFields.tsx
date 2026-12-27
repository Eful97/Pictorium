"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import type { SpaceAuthError } from "@/lib/space-auth"

/** Mappa un esito di `space-auth` sul testo sotto il campo (mai toast). */
export function spaceAuthErrorText(
  t: (key: string) => string,
  error: SpaceAuthError | null,
  context: "password" | "recovery" | "create",
): string {
  if (!error) return ""
  if (error === "ratelimit") return t("ui.spaceAuthRateLimited")
  if (error === "conn") return t("ui.userKeysConnError")
  if (error === "save") return t("ui.userKeysSaveError")
  return t(context === "recovery" ? "ui.spaceRecoveryInvalid" : "ui.spacePasswordWrong")
}

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete = "current-password",
  show,
  onToggleShow,
  autoFocus = false,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete?: "current-password" | "new-password" | "off"
  show: boolean
  onToggleShow: () => void
  autoFocus?: boolean
}) {
  const { t } = useT()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])
  return (
    <>
      <label className="f" htmlFor={id}>{label}</label>
      <div className="space-home-pw">
        <input
          ref={ref}
          id={id}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          maxLength={128}
          dir="ltr"
          placeholder="••••••••"
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={onToggleShow}
        >
          {show ? t("ui.spaceHide") : t("ui.spaceShow")}
        </button>
      </div>
    </>
  )
}

export function ErrorLine({ text, ok = false, hint }: { text: string; ok?: boolean; hint?: ReactNode }) {
  return (
    <p className={`space-home-msg${text ? (ok ? " is-ok" : " is-error") : ""}`} role="status">
      {text || hint}
    </p>
  )
}
