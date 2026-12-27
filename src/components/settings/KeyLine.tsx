"use client"

import type { ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import type { DeviceKeyKind } from "@/lib/device-keys"
import { DANGER_LINK, LINK_BUTTON, PRIMARY_BUTTON, Row, SOFT_BUTTON, SecretField } from "@/components/settings/SettingsRows"

const PURPOSE: Record<DeviceKeyKind, string> = {
  tmdb: "ui.settingsKeyTmdb",
  mdblist: "ui.settingsKeyMdblist",
  tvdb: "ui.settingsKeyTvdb",
  simkl: "ui.settingsKeySimkl",
  fanart: "ui.settingsKeyFanart",
  omdb: "ui.settingsKeyOmdb",
}

/** One API key: what it is for and its state; the field opens only to add, change or show it. */
export function KeyLine({
  kind, label, inputId, state, saved, open, onOpen, onCancel, actions, value, shown, placeholder, onChange, onVerify, verifying, verified, onErase, save,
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
}) {
  const { t } = useT()
  return (
    <Row
      htmlFor={open ? inputId : undefined}
      label={label}
      hint={<>{t(PURPOSE[kind])}{state && <span className="block">{state}</span>}</>}
      media={
        <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-xl bg-[#221f1b] px-2" aria-hidden="true">
          <RatingSourceIcon id={kind} className="h-5 w-auto max-w-full object-contain" />
        </span>
      }
      below={open && (
        <div className="flex flex-wrap gap-2">
          <SecretField
            id={inputId}
            type={shown ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full flex-1 basis-60"
          />
          <button type="button" className={SOFT_BUTTON} disabled={!value.trim() || verifying} onClick={onVerify} aria-label={`${t("ui.verifyKey")} ${label}`}>
            {verifying ? t("ui.loading") : verified ? `✓ ${t("ui.verifyKey")}` : t("ui.verifyKey")}
          </button>
          {onErase && (
            <button type="button" className={`${DANGER_LINK} px-2`} onClick={onErase} aria-label={`${t("ui.remove")} ${label}`}>
              {t("ui.remove")}
            </button>
          )}
          {save && (
            <button type="button" className={PRIMARY_BUTTON} data-testid={save.testId} disabled={save.disabled} onClick={save.onSave}>
              {t(save.busy ? "ui.saving" : "ui.save")}
            </button>
          )}
        </div>
      )}
    >
      {saved && !open && <span aria-hidden="true" className="tracking-widest text-muted max-sm:hidden">••••••••</span>}
      {actions}
      <button
        type="button"
        className={LINK_BUTTON}
        onClick={open ? onCancel : onOpen}
        aria-label={`${t(open ? "ui.cancel" : saved ? "ui.orderingEdit" : "ui.customPosterAdd")} ${label}`}
      >
        {t(open ? "ui.cancel" : saved ? "ui.orderingEdit" : "ui.customPosterAdd")}
      </button>
    </Row>
  )
}
