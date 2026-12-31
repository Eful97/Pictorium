"use client"

import React, { useState, useEffect, useRef, useMemo } from "react"
import { usePSelector } from "@/lib/context"
import { X, Check, ChevronDown, Copy, Download, ExternalLink, Star } from "lucide-react"
import QRCode from "qrcode"
import { useT } from "@/lib/contexts/TranslationContext"
import { fetchServerStatus } from "@/lib/guest-guard"
import { copyText } from "@/lib/clipboard"
import { InstallCheckSection } from "@/components/InstallCheckSection"
import { InstallPreview, type InstallTarget } from "@/components/InstallPreview"
import { Modal } from "@/components/ui/Modal"

interface InstallModalProps {
  isOpen: boolean
  onClose: () => void
  manifestUrl?: string
  /** Template primario con `{tmdb_id}` (esatto, niente /find). */
  posterUrlPattern?: string
  /** Template secondario con `{imdb_id}` (fallback universale). */
  posterUrlPatternImdb?: string
  /** Template auto con `{tmdb_id|imdb_id}` (Nuvio: id disponibile per la vista). */
  posterUrlPatternAuto?: string
  /** Varianti Nuvio a formato automatico (`shape={shape}`): combinano il
   *  placeholder id scelto con il placeholder shape (Nuvio sceglie
   *  poster/landscape per vista; square ricade sul verticale). */
  posterUrlPatternNuvio?: string
  posterUrlPatternNuvioImdb?: string
  posterUrlPatternNuvioAuto?: string
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange focus-visible:ring-offset-2 focus-visible:ring-offset-surface"

const LINK_ROW = `flex min-h-11 sm:min-h-[38px] items-center justify-between gap-3 text-sm font-medium text-foreground hover:text-accent-orange transition-colors ${FOCUS_RING}`

/**
 * Latin-script runs inside a translated sentence (brand/product names like
 * "AIOMetadata", multiword instructions like "Poster URL Pattern"). Wrapped
 * in `<bdi>` so each run is directionally self-determined under RTL
 * paragraphs: without isolation, adjacent neutrals (spaces, the "←"/"→"
 * arrow, a trailing period) can attach to the Hebrew runs and the Latin
 * words reorder or drift. Lossless by construction — the parts rejoin to
 * the exact translation, which tests assert.
 */
const LATIN_RUN_RE = /([A-Za-z0-9][A-Za-z0-9 _\-&|/{}()←→+]*[A-Za-z0-9)}\]←→+]|[A-Za-z0-9])/g

function LatinRuns({ text }: { text: string }) {
  const parts = text.split(LATIN_RUN_RE)
  return (
    <>
      {parts.map((part, i) =>
        // Odd indices are the captured Latin runs.
        i % 2 === 1 ? <bdi key={i}>{part}</bdi> : <React.Fragment key={i}>{part}</React.Fragment>,
      )}
    </>
  )
}

/** Riga template copiabile: etichetta facoltativa, URL e pulsante. */
function PatternRow({ value, copyLabel, title }: { value: string; copyLabel: string; title?: string }) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const handleCopy = async () => {
    if (!(await copyText(value))) return
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div>
      {title && <p dir="auto" className="mb-1.5 text-sm font-medium text-foreground">{title}</p>}
      <div className="flex items-center gap-2.5 rounded-xl bg-surface2 p-[5px] ps-3">
        <input
          type="text"
          readOnly
          value={value}
          aria-label={copyLabel}
          // Machine-readable URL template: always LTR (Latin URL + placeholders
          // like {tmdb_id}) even when the document direction is RTL.
          dir="ltr"
          className="min-w-0 flex-1 truncate bg-transparent font-mono text-xs text-zinc-300 select-all focus:outline-none focus-visible:underline"
        />
        <button
          type="button"
          onClick={handleCopy}
          className={`flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] px-3.5 text-[13px] font-semibold transition active:scale-95 ${FOCUS_RING} ${
            copied ? "bg-emerald-500/20 text-emerald-300" : "bg-accent-orange-strong text-white hover:bg-accent-orange-strong/90"
          }`}
        >
          {copied ? <Check className="tick-draw h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{t(copied ? "ui.copied" : "ui.copyManifest")}</span>
        </button>
      </div>
    </div>
  )
}

/** QR code con placeholder di caricamento. */
function QrFigure({ svg }: { svg: string }) {
  const { t } = useT()
  return (
    <div className="mx-auto w-[122px] text-center">
      {svg ? (
        <div
          className="rounded-[10px] bg-white p-1.5 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
          role="img"
          aria-label={t("ui.qrAria")}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div dir="auto" className="flex h-[122px] items-center justify-center rounded-[10px] bg-surface2 text-xs text-zinc-400">
          {t("ui.qrGenerating")}
        </div>
      )}
      <p dir="auto" className="mt-2 text-xs leading-snug text-zinc-400">{t("ui.scanQr")}</p>
    </div>
  )
}

type PatternKind = "tmdb" | "imdb" | "auto"

/** Quale id usa il template; la scelta vale per AIOMetadata e Nuvio. */
function PatternKindSelect({ id, value, onChange }: { id: string; value: PatternKind; onChange: (kind: PatternKind) => void }) {
  const { t } = useT()
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <label htmlFor={id} className="text-zinc-400">ID</label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as PatternKind)}
        className={`h-9 cursor-pointer rounded-lg bg-surface text-sm font-medium text-foreground ${FOCUS_RING}`}
      >
        <option value="auto">{t("ui.patternAuto")}</option>
        <option value="tmdb">TMDB ID</option>
        <option value="imdb">IMDb ID</option>
      </select>
    </div>
  )
}

/** Nomi propri, non tradotti. */
const TARGETS: Record<InstallTarget, { name: string; descKey: string }> = {
  stremio: { name: "Stremio", descKey: "ui.installDestStremio" },
  aio: { name: "AIOMetadata", descKey: "ui.installDestAio" },
  nuvio: { name: "Nuvio", descKey: "ui.installDestNuvio" },
}

export function InstallModal({
  isOpen,
  onClose,
  manifestUrl: propManifestUrl,
  posterUrlPattern,
  posterUrlPatternImdb,
  posterUrlPatternAuto,
  posterUrlPatternNuvio,
  posterUrlPatternNuvioImdb,
  posterUrlPatternNuvioAuto,
}: InstallModalProps) {
  const { t } = useT()
  // Device config token (local-only spaces): the install carries the device
  // catalog selection where no namespace exists.
  const localConfigToken = usePSelector((v) => v.localConfigToken)
  // Destinazione scelta: "stremio" di default.
  const [activeTab, setActiveTab] = useState<InstallTarget>("stremio")
  const [hubMode, setHubMode] = useState<"all" | "catalogs" | "search">("all")
  const [copied, setCopied] = useState(false)
  // Quale placeholder id usa il template: Auto (default), TMDB o IMDb.
  const [patternKind, setPatternKind] = useState<PatternKind>("auto")
  const [qrSvg, setQrSvg] = useState<string>("")
  // 320 finché il server non risponde: è il valore che regge ovunque.
  const [thumbnailWidth, setThumbnailWidth] = useState(320)
  useEffect(() => {
    let live = true
    fetchServerStatus().then((s) => { if (live) setThumbnailWidth(s.thumbnailWidth) }, () => {})
    return () => { live = false }
  }, [])
  const [baseManifestUrl, setBaseManifestUrl] = useState(propManifestUrl || "")
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (propManifestUrl) {
      setBaseManifestUrl(propManifestUrl)
      return
    }
    if (typeof window === "undefined") return
    const path = window.location.pathname
    const params = new URLSearchParams(window.location.search)
    const cParam = params.get("config") || params.get("c")
    const uParam = params.get("u") || params.get("user")

    if (path.startsWith("/c/")) {
      const seg = path.split("/")[2]
      if (seg && seg !== "manifest.json" && seg !== "configure") {
        setBaseManifestUrl(`${window.location.origin}/c/${seg}/manifest.json`)
        return
      }
    }
    if (path.startsWith("/u/")) {
      const seg = path.split("/")[2]
      if (seg && seg !== "manifest.json" && seg !== "configure") {
        setBaseManifestUrl(`${window.location.origin}/u/${seg}/manifest.json`)
        return
      }
    }
    if (cParam) {
      setBaseManifestUrl(`${window.location.origin}/c/${cParam}/manifest.json`)
      return
    }
    if (uParam) {
      setBaseManifestUrl(`${window.location.origin}/u/${uParam}/manifest.json`)
      return
    }
    // Namespace-less spaces (local-only): carry the device catalog selection
    // in a signed token instead of the empty global defaults.
    if (localConfigToken) {
      setBaseManifestUrl(`${window.location.origin}/c/${encodeURIComponent(localConfigToken)}/manifest.json`)
      return
    }
    setBaseManifestUrl(`${window.location.origin}/manifest.json`)
  }, [propManifestUrl, isOpen, localConfigToken])

  const resolvedManifestUrl = useMemo(() => {
    if (!baseManifestUrl) return ""
    if (hubMode === "all") return baseManifestUrl
    try {
      const urlObj = new URL(baseManifestUrl)
      urlObj.searchParams.set("mode", hubMode)
      return urlObj.toString()
    } catch {
      const sep = baseManifestUrl.includes("?") ? "&" : "?"
      return `${baseManifestUrl}${sep}mode=${hubMode}`
    }
  }, [baseManifestUrl, hubMode])

  const stremioDeepLink = (resolvedManifestUrl || "").replace(/^https?:\/\//, "stremio://")
  const stremioWebLink = `https://web.stremio.com/#/addons?addon=${encodeURIComponent(resolvedManifestUrl || "")}`

  // Destinazioni esterne: ciascuna visibile solo se i relativi template sono forniti.
  const hasAio = Boolean(posterUrlPattern || posterUrlPatternImdb || posterUrlPatternAuto)
  const hasNuvio = Boolean(posterUrlPatternNuvio || posterUrlPatternNuvioImdb || posterUrlPatternNuvioAuto)

  const availableTabs = useMemo<InstallTarget[]>(() => {
    const tabs: InstallTarget[] = ["stremio"]
    if (hasAio) tabs.push("aio")
    if (hasNuvio) tabs.push("nuvio")
    return tabs
  }, [hasAio, hasNuvio])

  const hasTabs = availableTabs.length > 1

  useEffect(() => {
    if (!availableTabs.includes(activeTab)) {
      setActiveTab("stremio")
    }
  }, [activeTab, availableTabs])

  // Template per AIOMetadata (base, nessun placeholder shape)
  const displayedPatternAio = useMemo(() => {
    return (
      (patternKind === "tmdb" ? posterUrlPattern : patternKind === "imdb" ? posterUrlPatternImdb : posterUrlPatternAuto) ||
      posterUrlPattern ||
      posterUrlPatternImdb ||
      posterUrlPatternAuto ||
      ""
    )
  }, [patternKind, posterUrlPattern, posterUrlPatternImdb, posterUrlPatternAuto])

  // Template per Nuvio (formato automatico con shape={shape})
  const displayedPatternNuvio = useMemo(() => {
    return (
      (patternKind === "tmdb"
        ? posterUrlPatternNuvio
        : patternKind === "imdb"
        ? posterUrlPatternNuvioImdb
        : posterUrlPatternNuvioAuto) ||
      posterUrlPatternNuvio ||
      posterUrlPatternNuvioImdb ||
      posterUrlPatternNuvioAuto ||
      ""
    )
  }, [patternKind, posterUrlPatternNuvio, posterUrlPatternNuvioImdb, posterUrlPatternNuvioAuto])

  /**
   * AIO Episode Thumbnail URL Pattern. The thumbnail route only accepts a
   * numeric TMDB id, so the path is always `{tmdb_id}` regardless of the
   * poster placeholder choice. Host, namespace (`u`), request API key
   * (`api_key`), live policy (`live=1`) and cache-buster (`rv`) are inherited
   * from the poster template.
   *
   * The API key is NOT an extra exposure: it already travels in the poster
   * template this same dialog hands to AIO, and local instances (key stored in
   * localStorage, no server-side key) resolve it only from the request URL on
   * BOTH routes (`resolveRouteApiKey` reads `api_key`). Dropping it here made
   * thumbnails answer 502 (TMDB 401) while posters worked. When the key lives
   * server-side the poster template omits it, so nothing is copied.
   */
  const thumbnailPattern = useMemo(() => {
    if (!displayedPatternAio) return ""
    try {
      const source = new URL(displayedPatternAio)
      const params = new URLSearchParams()
      params.set("still", "{thumbnail}")
      params.set("w", String(thumbnailWidth))
      params.set("badges", "both")
      params.set("blur", "{blur}")
      const namespace = source.searchParams.get("u")
      if (namespace) params.set("u", namespace)
      const apiKey = source.searchParams.get("api_key")
      if (apiKey) params.set("api_key", apiKey)
      if (source.searchParams.get("live") === "1") params.set("live", "1")
      const renderVersion = source.searchParams.get("rv")
      if (renderVersion) params.set("rv", renderVersion)
      // AIO placeholders travel literally (never percent-encoded): only the
      // two placeholders inside the query are restored here, the path is
      // built verbatim.
      const query = params.toString().replace(/%7B(thumbnail|blur)%7D/gi, "{$1}")
      return `${source.origin}/api/thumbnail/tv/{tmdb_id}/season/{season}/episode/{episode}?${query}`
    } catch {
      return ""
    }
  }, [displayedPatternAio, thumbnailWidth])

  useEffect(() => {
    if (!isOpen || !resolvedManifestUrl) return
    QRCode.toString(resolvedManifestUrl, {
      type: "svg",
      margin: 1,
      width: 160,
      color: {
        dark: "#000000",
        light: "#ffffff",
      },
    })
      .then((svg) => setQrSvg(svg))
      .catch(() => setQrSvg(""))
  }, [isOpen, resolvedManifestUrl])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  if (!isOpen) return null

  const handleCopy = async () => {
    if (!(await copyText(resolvedManifestUrl))) return
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  const renderActions = (target: InstallTarget) => {
    if (target === "stremio") {
      return (
        <div className="grid gap-5 sm:grid-cols-[1fr_122px]">
          <div className="min-w-0">
            <button
              type="button"
              onClick={handleCopy}
              className={`flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold transition active:scale-[0.98] ${FOCUS_RING} ${
                copied ? "bg-emerald-500/20 text-emerald-300" : "bg-accent-orange-strong text-white hover:bg-accent-orange-strong/90"
              }`}
            >
              {copied ? <Check className="tick-draw h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span>{t(copied ? "ui.copied" : "ui.copyManifest")}</span>
            </button>
            <div className="mt-1.5 divide-y divide-border">
              <a href={stremioDeepLink} className={LINK_ROW}>
                <span>{t("ui.installInApp")}</span>
                <Download className="h-4 w-4 shrink-0 text-zinc-400" />
              </a>
              <a href={stremioWebLink} target="_blank" rel="noopener noreferrer" className={LINK_ROW}>
                <span>{t("ui.openWebStremio")}</span>
                <ExternalLink className="h-4 w-4 shrink-0 text-zinc-400" />
              </a>
              {/* Link rapido a Nuvio */}
              <a href="https://nuvio.tv" target="_blank" rel="noopener noreferrer" className={LINK_ROW}>
                <span>{t("ui.openNuvio")}</span>
                <ExternalLink className="h-4 w-4 shrink-0 text-zinc-400" />
              </a>
              {/* Su telefono il QR serve di rado: si apre a richiesta. */}
              <details className="group sm:hidden">
                <summary className={`${LINK_ROW} cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden`}>
                  <span>{t("ui.installOtherDevice")}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
                </summary>
                <div className="py-3"><QrFigure svg={qrSvg} /></div>
              </details>
            </div>
          </div>
          <div className="hidden sm:block"><QrFigure svg={qrSvg} /></div>
        </div>
      )
    }
    const aio = target === "aio"
    return (
      <div className="space-y-3.5">
        <p dir="auto" className="text-[13px] leading-relaxed text-zinc-400">
          <LatinRuns text={t(aio ? "ui.installAioDesc" : "ui.installNuvioDesc")} />
        </p>
        <PatternRow
          value={aio ? displayedPatternAio : displayedPatternNuvio}
          copyLabel={t("ui.aiomLinkTitle")}
          title={aio ? t("ui.poster") : undefined}
        />
        {aio && thumbnailPattern && (
          <PatternRow
            value={thumbnailPattern}
            copyLabel={t("ui.installThumbnailPatternTitle")}
            title={t("ui.episodeThumbnails")}
          />
        )}
        <PatternKindSelect id={`pattern-kind-select-${target}`} value={patternKind} onChange={setPatternKind} />
      </div>
    )
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="install-hub-title"
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center sm:p-4 bg-black/70 backdrop-blur-md animate-fade-in"
      className="h-dvh sm:h-auto sm:max-h-[92dvh] lg:h-[660px] !max-w-none sm:!max-w-xl lg:!max-w-[1080px] flex flex-col overflow-hidden !rounded-none sm:!rounded-[22px] !border-0 !bg-surface !p-0 !space-y-0"
    >
      <h2 id="install-hub-title" dir="auto" className="sr-only">{t("ui.installHubTitle")}</h2>
      {/* Un solo pulsante: sopra l'anteprima scura finché le colonne sono impilate. */}
      <button
        type="button"
        onClick={onClose}
        aria-label={t("ui.close")}
        className={`absolute end-[18px] top-[18px] z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#2a2622] text-[#f4efe8] transition active:scale-95 lg:end-7 lg:top-[26px] lg:bg-surface2 lg:text-foreground ${FOCUS_RING}`}
      >
        <X className="h-4 w-4" />
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[556fr_524fr] lg:overflow-hidden">
        <InstallPreview
          target={activeTab}
          catalogs={hubMode !== "search"}
          search={hubMode !== "catalogs"}
          onToggleCatalogs={() => setHubMode(hubMode === "search" ? "all" : "search")}
          onToggleSearch={() => setHubMode(hubMode === "catalogs" ? "all" : "catalogs")}
        />

        <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-y-auto">
          <fieldset aria-labelledby="install-where-heading" className="min-w-0 px-[18px] pt-[18px] lg:px-7 lg:pt-[26px]">
            <h3
              id="install-where-heading"
              dir="auto"
              className="mb-3 flex min-h-9 items-center text-[22px] font-semibold leading-tight tracking-tight text-foreground lg:mb-4 lg:pe-14 lg:text-2xl"
            >
              {t("ui.installWhere")}
            </h3>
            {availableTabs.map((target) => {
              const selected = activeTab === target
              return (
                <div key={target} className="border-t border-border">
                  <label className={`flex items-start gap-3 py-3.5 ${hasTabs ? "cursor-pointer" : ""}`}>
                    {hasTabs && (
                      <input
                        type="radio"
                        name="install-target"
                        value={target}
                        checked={selected}
                        onChange={() => setActiveTab(target)}
                        aria-describedby={`install-desc-${target}`}
                        aria-label={TARGETS[target].name}
                        className={`mt-px h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-full border-[1.5px] border-muted checked:border-[6px] checked:border-accent-orange-strong checked:bg-white ${FOCUS_RING}`}
                      />
                    )}
                    <span className="min-w-0">
                      <span className="block text-base font-semibold leading-snug text-foreground">{TARGETS[target].name}</span>
                      <span id={`install-desc-${target}`} dir="auto" className="block text-[13px] text-zinc-400">
                        {t(TARGETS[target].descKey)}
                      </span>
                    </span>
                  </label>
                  <div id={`install-panel-${target}`} hidden={!selected} className={`pb-[18px] ${hasTabs ? "sm:ps-8" : ""}`}>
                    {renderActions(target)}
                  </div>
                </div>
              )
            })}
          </fieldset>

          {/* Controllo live del link scelto: non blocca mai. */}
          <div className="mt-auto">
            <div hidden={activeTab !== "stremio"}>
              <InstallCheckSection manifestUrl={resolvedManifestUrl} />
            </div>
            <a
              href="https://github.com/Eful97/Pictorium"
              target="_blank"
              rel="noopener noreferrer"
              className={`group mx-[18px] flex items-center gap-2.5 border-t border-border py-3.5 text-[13px] text-zinc-400 transition-colors hover:text-foreground lg:mx-7 ${FOCUS_RING}`}
            >
              <Star className="h-4 w-4 shrink-0 text-accent-orange group-hover:fill-current" aria-hidden="true" />
              <span dir="auto" className="min-w-0 flex-1">{t("ui.installStar")}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </Modal>
  )
}
