"use client"

import React, { useEffect, useState } from "react"
import type { TMDBImage } from "@/lib/types"
import { LANG_NAMES, groupBy, limitBest, posterUrl } from "@/lib/utils"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useTvdbArtworks } from "@/lib/useTvdbArtworks"
import { Fold } from "@/components/Fold"
import { PosterTabs } from "@/components/PosterTabs"
import { SourceBadge } from "@/components/SourceBadge"
import { Toggle } from "@/components/Toggle"
import { BadgeFontSelector } from "@/components/ui/BadgeFontSelector"
import { artworkGalleryLanguage, isTaiwanTitleLang } from "@/lib/title-language"
import { TEXT_LOGO_MAX_LENGTH } from "@/lib/text-logo"
import { Check, ChevronDown, Loader2, X } from "lucide-react"

interface Props {
  logos: TMDBImage[]
  selectedLogo: TMDBImage | null
  lang: string
  selectLogo: (img: TMDBImage) => void
  removeLogo: () => void
  disabled?: boolean
  /** Session custom logo tiles (external URLs, first in the grid, removable). */
  customLogos?: TMDBImage[]
  /** Saved custom logo from the mapping (in the grid without removal: via the box). */
  savedCustomLogo?: TMDBImage | null
  /** Session tile removal (customLogos only, never the saved tile). */
  onRemoveCustomLogo?: (filePath: string) => void
  /** Box to add a logo from a URL, in a row below the grid. */
  topSlot?: React.ReactNode
}

export const LogoOptions = React.memo(function LogoOptions({ logos, selectedLogo, lang, selectLogo, removeLogo, disabled, customLogos = [], savedCustomLogo = null, onRemoveCustomLogo, topSlot }: Props) {
  const { t } = useT()
  const { logoDisabled, setLogoDisabled, logoText, setLogoText, logoFont, setLogoFont } = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const [activeLogoGroup, setActiveLogoGroup] = useState("all")
  const [visibleLogoCount, setVisibleLogoCount] = useState(10)
  // Sorgente provider (TMDB | TVDB): solo a titolo selezionato; TVDB lazy
  // all'apertura, fetch condivisa con le altre gallery (vedi useTvdbArtworks).
  const [source, setSource] = useState<"tmdb" | "tvdb">("tmdb")
  const tvdb = useTvdbArtworks(source === "tvdb" && !!selected, "logos")

  useEffect(() => {
    setVisibleLogoCount(10)
  }, [logos, activeLogoGroup, lang, source])

  // The written title sits next to the logos: text wins on the
  // poster, so it hides the chosen logo and picking a logo takes its place.
  const shownLogo = logoText.trim() ? null : selectedLogo
  const pickLogo = (img: TMDBImage) => {
    if (logoText) setLogoText("")
    selectLogo(img)
  }

  // Text-as-logo: wordmark digitato per i titoli SENZA logo TMDB. Il server lo
  // rende con uno dei font del bundle (stesso enum dei badge) e lo compone
  // come un logo qualsiasi, quindi preview e Stremio restano identici. Campo
  // vuoto = nessun logo (comportamento storico): nessun parametro emesso.
  // Una sola sorgente logo: con testo scritto vince sul logo immagine scelto.
  const textLogoControls = (
    <div data-testid="text-logo-controls" className="space-y-2">
      <input
        type="text"
        dir="auto"
        value={logoText}
        maxLength={TEXT_LOGO_MAX_LENGTH}
        disabled={disabled || logoDisabled}
        onChange={(e) => setLogoText(e.target.value)}
        placeholder={t("ui.textLogoPlaceholder")}
        aria-label={t("ui.textLogo")}
        className={`w-full h-9 px-2.5 rounded-lg bg-black/25 border border-surface2 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-accent-orange/50 ${disabled || logoDisabled ? "opacity-40 cursor-not-allowed" : ""}`}
      />
      <div className="space-y-1.5 pt-1">
        <span className="block text-[11px] text-muted font-medium">{t("ui.textLogoFont")}</span>
        <BadgeFontSelector value={logoFont} onChange={setLogoFont} />
      </div>
    </div>
  )

  if (logos.length === 0 && !selected) return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-4 text-center">
      <p className="text-xs text-zinc-300 font-medium leading-relaxed">{t("ui.noLogosAvailable")}</p>
    </div>
  )
  const groups = groupBy(logos, (img) => artworkGalleryLanguage(img, lang) || "xx")
  const langGroups = Object.entries(groups).sort(([a], [b]) => {
    if (a === lang) return -1; if (b === lang) return 1
    if (a === "en") return -1; if (b === "en") return 1
    return a.localeCompare(b)
  })

  const logoTabs = [
    { key: "all", label: t("ui.all"), count: logos.length },
    { key: lang, label: LANG_NAMES[lang] || lang, count: groups[lang]?.length ?? 0 },
    ...(lang !== "en" ? [{ key: "en", label: "English", count: groups["en"]?.length ?? 0 }] : []),
    ...(isTaiwanTitleLang(lang) ? [{ key: "zh", label: "中文（非台灣或地區未確認）", count: groups["zh"]?.length ?? 0 }] : []),
    { key: "xx", label: t("ui.withoutLanguage"), count: groups["xx"]?.length ?? 0 },
  ].filter((tab) => tab.count > 0 || tab.key === "all")

  const visibleLogoGroups = activeLogoGroup === "all"
    ? langGroups
    : langGroups.filter(([language]) => language === activeLogoGroup)

  const totalAvailableLogos = visibleLogoGroups.reduce((acc, [, imgs]) => acc + imgs.length, 0)

  let renderedLogosCount = 0

  return (
    <div>
      {(customLogos.length > 0 || savedCustomLogo) && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          {/* Session custom tiles: first in the grid, with a remove button. */}
          {customLogos.map((img) => {
            const isActive = shownLogo?.file_path === img.file_path
            return (
              <div key={`custom:${img.file_path}`} className="relative group">
                <button type="button" disabled={disabled} onClick={() => pickLogo(img)} className={`poster-tile group relative p-2 rounded-xl transition duration-200 ease-out flex items-center justify-center h-20 w-full ${disabled ? "opacity-40 cursor-not-allowed" : ""} ${isActive ? "poster-tile-active bg-accent-orange/10" : ""}`} title={t("ui.customLogoActive")}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- custom absolute URL */}
                  <img src={posterUrl(img.file_path, "w154")} alt="" loading="lazy" decoding="async" className="max-h-14 max-w-full object-contain transition-transform duration-200 group-hover:scale-110" />
                  {isActive && <div className="tick-pop absolute top-1 right-1 rounded-md bg-accent-orange text-white p-0.5 shadow-sm shadow-accent-orange/40"><Check className="w-3 h-3" /></div>}
                </button>
                {onRemoveCustomLogo && (
                  <div className="absolute top-1.5 right-1.5 z-20 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button type="button"
                      aria-label={t("ui.remove")}
                      title={t("ui.remove")}
                      disabled={disabled}
                      onClick={(e) => { e.stopPropagation(); onRemoveCustomLogo(img.file_path) }}
                      className={`poster-image-action w-6 h-6 rounded-lg flex items-center justify-center backdrop-blur-md border transition duration-150 bg-black/55 border-white/10 text-zinc-300 hover:bg-red-500/90 hover:text-white hover:border-red-400/60 ${disabled ? "opacity-40 cursor-not-allowed" : ""}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          {/* Saved custom tile: in the grid without removal (via the box). */}
          {savedCustomLogo && (
            <div key={`custom-saved:${savedCustomLogo.file_path}`} className="relative group">
              <button type="button" disabled={disabled} onClick={() => pickLogo(savedCustomLogo)} className={`poster-tile group relative p-2 rounded-xl transition duration-200 ease-out flex items-center justify-center h-20 w-full ${disabled ? "opacity-40 cursor-not-allowed" : ""} ${shownLogo?.file_path === savedCustomLogo.file_path ? "poster-tile-active bg-accent-orange/10" : ""}`} title={t("ui.customLogoActive")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- custom absolute URL */}
                <img src={posterUrl(savedCustomLogo.file_path, "w154")} alt="" loading="lazy" decoding="async" className="max-h-14 max-w-full object-contain transition-transform duration-200 group-hover:scale-110" />
                {shownLogo?.file_path === savedCustomLogo.file_path && <div className="tick-pop absolute top-1 right-1 rounded-md bg-accent-orange text-white p-0.5 shadow-sm shadow-accent-orange/40"><Check className="w-3 h-3" /></div>}
              </button>
            </div>
          )}
        </div>
      )}
      <PosterTabs activeGroup={source} onSelect={(k) => setSource(k as typeof source)} tabs={[
        { key: "tmdb", label: t("ui.tmdb"), count: logos.length },
        { key: "tvdb", label: t("ui.tvdbTitle"), count: tvdb.items.length },
      ]} />
      {source === "tvdb" && selected ? (
        <div data-testid="tvdb-logos-panel">
          {(tvdb.status === "idle" || tvdb.status === "loading") && (
            <p className="flex items-center justify-center gap-1.5 py-12 text-[11px] text-zinc-500" role="status">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              {t("ui.tvdbLoading")}
            </p>
          )}
          {tvdb.status === "empty" && (
            <p className="py-12 text-center text-[11px] text-zinc-500">{t("ui.tvdbEmptyLogos")}</p>
          )}
          {tvdb.status === "not_configured" && (
            <p className="py-12 px-2 text-center text-[11px] text-zinc-500 leading-relaxed">{t("ui.tvdbNotConfigured")}</p>
          )}
          {tvdb.status === "unavailable" && (
            <div className="py-8 text-center">
              <p className="text-[11px] text-zinc-500">{t("ui.tvdbUnavailable")}</p>
              <button
                type="button"
                onClick={() => tvdb.reload()}
                className="mt-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] font-semibold text-zinc-300 hover:text-white hover:bg-white/10 transition"
              >
                {t("ui.retry")}
              </button>
            </div>
          )}
          {tvdb.status === "ready" && (
            <div className="grid grid-cols-2 gap-2">
              {tvdb.items.map((img, idx) => {
                const m = tvdb.meta[idx]
                const lang = m?.language ?? null
                const langLabel = !lang ? t("ui.fanartLangUnknown") : lang.toUpperCase()
                const isActive = shownLogo?.file_path === img.file_path
                return (
                  <button type="button" key={img.file_path} disabled={disabled} onClick={() => pickLogo(img)} className={`poster-tile group relative px-2 pb-2 pt-6 rounded-xl transition duration-200 ease-out flex items-center justify-center h-20 ${disabled ? "opacity-40 cursor-not-allowed" : ""} ${isActive ? "poster-tile-active bg-accent-orange/10" : ""}`} title={`${t("ui.tvdbTitle")} · ${langLabel}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- TVDB absolute URL */}
                    <img src={m?.thumbnail ?? img.file_path} alt="" loading="lazy" decoding="async" className="max-h-11 max-w-full object-contain transition-transform duration-200 group-hover:scale-110" />
                    <SourceBadge id="tvdb" label={t("ui.tvdbTitle")} />
                    {isActive && <div className="tick-pop absolute top-1 right-1 rounded-md bg-accent-orange text-white p-0.5 shadow-sm shadow-accent-orange/40"><Check className="w-3 h-3" /></div>}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      ) : logos.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-4 text-center">
          <p className="text-xs text-zinc-300 font-medium leading-relaxed">{t("ui.noLogosAvailable")}</p>
        </div>
      ) : (
        <>
      <PosterTabs tabs={logoTabs} activeGroup={activeLogoGroup} onSelect={setActiveLogoGroup} />
      {visibleLogoGroups.length === 0 ? (
        <p className="py-8 text-center text-xs text-zinc-500">{t("ui.noLogoInLanguage")}</p>
      ) : (
        visibleLogoGroups.map(([language, imgs]) => {
          const quotaLeft = visibleLogoCount - renderedLogosCount
          if (quotaLeft <= 0) return null
          const best = limitBest(imgs).slice(0, quotaLeft)
          if (best.length === 0) return null
          renderedLogosCount += best.length
          return (
            <div key={language} className="mb-4">
              <div className="ed-group flex items-center gap-2 mb-2">
                <div className="h-px flex-1 bg-zinc-700/40" />
                <h4 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider shrink-0">{LANG_NAMES[language] || language} {best.length < imgs.length ? `• ${best.length}` : ""}</h4>
                <div className="h-px flex-1 bg-zinc-700/40" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {best.map((img) => {
                  const isActive = shownLogo?.file_path === img.file_path
                  return (
                    <button type="button" key={img.file_path} disabled={disabled} onClick={() => pickLogo(img)} className={`poster-tile group relative px-2 pb-2 pt-6 rounded-xl transition duration-200 ease-out flex items-center justify-center h-20 ${disabled ? "opacity-40 cursor-not-allowed" : ""} ${isActive ? "poster-tile-active bg-accent-orange/10" : ""}`} title={isActive ? `TMDB · ${t("ui.logoSelected")}` : "TMDB"}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL */}
                      <img src={posterUrl(img.file_path, "w154")} alt="" loading="lazy" decoding="async" className="max-h-11 max-w-full object-contain transition-transform duration-200 group-hover:scale-110" />
                      <SourceBadge id="tmdb" label="TMDB" />
                      {isActive && <div className="tick-pop absolute top-1 right-1 rounded-md bg-accent-orange text-white p-0.5 shadow-sm shadow-accent-orange/40"><Check className="w-3 h-3" /></div>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })
      )}

      {totalAvailableLogos > visibleLogoCount && (
        <button
          type="button"
          aria-label={t("ui.loadMoreLogosAria")}
          onClick={() => setVisibleLogoCount((prev) => prev + 10)}
          className="btn-secondary w-full mb-3 py-2 px-3 text-xs"
        >
          <ChevronDown className="w-4 h-4" />
          {t("ui.loadMoreLogos", { count: Math.min(10, totalAvailableLogos - visibleLogoCount) })}
          <span className="text-[10px] text-zinc-500 font-normal">{t("ui.xOfY", { current: visibleLogoCount, total: totalAvailableLogos })}</span>
        </button>
      )}
        </>
      )}

      <div className="ed-rows">
        <Fold label={t("ui.textLogo")} value={logoText.trim() || null} testId="editor-title-text">{textLogoControls}</Fold>
        {topSlot && <Fold label={t("ui.customLogoTitle")} value={customLogos.length + (savedCustomLogo ? 1 : 0) || null} testId="editor-title-url">{topSlot}</Fold>}
        <div className="ed-line">
          <span>{t("ui.withoutTitle")}</span>
          {/* On a saved title, taking the logo away is stored at once. */}
          <Toggle value={logoDisabled} label={t("ui.withoutTitle")} onChange={(off) => { if (off && selectedLogo) removeLogo(); else setLogoDisabled(off) }} />
        </div>
      </div>
    </div>
  )
})
