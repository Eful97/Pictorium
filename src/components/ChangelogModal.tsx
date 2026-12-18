"use client"

import { Sparkles, Wrench, X, Zap } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { Modal } from "@/components/ui/Modal"
import { CHANGELOG, type ChangelogItemType } from "@/data/changelog"
import { RECENT_CHANGES } from "@/generated/recent-changes"

const TYPE_STYLE: Record<ChangelogItemType, string> = {
  feature: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  perf: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  fix: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
}

const TYPE_LABEL_KEY: Record<ChangelogItemType, string> = {
  feature: "ui.changelogFeature",
  perf: "ui.changelogPerf",
  fix: "ui.changelogFix",
}

const TYPE_ICON: Record<ChangelogItemType, typeof Sparkles> = {
  feature: Sparkles,
  perf: Zap,
  fix: Wrench,
}

function TypeTag({ type, label }: { type: ChangelogItemType; label: string }) {
  const Icon = TYPE_ICON[type]
  return (
    <span
      className={`shrink-0 mt-px inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-px rounded-full border ${TYPE_STYLE[type]}`}
    >
      <Icon className="w-2.5 h-2.5" aria-hidden="true" />
      {label}
    </span>
  )
}

function Dot({ live }: { live?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute -left-6 top-1 h-[15px] w-[15px] rounded-full border-2 border-surface ${
        live ? "bg-accent-orange shadow-[0_0_0_4px_rgb(255_140_0/0.2)]" : "bg-zinc-600"
      }`}
    />
  )
}

interface Props {
  isOpen: boolean
  onClose: () => void
}

// I subject convenzionali dei commit sono minuscoli per convenzione — a video
// si presentano con l'iniziale maiuscola (solo presentazione, dati intatti).
function prettyAutoText(text: string): string {
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

export function ChangelogModal({ isOpen, onClose }: Props) {
  const { t } = useT()
  // Newest first: live auto entries on top, curated release history below.
  // Curated entries are written by scripts/write-changelog-release.mjs at
  // release time; with empty auto (no git) they are the whole list.
  const hasAuto = RECENT_CHANGES.length > 0

  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy="changelog-title">
      <div className="relative -mx-6 -mt-6 px-6 pt-6 pb-4 rounded-t-2xl overflow-hidden border-b border-white/5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -left-10 h-40 w-72 rounded-full bg-accent-orange/25 blur-3xl"
        />
        <div className="relative flex items-center justify-between">
          <h2 id="changelog-title" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-foreground">
            <span className="grid place-items-center h-8 w-8 rounded-xl bg-accent-orange/15 ring-1 ring-accent-orange/30">
              <Sparkles className="w-4 h-4 text-accent-orange" aria-hidden="true" />
            </span>
            {t("ui.changelogTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("ui.close")}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        data-testid="changelog-list"
        className="relative max-h-[60vh] overflow-y-auto pr-2 -mr-2 pl-6 space-y-7"
      >

          {hasAuto && (
            <section aria-label={t("ui.changelogRecent") || "Recent updates"} data-testid="changelog-recent" className="relative before:absolute before:-left-[17px] before:top-5 before:-bottom-7 before:w-px before:bg-white/10 last:before:hidden">
              <Dot live />
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
                {t("ui.changelogRecent")}
              </h3>
              <ul className="mt-2 space-y-1.5">
                {RECENT_CHANGES.map((item) => (
                  <li key={item.sha} className="flex items-start gap-2.5 rounded-lg bg-white/[0.03] px-2.5 py-2 text-xs text-zinc-300 leading-relaxed">
                    <TypeTag type={item.type} label={t(TYPE_LABEL_KEY[item.type])} />
                    <span className="flex-1">{prettyAutoText(item.text)}</span>
                    {item.date ? <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">{item.date}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {CHANGELOG.map((release, idx) => {
            const latest = idx === 0 && !hasAuto
            return (
              <section key={release.version} aria-label={`v${release.version}`} className="relative before:absolute before:-left-[17px] before:top-5 before:-bottom-7 before:w-px before:bg-white/10 last:before:hidden">
                <Dot live={latest} />
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-full bg-accent-orange/15 text-foreground ring-1 ring-accent-orange/30">
                    v{release.version}
                  </span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">{release.date}</span>
                </div>
                <p className={`mt-1.5 font-semibold text-zinc-100 ${latest ? "text-sm" : "text-[13px]"}`}>{release.title}</p>
                <ul
                  className={`mt-2 space-y-1.5 ${
                    latest ? "rounded-xl border border-white/10 bg-white/[0.04] p-2.5" : ""
                  }`}
                >
                  {release.items.map((item, i) => (
                    <li key={i} className="flex items-start gap-2.5 px-1 py-0.5 text-xs text-zinc-300 leading-relaxed">
                      <TypeTag type={item.type} label={t(TYPE_LABEL_KEY[item.type])} />
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          data-testid="changelog-close"
          className="px-5 py-2 rounded-xl text-xs font-semibold bg-accent-orange/90 text-black hover:bg-accent-orange transition-colors cursor-pointer"
        >
          {t("ui.close")}
        </button>
      </div>
    </Modal>
  )
}
