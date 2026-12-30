"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { History, Users } from "lucide-react"
import { DiscordIcon, GithubIcon, KofiIcon } from "@/components/icons/BrandIcons"
import { useT } from "@/lib/contexts/TranslationContext"
import { APP_VERSION } from "@/generated/app-version"
import { currentPathUuid } from "@/lib/user-token"
import { RECENT_CHANGES } from "@/generated/recent-changes"

// The changelog text is large and rarely read: both the dot logic and the modal
// load it after the first paint, never in the initial bundle.
const loadChangelog = () => import("@/data/changelog")
const ChangelogModal = dynamic(() => import("@/components/ChangelogModal").then((m) => m.ChangelogModal), { ssr: false })

const RECENT_SHAS: readonly string[] = RECENT_CHANGES.map((item) => item.sha)

export function HomeStatusStrip() {
  const { t } = useT()
  const [statusHref, setStatusHref] = useState("/status")
  // Occupazione spazi (solo multi-user): resta nascosto finché il dato non
  // arriva, se l'endpoint fallisce o se manca il conteggio attivi (skew di
  // versione) — nessun layout shift, nessun errore, mai un "0 attivi" bugiardo.
  const [spaces, setSpaces] = useState<{ users: number; maxUsers: number; activeUsers: number } | null>(null)
  // Changelog unread dot: localStorage read strictly in useEffect (initial
  // false) to avoid SSR hydration mismatch. Compared against the last seen
  // auto sha — only a genuinely new commit relights it. With empty auto
  // (no git, e.g. Docker build) it falls back to the curated version.
  // Stato servizi: "checking" finché /api/status non risponde (pallino neutro,
  // mai un verde non verificato); "down" se l'istanza non risponde. Non usa
  // /api/health: quello sonda TMDB dal vivo a ogni chiamata.
  const [serviceState, setServiceState] = useState<"checking" | "ok" | "down">("checking")
  const [changelogOpen, setChangelogOpen] = useState(false)
  const [changelogMounted, setChangelogMounted] = useState(false)
  const [hasUnseen, setHasUnseen] = useState(false)

  const closeChangelog = () => {
    setChangelogOpen(false)
    setHasUnseen(false)
    loadChangelog()
      .then((m) => localStorage.setItem(m.CHANGELOG_SEEN_KEY, m.seenValue(RECENT_SHAS)))
      .catch(() => {})
  }

  useEffect(() => {
    let cancelled = false
    loadChangelog()
      .then((m) => {
        const unseen = m.hasUnseenChangelog(localStorage.getItem(m.CHANGELOG_SEEN_KEY), RECENT_SHAS)
        if (!cancelled) setHasUnseen(unseen)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const uuid = currentPathUuid()
    if (uuid) {
      setStatusHref(`/status?u=${encodeURIComponent(uuid)}`)
    }
    let cancelled = false
    fetch("/api/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return
        setServiceState(d ? "ok" : "down")
        if (d?.multiUser === true && typeof d.users === "number" && typeof d.activeUsers === "number") {
          setSpaces({
            users: d.users,
            maxUsers: typeof d.maxUsers === "number" ? d.maxUsers : 0,
            activeUsers: d.activeUsers,
          })
        }
      })
      .catch(() => {
        if (!cancelled) setServiceState("down")
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <footer className="status-strip mt-10" data-testid="home-status">
      <div className="status-left">
        <Link href={statusHref} prefetch={false} className="status-live-badge" data-state={serviceState} suppressHydrationWarning>
          <span className="pulse-dot" aria-hidden="true" />
          <span>{t("ui.statusTitle")}</span>
        </Link>
      </div>
      <nav className="status-links" aria-label={t("ui.communityNav")}>
        <a href="https://github.com/Eful97/Pictorium" target="_blank" rel="noopener noreferrer" aria-label="GitHub Repository"><GithubIcon className="w-4 h-4" />GitHub</a>
        <a href="https://discord.gg/sYfWyXYVUp" target="_blank" rel="noopener noreferrer" aria-label="Discord Community"><DiscordIcon className="w-4 h-4" />Discord</a>
        <a href="https://ko-fi.com/eful97" target="_blank" rel="noopener noreferrer" aria-label="Support on Ko-fi"><KofiIcon className="w-4 h-4" />Ko-fi</a>
      </nav>
      {/* TMDB credit: local copy of the official TMDB logo (historic brand-page
          approved variant, qualified in docs/tmdb-attribution-asset.md) plus the
          exact notice, always visible (mobile included) inside a "Credits" region.
          Single-strip layout: this section sits inline LEFT, immediately after
          the status controls, while the spaces/version controls stay right — no
          second bar, no divider. It may wrap below within the same strip on narrow
          viewports, still without a separator. */}
      <section className="status-credits" aria-label="Credits">
        {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
        <img
          src="/attribution/tmdb/blue_square_2-d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b.svg"
          alt="The Movie Database (TMDB)"
          width={18504}
          height={13340}
          className="status-credits-logo"
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
        <img
          src="/rating/imdb.svg"
          alt="IMDb"
          width={575}
          height={290}
          className="status-credits-logo status-credits-logo-imdb"
        />
        <div className="status-credits-notices">
          <a
            className="status-credits-notice"
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noreferrer"
          >
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </a>
          <a
            className="status-credits-notice"
            href="https://www.imdb.com/"
            target="_blank"
            rel="noreferrer"
          >
            Information courtesy of IMDb (https://www.imdb.com). Used with permission.
          </a>
        </div>
      </section>
      <div className="status-right">
        {spaces !== null && (
          <div
            className="status-pill"
            title={spaces.maxUsers > 0
              ? t("ui.spacesUsedOf", { used: spaces.users, max: spaces.maxUsers, active: spaces.activeUsers })
              : t("ui.spacesUsed", { used: spaces.users, active: spaces.activeUsers })}
          >
            <Users className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            <span data-testid="home-spaces" className="status-pill-value">{spaces.users}</span>
            {spaces.maxUsers > 0 && <span className="status-pill-cap">/{spaces.maxUsers}</span>}
            <span className="status-pill-active">
              <span className="status-pill-active-dot" aria-hidden="true" />
              {spaces.activeUsers}
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={() => { setChangelogMounted(true); setChangelogOpen(true) }}
          data-testid="changelog-open"
          aria-label={`${t("ui.changelogFeature")} v${APP_VERSION}`}
          title={t("ui.changelogTitle")}
          className="status-version"
        >
          <History className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span className="status-version-label">{t("ui.changelogFeature")}</span>
          <span className="status-version-num">v{APP_VERSION}</span>
          {hasUnseen && (
            <span data-testid="changelog-dot" className="changelog-dot" aria-hidden="true" />
          )}
        </button>
      </div>
      {changelogMounted && <ChangelogModal isOpen={changelogOpen} onClose={closeChangelog} />}
    </footer>
  )
}
