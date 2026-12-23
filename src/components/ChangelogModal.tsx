"use client"

import { ChevronRight, Sparkles, Wrench, X, Zap } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { Modal } from "@/components/ui/Modal"
import { GithubIcon } from "@/components/icons/BrandIcons"
import { CHANGELOG, type ChangelogItem, type ChangelogItemType } from "@/data/changelog"
import { RECENT_CHANGES } from "@/generated/recent-changes"

const REPO_URL = "https://github.com/Eful97/Pictorium"

/** Le versioni più vecchie restano in CHANGELOG (note di release) ma si leggono su GitHub. */
const MAX_RELEASES = 10

const TYPE_ORDER: ChangelogItemType[] = ["feature", "perf", "fix"]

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

const TYPE_ICON_CLS: Record<ChangelogItemType, string> = {
  feature: "text-emerald-400",
  perf: "text-amber-400",
  fix: "text-zinc-400",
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

/** "2026-12-14" → "14/12/2026" (solo presentazione). */
function formatDate(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split("-").reverse().join("/") : date
}

/** "Scope: text" → scope in grassetto, resto invariato. */
function BulletText({ text }: { text: string }) {
  const match = /^([^:.]{1,28}):\s+([\s\S]+)$/.exec(text)
  if (!match) return <>{text}</>
  return (
    <>
      <strong className="font-semibold text-zinc-100">{match[1]}:</strong> {match[2]}
    </>
  )
}

function TypeHeading({ type, label }: { type: ChangelogItemType; label: string }) {
  const Icon = TYPE_ICON[type]
  return (
    <h4 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
      <Icon className={`w-3.5 h-3.5 ${TYPE_ICON_CLS[type]}`} aria-hidden="true" />
      {label}
    </h4>
  )
}

function GithubFooter({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group mt-4 -mb-1 flex items-center justify-between gap-3 border-t border-white/10 pt-3 text-xs text-zinc-200 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 rounded-md"
    >
      <span className="flex items-center gap-2">
        <GithubIcon className="w-4 h-4" />
        {label}
      </span>
      <ChevronRight className="w-4 h-4 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:text-white" aria-hidden="true" />
    </a>
  )
}

const cardCls = "rounded-2xl border border-white/10 bg-white/[0.03] p-5 shadow-sm"

function groupByType(items: ChangelogItem[]): [ChangelogItemType, ChangelogItem[]][] {
  return TYPE_ORDER.map((type): [ChangelogItemType, ChangelogItem[]] => [type, items.filter((item) => item.type === type)]).filter(
    ([, list]) => list.length > 0,
  )
}

export function ChangelogModal({ isOpen, onClose }: Props) {
  const { t } = useT()
  // Newest first: live auto entries on top, curated release history below.
  // Curated entries are written by scripts/write-changelog-release.mjs at
  // release time; with empty auto (no git) they are the whole list.
  const hasAuto = RECENT_CHANGES.length > 0
  const githubLabel = t("ui.changelogViewOnGithub")

  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy="changelog-title" className="!max-w-3xl">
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

      <div data-testid="changelog-list" className="max-h-[65vh] overflow-y-auto pr-2 -mr-2 space-y-4">
        {hasAuto && (
          <section aria-label={t("ui.changelogRecent") || "Recent updates"} data-testid="changelog-recent" className={cardCls}>
            <h3 className="text-base font-semibold text-sky-400">{t("ui.changelogRecent")}</h3>
            <ul className="mt-3 space-y-2 text-sm text-zinc-200 leading-relaxed">
              {RECENT_CHANGES.map((item) => (
                <li key={item.sha} className="flex items-start gap-2">
                  <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-500" />
                  <span className="flex-1">
                    {prettyAutoText(item.text)}{" "}
                    <a
                      href={`${REPO_URL}/commit/${item.sha}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[11px] text-zinc-500 hover:text-zinc-300"
                    >
                      ({item.sha})
                    </a>
                  </span>
                  {item.date ? <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">{item.date}</span> : null}
                </li>
              ))}
            </ul>
            <GithubFooter href={`${REPO_URL}/commits`} label={githubLabel} />
          </section>
        )}

        {CHANGELOG.slice(0, MAX_RELEASES).map((release) => (
          <section key={release.version} aria-label={`v${release.version}`} className={cardCls}>
            <div className="flex items-baseline justify-between gap-3">
              <a
                href={`${REPO_URL}/releases/tag/v${release.version}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-base font-semibold text-sky-400 hover:text-sky-300 hover:underline underline-offset-2"
              >
                v{release.version}
              </a>
              <span className="text-xs text-zinc-400 tabular-nums">{formatDate(release.date)}</span>
            </div>
            <div className="mt-4 space-y-4">
              {groupByType(release.items).map(([type, list]) => (
                <div key={type}>
                  <TypeHeading type={type} label={t(TYPE_LABEL_KEY[type])} />
                  <ul className="mt-2 space-y-1.5 text-sm text-zinc-200 leading-relaxed">
                    {list.map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-500" />
                        <span className="flex-1">
                          <BulletText text={item.text} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <GithubFooter href={`${REPO_URL}/releases/tag/v${release.version}`} label={githubLabel} />
          </section>
        ))}
        {CHANGELOG.length > MAX_RELEASES && (
          <GithubFooter href={`${REPO_URL}/releases`} label={t("ui.changelogOlder")} />
        )}
      </div>

      <div className="flex justify-end pt-3">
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
