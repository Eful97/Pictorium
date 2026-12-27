"use client"

import { FileText, Globe, Image as ImageIcon, Palette, RectangleHorizontal, RectangleVertical, RotateCcw, Sun, Tv } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { ThemeToggle } from "@/components/ThemeToggle"
import { CHART_REGIONS, GLOBAL_REGION_CODE, REGIONS } from "@/lib/regions"
import { TITLE_LANG_AUTO } from "@/lib/title-language"
import { UI_LANGUAGES } from "@/lib/utils"
import { RequiresSaveBadge } from "@/components/settings/RequiresSaveBadge"
import { ImmediateBadge } from "@/components/settings/ImmediateBadge"

const SOURCE_NAMES = { tmdb: "TMDB", tvdb: "TVDB", imdb: "IMDb" } as const

/** Pulsante fonte con il logo del servizio; il nome resta per tooltip e screen reader. */
function SourceButton({ source, active, disabled, onSelect }: {
  source: keyof typeof SOURCE_NAMES
  active: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-label={SOURCE_NAMES[source]}
      aria-pressed={active}
      title={SOURCE_NAMES[source]}
      className={`inline-flex items-center justify-center px-2.5 py-1.5 min-h-[40px] rounded-xl transition duration-150 cursor-pointer touch-manipulation disabled:opacity-30 disabled:grayscale disabled:cursor-not-allowed ${
        active
          ? "bg-white/20 ring-1 ring-accent-orange shadow-sm"
          : "bg-white/5 opacity-70 enabled:hover:bg-white/10 enabled:hover:opacity-100"
      }`}
    >
      <RatingSourceIcon id={source} className="h-7 w-11" />
    </button>
  )
}

/** Scheda Prefs (localizzazione, metadati episodi, rotazione automatica, aspetto). Estratta da SettingsPanel: solo JSX + context. */
export function PrefsPanel({ active }: { active: boolean }) {
  const lang = usePSelector((v) => v.lang)
  const pickLang = usePSelector((v) => v.pickLang)
  const uiAccent = usePSelector((v) => v.uiAccent)
  const setUiAccent = usePSelector((v) => v.setUiAccent)
  const { t } = useT()
  const ed = usePosterEditor()
  // La trama la risolve il server: conta la chiave dello spazio, o quella
  // d'istanza fuori da uno spazio. Senza chiave il server ripiega su TMDB.
  const currentUserId = usePSelector((v) => v.currentUserId)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  const instanceHasOmdbKey = usePSelector((v) => v.instanceHasOmdbKey)
  const hasOmdbKey = currentUserId ? serverKeyStatus?.omdb === true : instanceHasOmdbKey
  const activePlotSource = ed.defaultPlotSource === "imdb" && !hasOmdbKey ? "tmdb" : ed.defaultPlotSource
  return (
    <div
      role="tabpanel"
      aria-label={t("ui.settingsTabPrefs")}
      className={`space-y-4 text-xs ${active ? "block animate-tab-fade-in" : "hidden"}`}
    >
      {/* Gruppo 1: Lingua & Localizzazione */}
      <section
        aria-labelledby="prefs-language-title"
        className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm"
      >
        <h3 id="prefs-language-title" className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
          <Globe className="w-4 h-4 text-accent-orange" />
          <span>{t("ui.chooseLanguage")} & {t("ui.region")}</span>
        </h3>
        <p className="text-[11px] text-zinc-400 leading-relaxed -mt-1.5">{t("ui.prefsLanguageDesc")}</p>
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium">{t("ui.chooseLanguage")}<ImmediateBadge /></span>
            <select
              value={lang}
              onChange={(e) => {
                pickLang(e.target.value)
              }}
              aria-label={t("ui.chooseLanguage")}
              className="max-w-[210px] truncate px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-accent-orange/50 cursor-pointer touch-manipulation"
            >
              {UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="bg-zinc-900 text-zinc-100">
                  {l.flag} {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium">{t("ui.titleLang")}<RequiresSaveBadge /></span>
            <select
              value={ed.defaultTitleLang}
              onChange={(e) => {
                ed.setDefaultTitleLang(e.target.value)
              }}
              aria-label={t("ui.titleLang")}
              className="max-w-[210px] truncate px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-accent-orange/50 cursor-pointer touch-manipulation"
            >
              <option value={TITLE_LANG_AUTO} className="bg-zinc-900 text-zinc-100">{t("ui.dateFormatLocale")}</option>
              {UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="bg-zinc-900 text-zinc-100">
                  {l.flag} {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium">{t("ui.region")}<RequiresSaveBadge /></span>
            <select
              value={ed.defaultRegion}
              onChange={(e) => {
                ed.setDefaultRegion(e.target.value)
              }}
              aria-label={t("ui.region")}
              className="max-w-[210px] truncate px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-accent-orange/50 cursor-pointer touch-manipulation"
            >
              {CHART_REGIONS.map((r) => (
                <option key={r.code} value={r.code} className="bg-zinc-900 text-zinc-100">
                  {r.flag} {r.code === GLOBAL_REGION_CODE ? t("ui.regionGlobal") : r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium">{t("ui.preRegion2Label")}<RequiresSaveBadge /></span>
            <select
              value={ed.defaultPreRegion2 ?? ""}
              onChange={(e) => {
                ed.setDefaultPreRegion2(e.target.value || null)
              }}
              aria-label={t("ui.preRegion2Label")}
              className="max-w-[210px] truncate px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-accent-orange/50 cursor-pointer touch-manipulation"
            >
              <option value="" className="bg-zinc-900 text-zinc-100">{t("ui.preRegion2None")}</option>
              {REGIONS.map((r) => (
                <option key={r.code} value={r.code} className="bg-zinc-900 text-zinc-100">
                  {r.flag} {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium">{t("ui.dateFormat")}<RequiresSaveBadge /></span>
            <select
              value={ed.defaultDateFormat}
              onChange={(e) => {
                ed.setDefaultDateFormat(e.target.value as "locale" | "dmy" | "mdy" | "iso")
              }}
              aria-label={t("ui.dateFormat")}
              className="max-w-[210px] truncate px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-accent-orange/50 cursor-pointer touch-manipulation"
            >
              <option value="locale" className="bg-zinc-900 text-zinc-100">{t("ui.dateFormatLocale")}</option>
              <option value="dmy" className="bg-zinc-900 text-zinc-100">{t("ui.dateFormatDmy")}</option>
              <option value="mdy" className="bg-zinc-900 text-zinc-100">{t("ui.dateFormatMdy")}</option>
              <option value="iso" className="bg-zinc-900 text-zinc-100">{t("ui.dateFormatIso")}</option>
            </select>
          </div>
        </div>
        <div className="space-y-1.5 pt-1 border-t border-white/[0.04]">
          <p className="text-xs text-zinc-400 leading-relaxed">{t("ui.titleLangHint")}</p>
          <p className="text-xs text-zinc-400 leading-relaxed">{t("ui.regionHint")}</p>
          <p className="text-xs text-zinc-400 leading-relaxed">{t("ui.preRegion2Hint")}</p>
          <p className="text-xs text-zinc-400 leading-relaxed">{t("ui.dateFormatHint")}</p>
        </div>
      </section>

      {/* Gruppo 2: Fonte Metadati Serie & Episodi */}
      <section
        aria-labelledby="prefs-episode-metadata-title"
        className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm"
      >
        <h3 id="prefs-episode-metadata-title" className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
          <Tv className="w-4 h-4 text-sky-400" />
          <span>{t("ui.episodeMetadataSource")}</span>
          <RequiresSaveBadge />
        </h3>
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <span className="text-zinc-200 text-xs sm:text-sm font-medium">{t("ui.thumbnailSource")}</span>
          <div className="flex gap-2">
            {(["tmdb", "tvdb"] as const).map((src) => (
              <SourceButton
                key={src}
                source={src}
                active={(ed.defaultEpisodeMetadataSource ?? ed.episodeMetadataSource) === src}
                onSelect={() => ed.setDefaultEpisodeMetadataSource(src)}
              />
            ))}
          </div>
        </div>
        <p className="text-xs text-zinc-400 leading-relaxed pt-1 border-t border-white/[0.04]">
          {t("ui.episodeMetadataSourceHint")}
        </p>
        <div className="py-1.5 space-y-1">
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
              <Tv className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>{t("ui.episodeThumbnails")}</span>
            </span>
            <Toggle
              value={ed.defaultEpisodeThumbnails}
              onChange={(v) => {
                ed.setDefaultEpisodeThumbnails(v)
              }}
              label={t("ui.episodeThumbnails")}
            />
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed pl-6">
            {t("ui.episodeThumbnailsHint")}
          </p>
        </div>
        <div className="py-1.5 space-y-1 pt-3 border-t border-white/[0.04]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
              <FileText className="w-4 h-4 text-zinc-400 shrink-0" />
              <span>{t("ui.plotSource")}</span>
            </span>
            <div className="flex gap-2">
              {(["tmdb", "tvdb", "imdb"] as const).map((src) => (
                <SourceButton
                  key={src}
                  source={src}
                  active={activePlotSource === src}
                  disabled={src === "imdb" && !hasOmdbKey}
                  onSelect={() => ed.setDefaultPlotSource(src)}
                />
              ))}
            </div>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed pl-6">
            {t("ui.plotSourceHint")}
          </p>
        </div>
      </section>

      {/* Gruppo 3: Default Rotazione — portrait, scope e landscape in un'unica card */}
      <section
        aria-labelledby="prefs-rotation-title"
        className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm"
      >
        <h3 id="prefs-rotation-title" className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
          <RotateCcw className="w-4 h-4 text-emerald-400" />
          <span>{t("ui.autoRotate")}</span>
          <RequiresSaveBadge />
        </h3>
        <fieldset className="min-w-0 border-0 p-0 m-0">
          <legend className="sr-only">{t("ui.autoRotate")}</legend>
          <p className="text-[11px] text-zinc-400 leading-relaxed pb-1">{t("ui.autoRotateHint")}</p>
          <div className="space-y-1 divide-y divide-white/[0.04]">
            <div className="flex items-center justify-between py-1.5">
              <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
                <RectangleVertical className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t("ui.autoRotateDefaultPortrait")}</span>
              </span>
              <Toggle
                value={ed.defaultAutoRotateClean}
                onChange={(v) => {
                  ed.setDefaultAutoRotateClean(v)
                }}
                label={t("ui.autoRotateDefaultPortrait")}
              />
            </div>
            {ed.defaultAutoRotateClean && (
              <div className="py-1.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 text-zinc-400 shrink-0" />
                    <span>{t("ui.rotationScope")}</span>
                  </span>
                  <div className="flex items-center gap-3 text-xs text-zinc-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={ed.defaultRotationIncludeNonClean}
                        onChange={(e) => ed.setDefaultRotationIncludeNonClean(e.target.checked)} />
                      {t("ui.rotationScopeMyLanguage")}
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={ed.defaultRotationIncludeOriginal}
                        onChange={(e) => ed.setDefaultRotationIncludeOriginal(e.target.checked)} />
                      {t("ui.rotationScopeOriginalLanguage")}
                    </label>
                  </div>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed pl-6">
                  {t("ui.rotationScopeDefaultHint")}
                </p>
              </div>
            )}
            <div className="flex items-center justify-between py-1.5">
              <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
                <RectangleHorizontal className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t("ui.autoRotateDefaultLandscape")}</span>
              </span>
              <Toggle
                value={ed.defaultAutoRotateBackdrop}
                onChange={(v) => {
                  ed.setDefaultAutoRotateBackdrop(v)
                }}
                label={t("ui.autoRotateDefaultLandscape")}
              />
            </div>
            {/* Miniature (episode thumbnails): same 24h on/off pattern as the
                poster rotations, cut at 02:00 UTC. Meta-only: `/meta` emits
                `rotate=1` only when the effective value is ON. */}
            <div className="flex items-center justify-between py-1.5">
              <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t("ui.autoRotateDefaultThumbnails")}</span>
              </span>
              <Toggle
                value={ed.defaultThumbnailRotation}
                onChange={(v) => {
                  ed.setDefaultThumbnailRotation(v)
                }}
                label={t("ui.autoRotateDefaultThumbnails")}
              />
            </div>
          </div>
        </fieldset>
      </section>

      {/* Gruppo 4: Aspetto dell'interfaccia — tema e tinta dinamica */}
      <section
        aria-labelledby="prefs-appearance-title"
        className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm"
      >
        <h3 id="prefs-appearance-title" className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
          <Sun className="w-4 h-4 text-accent-orange" />
          <span>{t("ui.commonAppearance")}</span>
          <ImmediateBadge />
        </h3>
        <p className="text-[11px] text-zinc-400 leading-relaxed -mt-1.5">{t("ui.prefsAppearanceDesc")}</p>
        <fieldset className="min-w-0 border-0 p-0 m-0">
          <legend className="sr-only">{t("ui.commonAppearance")}</legend>
          <div className="space-y-1 divide-y divide-white/[0.04]">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-1.5">
              <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
                <Sun className="w-4 h-4 text-accent-orange shrink-0" />
                <span>{t("ui.theme")}</span>
              </span>
              <ThemeToggle showLabels />
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
                <Palette className="w-4 h-4 text-purple-400 shrink-0" />
                <span>{t("ui.uiAccentDynamic")}</span>
              </span>
              <Toggle value={uiAccent} onChange={setUiAccent} label={t("ui.uiAccentDynamic")} />
            </div>
          </div>
        </fieldset>
      </section>
    </div>
  )
}
