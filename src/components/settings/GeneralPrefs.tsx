"use client"

import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useTheme, type ThemeSetting } from "@/lib/contexts/ThemeContext"
import { Toggle } from "@/components/Toggle"
import { CHART_REGIONS, REGIONS, regionName } from "@/lib/regions"
import { TITLE_LANG_AUTO, TITLE_LANG_TAIWAN } from "@/lib/title-language"
import { UI_LANGUAGES } from "@/lib/utils"
import { Choices, Group, Row, RowSelect } from "@/components/settings/SettingsRows"

const SOURCE_NAMES = { tmdb: "TMDB", tvdb: "TheTVDB", imdb: "IMDb" } as const
const THEMES: ReadonlyArray<{ id: ThemeSetting; labelKey: string }> = [
  { id: "system", labelKey: "ui.themeSystem" },
  { id: "light", labelKey: "ui.themeLight" },
  { id: "dark", labelKey: "ui.themeDark" },
]

/** The plot source in use: without an OMDb key the server falls back to TMDB. */
function usePlotSource() {
  const ed = usePosterEditor()
  const currentUserId = usePSelector((v) => v.currentUserId)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  const instanceHasOmdbKey = usePSelector((v) => v.instanceHasOmdbKey)
  const hasOmdbKey = currentUserId ? serverKeyStatus?.omdb === true : instanceHasOmdbKey
  return { hasOmdbKey, plotSource: ed.defaultPlotSource === "imdb" && !hasOmdbKey ? "tmdb" : ed.defaultPlotSource }
}

/** Current values shown under the page names. */
export function useGeneralPrefsSummary() {
  const { t } = useT()
  const ed = usePosterEditor()
  const { theme } = useTheme()
  const lang = usePSelector((v) => v.lang)
  const { plotSource } = usePlotSource()
  const region = CHART_REGIONS.find((r) => r.code === ed.defaultRegion)
  const rotating = [
    ed.defaultAutoRotateClean && t("ui.posterShapePortrait"),
    ed.defaultAutoRotateBackdrop && t("ui.posterShapeLandscape"),
    ed.defaultThumbnailRotation && t("ui.thumbnailsNav"),
  ].filter(Boolean)
  return {
    language: [
      UI_LANGUAGES.find((l) => l.code === lang)?.name,
      region && regionName(region, lang, t("ui.regionGlobal")),
    ].filter(Boolean).join(", "),
    episodes: `${SOURCE_NAMES[ed.defaultEpisodeMetadataSource ?? ed.episodeMetadataSource]}, ${t("ui.settingsSumPlot", { source: SOURCE_NAMES[plotSource] })}`,
    rotation: rotating.length > 0 ? rotating.join(", ") : t("ui.thumbnailRotationOff"),
    appearance: `${t("ui.theme")}: ${t(THEMES.find((o) => o.id === theme)?.labelKey ?? "ui.themeSystem")}`,
  }
}

export function LanguagePage() {
  const { t } = useT()
  const ed = usePosterEditor()
  const lang = usePSelector((v) => v.lang)
  const pickLang = usePSelector((v) => v.pickLang)
  return (
    <Group>
      <Row label={t("ui.settingsAppLanguage")} hint={t("ui.settingsAppliesNow")}>
        <RowSelect label={t("ui.chooseLanguage")} value={lang} onChange={pickLang}>
          {UI_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </RowSelect>
      </Row>
      <Row label={t("ui.titleLang")} hint={t("ui.titleLangHint")}>
        <RowSelect label={t("ui.titleLang")} value={ed.defaultTitleLang} onChange={ed.setDefaultTitleLang}>
          <option value={TITLE_LANG_AUTO}>{t("ui.dateFormatLocale")}</option>
          <option value={TITLE_LANG_TAIWAN}>繁體中文（台灣，Logo 需確認）</option>
          {UI_LANGUAGES.filter((l) => l.code !== TITLE_LANG_TAIWAN).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </RowSelect>
      </Row>
      <Row label={t("ui.region")} hint={t("ui.regionHint")}>
        <RowSelect label={t("ui.region")} value={ed.defaultRegion} onChange={ed.setDefaultRegion}>
          {CHART_REGIONS.map((r) => (
            <option key={r.code} value={r.code}>{regionName(r, lang, t("ui.regionGlobal"))}</option>
          ))}
        </RowSelect>
      </Row>
      <Row label={t("ui.preRegion2Label")} hint={t("ui.preRegion2Hint")}>
        <RowSelect label={t("ui.preRegion2Label")} value={ed.defaultPreRegion2 ?? ""} onChange={(v) => ed.setDefaultPreRegion2(v || null)}>
          <option value="">{t("ui.preRegion2None")}</option>
          {REGIONS.map((r) => <option key={r.code} value={r.code}>{regionName(r, lang)}</option>)}
        </RowSelect>
      </Row>
      <Row label={t("ui.dateFormat")} hint={t("ui.dateFormatHint")}>
        <RowSelect
          label={t("ui.dateFormat")}
          value={ed.defaultDateFormat}
          onChange={(v) => ed.setDefaultDateFormat(v as "locale" | "dmy" | "mdy" | "iso")}
        >
          <option value="locale">{t("ui.dateFormatLocale")}</option>
          <option value="dmy">{t("ui.dateFormatDmy")}</option>
          <option value="mdy">{t("ui.dateFormatMdy")}</option>
          <option value="iso">{t("ui.dateFormatIso")}</option>
        </RowSelect>
      </Row>
    </Group>
  )
}

export function EpisodesPage() {
  const { t } = useT()
  const ed = usePosterEditor()
  const { hasOmdbKey, plotSource } = usePlotSource()
  return (
    <Group>
      <Row label={t("ui.episodeMetadataSource")} hint={t("ui.episodeMetadataSourceHint")}>
        <Choices
          label={t("ui.episodeMetadataSource")}
          options={(["tmdb", "tvdb"] as const).map((id) => ({
            id,
            name: SOURCE_NAMES[id],
            active: (ed.defaultEpisodeMetadataSource ?? ed.episodeMetadataSource) === id,
            onPick: () => ed.setDefaultEpisodeMetadataSource(id),
          }))}
        />
      </Row>
      <Row label={t("ui.episodeThumbnails")} hint={t("ui.episodeThumbnailsHint")}>
        <Toggle value={ed.defaultEpisodeThumbnails} onChange={ed.setDefaultEpisodeThumbnails} label={t("ui.episodeThumbnails")} />
      </Row>
      <Row label={t("ui.plotSource")} hint={t("ui.plotSourceHint")}>
        <Choices
          label={t("ui.plotSource")}
          options={(["tmdb", "tvdb", "imdb"] as const).map((id) => ({
            id,
            name: SOURCE_NAMES[id],
            active: plotSource === id,
            disabled: id === "imdb" && !hasOmdbKey,
            onPick: () => ed.setDefaultPlotSource(id),
          }))}
        />
      </Row>
    </Group>
  )
}

export function RotationPage() {
  const { t } = useT()
  const ed = usePosterEditor()
  return (
    <div role="group" aria-label={t("ui.autoRotate")}>
      <Group note={t("ui.autoRotateHint")}>
        <Row label={t("ui.autoRotateDefaultPortrait")}>
          <Toggle value={ed.defaultAutoRotateClean} onChange={ed.setDefaultAutoRotateClean} label={t("ui.autoRotateDefaultPortrait")} />
        </Row>
        {ed.defaultAutoRotateClean && (
          <Row label={t("ui.rotationScope")} hint={t("ui.rotationScopeDefaultHint")}>
            <Choices
              label={t("ui.rotationScope")}
              options={[
                {
                  id: "mine",
                  name: t("ui.rotationScopeMyLanguage"),
                  active: ed.defaultRotationIncludeNonClean,
                  onPick: () => ed.setDefaultRotationIncludeNonClean(!ed.defaultRotationIncludeNonClean),
                },
                {
                  id: "original",
                  name: t("ui.rotationScopeOriginalLanguage"),
                  active: ed.defaultRotationIncludeOriginal,
                  onPick: () => ed.setDefaultRotationIncludeOriginal(!ed.defaultRotationIncludeOriginal),
                },
              ]}
            />
          </Row>
        )}
        <Row label={t("ui.autoRotateDefaultLandscape")}>
          <Toggle value={ed.defaultAutoRotateBackdrop} onChange={ed.setDefaultAutoRotateBackdrop} label={t("ui.autoRotateDefaultLandscape")} />
        </Row>
        <Row label={t("ui.autoRotateDefaultThumbnails")}>
          <Toggle value={ed.defaultThumbnailRotation} onChange={ed.setDefaultThumbnailRotation} label={t("ui.autoRotateDefaultThumbnails")} />
        </Row>
      </Group>
    </div>
  )
}

/** Small drawing of the app in one theme. */
function ThemeArt({ dark }: { dark: boolean }) {
  return (
    <span className={`absolute inset-0 flex items-center gap-2.5 px-3.5 ${dark ? "bg-[#18181b]" : "bg-[#faf7f2]"}`}>
      <span className="h-14 w-[38px] shrink-0 rounded-md bg-linear-to-b from-[#f0a04a] to-[#8f3b1d]" />
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className={`h-1.5 w-full max-w-14 rounded-full ${dark ? "bg-white/25" : "bg-black/20"}`} />
        <span className="h-2 w-full max-w-9 rounded-full bg-accent-orange-strong" />
      </span>
    </span>
  )
}

export function AppearancePage() {
  const { t } = useT()
  const { theme, setTheme } = useTheme()
  const uiAccent = usePSelector((v) => v.uiAccent)
  const setUiAccent = usePSelector((v) => v.setUiAccent)
  return (
    <div role="group" aria-label={t("ui.commonAppearance")}>
      <Group title={t("ui.theme")}>
        <div role="radiogroup" aria-label={t("ui.theme")} className="grid grid-cols-3 gap-3 pb-5 pt-1">
          {THEMES.map((o) => (
            <label key={o.id} className="cursor-pointer text-[13px] font-medium text-muted has-checked:text-foreground">
              <input
                type="radio"
                name="settings-theme"
                value={o.id}
                checked={theme === o.id}
                onChange={() => setTheme(o.id)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="relative mb-2 block h-[84px] overflow-hidden rounded-xl ring-1 ring-border peer-checked:ring-2 peer-checked:ring-accent-orange peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-accent-orange"
              >
                <ThemeArt dark={o.id === "dark"} />
                {o.id === "system" && (
                  <span className="absolute inset-0 [clip-path:polygon(62%_0,100%_0,100%_100%,38%_100%)]"><ThemeArt dark /></span>
                )}
              </span>
              {t(o.labelKey)}
            </label>
          ))}
        </div>
        <Row label={t("ui.uiAccentDynamic")} hint={t("ui.settingsAccentHint")}>
          <Toggle value={uiAccent} onChange={setUiAccent} label={t("ui.uiAccentDynamic")} />
        </Row>
      </Group>
    </div>
  )
}
