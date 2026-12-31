"use client"

import { useState, type ReactNode } from "react"
import { Check, Copy, Eye, EyeOff, Power, PowerOff, ShieldCheck, Trash2 } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import type { DeviceKeyKind } from "@/lib/device-keys"
import { DANGER_LINK, IconButton, PRIMARY_BUTTON, SOFT_BUTTON, SecretField } from "@/components/settings/SettingsRows"

const PURPOSE: Record<DeviceKeyKind, string> = {
  tmdb: "ui.settingsKeyTmdb",
  mdblist: "ui.settingsKeyMdblist",
  tvdb: "ui.settingsKeyTvdb",
  simkl: "ui.settingsKeySimkl",
  fanart: "ui.settingsKeyFanart",
  omdb: "ui.settingsKeyOmdb",
}

/** One API key: what it is for and its state. To add, change or show it, the field takes the name's place in the same row. */
export function KeyLine({
  kind, label, inputId, state, saved, open, onOpen, onCancel, value, shown, placeholder, onChange, save,
  off, busy, locked, sealed, copied, verified, onEye, onCopy, onVerify, onToggle, onRemove,
}: {
  kind: DeviceKeyKind
  label: string
  inputId: string
  state?: ReactNode
  saved: boolean
  open: boolean
  onOpen: () => void
  onCancel: () => void
  value: string
  shown: boolean
  placeholder: string
  onChange: (v: string) => void
  /** The Save button sits on one open row only: it saves every key typed so far. */
  save?: { busy: boolean; disabled: boolean; onSave: () => void; testId?: string }
  /** Saved but switched off. */
  off: boolean
  /** The action running on this row. */
  busy: "reveal" | "verify" | "toggle" | "remove" | null
  /** Every action is unavailable. */
  locked: boolean
  /** The stored value cannot be read back: nothing to show, copy or test. */
  sealed?: boolean
  copied: boolean
  verified: boolean
  onEye: () => void
  onCopy: () => void
  onVerify: () => void
  onToggle: () => void
  onRemove: () => void
}) {
  const { t } = useT()
  const blocked = locked || busy !== null
  const [confirming, setConfirming] = useState(false)
  // One definition of the buttons for both kinds of space.
  const actions = (saved || !!value) && (
    <>
      <IconButton label={`${t(shown ? "ui.hideKey" : "ui.showKey")} ${label}`} busy={busy === "reveal"} disabled={blocked || sealed} onClick={onEye}>
        {shown ? <EyeOff /> : <Eye />}
      </IconButton>
      <IconButton label={`${t("ui.settingsCopy")} ${label}`} disabled={blocked || sealed} onClick={onCopy}>
        {copied ? <Check className="tick-draw" /> : <Copy />}
      </IconButton>
      <IconButton label={`${t("ui.verifyKey")} ${label}`} busy={busy === "verify"} disabled={blocked || sealed} onClick={onVerify}>
        {verified ? <Check className="tick-draw" /> : <ShieldCheck />}
      </IconButton>
      <IconButton label={`${t(off ? "ui.activateKey" : "ui.deactivateKey")} ${label}`} busy={busy === "toggle"} disabled={blocked || !saved} onClick={onToggle}>
        {off ? <Power /> : <PowerOff />}
      </IconButton>
    </>
  )
  const active = saved && !state
  return (
    <div className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-xl bg-[#221f1b] px-2" title={label} aria-hidden="true">
          <RatingSourceIcon id={kind} className="h-5 w-auto max-w-full object-contain" />
        </span>
        <div className="min-w-0 flex-1 basis-40">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-foreground">{label}</span>
            <span className={`rounded-lg px-2 py-0.5 text-[11px] first-letter:uppercase ${active ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" : "bg-surface2 text-muted"}`}>
              {state ?? t(saved ? "ui.userKeysSet" : "ui.userKeysUnset")}
            </span>
          </div>
          <p className="mt-0.5 text-[13px] leading-snug text-muted">{t(PURPOSE[kind])}</p>
        </div>
        <div className="ms-auto flex items-center gap-2">
          {(actions || open) && (
            <div className="flex rounded-xl bg-surface2/60">
              {actions || (
                <IconButton label={`${t("ui.verifyKey")} ${label}`} disabled onClick={onVerify}>
                  <ShieldCheck />
                </IconButton>
              )}
            </div>
          )}
          {!saved && !open && (
            <button type="button" className={SOFT_BUTTON} onClick={onOpen} aria-label={`${t("ui.customPosterAdd")} ${label}`}>
              {t("ui.customPosterAdd")}
            </button>
          )}
          {saved && (
            <span className="[&>button]:text-danger">
              <IconButton label={`${t("ui.remove")} ${label}`} busy={busy === "remove"} disabled={blocked} aria-expanded={confirming} onClick={() => setConfirming((v) => !v)}>
                <Trash2 />
              </IconButton>
            </span>
          )}
        </div>
      </div>
      {confirming && saved && (
        <div role="alert" className="mt-2.5 flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          <p className="me-auto text-[13px] text-foreground">{t("ui.keyRemoveConfirm", { provider: label })}</p>
          <button type="button" className={SOFT_BUTTON} onClick={() => setConfirming(false)}>{t("ui.cancel")}</button>
          <button type="button" className={DANGER_LINK} disabled={blocked} onClick={() => { setConfirming(false); onRemove() }}>{t("ui.remove")}</button>
        </div>
      )}
      {open && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="sr-only">{label}</label>
          <SecretField
            id={inputId}
            type={shown ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="!min-h-10 flex-1 basis-full !px-2.5 !text-[12px] sm:basis-0"
          />
          <button type="button" className={SOFT_BUTTON} onClick={onCancel} aria-label={`${t("ui.cancel")} ${label}`}>
            {t("ui.cancel")}
          </button>
          {save && (
            <button type="button" className={PRIMARY_BUTTON} data-testid={save.testId} disabled={save.disabled} onClick={save.onSave}>
              {t(save.busy ? "ui.saving" : "ui.save")}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
