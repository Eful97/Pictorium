"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { adminAuthHeaders } from "@/lib/admin-token"
import { AdminUnlockCard } from "@/components/AdminUnlockCard"
import { Toggle } from "@/components/Toggle"
import { Group, LINK_BUTTON, PRIMARY_BUTTON, Row, SOFT_BUTTON, SecretField } from "@/components/settings/SettingsRows"

/** Scheda Sicurezza (token admin di sessione + PIN). Estratta da DataPanel: stato e fetch propri. */
export function SecurityPanel({ active, multiUserOn, onPinStatus }: {
  active: boolean
  multiUserOn: boolean | null
  onPinStatus?: (hasPin: boolean) => void
}) {
  const { t } = useT()
  const [pinBusy, setPinBusy] = useState(false)
  const [pinConfig, setPinConfig] = useState<{ hasPin: boolean } | null>(null)
  const [pinModalMode, setPinModalMode] = useState<"set" | "remove" | null>(null)
  const [curPinInput, setCurPinInput] = useState("")
  const [newPinInput, setNewPinInput] = useState("")
  // Presenza di ADMIN_TOKEN sul server (da GET /api/auth/pin): la card Token
  // admin (AdminUnlockCard condivisa con /status) si mostra solo quando serve
  // davvero. null = ancora ignoto: si mostra come oggi (fail-open display,
  // mai togliere UI su rete lenta).
  const [adminTokenConfigured, setAdminTokenConfigured] = useState<boolean | null>(null)

  const hasPinNow = pinConfig?.hasPin
  useEffect(() => {
    if (hasPinNow !== undefined) onPinStatus?.(hasPinNow)
  }, [hasPinNow, onPinStatus])

  const refreshPin = () => {
    fetch("/api/auth/pin")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.hasPin === "boolean") setPinConfig(data)
        if (data && typeof data.hasAdminToken === "boolean") setAdminTokenConfigured(data.hasAdminToken)
      })
      .catch(() => null)
  }
  useEffect(() => {
    refreshPin()
  }, [])

  const savePin = async () => {
    // Mirror di pin-auth.ts (server autorità): cifre → min 6,
    // password → min 8, max 128 (cap dell'input).
    const value = newPinInput.trim()
    const minLength = /^[0-9]+$/.test(value) ? 6 : 8
    if (value.length < minLength) {
      toast.error(t("ui.setupPinMinDigits"))
      return
    }
    setPinBusy(true)
    try {
      const res = await fetch("/api/auth/pin", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...adminAuthHeaders() },
        body: JSON.stringify({ currentPin: curPinInput, newPin: value }),
      })
      if (res.ok) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
        }
        toast.success(t("ui.pinSavedSuccess"))
        setPinModalMode(null)
        refreshPin()
      } else {
        const err = await res.json().catch(() => ({}))
        const localized =
          err.code === "pin_locked"
            ? t("ui.pinLockLocked", { n: Math.max(1, Math.ceil((Number(err.retryAfter) || 60) / 60)) })
            : err.code === "pin_current_wrong"
            ? t("ui.pinLockWrong")
            : err.code === "pin_too_short"
              ? t("ui.setupPinMinDigits")
              : null
        toast.error(localized ?? err.error ?? t("ui.pinSaveError"))
      }
    } catch {
      toast.error(t("ui.pinConnError"))
    } finally {
      setPinBusy(false)
    }
  }

  const removePin = async () => {
    setPinBusy(true)
    try {
      const res = await fetch("/api/auth/pin", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...adminAuthHeaders() },
        body: JSON.stringify({ currentPin: curPinInput }),
      })
      if (res.ok) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: false } }))
        }
        toast.success(t("ui.pinRemovedSuccess"))
        setPinModalMode(null)
        refreshPin()
      } else {
        const err = await res.json().catch(() => ({}))
        const localized = err.code === "pin_locked"
          ? t("ui.pinLockLocked", { n: Math.max(1, Math.ceil((Number(err.retryAfter) || 60) / 60)) })
          : err.code === "pin_current_wrong" ? t("ui.pinLockWrong") : null
        toast.error(localized ?? err.error ?? t("ui.pinLockWrong"))
      }
    } catch {
      toast.error(t("ui.pinConnError"))
    } finally {
      setPinBusy(false)
    }
  }

  const hasPin = pinConfig?.hasPin === true
  const openForm = (mode: "set" | "remove") => {
    setCurPinInput("")
    setNewPinInput("")
    setPinModalMode(mode)
  }
  const field = { type: "password", maxLength: 128, className: "w-full max-w-xs" } as const
  return (
    <div hidden={!active}>
      {multiUserOn !== true && (
        <Group>
          <Row
            label={t("ui.pinSecurityTitle")}
            hint={t("ui.pinSecurityDesc")}
            below={pinModalMode !== null && (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void (pinModalMode === "set" ? savePin() : removePin())
                }}
              >
                {(hasPin || pinModalMode === "remove") && (
                  <label className="block text-[13px] text-muted">
                    <span className="mb-1.5 block">{t(pinModalMode === "remove" ? "ui.pinRemoveConfirmLabel" : "ui.pinCurrentLabel")}</span>
                    <SecretField {...field} value={curPinInput} onChange={(e) => setCurPinInput(e.target.value)} />
                  </label>
                )}
                {pinModalMode === "set" && (
                  <label className="block text-[13px] text-muted">
                    <span className="mb-1.5 block">{t("ui.pinNewLabel")}</span>
                    <SecretField {...field} value={newPinInput} onChange={(e) => setNewPinInput(e.target.value)} />
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    className={PRIMARY_BUTTON}
                    disabled={pinBusy || (pinModalMode === "set"
                      ? newPinInput.trim().length < 6 || (hasPin && !curPinInput.trim())
                      : !curPinInput.trim())}
                  >
                    {pinBusy ? t("ui.saving") : t(pinModalMode === "remove" ? "ui.pinConfirmRemove" : hasPin ? "ui.pinChange" : "ui.pinConfigure")}
                  </button>
                  <button type="button" className={SOFT_BUTTON} disabled={pinBusy} onClick={() => setPinModalMode(null)}>
                    {t("ui.cancel")}
                  </button>
                </div>
              </form>
            )}
          >
            {hasPin && pinModalMode === null && (
              <button type="button" className={LINK_BUTTON} onClick={() => openForm("set")}>{t("ui.pinChange")}</button>
            )}
            <Toggle
              label={t("ui.pinSecurityTitle")}
              // On while a new PIN is being typed, off while it is being removed: Cancel puts it back.
              value={pinModalMode === null ? hasPin : pinModalMode === "set"}
              disabled={pinConfig === null || pinBusy}
              onChange={(on) => (on === hasPin ? setPinModalMode(null) : openForm(on ? "set" : "remove"))}
            />
          </Row>
        </Group>
      )}
      {adminTokenConfigured !== false && <Group><AdminUnlockCard t={t} /></Group>}
    </div>
  )
}
