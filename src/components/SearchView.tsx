"use client"

import { useState, useMemo, useRef, useEffect, useCallback } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { useSearchCtx } from "@/lib/contexts/SearchContext"
import { posterUrl, titleOf, yearOf } from "@/lib/utils"
import { SearchBar } from "@/components/SearchBar"
import { PosterCardSkeleton } from "@/components/Skeleton"
import { Clock, X, Check, ChevronDown, ChevronUp, Clapperboard, Tv, Star, Trash2, Loader2 } from "lucide-react"
import { PosterDepthEdge, PosterDepthSheen } from "@/components/PosterDepthGlow"
import { fadeOnLoad, exitRef, preferredScrollBehavior } from "@/lib/motion"
import type { SearchResult } from "@/lib/types"

// IMDb (Cinemeta) first, TMDB `vote_average` as fail-open fallback.
// Absent/invalid values never render `0.0`.
function ratingOf(r: SearchResult): number | null {
  const imdb = r.imdbRating !== undefined ? Number(r.imdbRating) : NaN
  if (Number.isFinite(imdb) && imdb > 0) return imdb
  return r.vote_average != null && r.vote_average > 0 ? r.vote_average : null
}

export function SearchView() {
  const { t } = useT()
  const s = useSearchCtx()
  const { setQuery } = s
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  const hasKey = !!tmdbKey || serverHasTmdbKey
  const mappingsMap = usePSelector((v) => v.mappingsMap)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const prefetchTitle = usePSelector((v) => v.prefetchTitle)
  const router = usePSelector((v) => v.router)
  const [searchFocused, setSearchFocused] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  // Filtro tipo media lato client (i risultati sono già in memoria).
  const [typeFilter, setTypeFilter] = useState<"all" | "movie" | "tv">("all")
  const searchContainerRef = useRef<HTMLDivElement>(null)
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // B3: setQuery debounced (trailing 250ms) — digitare non ri-renderizza la griglia
  // risultati a ogni tasto (prima onChange={s.setQuery} committava al context per
  // keystroke). La ricerca vera parte solo su submit/Enter via doSearch.
  const queryDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleQueryChange = useCallback((q: string) => {
    if (queryDebounceRef.current) clearTimeout(queryDebounceRef.current)
    queryDebounceRef.current = setTimeout(() => setQuery(q), 250)
  }, [setQuery])
  // Prima di submit o selezione di un recente il debounce pendente va
  // cancellato, altrimenti ripristina il testo precedente dopo la scelta.
  const cancelPendingQuery = useCallback(() => {
    if (queryDebounceRef.current) {
      clearTimeout(queryDebounceRef.current)
      queryDebounceRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
      if (queryDebounceRef.current) clearTimeout(queryDebounceRef.current)
    }
  }, [])

  // Deep-link ?q=: precompila la ricerca dalla URL (es. /search?q=interstellar).
  // Attende la disponibilità della chiave (senza, doSearch torna subito [])
  // e scatta una sola volta: niente invii duplicati al cambio chiave.
  const deepLinkFiredRef = useRef(false)
  useEffect(() => {
    if (!hasKey || deepLinkFiredRef.current) return
    const params = new URLSearchParams(window.location.search)
    const q = params.get("q")?.trim() ?? ""
    if (q.length >= 2) {
      deepLinkFiredRef.current = true
      cancelPendingQuery()
      s.setQuery(q)
      s.doSearch(q)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al deep-link disponibile
  }, [hasKey])

  const showRecent = searchFocused && s.recentSearches.length > 0

  // Conteggi per chip filtro (memo separato: non ricalcola la griglia).
  const typeCounts = useMemo(() => {
    let movies = 0
    let tv = 0
    for (const r of s.results) {
      if (r.media_type === "movie") movies++
      else tv++
    }
    return { movies, tv }
  }, [s.results])

  const visibleResults = useMemo(() => {
    if (typeFilter === "all") return s.results
    return s.results.filter((r) => (typeFilter === "movie" ? r.media_type === "movie" : r.media_type !== "movie"))
  }, [s.results, typeFilter])

  // Il primo risultato visibile va in evidenza, gli altri in griglia.
  const [best, ...others] = visibleResults
  const bestYear = best ? yearOf(best) : ""
  const bestRating = best ? ratingOf(best) : null

  const handleLoadMore = async () => {
    setLoadingMore(true)
    try {
      // Con filtro attivo una pagina mista aggiunge pochi match visibili:
      // si prosegue finché non se ne accumulano (o pagine esaurite).
      if (typeFilter === "all") await s.loadMore()
      else await s.loadMoreFiltered(typeFilter, 10, 3)
    } finally {
      setLoadingMore(false)
    }
  }

  // Retry della pagina fallita (stessa query e pagina): i risultati già
  // caricati restano, nessuna ripartenza da pagina 1.
  const handleRetryPage = async () => {
    setLoadingMore(true)
    try {
      await s.retryFailed()
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div>
      <div className="max-w-7xl mx-auto px-4 mb-4">
        <button
          type="button"
          onClick={() => router.push("edit")}
          className="text-xs text-muted hover:text-white transition-colors inline-flex items-center gap-1"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          {t("ui.homeBtn")}
        </button>
      </div>
      <div ref={searchContainerRef} className={`z-[100] isolate mb-6 ${s.results.length > 0 ? "sticky top-14 md:top-2 max-w-7xl mx-auto px-4" : "relative max-w-lg mx-auto"}`} onBlurCapture={() => {
        if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
        blurTimerRef.current = setTimeout(() => { if (!searchContainerRef.current?.contains(document.activeElement)) setSearchFocused(false) }, 200)
      }}>
        <div className={s.results.length > 0 ? "flex flex-col md:flex-row md:items-center gap-2 rounded-2xl border border-white/10 bg-surface p-2 shadow-lg shadow-black/30" : undefined}>
        <div className="relative flex-1 min-w-0">
        <SearchBar
          tmdbKey={tmdbKey}
          hasServerKey={serverHasTmdbKey}
          value={s.query}
          onChange={handleQueryChange}
          onSearch={(q) => {
            cancelPendingQuery()
            s.setQuery(q)
            s.doSearch(q)
          }}
          large
          onFocus={() => { if (blurTimerRef.current) clearTimeout(blurTimerRef.current); setSearchFocused(true) }}
          onBlur={() => {
            blurTimerRef.current = setTimeout(() => { if (!searchContainerRef.current?.contains(document.activeElement)) setSearchFocused(false) }, 200)
          }}
          error={s.error}
        />
        {showRecent && (
          <div ref={exitRef} className="absolute top-full left-0 right-0 mt-2 glass-panel rounded-2xl p-2 z-50 animate-fade-scale-in">
            <div className="flex items-center justify-between px-2 py-1.5 border-b border-white/[0.06] mb-1">
              <p className="text-xs text-muted font-semibold">{t("ui.recentSearches")}</p>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  s.clearRecentSearches()
                }}
                className="text-[11px] text-zinc-400 hover:text-rose-400 font-medium flex items-center gap-1 transition-colors px-1.5 py-0.5 rounded hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>{t("ui.clearRecentSearches")}</span>
              </button>
            </div>
            {s.recentSearches.map((term) => (
              <div key={term} className="flex items-center rounded-lg hover:bg-accent-orange/10">
                <button type="button" onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { cancelPendingQuery(); s.setQuery(term); s.doSearch(term); setSearchFocused(false) }}
                  className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 text-sm text-zinc-300 hover:text-accent text-left">
                  <Clock className="w-4 h-4 text-zinc-500 shrink-0" />
                  <span className="truncate">{term}</span>
                </button>
                <button type="button" onMouseDown={(e) => e.preventDefault()}
                  onClick={() => s.removeRecentSearch(term)} aria-label={t("ui.remove") + ": " + term}
                  className="text-danger hover:text-red-300 px-3 py-2 shrink-0">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        </div>
        {s.results.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto" role="group" aria-label={t("ui.filterPlaceholder")}>
            {(
              [
                { id: "all", label: t("ui.all"), count: s.results.length, icon: null },
                { id: "movie", label: t("ui.filterMovie"), count: typeCounts.movies, icon: <Clapperboard className="w-3.5 h-3.5" /> },
                { id: "tv", label: t("ui.filterSeries"), count: typeCounts.tv, icon: <Tv className="w-3.5 h-3.5" /> },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setTypeFilter(chip.id)}
                aria-pressed={typeFilter === chip.id}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 border ${
                  typeFilter === chip.id
                    ? "bg-accent-orange/15 text-accent-orange border-accent-orange/30 font-semibold shadow-sm"
                    : "text-muted hover:text-zinc-200 hover:bg-white/5 border-transparent"
                }`}
              >
                {chip.icon}
                <span>{chip.label}</span>
                <span className="tabular-nums text-[10px] opacity-80">{chip.count}</span>
              </button>
            ))}
          </div>
        )}
        </div>
      </div>

      {s.searching && s.results.length === 0 && (
        <div className="mx-auto grid gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 max-w-7xl px-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <PosterCardSkeleton key={i} />
          ))}
        </div>
      )}

      {s.results.length > 0 && (
        <div className="relative animate-fade-scale-in">
          {s.searching && <div className="absolute inset-0 bg-background/60 backdrop-blur-sm z-20 rounded-2xl flex items-center justify-center"><p className="text-sm text-muted animate-pulse">{t("ui.searching")}</p></div>}
          {best && (
            <div className="max-w-7xl mx-auto px-4 mb-8">
              <button
                type="button"
                onClick={() => navigateToPoster(best)}
                onMouseEnter={() => prefetchTitle(best)}
                onFocus={() => prefetchTitle(best)}
                aria-label={`${titleOf(best)} (${bestYear})`}
                className="group relative w-full flex items-center gap-4 md:gap-7 p-4 md:p-6 text-left rounded-2xl overflow-hidden border border-white/10 hover:border-white/20 bg-surface cursor-pointer"
              >
                {best.backdrop_path && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL */}
                    <img {...fadeOnLoad} src={posterUrl(best.backdrop_path, "w1280")} alt="" decoding="async" className="absolute inset-0 w-full h-full object-cover object-[center_25%]" />
                    <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/30" />
                  </>
                )}
                <span className="relative w-24 md:w-44 shrink-0 aspect-[2/3] rounded-xl overflow-hidden border border-white/10 bg-surface2 shadow-lg">
                  {best.poster_path && (
                    // eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL
                    <img {...fadeOnLoad} src={posterUrl(best.poster_path, "w342")} alt="" decoding="async" className="w-full h-full object-cover" />
                  )}
                </span>
                <span className="relative min-w-0 max-w-xl">
                  <span className="block text-xs text-muted">{t("ui.bestMatch")}</span>
                  <span className="block text-2xl md:text-4xl font-bold text-foreground my-1 line-clamp-2">{titleOf(best)}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    {bestYear && <><span className="tabular-nums">{bestYear}</span><span aria-hidden="true">·</span></>}
                    <span>{best.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")}</span>
                    {bestRating !== null && (
                      <span className="ml-1 inline-flex items-center gap-0.5 tabular-nums text-amber-300">
                        <Star className="w-3 h-3 fill-amber-300" />
                        {bestRating.toFixed(1)}
                      </span>
                    )}
                    {mappingsMap.has(`${best.media_type}:${best.id}`) && (
                      <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-orange-strong text-white text-[10px] font-bold">
                        <Check className="w-3 h-3 stroke-[2.5]" />
                        {t("ui.customPosterSet")}
                      </span>
                    )}
                  </span>
                  {best.overview && <span className="mt-3 text-sm leading-relaxed text-zinc-300 line-clamp-2 md:line-clamp-3">{best.overview}</span>}
                  <span className="mt-4 inline-block rounded-xl px-5 py-2.5 text-sm font-semibold text-white bg-accent-orange-strong group-hover:brightness-110 transition">{t("ui.customize")}</span>
                </span>
              </button>
            </div>
          )}
          {others.length > 0 && <h2 className="max-w-7xl mx-auto px-4 mb-3 text-base font-semibold text-foreground">{t("ui.otherResults")}</h2>}
          <div className="mx-auto grid gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 max-w-7xl px-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {others.map((r, idx) => {
            const mapping = mappingsMap.get(`${r.media_type}:${r.id}`)
            const year = yearOf(r)
            const title = titleOf(r)
            const displayRating = ratingOf(r)
            // Stessa tile della griglia "I miei poster" (MoodBoardTile): card
            // pulita + didascalia sotto.
            return (
              <button
                type="button"
                key={`${r.media_type}:${r.id}`}
                onClick={() => navigateToPoster(r)}
                onMouseEnter={() => prefetchTitle(r)}
                onFocus={() => prefetchTitle(r)}
                aria-label={`${title} (${year})`}
                className={`group relative w-full text-left cursor-pointer ${idx < 12 ? "animate-stagger-in tile-cv" : "tile-cv"}`}
                style={idx < 12 ? { animationDelay: `${Math.min(idx * 30, 300)}ms` } : undefined}
              >
                <div className="surface-card relative z-10 rounded-xl overflow-hidden transition duration-300 ease-out w-full border border-white/10 shadow-lg group-hover:-translate-y-1 group-hover:shadow-[0_22px_48px_rgba(0,0,0,0.5),0_0_26px_rgb(var(--accent-rgb)/0.14)] group-hover:border-white/20">
                <PosterDepthEdge edgeStrength={40} edgeCoverage={10} />
                  <div className="relative z-[1] aspect-[2/3] bg-surface/80 overflow-hidden w-full">
                    {/* Immagine Poster */}
                    {r.poster_path ? (
                      // eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL
                      <img
                        {...fadeOnLoad} src={posterUrl(r.poster_path, "w342")}
                        alt={title}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-zinc-800/50 to-zinc-900/80 gap-2">
                        <svg className="w-8 h-8 text-zinc-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                          <polygon points="9.5 8 15.5 12 9.5 16 9.5 8" fill="currentColor" stroke="none"/>
                        </svg>
                        <span className="text-xl font-bold text-zinc-600">{title.charAt(0) || "?"}</span>
                      </div>
                    )}

                    <span aria-hidden="true" className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white whitespace-nowrap pointer-events-none opacity-0 translate-y-1 transition duration-300 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0">
                      {t("ui.customize")}
                    </span>

                    {/* Badge se già personalizzato/salvato */}
                    {mapping && (
                      <div
                        className="absolute top-2 right-2 z-10 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-orange text-white text-[10px] font-bold shadow-lg shadow-accent-orange/40 pointer-events-none"
                        title={t("ui.customPosterSet")}
                      >
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </div>
                    )}

                  </div>
                  <PosterDepthSheen sheenStrength={20} />
                </div>

                {/* Didascalia sotto la card: il poster resta pulito. */}
                <div className="mt-2 px-0.5 min-w-0">
                  <p className="text-[13px] font-medium text-foreground truncate">{title}</p>
                  <p className="text-[11px] text-muted flex items-center gap-1.5 mt-0.5">
                    {year && <><span className="tabular-nums">{year}</span><span aria-hidden="true">·</span></>}
                    <span>{r.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")}</span>
                    {displayRating !== null && (
                      <span className="ml-auto inline-flex items-center gap-0.5 tabular-nums text-amber-300">
                        <Star className="w-3 h-3 fill-amber-300" />
                        {displayRating.toFixed(1)}
                      </span>
                    )}
                  </p>
                </div>
              </button>
            )
          })}
          </div>
        </div>
      )}
      {s.searchPage < s.totalPages && (
            <div className="flex flex-col items-center justify-center mt-10 mb-4 gap-2">
              <button
                type="button"
                aria-label={t("ui.showMore")}
                disabled={loadingMore || s.searching}
                onClick={handleLoadMore}
                className="group relative inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-2xl text-sm font-medium text-zinc-200 bg-surface/90 hover:bg-surface2/90 border border-white/[0.08] hover:border-accent-orange/40 shadow-lg shadow-black/25 hover:shadow-accent-orange/10 backdrop-blur-md transition duration-200 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer overflow-hidden"
              >
                {/* Subtle gradient hover highlight */}
                <div className="absolute inset-0 bg-gradient-to-r from-accent-orange/0 via-accent-orange/10 to-accent-orange/0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />

                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 text-accent-orange animate-spin" />
                    <span>{t("ui.loading")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("ui.showMore")}</span>
                    <ChevronDown className="w-4 h-4 text-accent-orange/80 group-hover:text-accent-orange group-hover:translate-y-0.5 transition duration-200" />
                  </>
                )}
              </button>

              {s.failedPage != null && s.failedPage > 1 && (
                <div role="alert" className="flex items-center gap-2 text-xs">
                  <span className="text-danger">{t("ui.searchError")}</span>
                  <button type="button" disabled={loadingMore || s.searching} onClick={handleRetryPage} className="text-red-300 px-3 py-1.5">{t("ui.retry")}</button>
                </div>
              )}
              {s.totalPages > 1 && (
                <span className="text-[11px] text-zinc-500 font-mono tracking-wider">
                  {s.searchPage} / {s.totalPages}
                </span>
              )}
            </div>
          )}
      {s.searchPage > 1 && s.results.length > 0 && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })}
          aria-label={t("ui.backToTop")}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-6 right-4 md:right-6 z-40 w-11 h-11 rounded-full bg-surface/90 backdrop-blur-md border border-white/10 text-zinc-300 hover:text-white hover:border-accent-orange/40 shadow-xl flex items-center justify-center active:scale-95 transition"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
      )}
      {!hasKey && (
        <div className="text-center py-16 animate-fade-scale-in">
          <div className="empty-state-illustration mb-4">
            <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" opacity="0.3"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4" opacity="0.5"/>
            </svg>
          </div>
          <p className="text-muted text-sm font-medium mb-1.5">{t("ui.noKey")}</p>
          <p className="text-zinc-500 text-xs max-w-xs mx-auto leading-relaxed">{t("ui.noKeySub")}</p>
        </div>
      )}
      {s.error && (s.failedPage == null || s.failedPage === 1) && (
        <div className="text-center py-12 animate-fade-scale-in">
          <div className="empty-state-illustration mb-4 border-red-900/40 bg-red-900/15">
            <svg className="w-10 h-10 text-danger" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" opacity="0.4"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <p className="text-danger text-sm font-medium mb-1">{t("ui.searchError")}</p>
          <p className="text-zinc-500 text-xs mb-4 max-w-xs mx-auto leading-relaxed">{s.error}</p>
          <button type="button" onClick={() => { void s.retryFailed() }} className="px-5 py-2 rounded-xl text-xs font-semibold bg-red-900/30 border border-red-800/40 text-red-300 hover:bg-red-900/50 hover:text-red-200 active:scale-95 transition duration-200 press-scale">{t("ui.retry")}</button>
        </div>
      )}
      {s.hasSearched && s.results.length === 0 && s.searchPage >= s.totalPages && !s.searching && !showRecent && !s.error && s.query.length >= 2 && hasKey && (
        <div className="text-center py-16 animate-fade-scale-in">
          <div className="empty-state-illustration mb-4">
            <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" opacity="0.4"/>
              <path d="m21 21-4.3-4.3" opacity="0.4"/>
              <line x1="8" y1="11" x2="14" y2="11"/>
              <line x1="11" y1="8" x2="11" y2="14"/>
            </svg>
          </div>
          <p className="text-muted text-sm mb-2">{t("ui.noResults")}</p>
          <p className="text-zinc-500 text-xs max-w-xs mx-auto leading-relaxed">{t("ui.noResultsForQuery")}</p>
        </div>
      )}
      {s.results.length > 0 && visibleResults.length === 0 && !s.searching && (
        <div className="text-center py-16 animate-fade-scale-in">
          <div className="empty-state-illustration mb-4">
            <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" opacity="0.4"/>
              <path d="m21 21-4.3-4.3" opacity="0.4"/>
            </svg>
          </div>
          <p className="text-muted text-sm mb-2">{t("ui.noFilteredResults")}</p>
          <p className="text-zinc-500 text-xs max-w-xs mx-auto leading-relaxed">{t("ui.noFilteredResultsSub")}</p>
        </div>
      )}
    </div>
  )
}
