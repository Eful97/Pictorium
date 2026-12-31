"use client"

import { createContext, useContext, useId, type InputHTMLAttributes, type ReactNode } from "react"
import { ChevronDown, Loader2 } from "lucide-react"

/**
 * True inside the settings panel: sections that also live elsewhere (guided
 * setup, catalog manager, status page) read it to pick their look. Only the
 * look: state, requests and guards are the same in both.
 */
export const SettingsRowsContext = createContext(false)
export const useSettingsRows = () => useContext(SettingsRowsContext)

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
const BUTTON = `inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`
export const PRIMARY_BUTTON = `${BUTTON} bg-accent-orange-strong text-white`
export const SOFT_BUTTON = `${BUTTON} bg-surface2 text-foreground hover:brightness-95`
const LINK = `inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`
export const LINK_BUTTON = `${LINK} text-accent-orange`
export const DANGER_LINK = `${LINK} text-danger`

/** Titled group of rows; the first one on a page usually has no title. */
export function Group({ title, action, note, boxed, children, ...rest }: {
  title?: string
  action?: ReactNode
  note?: ReactNode
  /** Rows inside a bordered card. */
  boxed?: boolean
  children?: ReactNode
  hidden?: boolean
  "data-testid"?: string
}) {
  const id = useId()
  return (
    <section aria-labelledby={title ? id : undefined} className="mt-7 first:mt-0" {...rest}>
      {(title || action) && (
        <div className="flex min-h-10 items-center justify-between gap-4">
          {title && <h4 id={id} className="text-[15px] font-semibold text-foreground">{title}</h4>}
          {action}
        </div>
      )}
      {note && <p className="pb-2 text-[13px] leading-relaxed text-muted">{note}</p>}
      <div className={`divide-y divide-border${boxed ? " rounded-xl border border-border px-3.5" : ""}`}>{children}</div>
    </section>
  )
}

/** One setting: name and hint on the left, its control on the right (below, when it does not fit). */
export function Row({ label, hint, media, children, below, htmlFor }: {
  label: ReactNode
  hint?: ReactNode
  media?: ReactNode
  children?: ReactNode
  /** Full-width content under the row (forms). */
  below?: ReactNode
  htmlFor?: string
}) {
  const Name = htmlFor ? "label" : "span"
  return (
    <div className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
          {media}
          <div className="min-w-0">
            <Name htmlFor={htmlFor} className="block text-sm font-medium text-foreground">{label}</Name>
            {hint && <p className="mt-0.5 text-[13px] leading-snug text-muted">{hint}</p>}
          </div>
        </div>
        {children && <div className={`flex max-w-full shrink-0 items-center gap-2 ${media ? "max-sm:ps-14" : ""}`}>{children}</div>}
      </div>
      {below && <div className="pt-3">{below}</div>}
    </div>
  )
}

export function RowSelect({ label, value, onChange, children }: {
  label: string
  value: string
  onChange: (v: string) => void
  children: ReactNode
}) {
  return (
    <span className="relative inline-flex max-w-full">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`settings-row-select min-h-10 max-w-[260px] cursor-pointer appearance-none truncate rounded-xl bg-surface2 py-2 pe-9 ps-3.5 text-[13px] font-semibold text-foreground ${FOCUS}`}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
    </span>
  )
}

/** Side-by-side choices. Each one tells whether it is on, so it also fits choices that combine. */
export function Choices({ label, options }: {
  label: string
  options: ReadonlyArray<{ id: string; name: ReactNode; active: boolean; disabled?: boolean; onPick: () => void }>
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.active}
          disabled={o.disabled}
          onClick={o.onPick}
          className={`min-h-10 cursor-pointer rounded-xl px-3.5 text-[13px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS} ${
            o.active ? "bg-foreground text-surface" : "bg-surface2 text-foreground"
          }`}
        >
          {o.name}
        </button>
      ))}
    </div>
  )
}

export function IconButton({ label, busy, children, ...rest }: {
  label: string
  busy?: boolean
  disabled?: boolean
  onClick: () => void
  "aria-expanded"?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted transition hover:bg-surface2 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 [&>svg]:h-[18px] [&>svg]:w-[18px] ${FOCUS}`}
      {...rest}
    >
      {busy ? <Loader2 className="animate-spin" /> : children}
    </button>
  )
}

/** Text field for keys, codes and passwords: always left to right. */
export function SecretField({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      dir="ltr"
      className={`settings-row-field min-h-11 min-w-0 rounded-xl bg-surface2 px-3.5 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted ${FOCUS} ${className}`}
      {...rest}
    />
  )
}

/** Something the user should read before going on. */
export function Notice({ children, ...rest }: { children: ReactNode; role?: "alert" | "note" | "status"; "data-testid"?: string }) {
  return (
    <p className="mb-3 rounded-xl bg-surface2 px-4 py-3 text-[13px] leading-relaxed text-foreground" {...rest}>
      {children}
    </p>
  )
}
