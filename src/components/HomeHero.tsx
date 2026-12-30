"use client"

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { usePSelector } from "@/lib/context"
import { currentPathUuid } from "@/lib/user-token"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditorOptional } from "@/lib/contexts/PosterEditorContext"
import { toSearchResult, type SearchResult } from "@/lib/types"
import { layoutLabelKey } from "@/components/PosterLayoutPicker"
import { requestSettingsPage, requestSettingsStyle } from "@/lib/settings-request"
import { useToolbarLocked } from "@/lib/use-toolbar-locked"
import { useSecurePosterUrl } from "@/lib/useSecurePosterUrl"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { MotionPauseButton, useMotionPaused } from "@/components/MotionPauseButton"

/** M21: `<img>` che recupera il poster con la chiave in header x-api-key
 *  (object URL) invece di incollare api_key nel query string del DOM.
 *  Cambiando URL (stile) tiene visibile l'ultimo poster finché il nuovo non
 *  arriva: niente flash vuoto a ogni cambio di stile. */
function SecurePosterImg({ url, loading }: { url: string; loading: "eager" | "lazy" }) {
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const src = useSecurePosterUrl(url, tmdbKey)
  // Due strati: il nuovo poster sfuma sopra il precedente.
  const [shot, setShot] = useState<{ cur: string | null; prev: string | null }>({ cur: src, prev: null })
  // Sotto resta solo un poster davvero caricato (mai l'URL provvisorio).
  const [loaded, setLoaded] = useState<string | null>(null)
  if (src && src !== shot.cur) setShot({ cur: src, prev: shot.cur !== null && shot.cur === loaded ? shot.cur : shot.prev })
  return (
    <>
      {shot.prev && shot.prev !== shot.cur ? (
        // eslint-disable-next-line @next/next/no-img-element -- poster dinamico /api/poster
        <img key={shot.prev} className="hero-shot" src={shot.prev} alt="" decoding="async" />
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- poster dinamico /api/poster */}
      <img key={shot.cur ?? "empty"} className={shot.prev ? "hero-shot hero-shot-in" : "hero-shot"} src={shot.cur ?? undefined} onLoad={() => setLoaded(shot.cur)} alt="" loading={loading} decoding="async" />
    </>
  )
}

// Poster statico di riserva, usato solo finché il trending non è caricato o se
// le classifiche sono vuote. Niente poster_path: senza "originale" il
// confronto prima/dopo non compare, restano gli stili.
const FALLBACK_ITEM: SearchResult = toSearchResult({ id: 278, media_type: "movie", title: "The Shawshank Redemption", name: "The Shawshank Redemption" })
const FALLBACK_PARAMS = "genreName=Dramma&voteAverage=9.3&ranking=&rank=1"

// Stili che ruotano da soli: `layout` (vale anche senza posizione in classifica), `rs` = badge classifica
// (su ogni poster del hero), `bs` = badge genere/voto.
const HERO_STYLES = [
  { layout: "fresh", rs: "netflix", bs: "minimal" },
  { layout: "player", rs: "netflix", bs: "minimal" },
  { layout: "manifesto", rs: "netflix", bs: "minimal" },
  { layout: "standard", rs: "vetro", bs: "vetro" },
  { layout: "trittico", rs: "netflix", bs: "minimal" },
  { layout: "museo", rs: "netflix", bs: "minimal" },
  { layout: "standard", rs: "notch-crema", bs: "notch-crema" },
] as const

/** Fisher–Yates: copia mescolata deterministica solo per test (Math.random stub). */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}


export function HomeHero({ search }: { search?: ReactNode }) {
  const trending = usePSelector((v) => v.trending)
  const posterUrl = usePSelector((v) => v.posterUrl)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const titleOf = usePSelector((v) => v.titleOf)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const editor = usePosterEditorOptional()
  const { toolbarLocked } = useToolbarLocked()
  // Formato scelto nelle impostazioni: in landscape il confronto è 16:9.
  const landscape = editor?.defaultPosterShape === "landscape"
  const { t } = useT()
  // Indice libero (cresce o va sotto zero con le frecce), riportato nella lista qui.
  const [styleIndex, setStyleIndex] = useState(0)
  const style = HERO_STYLES.at(styleIndex % HERO_STYLES.length)!
  const [pos, setPos] = useState(60)
  // The style name is announced only after an arrow click, not on every automatic turn.
  const [announce, setAnnounce] = useState(false)
  // Gli stili ruotano sempre da soli (li ferma solo il tasto pausa); lo slider
  // fa un'oscillazione d'invito finché l'utente non lo tocca. Con
  // prefers-reduced-motion non parte nulla.
  const [auto, setAuto] = useState(true)
  const stop = () => setAuto(false)
  // Pausa autoplay fuori viewport o a tab nascosto: gli interval sotto
  // generano render poster server continui anche a pagina ferma in
  // background. Riprendono da soli al rientro in vista.
  const sectionRef = useRef<HTMLElement | null>(null)
  const [offscreen, setOffscreen] = useState(false)
  const motionOff = useMotionPaused()
  const heroPaused = offscreen || motionOff
  // L'oscillazione d'invito si vede una volta sola, non a ogni rientro.
  const invitedRef = useRef(false)
  useEffect(() => {
    const el = sectionRef.current
    let visible = true
    const sync = () => setOffscreen(!(visible && !document.hidden))
    const onVis = () => sync()
    document.addEventListener("visibilitychange", onVis)
    let io: IntersectionObserver | null = null
    if (el && typeof IntersectionObserver === "function") {
      io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync() }, { threshold: 0.05 })
      io.observe(el)
    }
    sync()
    return () => { io?.disconnect(); document.removeEventListener("visibilitychange", onVis) }
  }, [])

  // Parola rotante del titolo: `heroTitleAccent` è una lista separata da "|".
  const words = t("ui.heroTitleAccent").split("|")
  const [wordIndex, setWordIndex] = useState(0)
  useEffect(() => {
    if (heroPaused || words.length < 2 || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = setInterval(() => setWordIndex((i) => i + 1), 2600)
    return () => clearInterval(id)
  }, [heroPaused, words.length])
  const word = words[wordIndex % words.length]

  // Namespace utente (?u=) per il poster: senza, il server non può risolvere le
  // chiavi salvate nel profilo e risponde 503 su profilo fresco. A `/` è
  // stringa vuota.
  const nsSuffix = useMemo(() => {
    const id = currentPathUuid()
    return id ? `&u=${id}` : ""
  }, [])

  // Un film a caso (a ogni refresh) tra quelli delle classifiche giornaliere
  // (JustWatch DAILY_POPULARITY via /api/tmdb/trending), col badge rank reale.
  const hero = useMemo(() => {
    const movies = trending.filter((i) => i.media_type === "movie").sort((a, b) => a.rank - b.rank)
    if (movies.length < 1) return { item: FALLBACK_ITEM, params: FALLBACK_PARAMS }
    const [item] = shuffle(movies)
    return { item, params: `ranking=&rank=${item.rank}` }
  }, [trending])

  const { item } = hero
  // `layout` sempre esplicito: un layout del profilo (Fresh, Card) ignorerebbe
  // `rs`/`bs` e gli stili standard non cambierebbero nulla.
  // URL pulito: la chiave viaggia solo via header x-api-key (useSecurePosterUrl).
  const url = `/api/poster/${item.media_type}/${item.id}?${hero.params}&layout=${style.layout}&layoutOthers=${style.layout}&rs=${style.rs}&bs=${style.bs}&tl=0&gradHeight=25&blur=30&bf=50&bd=40&logoFit=0${landscape ? "&shape=landscape" : ""}${nsSuffix}`
  // Poster TMDB "grezzo" per il confronto (image.tmdb.org è già in CSP img-src);
  // in landscape il backdrop (w780, come il render 768×432).
  // Landscape: "prima" = primo backdrop TMDB pulito (senza testo, iso_639_1
  // null — stessa regola del render server). Se le immagini falliscono o non
  // ci sono backdrop puliti si ripiega sul poster TMDB, ritagliato cover 16:9,
  // così il confronto c'è sempre. Finché la richiesta è in corso non si mostra
  // un poster provvisorio (niente flash poster→backdrop).
  const [clean, setClean] = useState<{ key: string; path: string | null } | null>(null)
  const itemKey = `${item.media_type}:${item.id}`
  useEffect(() => {
    if (!landscape || !item.id) return
    const ctrl = new AbortController()
    fetch(`/api/tmdb/${item.id}/images?type=${item.media_type}&languages=null`, {
      headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined,
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { backdrops?: { file_path: string; iso_639_1: string | null }[] } | null) => {
        const first = d?.backdrops?.find((b) => b.iso_639_1 === null)
        setClean({ key: itemKey, path: first?.file_path ?? null })
      })
      .catch((e) => { if (!ctrl.signal.aborted) setClean({ key: itemKey, path: null }); void e })
    return () => ctrl.abort()
  }, [landscape, item.id, item.media_type, itemKey, tmdbKey])
  const cleanResolved = clean?.key === itemKey
  const beforePath = landscape
    ? (cleanResolved ? (clean.path || item.poster_path) : null)
    : item.poster_path
  const before = beforePath ? posterUrl(beforePath, landscape && cleanResolved && clean.path ? "w780" : "w500") : null
  const hasBefore = before !== null

  useEffect(() => {
    if (heroPaused || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // Riparte da capo a ogni cambio: dopo una freccia lo stile resta il tempo pieno.
    const next = setTimeout(() => { setAnnounce(false); setStyleIndex(styleIndex + 1) }, 3200)
    return () => clearTimeout(next)
  }, [heroPaused, styleIndex])

  useEffect(() => {
    if (!auto || heroPaused || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let raf = 0
    const invite = setTimeout(() => {
      if (!hasBefore || invitedRef.current) return
      const t0 = performance.now()
      const step = (now: number) => {
        const k = Math.min((now - t0) / 1500, 1)
        setPos(Math.round(60 - 25 * Math.sin(Math.PI * k)))
        if (k < 1) raf = requestAnimationFrame(step)
        else invitedRef.current = true
      }
      raf = requestAnimationFrame(step)
    }, 1200)
    return () => {
      clearTimeout(invite)
      cancelAnimationFrame(raf)
    }
  }, [auto, heroPaused, hasBefore])

  const styleName = style.layout === "standard"
    ? `${t(layoutLabelKey(style.layout))}, ${t(style.rs === "vetro" ? "ui.vetro" : "ui.notch")}`
    : t(layoutLabelKey(style.layout))
  const step = (by: number) => { setAnnounce(true); setStyleIndex((i) => i + by) }
  // Opens the Layout page with the style chosen: nothing is saved until Save.
  const useThisStyle = () => {
    requestSettingsStyle({ layout: style.layout, rs: style.rs, bs: style.bs })
    requestSettingsPage("layout")
    editor?.setEditTargetShape(landscape ? "landscape" : "portrait")
    setSettingsOpen(true)
  }
  const tryTitles = [...new Set(
    [...trending].sort((a, b) => a.rank - b.rank).filter((i) => titleOf(i) && titleOf(i).length <= 18).map(titleOf),
  )].slice(0, 3).map((title) => trending.find((i) => titleOf(i) === title)!)

  return (
    <section ref={sectionRef} className="home-hero animate-fade-scale-in-hero">
      <div className="home-hero-copy">
        <h1 className="home-hero-title animate-fade-up" style={{ animationDelay: "0ms" }}>
          {/* Every variant sits in the same cell, the hidden ones reserving the height: no page movement. */}
          <span className="title-line">{t("ui.heroTitleLead")}<span key={word} className="accent-word">{word}</span>{t("ui.heroTitleTail")}</span>
          {words.length > 1 && words.map((w) => <span key={w} className="title-line hero-rotator-sizer" aria-hidden="true">{t("ui.heroTitleLead")}<span className="accent-word">{w}</span>{t("ui.heroTitleTail")}</span>)}
        </h1>
        <p className="home-hero-sub mt-3 animate-fade-up" style={{ animationDelay: "140ms" }}>{t("ui.heroSubtitle")}</p>
        {search ? (
          <div className="home-hero-search animate-fade-up" style={{ animationDelay: "175ms" }}>
            {search}
          </div>
        ) : null}
        {tryTitles.length > 0 && (
          <div className="hero-try">
            <span>{t("ui.heroTry")}</span>
            {tryTitles.map((i) => (
              <button type="button" key={`${i.media_type}:${i.id}`} onClick={() => navigateToPoster(i)}>{titleOf(i)}</button>
            ))}
          </div>
        )}
      </div>

      <div className="podium">
        <div className="podium-glow" aria-hidden="true" />
        <MotionPauseButton paused={motionOff} />
        <div className={landscape ? "hero-stage hero-stage-landscape" : "hero-stage"}>
          {before ? (
            <div className="hero-legend" aria-hidden="true">
              <span>Pictorium</span>
              <span>{t("ui.heroOriginal")}</span>
            </div>
          ) : null}
          <div className="p-frame p-frame-main hero-compare" style={{ "--pos": `${pos}%` } as CSSProperties}>
            {/* M21: la chiave viaggia nell'header x-api-key, mai nel DOM */}
            <SecurePosterImg url={url} loading="eager" />
            {before ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- poster TMDB originale */}
                <img className="hero-before" src={before} alt="" decoding="async" />
                <span className="hero-handle" aria-hidden="true">
                  <span className="hero-knob">
                    <ChevronLeft className="w-4 h-4" strokeWidth={3} />
                    <ChevronRight className="w-4 h-4" strokeWidth={3} />
                  </span>
                </span>
                <input
                  type="range"
                  className="hero-range"
                  min={0}
                  max={100}
                  step={1}
                  value={pos}
                  aria-label="Pictorium / TMDB"
                  onPointerDown={stop}
                  onKeyDown={stop}
                  onChange={(e) => setPos(Number(e.target.value))}
                />
              </>
            ) : null}
          </div>
          <div className="hero-style">
            <button type="button" aria-label={t("ui.scrollPrev")} onClick={() => step(-1)}><ChevronLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" /></button>
            <div>
              <b aria-live={announce ? "polite" : "off"}>{styleName}</b>
              {!toolbarLocked && <button type="button" data-modal-origin className="hero-use" onClick={useThisStyle}>{t("ui.heroUseStyle")}</button>}
            </div>
            <button type="button" aria-label={t("ui.scrollNext")} onClick={() => step(1)}><ChevronRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </section>
  )
}
