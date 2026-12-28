"use client"

import type { ReactNode } from "react"
import { Check, ShieldCheck, Trash2 } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import type { DeviceKeyKind } from "@/lib/device-keys"
import { IconButton, LINK_BUTTON, PRIMARY_BUTTON, Row, SecretField } from "@/components/settings/SettingsRows"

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
  kind, label, inputId, state, saved, open, onOpen, onCancel, actions, value, shown, placeholder, onChange, onVerify, verifying, verified, onErase, save, hasVerify = false,
}: {
  kind: DeviceKeyKind
  label: string
  inputId: string
  state?: ReactNode
  saved: boolean
  open: boolean
  onOpen: () => void
  onCancel: () => void
  /** Icon buttons, always reachable. */
  actions: ReactNode
  value: string
  shown: boolean
  placeholder: string
  onChange: (v: string) => void
  onVerify: () => void
  verifying: boolean
  verified: boolean
  /** Empties the saved key; nothing is deleted until Save. */
  onErase?: () => void
  /** The Save button sits on one open row only: it saves every key typed so far. */
  save?: { busy: boolean; disabled: boolean; onSave: () => void; testId?: string }
  /** `actions` already has a verify button. */
  hasVerify?: boolean
}) {
  const { t } = useT()
  const media = (
    <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-xl bg-[#221f1b] px-2" title={label} aria-hidden="true">
      <RatingSourceIcon id={kind} className="h-5 w-auto max-w-full object-contain" />
    </span>
  )
  const toggle = (
    <button
      type="button"
      className={LINK_BUTTON}
      onClick={open ? onCancel : onOpen}
      aria-label={`${t(open ? "ui.cancel" : saved ? "ui.orderingEdit" : "ui.customPosterAdd")} ${label}`}
    >
      {t(open ? "ui.cancel" : saved ? "ui.orderingEdit" : "ui.customPosterAdd")}
    </button>
  )
  // Stesso blocco a destra da chiusa e da aperta: le icone non si spostano.
  const end = <span className="flex min-w-[4.5rem] justify-end">{toggle}</span>
  if (open) {
    return (
      <div className="py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="me-1">{media}</div>
          <label htmlFor={inputId} className="sr-only">{label}</label>
          <SecretField
            id={inputId}
            type={shown ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="!min-h-10 flex-1 basis-full !px-2.5 !text-[11px] sm:basis-0"
          />
          <div className="ms-auto flex items-center gap-2">
            {!hasVerify && (
              <IconButton label={`${t("ui.verifyKey")} ${label}`} busy={verifying} disabled={!value.trim() || verifying} onClick={onVerify}>
                {verified ? <Check /> : <ShieldCheck />}
              </IconButton>
            )}
            {onErase && (
              <IconButton label={`${t("ui.remove")} ${label}`} onClick={onErase}>
                <Trash2 />
              </IconButton>
            )}
            {save && (
              <button type="button" className={PRIMARY_BUTTON} data-testid={save.testId} disabled={save.disabled} onClick={save.onSave}>
                {t(save.busy ? "ui.saving" : "ui.save")}
              </button>
            )}
            {actions}
            {end}
          </div>
        </div>
        {state && <p className="mt-1.5 text-[13px] text-muted">{state}</p>}
      </div>
    )
  }
  return (
    <Row
      label={label}
      hint={<>{t(PURPOSE[kind])}{state && <span className="block">{state}</span>}</>}
      media={media}
    >
      {saved && <span aria-hidden="true" className="tracking-widest text-muted max-sm:hidden">••••••••</span>}
      {actions}
      {end}
    </Row>
  )
}
