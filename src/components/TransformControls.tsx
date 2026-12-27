"use client"

import { useState } from "react"
import { Search, ArrowLeftRight, ArrowUpDown, Ruler, Cloud, Minus, Circle, Trophy, Star, Sparkles, Tv, Image as ImageIcon } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { useTitleNetworkFollow } from "@/components/useTitleNetworkFollow"
import { defaultGradientHeightForPoster } from "@/lib/gradient-defaults"
import { useBadgeFrames } from "@/components/useBadgeFrames"
import { useTitleGradient } from "@/components/useTitleGradient"
import { useTitlePlacement } from "@/components/useTitlePlacement"
import { GradientPresetRow } from "@/components/GradientPresetRow"
import { SliderRow } from "@/components/SliderRow"
import { resolveSeparateBadgeScaleFallback, separateBadgeScaleToUI, uiToSeparateBadgeScale, SEPARATE_BADGE_SCALE_UI_MIN, SEPARATE_BADGE_SCALE_UI_MAX, getSeparateRatingsStyleForShape, NUMBER_BADGE_BASE_OFFSET_X } from "@/lib/badge-styles"
import { getBadgeOffsetRange } from "@/lib/badge-offset-ranges"
import { defaultFrameKeyFor, frameAppliesFor, resolveBadgeFrameChain } from "@/lib/badge-frame"
import { SceneLayoutNote } from "@/components/SceneLayoutNote"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { standardAnchorsReachable } from "@/lib/badge-anchor"


export function TransformControls() {
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const logoBounds = usePSelector((v) => v.logoBounds)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const { t } = useT()
  const ed = usePosterEditor()
  const network = useTitleNetworkFollow()
  const isLandShape = ed.posterShape === "landscape"
  // B1: editingValue/editText LOCALI (prima nel context condiviso → ri-render di
  // tutti i consumer a ogni tasto). Come in BadgeControls/SettingsPanel.
  const [editingValue, setEditingValue] = useState<string | null>(null)
  const [editText, setEditText] = useState("")

  // Reset target of the extra badge: the global value of this shape (null = follow the rank slot).
  const extraDefault = (key: "extraBadgeScale" | "extraBadgeOffsetX" | "extraBadgeOffsetY", flat: number | null) =>
    (isLandShape ? ed.landscape?.[key] : null) ?? flat

  const { framed: logoFramed, range: [, titleScaleMax], resetScale: defaultLogoScale } = useTitlePlacement()
  // Card skins keep their composed SLOTS, but the user transforms are live on
  // every layout (explicit user contract): the shared Card compositor applies
  // the same offsets/scales the sliders write, so no Transform group is
  // fixed-layout disabled. Neutral values reproduce the historic look.
  const isCardLayout = false
  const cardFixedTitle = undefined
  // Cornice rating separati: solo Standard (mai varianti Fresh/Card). Il box
  // governa posizione e offset X/Y, quindi gli offset si bloccano; la scala resta.
  const { rank: rankFramed, extra: extraFramed, genre: genreFramed } = useBadgeFrames()
  const separateFramed = standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
    && frameAppliesFor("separate", ed.posterShape, "standard")
    && resolveBadgeFrameChain(ed.separateFrame, ed[defaultFrameKeyFor("separate", ed.posterShape, "standard")]) !== null

  const { values: gradVals, set: setGradVals, apply: applyGradientPreset, reset: resetGradientSection } = useTitleGradient()
  // X slider shows the effective position when Number is selected (stored
  // adjustment + render baseline); edits convert back to the stored
  // adjustment (raw preserved, style switches never rewrite it). The rendered
  // badge type is unknown here (rank vs extra with legacy fallback), so this
  // is a style-level presentation mapping only.
  const topXBase = ed.rankingBadgeStyle === "number" ? NUMBER_BADGE_BASE_OFFSET_X : 0
  // Badge offset drag ranges: full canvas crossing per axis/shape (slider),
  // server contract ±2000 (numeric edit). Film-logo sliders keep their
  // dynamic logoBounds; scale/gradient sliders are untouched.
  const offRangeX = getBadgeOffsetRange(ed.posterShape, "x")
  const offRangeY = getBadgeOffsetRange(ed.posterShape, "y")
  // Stile separati effettivo sul canvas corrente (bar landscape → pills):
  // la X della barra portrait full-width è disabilitata (mai ghost slider).
  const sepEffStyle = getSeparateRatingsStyleForShape(
    ed.separateRatingsStyle, isLandShape ? "landscape" : "poster",
  )
  const sepBarXOff = !isLandShape && sepEffStyle === "bottom-bar"
  const resetSeparate = () => {
    ed.setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({ explicit: isLandShape ? ed.landscape.separateBadgeScale : undefined, defaultScale: ed.defaultSeparateBadgeScale, defaultStyle: ed.defaultSeparateRatingsStyle, style: ed.separateRatingsStyle }))
    ed.setSeparateBadgeOffsetX(isLandShape ? (ed.landscape.separateBadgeOffsetX ?? ed.defaultSeparateBadgeOffsetX) : ed.defaultSeparateBadgeOffsetX)
    ed.setSeparateBadgeOffsetY(isLandShape ? (ed.landscape.separateBadgeOffsetY ?? ed.defaultSeparateBadgeOffsetY) : ed.defaultSeparateBadgeOffsetY)
  }

  // Scene layouts are fixed compositions: nothing here would move anything.
  if (isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers)) return <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />

  return (
    <div className="space-y-3.5 text-xs">
      <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />
      {selectedLogo && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5 text-accent-orange" />
            {t("ui.logoSection")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
            {!ed.logoScaleExplicit && (
              <span className="text-[10px] font-medium text-muted">· {t("ui.auto")}</span>
            )}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={() => { defaultLogoScale(); ed.setLogoOffsetX(0); ed.setLogoOffsetY(0) }}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        {logoFramed && <p className="px-1 text-[11px] text-muted italic leading-tight">{t("ui.badgeFrameLockedCaption")}</p>}
        <div inert={logoFramed || undefined} aria-disabled={logoFramed || undefined} className={logoFramed ? "opacity-50 pointer-events-none" : undefined}>
        <SliderRow icon={<Search className="w-3.5 h-3.5" />} label={t("ui.scale")} value={ed.logoScale} min={10} max={titleScaleMax} boundsMin={10} boundsMax={titleScaleMax} onChange={ed.setLogoScale} onDoubleClick={defaultLogoScale} editingValue={editingValue} editText={editText} setEditingValue={setEditingValue} setEditText={setEditText} editingKey="scale" />
        <div title={cardFixedTitle} className={isCardLayout ? "opacity-60" : undefined} aria-disabled={isCardLayout || undefined}>
        <fieldset disabled={isCardLayout} className="contents">
        <SliderRow icon={<ArrowLeftRight className="w-3.5 h-3.5" />} label="X" value={ed.logoOffsetX} min={logoBounds.minX} max={logoBounds.maxX} boundsMin={logoBounds.minX} boundsMax={logoBounds.maxX} onChange={ed.setLogoOffsetX} onDoubleClick={() => ed.setLogoOffsetX(0)} editingValue={editingValue} editText={editText} setEditingValue={setEditingValue} setEditText={setEditText} editingKey="ox" />
        <SliderRow icon={<ArrowUpDown className="w-3.5 h-3.5" />} label="Y" value={ed.logoOffsetY} min={logoBounds.minY} max={logoBounds.maxY} boundsMin={logoBounds.minY} boundsMax={logoBounds.maxY} onChange={ed.setLogoOffsetY} onDoubleClick={() => ed.setLogoOffsetY(0)} editingValue={editingValue} editText={editText} setEditingValue={setEditingValue} setEditText={setEditText} editingKey="oy" />
        </fieldset>
        </div>
        </div>
        {isCardLayout && (
          <p className="text-[10px] text-muted italic leading-tight px-1">{t("ui.posterLayoutCardHint")}</p>
        )}
      </div>
      )}

      {ed.rankingBadges && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-amber-500" />
            {t("ui.rankFamily")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={() => { const land = ed.landscape; ed.setTopBadgeScale(isLandShape ? (land.topBadgeScale ?? ed.defaultTopBadgeScale) : ed.defaultTopBadgeScale); ed.setTopBadgeOffsetX(isLandShape ? (land.topBadgeOffsetX ?? ed.defaultTopBadgeOffsetX) : ed.defaultTopBadgeOffsetX); ed.setTopBadgeOffsetY(isLandShape ? (land.topBadgeOffsetY ?? ed.defaultTopBadgeOffsetY) : ed.defaultTopBadgeOffsetY) }}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        <div title={cardFixedTitle} className={isCardLayout ? "opacity-60" : undefined} aria-disabled={isCardLayout || undefined}>
        <fieldset disabled={isCardLayout || rankFramed} className="contents">
        <SliderRow
          icon={<Search className="w-3.5 h-3.5" />}
          label={t("ui.scale")}
          value={ed.topBadgeScale}
          min={50}
          max={150}
          boundsMin={10}
          boundsMax={200}
            onChange={(v) => ed.setTopBadgeScale(v)}
            onDoubleClick={() => ed.setTopBadgeScale(isLandShape ? (ed.landscape.topBadgeScale ?? ed.defaultTopBadgeScale) : ed.defaultTopBadgeScale)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="topBadgeScale"
          suffix="%"
        />
        <SliderRow
          icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
          label="X"
          value={ed.topBadgeOffsetX + topXBase}
          min={offRangeX.min + topXBase}
          max={offRangeX.max + topXBase}
          boundsMin={offRangeX.boundsMin + topXBase}
          boundsMax={offRangeX.boundsMax + topXBase}
          step={1}
            onChange={(v) => ed.setTopBadgeOffsetX(v - topXBase)}
            onDoubleClick={() => ed.setTopBadgeOffsetX(isLandShape ? (ed.landscape.topBadgeOffsetX ?? ed.defaultTopBadgeOffsetX) : ed.defaultTopBadgeOffsetX)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="topBadgeOX"
          suffix="px"
        />
        <SliderRow
          icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          label="Y"
          value={ed.topBadgeOffsetY}
          min={offRangeY.min}
          max={offRangeY.max}
          boundsMin={offRangeY.boundsMin}
          boundsMax={offRangeY.boundsMax}
          step={1}
            onChange={(v) => ed.setTopBadgeOffsetY(v)}
            onDoubleClick={() => ed.setTopBadgeOffsetY(isLandShape ? (ed.landscape.topBadgeOffsetY ?? ed.defaultTopBadgeOffsetY) : ed.defaultTopBadgeOffsetY)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="topBadgeOY"
          suffix="px"
        />
        </fieldset>
        </div>
        {isCardLayout && (
          <p className="text-[10px] text-muted italic leading-tight px-1">{t("ui.posterLayoutCardHint")}</p>
        )}
      </div>
      )}

      {ed.rankingBadges && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            {t("ui.sash_extra")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={() => { ed.setExtraBadgeScale(extraDefault("extraBadgeScale", ed.defaultExtraBadgeScale)); ed.setExtraBadgeOffsetX(extraDefault("extraBadgeOffsetX", ed.defaultExtraBadgeOffsetX)); ed.setExtraBadgeOffsetY(extraDefault("extraBadgeOffsetY", ed.defaultExtraBadgeOffsetY)) }}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        <fieldset disabled={extraFramed} className="contents">
        <SliderRow
          icon={<Search className="w-3.5 h-3.5" />}
          label={t("ui.scale")}
          value={ed.extraBadgeScale ?? ed.defaultExtraBadgeScale ?? ed.topBadgeScale}
          min={50}
          max={150}
          boundsMin={10}
          boundsMax={200}
            onChange={(v) => ed.setExtraBadgeScale(v)}
            onDoubleClick={() => ed.setExtraBadgeScale(extraDefault("extraBadgeScale", ed.defaultExtraBadgeScale))}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="extraScale"
          suffix="%"
        />
        <SliderRow
          icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
          label="X"
          value={ed.extraBadgeOffsetX ?? ed.defaultExtraBadgeOffsetX ?? ed.topBadgeOffsetX}
          min={offRangeX.min}
          max={offRangeX.max}
          boundsMin={offRangeX.boundsMin}
          boundsMax={offRangeX.boundsMax}
          step={1}
            onChange={(v) => ed.setExtraBadgeOffsetX(v)}
            onDoubleClick={() => ed.setExtraBadgeOffsetX(extraDefault("extraBadgeOffsetX", ed.defaultExtraBadgeOffsetX))}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="extraOX"
          suffix="px"
        />
        <SliderRow
          icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          label="Y"
          value={ed.extraBadgeOffsetY ?? ed.defaultExtraBadgeOffsetY ?? ed.topBadgeOffsetY}
          min={offRangeY.min}
          max={offRangeY.max}
          boundsMin={offRangeY.boundsMin}
          boundsMax={offRangeY.boundsMax}
          step={1}
            onChange={(v) => ed.setExtraBadgeOffsetY(v)}
            onDoubleClick={() => ed.setExtraBadgeOffsetY(extraDefault("extraBadgeOffsetY", ed.defaultExtraBadgeOffsetY))}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="extraOY"
          suffix="px"
        />
        </fieldset>
      </div>
      )}

      {ed.globalBadges && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-amber-400" />
            {t("ui.genreRatingBadge")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={() => { const land = ed.landscape; ed.setGenreBadgeScale(isLandShape ? (land.genreBadgeScale ?? ed.defaultGenreBadgeScale) : ed.defaultGenreBadgeScale); ed.setGenreBadgeOffsetX(isLandShape ? (land.genreBadgeOffsetX ?? ed.defaultGenreBadgeOffsetX) : ed.defaultGenreBadgeOffsetX); ed.setGenreBadgeOffsetY(isLandShape ? (land.genreBadgeOffsetY ?? ed.defaultGenreBadgeOffsetY) : ed.defaultGenreBadgeOffsetY) }}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        <fieldset disabled={genreFramed} className="contents">
        <SliderRow
          icon={<Search className="w-3.5 h-3.5" />}
          label={t("ui.scale")}
          value={ed.genreBadgeScale}
          min={50}
          max={150}
          boundsMin={10}
          boundsMax={200}
          onChange={(v) => ed.setGenreBadgeScale(v)}
          onDoubleClick={() => ed.setGenreBadgeScale(isLandShape ? (ed.landscape.genreBadgeScale ?? ed.defaultGenreBadgeScale) : ed.defaultGenreBadgeScale)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="genreScale"
          suffix="%"
        />
        </fieldset>
        <div title={cardFixedTitle} className={isCardLayout ? "opacity-60" : undefined} aria-disabled={isCardLayout || undefined}>
        <fieldset disabled={isCardLayout || genreFramed} className="contents">
        <SliderRow
          icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
          label="X"
          value={ed.genreBadgeOffsetX}
          min={offRangeX.min}
          max={offRangeX.max}
          boundsMin={offRangeX.boundsMin}
          boundsMax={offRangeX.boundsMax}
          step={1}
          onChange={(v) => ed.setGenreBadgeOffsetX(v)}
          onDoubleClick={() => ed.setGenreBadgeOffsetX(isLandShape ? (ed.landscape.genreBadgeOffsetX ?? ed.defaultGenreBadgeOffsetX) : ed.defaultGenreBadgeOffsetX)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="genreOX"
          suffix="px"
        />
        <SliderRow
          icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          label="Y"
          value={ed.genreBadgeOffsetY}
          min={offRangeY.min}
          max={offRangeY.max}
          boundsMin={offRangeY.boundsMin}
          boundsMax={offRangeY.boundsMax}
          step={1}
          onChange={(v) => ed.setGenreBadgeOffsetY(v)}
          onDoubleClick={() => ed.setGenreBadgeOffsetY(isLandShape ? (ed.landscape.genreBadgeOffsetY ?? ed.defaultGenreBadgeOffsetY) : ed.defaultGenreBadgeOffsetY)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="genreOY"
          suffix="px"
        />
        </fieldset>
        </div>
        {isCardLayout && (
          <p className="text-[10px] text-muted italic leading-tight px-1">{t("ui.posterLayoutCardHint")}</p>
        )}
      </div>
      )}

      {ed.badgeQuality && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            {t("ui.badgeQuality")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={() => { const land = ed.landscape; ed.setQualityBadgeScale(isLandShape ? (land.qualityBadgeScale ?? ed.defaultQualityBadgeScale) : ed.defaultQualityBadgeScale); ed.setQualityBadgeOffsetX(isLandShape ? (land.qualityBadgeOffsetX ?? ed.defaultQualityBadgeOffsetX) : ed.defaultQualityBadgeOffsetX); ed.setQualityBadgeOffsetY(isLandShape ? (land.qualityBadgeOffsetY ?? ed.defaultQualityBadgeOffsetY) : ed.defaultQualityBadgeOffsetY) }}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        <SliderRow
          icon={<Search className="w-3.5 h-3.5" />}
          label={t("ui.scale")}
          value={ed.qualityBadgeScale}
          min={50}
          max={150}
          boundsMin={10}
          boundsMax={200}
          onChange={(v) => ed.setQualityBadgeScale(v)}
          onDoubleClick={() => ed.setQualityBadgeScale(isLandShape ? (ed.landscape.qualityBadgeScale ?? ed.defaultQualityBadgeScale) : ed.defaultQualityBadgeScale)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="qualityScale"
          suffix="%"
        />
        <SliderRow
          icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
          label="X"
          value={ed.qualityBadgeOffsetX}
          min={offRangeX.min}
          max={offRangeX.max}
          boundsMin={offRangeX.boundsMin}
          boundsMax={offRangeX.boundsMax}
          step={1}
          onChange={(v) => ed.setQualityBadgeOffsetX(v)}
          onDoubleClick={() => ed.setQualityBadgeOffsetX(isLandShape ? (ed.landscape.qualityBadgeOffsetX ?? ed.defaultQualityBadgeOffsetX) : ed.defaultQualityBadgeOffsetX)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="qualityOX"
          suffix="px"
        />
        <SliderRow
          icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          label="Y"
          value={ed.qualityBadgeOffsetY}
          min={offRangeY.min}
          max={offRangeY.max}
          boundsMin={offRangeY.boundsMin}
          boundsMax={offRangeY.boundsMax}
          step={1}
          onChange={(v) => ed.setQualityBadgeOffsetY(v)}
          onDoubleClick={() => ed.setQualityBadgeOffsetY(isLandShape ? (ed.landscape.qualityBadgeOffsetY ?? ed.defaultQualityBadgeOffsetY) : ed.defaultQualityBadgeOffsetY)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="qualityOY"
          suffix="px"
        />
      </div>
      )}

      {ed.globalBadges && ed.badgeRating && ed.separateRatings && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-amber-400" />
            {t("ui.separateRatings")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={resetSeparate}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        <SliderRow
          icon={<Search className="w-3.5 h-3.5" />}
          label={t("ui.scale")}
          value={separateBadgeScaleToUI(ed.separateBadgeScale)}
          min={50}
          max={150}
          boundsMin={SEPARATE_BADGE_SCALE_UI_MIN}
          boundsMax={SEPARATE_BADGE_SCALE_UI_MAX}
          onChange={(v) => ed.setSeparateBadgeScale(uiToSeparateBadgeScale(v))}
          onDoubleClick={() => ed.setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({ explicit: isLandShape ? ed.landscape.separateBadgeScale : undefined, defaultScale: ed.defaultSeparateBadgeScale, defaultStyle: ed.defaultSeparateRatingsStyle, style: ed.separateRatingsStyle }))}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="separateScale"
          suffix="%"
        />
        <div title={sepBarXOff ? t("ui.separateRatingsBarXDisabledHint") : undefined}>
        <fieldset disabled={sepBarXOff || separateFramed} className="contents">
        <SliderRow
          icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
          label="X"
          value={ed.separateBadgeOffsetX}
          min={offRangeX.min}
          max={offRangeX.max}
          boundsMin={offRangeX.boundsMin}
          boundsMax={offRangeX.boundsMax}
          step={1}
          onChange={(v) => { if (!sepBarXOff) ed.setSeparateBadgeOffsetX(v) }}
          onDoubleClick={() => ed.setSeparateBadgeOffsetX(isLandShape ? (ed.landscape.separateBadgeOffsetX ?? ed.defaultSeparateBadgeOffsetX) : ed.defaultSeparateBadgeOffsetX)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="separateOX"
          suffix="px"
        />
        </fieldset>
        </div>
        <SliderRow
          icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          label="Y"
          value={ed.separateBadgeOffsetY}
          min={offRangeY.min}
          max={offRangeY.max}
          boundsMin={offRangeY.boundsMin}
          boundsMax={offRangeY.boundsMax}
          step={1}
          onChange={(v) => ed.setSeparateBadgeOffsetY(v)}
          onDoubleClick={() => ed.setSeparateBadgeOffsetY(isLandShape ? (ed.landscape.separateBadgeOffsetY ?? ed.defaultSeparateBadgeOffsetY) : ed.defaultSeparateBadgeOffsetY)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="separateOY"
          suffix="px"
        />
      </div>
      )}

      {ed.networkLogo && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Tv className="w-3.5 h-3.5 text-sky-400" />
            {t("ui.networkLogo")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={network.reset}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>
        <div className={`flex items-center justify-between px-1 gap-2 ${isCardLayout ? "opacity-60" : ""}`} title={cardFixedTitle} aria-disabled={isCardLayout || undefined}>
          <span className="text-zinc-300">{t("ui.followTitleLogo")}</span>
          <Toggle
            value={ed.networkLogoFollowTitle}
            onChange={network.change}
            label={t("ui.followTitleLogo")}
            disabled={isCardLayout || network.toggleDisabled}
          />
        </div>
        <SliderRow
          icon={<Search className="w-3.5 h-3.5" />}
          label={t("ui.scale")}
          value={ed.networkLogoScale}
          min={50}
          max={150}
          boundsMin={10}
          boundsMax={200}
          onChange={(v) => ed.setNetworkLogoScale(v)}
          onDoubleClick={() => ed.setNetworkLogoScale(isLandShape ? (ed.landscape.networkLogoScale ?? ed.defaultNetworkLogoScale) : ed.defaultNetworkLogoScale)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="networkScale"
          suffix="%"
        />
        <div data-testid="network-offset-lock" title={cardFixedTitle} className={isCardLayout || network.framed ? "opacity-60" : undefined} aria-disabled={isCardLayout || network.framed || undefined}>
        <fieldset disabled={isCardLayout || network.framed} className="contents">
        <SliderRow
          icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
          label="X"
          value={ed.networkLogoOffsetX}
          min={offRangeX.min}
          max={offRangeX.max}
          boundsMin={offRangeX.boundsMin}
          boundsMax={offRangeX.boundsMax}
          step={1}
          onChange={(v) => ed.setNetworkLogoOffsetX(v)}
          onDoubleClick={() => ed.setNetworkLogoOffsetX(isLandShape ? (ed.landscape.networkLogoOffsetX ?? ed.defaultNetworkLogoOffsetX) : ed.defaultNetworkLogoOffsetX)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="networkOX"
          suffix="px"
        />
        <SliderRow
          icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          label="Y"
          value={ed.networkLogoOffsetY}
          min={offRangeY.min}
          max={offRangeY.max}
          boundsMin={offRangeY.boundsMin}
          boundsMax={offRangeY.boundsMax}
          step={1}
          onChange={(v) => ed.setNetworkLogoOffsetY(v)}
          onDoubleClick={() => ed.setNetworkLogoOffsetY(isLandShape ? (ed.landscape.networkLogoOffsetY ?? ed.defaultNetworkLogoOffsetY) : ed.defaultNetworkLogoOffsetY)}
          editingValue={editingValue}
          editText={editText}
          setEditingValue={setEditingValue}
          setEditText={setEditText}
          editingKey="networkOY"
          suffix="px"
        />
        </fieldset>
        </div>
        {isCardLayout && (
          <p className="text-[10px] text-muted italic leading-tight px-1">{t("ui.posterLayoutCardHint")}</p>
        )}
      </div>
      )}

      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-2.5 shadow-sm animate-fade-in">
        <div className="flex items-center justify-between px-1">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Cloud className="w-3.5 h-3.5 text-cyan-400" />
            {t("ui.blurSection")} · {isLandShape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")}
          </span>
          <button type="button" aria-label={t("ui.reset")}
                  onClick={resetGradientSection}
                  className="text-xs text-muted hover:text-accent transition-colors px-2 py-0.5 rounded-md border border-border/50 hover:border-accent/30">
            {t("ui.reset")}
          </button>
        </div>

        {gradVals.blurEnabled ? (
          <>
            <GradientPresetRow
              current={{ gradientHeight: gradVals.gradientHeight, blurIntensity: gradVals.blurIntensity, blurFade: gradVals.blurFade, blurDarkness: gradVals.blurDarkness, tintStrength: gradVals.tintStrength, blurEnabled: gradVals.blurEnabled }}
              onApply={applyGradientPreset}
              naturalLabel={t("ui.gradientPresetNatural")}
              colorLabel={t("ui.gradientPresetColor")}
              neroLabel="Nero"
              addTitle={t("ui.gradientPresetAdd")}
              namePlaceholder={t("ui.gradientPresetName")}
              deleteLabel={t("ui.gradientPresetDelete")}
            />

            <div className="space-y-1.5 pt-1 animate-fade-in">
            <SliderRow
              icon={<Ruler className="w-3.5 h-3.5" />}
              label={t("ui.height")}
              value={gradVals.gradientHeight}
              min={5}
              max={100}
              boundsMin={5}
              boundsMax={100}
              onChange={(v) => setGradVals({ gradientHeight: v })}
              onDoubleClick={() => setGradVals({ gradientHeight: defaultGradientHeightForPoster(previewPoster) })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="gradHeight"
              suffix="%"
            />
            <SliderRow
              icon={<Cloud className="w-3.5 h-3.5" />}
              label={t("ui.intensity")}
              value={gradVals.blurIntensity}
              min={1}
              max={100}
              boundsMin={1}
              boundsMax={100}
              onChange={(v) => setGradVals({ blurIntensity: v })}
              onDoubleClick={() => setGradVals({ blurIntensity: 20 })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="blurIntensity"
              suffix="px"
            />
            <SliderRow
              icon={<Minus className="w-3.5 h-3.5" />}
              label={t("ui.fade")}
              value={gradVals.blurFade}
              min={0}
              max={100}
              boundsMin={0}
              boundsMax={100}
              onChange={(v) => setGradVals({ blurFade: v })}
              onDoubleClick={() => setGradVals({ blurFade: isLandShape ? 70 : 50 })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="blurFade"
              suffix="%"
            />
            <SliderRow
              icon={<Circle className="w-3.5 h-3.5" />}
              label={t("ui.darkness")}
              value={gradVals.blurDarkness}
              min={0}
              max={100}
              boundsMin={0}
              boundsMax={100}
              onChange={(v) => setGradVals({ blurDarkness: v })}
              onDoubleClick={() => setGradVals({ blurDarkness: 30 })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="blurDarkness"
              suffix="%"
            />
            <SliderRow
              icon={<Cloud className="w-3.5 h-3.5" />}
              label={t("ui.tintStrength")}
              value={gradVals.tintStrength}
              min={0}
              max={100}
              boundsMin={0}
              boundsMax={100}
              onChange={(v) => setGradVals({ tintStrength: v })}
              onDoubleClick={() => setGradVals({ tintStrength: 20 })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="tintStrength"
              suffix="%"
            />
            </div>
          </>
        ) : (
          <p className="text-[11px] text-zinc-400 italic px-1">{t("ui.blurDisabled")}</p>
        )}

        {/* Upper shade is applied by the renderer independently of the blur
            master (poster-service topShade): always editable, same resolvers. */}
        <div className="space-y-1.5 pt-1">
            <SliderRow
              icon={<Circle className="w-3.5 h-3.5" />}
              label={t("ui.topShade")}
              value={gradVals.topShade}
              min={0}
              max={100}
              boundsMin={0}
              boundsMax={100}
              onChange={(v) => setGradVals({ topShade: v })}
              onDoubleClick={() => setGradVals({ topShade: 50 })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="topShade"
              suffix="%"
            />
            <SliderRow
              icon={<Ruler className="w-3.5 h-3.5" />}
              label={t("ui.topShadeHeight")}
              value={gradVals.topShadeHeight}
              min={0}
              max={100}
              boundsMin={0}
              boundsMax={100}
              onChange={(v) => setGradVals({ topShadeHeight: v })}
              onDoubleClick={() => setGradVals({ topShadeHeight: 25 })}
              editingValue={editingValue}
              editText={editText}
              setEditingValue={setEditingValue}
              setEditText={setEditText}
              editingKey="topShadeHeight"
              suffix="%"
            />
        </div>
      </div>
    </div>
  )
}
