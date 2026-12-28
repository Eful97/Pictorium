"use client"

import React from "react"
import { Search } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

export type InstallTarget = "stremio" | "aio" | "nuvio"

/** Poster statici del wall (public/poster-wall): nessun render live. */
const wall = (names: string) => names.split(" ").map((name) => `/poster-wall/${name}.webp`)

const SEARCH_RESULTS = wall("the-bear the-witcher the-mandalorian the-last-of-us the-batman")
const MOVIES = wall("dune-part-two oppenheimer top-gun-maverick barbie spider-man-no-way-home")
const SERIES = wall("arcane shogun fallout wednesday squid-game")
const AIO_FIRST = wall("shogun wednesday the-batman arcane barbie")
const AIO_SECOND = wall("fallout dune-part-two the-mandalorian spider-man-into-the-spider-verse the-bear")
const NUVIO_PORTRAIT = wall("top-gun-maverick arcane oppenheimer the-witcher")
const NUVIO_LANDSCAPE = wall("dune joker mad-max-fury-road")
const NUVIO_LANDSCAPE_MORE = wall("avengers-endgame dark parasite")
const EPISODES = ["wednesday", "the-last-of-us", "stranger-things"].map((name) => `/install-preview/episode-${name}.webp`)

/** Solo da lg: sotto, l'anteprima è una striscia sopra le azioni. */
const WIDE_ONLY = "hidden lg:block"

/** Riga di poster che esce dal bordo; spenta, resta la sagoma tratteggiata. */
function PosterRow({ images, height, landscape, off }: { images: string[]; height: string; landscape?: boolean; off?: boolean }) {
  return (
    <div aria-hidden="true" className="flex gap-2.5">
      {images.map((src) => (
        <div
          key={src}
          className={`shrink-0 overflow-hidden rounded-lg border-[1.5px] ${height} ${landscape ? "aspect-video" : "aspect-[2/3]"} ${
            off ? "border-dashed border-[#4a4540]" : "border-transparent"
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- poster statico decorativo */}
          <img
            src={src}
            alt=""
            decoding="async"
            className={`h-full w-full rounded-md object-cover transition-opacity duration-300 motion-reduce:transition-none ${off ? "opacity-0" : ""}`}
          />
        </div>
      ))}
    </div>
  )
}

function PartHeading({ children }: { children: React.ReactNode }) {
  return <h4 dir="auto" className="mb-3 text-[17px] font-semibold tracking-tight">{children}</h4>
}

/** Intestazione di una parte dell'add-on: l'interruttore la include o la toglie. */
function PartSwitch({ label, on, locked, onToggle }: { label: string; on: boolean; locked: boolean; onToggle: () => void }) {
  return (
    <label className={`mb-3 flex items-center justify-between gap-3 pe-[18px] lg:pe-7 ${locked ? "" : "cursor-pointer"}`}>
      <span dir="auto" className="text-[17px] font-semibold tracking-tight">{label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        disabled={locked}
        onChange={onToggle}
        className="relative h-[26px] w-11 shrink-0 cursor-[inherit] appearance-none rounded-full bg-[#5a544d] transition-colors before:absolute before:start-[3px] before:top-[3px] before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-[inset-inline-start] checked:bg-accent-orange-strong checked:before:start-[21px] motion-reduce:before:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210]"
      />
    </label>
  )
}

interface InstallPreviewProps {
  target: InstallTarget
  catalogs: boolean
  search: boolean
  onToggleCatalogs: () => void
  onToggleSearch: () => void
}

/**
 * Lato sinistro dell'Install Hub: mostra cosa si ottiene con la destinazione
 * scelta. Resta scuro in entrambi i temi, come lo schermo su cui andrà.
 */
export function InstallPreview({ target, catalogs, search, onToggleCatalogs, onToggleSearch }: InstallPreviewProps) {
  const { t } = useT()
  const addon = target === "stremio"
  return (
    <div className="min-w-0 overflow-hidden bg-[#141210] py-[18px] ps-[18px] text-[#f4efe8] lg:pb-0 lg:pt-[26px] lg:ps-7">
      <h3
        id={addon ? "install-mode-heading" : undefined}
        dir="auto"
        className="mb-4 flex min-h-9 items-center pe-16 text-[22px] font-semibold leading-tight tracking-tight lg:pe-7 lg:text-2xl"
      >
        {t(addon ? "ui.installWhatInclude" : "ui.installWhatYouGet")}
      </h3>

      {addon && (
        <div role="group" aria-labelledby="install-mode-heading">
          {/* L'ultima parte accesa è bloccata: un add-on vuoto non esiste. */}
          <PartSwitch label={t("ui.modeSearch")} on={search} locked={search && !catalogs} onToggle={onToggleSearch} />
          <div
            aria-hidden="true"
            className={`mb-3 me-[18px] flex h-9 items-center gap-2.5 rounded-full border-[1.5px] px-4 text-sm lg:me-7 lg:h-10 ${
              search ? "border-transparent bg-[#2a2622]" : "border-[#4a4540] text-[#4a4540]"
            }`}
          >
            <Search className="h-4 w-4" />
            {search && <span>the</span>}
          </div>
          <div className={WIDE_ONLY}>
            <PosterRow images={SEARCH_RESULTS} height="h-[104px]" off={!search} />
          </div>
          <div className="mt-4 lg:mt-6">
            <PartSwitch label={t("ui.modeCatalogs")} on={catalogs} locked={catalogs && !search} onToggle={onToggleCatalogs} />
            <p dir="auto" className="mb-2 text-[13px] text-[#b9b0a5]">{t("ui.movieLabel")}</p>
            <PosterRow images={MOVIES} height="h-[118px] lg:h-[150px]" off={!catalogs} />
            <div className={WIDE_ONLY}>
              <p dir="auto" className="mb-2 mt-4 text-[13px] text-[#b9b0a5]">{t("ui.tvLabel")}</p>
              <PosterRow images={SERIES} height="h-[150px]" off={!catalogs} />
            </div>
          </div>
        </div>
      )}

      {target === "aio" && (
        <>
          <PartHeading>{t("ui.poster")}</PartHeading>
          <PosterRow images={AIO_FIRST} height="h-[118px] lg:h-[168px]" />
          <div className={WIDE_ONLY}>
            <div className="mt-2.5"><PosterRow images={AIO_SECOND} height="h-[168px]" /></div>
            <div className="mt-6"><PartHeading>{t("ui.episodeThumbnails")}</PartHeading></div>
            <PosterRow images={EPISODES} height="h-[110px]" landscape />
          </div>
        </>
      )}

      {target === "nuvio" && (
        <>
          <PartHeading>{t("ui.posterShapePortrait")}</PartHeading>
          <PosterRow images={NUVIO_PORTRAIT} height="h-[118px] lg:h-[214px]" />
          <div className={WIDE_ONLY}>
            <div className="mt-6"><PartHeading>{t("ui.posterShapeLandscape")}</PartHeading></div>
            <PosterRow images={NUVIO_LANDSCAPE} height="h-[116px]" landscape />
            <div className="mt-2.5"><PosterRow images={NUVIO_LANDSCAPE_MORE} height="h-[116px]" landscape /></div>
          </div>
        </>
      )}
    </div>
  )
}
