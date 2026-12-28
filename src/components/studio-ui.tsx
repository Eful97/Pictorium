import type { ReactNode } from "react"

/** Shared chrome of the "Add catalog" panels, so the four sections look alike. */

export const studioField =
  "w-full px-3 py-2.5 rounded-xl bg-surface2 border border-white/10 text-sm text-foreground placeholder-zinc-500 focus:outline-none focus:border-accent-orange transition-colors"

export const studioLabel = "block text-xs font-semibold text-zinc-300 mb-1.5"

export const studioPill = (on: boolean) =>
  `inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
    on
      ? "bg-accent-orange/20 border-accent-orange/60 text-foreground"
      : "bg-surface2/60 border-white/10 text-zinc-300 hover:border-white/25"
  }`

export function PanelHeader({ title, sub, id }: { title: string; sub?: string; id?: string }) {
  return (
    <header className="mb-4">
      <h3 className="text-base font-bold text-foreground">{title}</h3>
      {sub && <p id={id} className="text-xs text-muted mt-1">{sub}</p>}
    </header>
  )
}

/** Sticks to the bottom of the dialog while the panel scrolls (panels sit in a p-5 box). */
export function PanelFooter({ info, children }: { info?: ReactNode; children: ReactNode }) {
  return (
    <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-white/10 bg-surface">
      <div className="text-xs font-semibold text-zinc-300">{info}</div>
      {children}
    </div>
  )
}

export const studioSubmit =
  "flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent-orange text-white text-sm font-semibold hover:bg-accent-orange/90 active:scale-95 transition shadow-md disabled:opacity-40 disabled:active:scale-100"
