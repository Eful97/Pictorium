"use client"

import { useId, useRef, useState, type ReactNode, type Ref } from "react"
import { flushSync } from "react-dom"
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import type { EditTargetShape } from "@/lib/contexts/PosterEditorContext"
import { useGenreSummary } from "@/components/settings/GenrePage"
import { useImageSummary } from "@/components/settings/ImagePage"
import { useLabelsSummary } from "@/components/settings/LabelsPage"
import { useLayoutSummary } from "@/components/settings/LayoutPage"
import { useNetworkSummary } from "@/components/settings/NetworkPage"
import { usePresetSummary } from "@/components/settings/PresetsPanel"
import { useQualitySummary } from "@/components/settings/QualityPage"
import { useRankingSummary } from "@/components/settings/RankingPage"
import { useRatingsSummary } from "@/components/settings/RatingsPage"
import { useThumbnailSummary } from "@/components/settings/ThumbnailPages"
import { useTitleSummary } from "@/components/settings/TitlePage"
import { useGeneralPrefsSummary } from "@/components/settings/GeneralPrefs"
import { PreviewSizeButton, usePreviewCompact } from "@/components/PreviewSizeButton"
import { SettingsSectionPicker } from "@/components/settings/SettingsSectionPicker"
import { SettingsRowsContext } from "@/components/settings/SettingsRows"
import {
  GENERAL_PAGES,
  POSTER_PAGES,
  THUMBNAIL_PAGES,
  isGeneralPage,
  type GeneralPage,
  type SettingsPage,
} from "@/lib/settings-pages"

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
const SHAPES: ReadonlyArray<{ id: EditTargetShape; labelKey: string }> = [
  { id: "portrait", labelKey: "ui.posterShapePortrait" },
  { id: "landscape", labelKey: "ui.posterShapeLandscape" },
  { id: "thumbnail", labelKey: "ui.thumbnailsNav" },
]

interface Props {
  panelRef: Ref<HTMLDivElement>
  /** The exit dialog is open: the panel underneath is inert. */
  covered: boolean
  page: SettingsPage
  /** Phone only: the list of the general pages, before one is opened. */
  listOpen: boolean
  onPage: (page: SettingsPage) => void
  onSection: (section: "poster" | "general") => void
  onBackToList: () => void
  shape: EditTargetShape
  onShape: (shape: EditTargetShape) => void
  showSpace: boolean
  showKeys?: boolean
  /** Current values of the general pages the shell cannot read by itself. */
  summary: Partial<Record<GeneralPage, string>>
  /** Switch of the whole part, next to its title. */
  titleAction?: ReactNode
  saving: boolean
  onClose: () => void
  onReset: () => void
  search: ReactNode
  stage: ReactNode
  banner: ReactNode
  /** Save bar; gets the section button of the phone, on the poster pages. */
  footer: (sectionPicker: ReactNode) => ReactNode
  dialog: ReactNode
  children: ReactNode
}

/** Window of the settings: tabs, dark stage, list of the parts, open page. Only layout: no saving. */
export function SettingsShell({
  panelRef, covered, page, listOpen, onPage, onSection, onBackToList, shape, onShape, showSpace, showKeys = true, summary, titleAction, saving,
  onClose, onReset, search, stage, banner, footer, dialog, children,
}: Props) {
  const { t } = useT()
  const pageTitleId = useId()
  const partShape = shape === "landscape" ? "landscape" : "portrait"
  const values: Partial<Record<string, string>> = {
    ...useGeneralPrefsSummary(),
    preset: usePresetSummary(partShape),
    layout: useLayoutSummary(partShape),
    image: useImageSummary(partShape),
    title: useTitleSummary(),
    ranking: useRankingSummary(partShape),
    labels: useLabelsSummary(partShape),
    genre: useGenreSummary(partShape),
    ratings: useRatingsSummary(partShape),
    quality: useQualitySummary(partShape),
    network: useNetworkSummary(partShape),
    ...useThumbnailSummary(),
    ...summary,
  }
  const general = isGeneralPage(page)
  const posterPages = shape === "thumbnail" ? THUMBNAIL_PAGES : POSTER_PAGES
  const pages = general ? GENERAL_PAGES.filter((p) => (p.id !== "space" || showSpace) && (p.id !== "keys" || showKeys)) : posterPages
  // Phone: the search of the settings is a button on the poster side, open until the page changes.
  const [searchedFrom, setSearchedFrom] = useState<SettingsPage | null>(null)
  const searching = searchedFrom === page
  const searchRef = useRef<HTMLDivElement>(null)
  const toggleSearch = () => {
    flushSync(() => setSearchedFrom(searching ? null : page))
    searchRef.current?.querySelector("input")?.focus()
  }
  const title = [...pages].find((p) => p.id === page)
  const [small, toggleSmall] = usePreviewCompact("(max-width: 767px) and (max-height: 700px) and (orientation: portrait)")
  const compact = !general && small

  const tabs = (
    <div role="group" aria-label={t("ui.settingsTitle")} className="flex min-w-0 items-baseline gap-2 sm:gap-5">
      {(["poster", "general"] as const).map((section) => {
        const active = (section === "general") === general
        return (
          <button
            key={section}
            type="button"
            data-testid={`settings-section-${section}`}
            aria-pressed={active}
            onClick={() => onSection(section)}
            className={`min-h-9 cursor-pointer truncate rounded-md text-lg font-semibold leading-tight tracking-tight sm:text-[22px] lg:text-2xl ${FOCUS_RING} ${
              active ? "text-[#f4efe8]" : "text-[#9a9187] hover:text-[#f4efe8]"
            }`}
          >
            {t(section === "poster" ? "ui.poster" : "ui.settingsGeneral")}
          </button>
        )
      })}
    </div>
  )

  const closeButton = (className: string) => (
    <button
      type="button"
      data-settings-close=""
      aria-label={t("ui.close")}
      disabled={saving}
      onClick={onClose}
      className={`h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 max-md:h-11 max-md:w-11 ${FOCUS_RING} ${className}`}
    >
      <X className="h-4 w-4" />
    </button>
  )

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
      aria-hidden={covered ? true : undefined}
      inert={covered}
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-md animate-fade-in lg:p-4"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-testid="settings-shell"
        onClick={(e) => e.stopPropagation()}
        className={`settings-panel settings-shell flex h-dvh w-full flex-col overflow-hidden bg-surface text-foreground outline-none md:grid lg:h-[min(860px,94dvh)] lg:rounded-[22px] ${
          general
            ? "lg:max-w-[1340px] md:grid-cols-[minmax(240px,34%)_minmax(0,1fr)] md:grid-rows-1"
            : "settings-shell-poster md:grid-cols-[230px_minmax(0,1fr)] md:grid-rows-[min(440px,40dvh)_minmax(0,1fr)] lg:max-w-[1340px] lg:grid-cols-[minmax(300px,34%)_230px_minmax(0,1fr)] lg:grid-rows-1"
        }`}
      >
        <h2 id="settings-dialog-title" className="sr-only">{t("ui.settingsTitle")}</h2>

        {/* Dark side: tabs plus the poster, or plus the list of the general pages. */}
        <div
          data-with-poster={general ? undefined : shape === "portrait" ? "tall" : "wide"}
          data-compact={compact || undefined}
          className={`settings-stage max-md:transition-[height] max-md:duration-200 max-md:data-compact:h-[clamp(210px,36dvh,320px)] max-md:data-compact:py-3 flex min-h-0 shrink-0 flex-col gap-3 bg-[#141210] px-[18px] py-[18px] text-[#f4efe8] lg:px-7 lg:py-[26px] ${
            general ? (listOpen ? "flex-1 md:flex-none" : "") : `${shape === "portrait" ? "h-[54dvh]" : "h-[min(54dvh,390px)]"} relative overflow-y-auto overscroll-contain md:col-span-2 md:overflow-visible md:h-auto lg:col-span-1`
          }`}
        >
          <div className="-order-2 flex shrink-0 items-center justify-between gap-3">
            {general && !listOpen ? (
              <>
                <button
                  type="button"
                  onClick={onBackToList}
                  className={`flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md text-lg font-semibold md:hidden ${FOCUS_RING}`}
                >
                  <ChevronLeft className="h-5 w-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
                  <span className="sr-only">{t("ui.back")}</span>
                  <span className="truncate">{title && t(title.labelKey)}</span>
                </button>
                <div className="hidden md:block">{tabs}</div>
              </>
            ) : tabs}
            <div className="flex shrink-0 gap-1">
              {!general && <PreviewSizeButton compact={compact} onToggle={toggleSmall} className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#2a2622] text-[#f4efe8] md:hidden ${FOCUS_RING}`} />}
              {!general && (
                <button
                  type="button"
                  data-testid="settings-search-open"
                  aria-label={t("ui.settingsSearchPlaceholder")}
                  aria-expanded={searching}
                  onClick={toggleSearch}
                  className={`settings-search-toggle flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#2a2622] md:hidden ${searching ? "text-[#f0774a]" : "text-[#f4efe8]"} ${FOCUS_RING}`}
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              {closeButton(`flex bg-[#2a2622] text-[#f4efe8] ${general ? "md:hidden" : "lg:hidden"}`)}
            </div>
          </div>

          {general ? (
            <>
            <div
              role="navigation"
              aria-label={t("ui.settingsGeneral")}
              // Scrollbar in the outer gutter, on the side opposite the arrows: reversed direction here, restored on the rows.
              className={`-mx-[18px] min-h-0 flex-1 overflow-y-auto px-[18px] [direction:rtl] rtl:[direction:ltr] *:[direction:ltr] rtl:*:[direction:rtl] lg:-mx-7 lg:px-7 ${listOpen ? "" : "max-md:hidden"}`}
            >
              {pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`settings-page-${p.id}`}
                  aria-current={p.id === page ? "page" : undefined}
                  onClick={() => onPage(p.id)}
                  className={`flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 border-t border-[#2e2a25] py-2.5 text-start text-[15px] font-semibold first:border-t-0 ${FOCUS_RING} -outline-offset-2 ${
                    p.id === page ? "md:text-[#f0774a]" : "hover:text-white"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block">{t(p.labelKey)}</span>
                    {values[p.id] && <span className="line-clamp-2 text-[13px] font-normal leading-snug text-[#9a9187]">{values[p.id]}</span>}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#9a9187] rtl:rotate-180" aria-hidden="true" />
                </button>
              ))}
            </div>
            {/* Below the list on larger screens (results open upwards), above it on a phone. */}
            <div className={`-order-1 md:order-none [&_ul]:md:bottom-full [&_ul]:md:mb-1 ${listOpen ? "" : "max-md:hidden"}`}>{search}</div>
            </>
          ) : (
            <>
              <div
                role="group"
                aria-label={t("ui.formatTarget")}
                data-testid="format-target-selector"
                className="flex shrink-0 gap-1 rounded-xl bg-[#221f1b] p-1"
              >
                {SHAPES.map(({ id, labelKey }) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`format-target-${id}`}
                    aria-pressed={shape === id}
                    onClick={() => onShape(id)}
                    className={`min-h-9 min-w-0 flex-1 cursor-pointer truncate rounded-[9px] px-1 text-[13px] font-medium transition ${FOCUS_RING} ${
                      shape === id ? "bg-[#f4efe8] text-[#252321]" : "text-[#b5aca1] hover:text-[#f4efe8]"
                    }`}
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </div>
              {stage}
            </>
          )}
        </div>

        {!general && (
          <div className="settings-poster-nav flex min-h-0 shrink-0 flex-col border-b border-border md:border-b-0 md:border-e">
            <div ref={searchRef} data-searching={searching || undefined} className={`settings-poster-search p-3 pb-1 md:block lg:pt-[26px] ${searching ? "" : "hidden"}`}>{search}</div>
            <div
              role="navigation"
              aria-label={t("ui.poster")}
              className="settings-poster-pages hidden gap-1 md:flex md:min-h-0 md:flex-1 md:flex-col md:overflow-y-auto md:p-3"
            >
              {pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`settings-page-${p.id}`}
                  aria-current={p.id === page ? "page" : undefined}
                  onClick={() => onPage(p.id)}
                  className={`min-h-11 shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3.5 text-start text-sm font-semibold md:w-full md:whitespace-normal ${FOCUS_RING} -outline-offset-2 ${
                    p.id === page ? "bg-surface2 text-accent-orange" : "text-foreground hover:bg-surface2/60"
                  }`}
                >
                  <span className="block">{t(p.labelKey)}</span>
                  {values[p.id] && <span className="hidden text-[13px] font-normal leading-snug text-muted md:line-clamp-2">{values[p.id]}</span>}
                </button>
              ))}
            </div>
            <button
              type="button"
              data-testid="settings-reset-all"
              disabled={saving}
              title={t("ui.settingsResetAllHint")}
              onClick={onReset}
              className={`m-3 hidden min-h-9 cursor-pointer rounded-lg px-3.5 text-start text-[13px] text-muted hover:text-foreground disabled:opacity-40 md:block ${FOCUS_RING}`}
            >
              {t("ui.settingsResetAll")}
            </button>
          </div>
        )}

        <div className={`settings-main min-h-0 min-w-0 flex-1 flex-col ${general && listOpen ? "hidden md:flex" : "flex"}`}>
          <div data-title-action={!!titleAction || undefined} className={`settings-page-heading flex shrink-0 items-center justify-between gap-4 px-[18px] pb-3 pt-[18px] lg:px-7 lg:pt-[26px] ${general || !titleAction ? "max-md:sr-only" : ""}`}>
            <div className="flex min-w-0 flex-1 items-center justify-between gap-3 lg:justify-start">
              <h3 id={pageTitleId} className="flex min-h-9 min-w-0 items-center text-[22px] font-semibold leading-tight tracking-tight lg:text-2xl">
                {title && t(title.labelKey)}
              </h3>
              {titleAction}
            </div>
            {closeButton(`hidden bg-surface2 text-foreground ${general ? "md:flex" : "lg:flex"}`)}
          </div>
          {banner}
          <div
            role="group"
            aria-labelledby={pageTitleId}
            data-testid="settings-body"
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-[18px] pb-5 pt-1 lg:px-7 ${general || !titleAction ? "max-md:pt-4" : ""}`}
          >
            <SettingsRowsContext value={true}>{children}</SettingsRowsContext>
            {!general && (
              <button
                type="button"
                disabled={saving}
                onClick={onReset}
                className={`settings-reset-mobile mt-4 min-h-11 w-full cursor-pointer rounded-xl bg-surface2 text-sm font-medium text-foreground disabled:opacity-40 md:hidden ${FOCUS_RING}`}
              >
                {t("ui.settingsResetAll")}
              </button>
            )}
          </div>
          {footer(!general && (
            <SettingsSectionPicker
              items={posterPages.map((item) => ({ id: item.id, label: t(item.labelKey), value: values[item.id] }))}
              current={page as (typeof posterPages)[number]["id"]}
              onSelect={onPage}
            />
          ))}
        </div>
        {dialog}
      </div>
    </div>
  )
}
