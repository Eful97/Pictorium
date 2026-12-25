"use client"

import { Palette, SeparatorVertical, Sparkles, Star, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { BadgeStyleSelector, VideoFormatSelector, BadgeFontSelector } from "@/components/ui"
import { GENRE_SEPARATORS, GENRE_STAR_TONES, genreSeparatorGlyph } from "@/lib/badge-svg/genre-basic"
import { GENRE_STYLE_GROUPS, QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { KNOWN_VIDEO_FORMATS } from "@/lib/av-specs"
import { QUALITY_BADGE_STYLES } from "@/lib/badge-styles"
import { useShapeBadgeDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"

/** Card heading shared by every Badge-tab card (icon + semibold title). */
export function CardTitle({ icon: Icon, color, children }: { icon: LucideIcon; color: string; children: ReactNode }) {
  return (
    <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
      <Icon className={`w-3.5 h-3.5 ${color}`} />
      {children}
    </span>
  )
}

/** Default genre style + font (Badge tab, Stile group). Follows the Badge edit
 *  target: portrait reads/writes the shared flats, landscape the profile
 *  overrides. Reports the genre preview family — preview-only, never writes. */
export function GenreStyleSection({ shape, onPreviewFamilyChange, styleDisabled, showFont = true }: { shape?: BadgeShapeTarget; onPreviewFamilyChange?: (f: DefaultsPreviewFamily) => void; styleDisabled?: boolean; showFont?: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const [badgeStyle, setBadgeStyle] = scoped("badgeStyle", ed.defaultBadgeStyle, ed.setDefaultBadgeStyle)
  const [badgeFont, setBadgeFont] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const famAttrs = (family: DefaultsPreviewFamily) => ({
    "data-preview-family": family,
    onFocusCapture: () => onPreviewFamilyChange?.(family),
    onPointerDownCapture: () => onPreviewFamilyChange?.(family),
  })
  return (
    <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
      <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
        <Palette className="w-3.5 h-3.5 text-accent-orange" />
        {t("ui.styleDefault")}
      </span>

      <div {...famAttrs("genre")} className="space-y-1.5">
        <label className="text-[11px] text-muted font-medium block">
          {t("ui.styleGenreBadge")}
        </label>
        <fieldset disabled={styleDisabled} className="contents">
        <BadgeStyleSelector
          groups={GENRE_STYLE_GROUPS}
          value={badgeStyle}
          options={["shadow", "pill", "bar", "colored", "bordo", "vetro", "soft", "minimal", "ink", "tinta", "sfumato", "split", "editoriale", "credits", "corners", "stacked", "costola", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]}
          onChange={(v) => {
            setBadgeStyle(v)
          }}
          t={t}
        />
        </fieldset>
        <div className="pt-2 space-y-1.5">
          <label className="text-[11px] text-muted font-medium flex items-center gap-1.5"><SeparatorVertical className="w-3.5 h-3.5 text-sky-400" />{t("ui.genreSeparator")}</label>
          <div role="group" aria-label={t("ui.genreSeparator")} className="flex flex-wrap gap-1">
            {GENRE_SEPARATORS.map((sep) => {
              const pressed = ed.defaultGenreSeparator === sep
              return (
                <button
                  key={sep}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => ed.setDefaultGenreSeparator(sep)}
                  className={`py-1 px-2.5 min-w-9 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${
                    pressed ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
                  }`}
                >
                  {sep === "auto" ? t("ui.auto") : sep === "none" ? t("ui.genreSeparatorNone") : genreSeparatorGlyph(sep, undefined, 1).text}
                </button>
              )
            })}
          </div>
          <p className="text-[10px] text-muted italic leading-tight">{t("ui.genreSeparatorHint")}</p>
        </div>
        <div className="pt-2 space-y-1.5">
          <label className="text-[11px] text-muted font-medium flex items-center gap-1.5"><Star className="w-3.5 h-3.5 text-amber-400" />{t("ui.genreStarTone")}</label>
          <div role="group" aria-label={t("ui.genreStarTone")} className="flex flex-wrap gap-1">
            {GENRE_STAR_TONES.map((tone) => {
              const pressed = ed.defaultGenreStarTone === tone
              return (
                <button
                  key={tone}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => ed.setDefaultGenreStarTone(tone)}
                  className={`py-1 px-2.5 min-w-9 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${
                    pressed ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
                  }`}
                >
                  {tone === "auto" ? t("ui.auto") : tone === "mono" ? t("ui.genreStarMono") : t("ui.genreStarGold")}
                </button>
              )
            })}
          </div>
          <p className="text-[10px] text-muted italic leading-tight">{t("ui.genreStarToneHint")}</p>
        </div>
      </div>

      {showFont && (
      <div {...famAttrs("genre")} className="pt-2 border-t border-surface2/50 space-y-1.5">
        <label className="text-[11px] text-muted font-medium block">
          {t("ui.badgeFont")}
        </label>
        <BadgeFontSelector
          value={badgeFont}
          onChange={(v) => {
            setBadgeFont(v)
          }}
        />
      </div>
      )}

    </div>
  )
}

/** Default quality style + video formats (Badge tab, Qualità group). Same
 *  target scoping as the genre section. Reports the quality preview family —
 *  preview-only, never writes. Hidden when the quality badge is off. */
export function QualityStyleSection({ shape, qualityEnabled, onPreviewFamilyChange, forceShow }: { shape?: BadgeShapeTarget; qualityEnabled?: boolean; onPreviewFamilyChange?: (f: DefaultsPreviewFamily) => void; forceShow?: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const [qualityBadgeStyle, setQualityBadgeStyle] = scoped("qualityBadgeStyle", ed.defaultQualityBadgeStyle, ed.setDefaultQualityBadgeStyle)
  const [videoFormats, setVideoFormats] = scoped("videoFormats", ed.defaultVideoFormats, ed.setDefaultVideoFormats)
  const showQuality = qualityEnabled ?? ed.defaultBadgeQuality
  const famAttrs = (family: DefaultsPreviewFamily) => ({
    "data-preview-family": family,
    onFocusCapture: () => onPreviewFamilyChange?.(family),
    onPointerDownCapture: () => onPreviewFamilyChange?.(family),
  })
  if (!showQuality && !forceShow) return null
  const disabled = !showQuality
  return (
    <div {...famAttrs("quality")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
      <fieldset disabled={disabled} className="contents">
      <div className="space-y-1.5">
        <CardTitle icon={Sparkles} color="text-purple-400">{t("ui.qualityBadgeStyle")}</CardTitle>
        <BadgeStyleSelector
          groups={QUALITY_STYLE_GROUPS}
          value={qualityBadgeStyle}
          options={QUALITY_BADGE_STYLES}
          onChange={(v) => {
            setQualityBadgeStyle(v)
          }}
          t={t}
        />

        <div className="pt-2 border-t border-surface2/50 space-y-1.5">
          <label className="text-[11px] text-muted font-medium block">
            {t("ui.defaultVideoFormats")}
          </label>
          <VideoFormatSelector
            selectedFormats={videoFormats ?? KNOWN_VIDEO_FORMATS}
            onChange={(formats) => setVideoFormats(formats)}
            t={t}
          />
        </div>
      </div>
      </fieldset>
    </div>
  )
}
