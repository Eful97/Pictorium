"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowRight, ChevronLeft, Pencil, X } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { usePSelector } from "@/lib/context"
import { ApiError, http } from "@/lib/http"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import { DefaultsPreviewTitleSearch } from "@/components/settings/DefaultsPreviewTitleSearch"
import { usePreviewDemoMedia } from "@/lib/defaults-preview-media"
import { getRegionDef } from "@/lib/regions"
import { requestPresetApply } from "@/lib/community-preset-apply"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { MAX_VISUAL_PRESETS, captureVisualPreset, type VisualPreset } from "@/lib/visual-presets"
import {
  DEFAULT_WIZARD_ANSWERS, WIZARD_FULL_QUESTIONS, WIZARD_SHORT_QUESTIONS,
  activeQuestions, buildWizardValues, styleFamiliesFor, usedLayouts,
  type WizardAnswers, type WizardAtmo, type WizardNet, type WizardQuestionId, type WizardStyleFamily,
} from "@/lib/preset-wizard"
import { BadgeStyleSelector } from "@/components/ui"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { Modal } from "@/components/ui/Modal"
import { PreEffectsOptions } from "@/components/PreEffectsOptions"
import { SeparateRatingsStylePicker } from "@/components/ui/SeparateRatingsStylePicker"
import {
  RankingAppearanceSelector, legacyExtraStyleForRank, rankingAppearanceValue, rankVariantValue, resolveRankVariant,
  resolveRankingAppearance, resolveRibbonVariant, ribbonVariantValue,
} from "@/components/RankingAppearanceSelector"
import { PosterLayoutPicker, layoutLabelKey } from "@/components/PosterLayoutPicker"
import { NetworkLogoStyleSelector } from "@/components/NetworkLogoStyleSelector"
import { isSceneLayout, type NetworkLogoStyle } from "@/lib/types"
import { extraOptions } from "@/components/settings/badge-defaults/extra-style-options"
import { EXTRA_STYLE_GROUPS, GENRE_STYLE_GROUPS, QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { AGE_BADGE_STYLES, QUALITY_BADGE_STYLES, type AgeBadgeStyle, type ExtraBadgeStyle, type QualityBadgeStyle, type RankingBadgeStyle } from "@/lib/badge-styles"

/** Same option list the settings offer for the compact rating/genre style. */
const COMPACT_RATING_OPTIONS = ["shadow", "pill", "bar", "bar-colored", "colored", "bordo", "vetro", "soft", "minimal", "ink", "tinta", "sfumato", "split", "editoriale", "credits", "corners", "stacked", "costola", "gigante", "misura", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"] as const
type CompactRatingStyle = (typeof COMPACT_RATING_OPTIONS)[number]

const ENDPOINT = "/api/defaults/presets"
const PREVIEW_SAMPLE_RANK = 3
type Phase = "key" | "ask" | "style" | "name"

const BTN = "min-w-24 px-5 py-2.5 rounded-xl text-sm font-medium border border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] hover:border-white/20 transition active:scale-95 cursor-pointer"
const BTN_ON = "!border-amber-500/70 !bg-amber-500/10 text-white"
const NAV_H = "h-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 sm:px-4 text-sm font-medium transition active:scale-95 cursor-pointer"
const BTN_PRIMARY = `${NAV_H} bg-gradient-to-r from-amber-500 to-orange-500 text-black font-semibold shadow-lg shadow-amber-500/20 hover:opacity-90 disabled:opacity-30 disabled:pointer-events-none`
const BTN_SECONDARY = `${NAV_H} border border-white/10 bg-white/[0.03] text-zinc-200 hover:bg-white/[0.07] hover:border-white/20`
const BTN_GHOST = `${NAV_H} text-zinc-400 hover:text-zinc-100 hover:bg-white/5`
const KEY_FORM = "preset-wizard-key"
const NAME_FORM = "preset-wizard-name"

const QUESTION_KEYS: Record<WizardQuestionId, { q: string; hint?: string }> = {
  atmo: { q: "ui.presetWizardQAtmo", hint: "ui.presetWizardQAtmoHint" },
  rateSources: { q: "ui.presetWizardQSources", hint: "ui.presetWizardQSourcesHint" },
  pre: { q: "ui.preRelease", hint: "ui.preReleaseHint" },
  type: { q: "ui.presetWizardQType", hint: "ui.presetWizardQTypeHint" },
  layout: { q: "ui.presetWizardQLayout", hint: "ui.presetWizardQLayoutHint" },
  rank: { q: "ui.presetWizardQRank", hint: "ui.presetWizardQRankHint" },
  extra: { q: "ui.presetWizardQExtra", hint: "ui.presetWizardQExtraHint" },
  genre: { q: "ui.presetWizardQGenre" },
  year: { q: "ui.presetWizardQYear" },
  rate: { q: "ui.presetWizardQRate", hint: "ui.presetWizardQRateHint" },
  rateMode: { q: "ui.presetWizardQRateMode" },
  qual: { q: "ui.presetWizardQQual", hint: "ui.presetWizardQQualHint" },
  age: { q: "ui.presetWizardQAge", hint: "ui.presetWizardQAgeHint" },
  net: { q: "ui.presetWizardQNet" },
}
const ATMO_KEYS: Record<WizardAtmo, { label: string; desc: string }> = {
  clean: { label: "ui.presetWizardAtmoClean", desc: "ui.presetWizardAtmoCleanDesc" },
  soft: { label: "ui.presetWizardAtmoSoft", desc: "ui.presetWizardAtmoSoftDesc" },
  cinema: { label: "ui.presetWizardAtmoCinema", desc: "ui.presetWizardAtmoCinemaDesc" },
}
const NET_KEYS: Record<WizardNet, { label: string; desc?: string }> = {
  none: { label: "ui.presetWizardNo" },
  network: { label: "ui.networkLogo" },
  watch: { label: "ui.watchProvidersLabel", desc: "ui.presetWizardQWatchHint" },
}
const DEFAULT_SOURCES = ["imdb", "tmdb"]
const WHAT_KEYS: Record<WizardStyleFamily, string> = {
  rank: "ui.presetWizardWhatRank", extra: "ui.presetWizardWhatExtra", rateCompact: "ui.presetWizardWhatRateCompact",
  rateSeparate: "ui.presetWizardWhatRateSeparate", qual: "ui.presetWizardWhatQual", age: "ui.presetWizardWhatAge",
  net: "ui.presetWizardWhatNet",
}

/**
 * Guided preset builder. `setup` = short first-run flow (no style sub-steps),
 * `full` = every question with a per-badge style choice. A missing TMDB key is
 * asked first, inline (the live preview needs it). Creating stores a personal
 * portrait preset and queues it for the preset page, where it is reviewed and
 * confirmed with Save (`onFinished(true)`). Skip moves past one question only;
 * leaving is the dialog X, or "Skip all" in setup (`onFinished(false)`).
 */
export function PresetWizardBody({ mode, onFinished, onDirtyChange }: {
  mode: "setup" | "full"
  onFinished: (created: boolean) => void
  /** True once leaving would lose something (an answer or the name). */
  onDirtyChange?: (dirty: boolean) => void
}) {
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const setTmdbKey = usePSelector((v) => v.setTmdbKey)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  const userId = usePSelector((v) => v.currentUserId)
  const localConfigToken = usePSelector((v) => v.localConfigToken)

  const [demoMedia, setDemoMedia] = usePreviewDemoMedia(userId)
  const [phase, setPhase] = useState<Phase>(() => (!tmdbKey && !serverHasTmdbKey ? "key" : "ask"))
  const [idx, setIdx] = useState(0)
  /** Which style of the current question is shown (the rating mode can ask two). */
  const [styleIdx, setStyleIdx] = useState(0)
  const [answers, setAnswers] = useState<WizardAnswers>(DEFAULT_WIZARD_ANSWERS)
  const flow = activeQuestions(mode === "setup" ? WIZARD_SHORT_QUESTIONS : WIZARD_FULL_QUESTIONS, answers)
  // Highlight an option only once its question was answered (everything starts off).
  const [answered, setAnswered] = useState<ReadonlySet<WizardQuestionId>>(new Set())
  /** Style steps already shown: the summary asks only the ones an edit made relevant. */
  const [seenStyles, setSeenStyles] = useState<ReadonlySet<WizardStyleFamily>>(new Set())
  // Editing from the summary: after the change, jump straight back to it (asking only new follow-ups).
  const [fromReview, setFromReview] = useState(false)
  const [keyInput, setKeyInput] = useState("")
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)
  /** "Skip all" pressed with answers given: ask before dropping them. */
  const [confirmingExit, setConfirmingExit] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  // A new question starts from its top, also after scrolling down a long one.
  useEffect(() => {
    const el = rootRef.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView?.({ block: "start" })
  }, [phase, idx, styleIdx])

  /** Titles the layout question is showing: with a rank, or the fallback. */
  const [layoutTarget, setLayoutTarget] = useState<"ranked" | "others">("ranked")

  const dirty = answers !== DEFAULT_WIZARD_ANSWERS || name.trim() !== ""
  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])

  const base = useMemo(() => captureVisualPreset(ed), [ed])
  const values = useMemo(() => buildWizardValues(base, answers), [base, answers])
  // The demo title is not ranked/flagged: force the sample that shows the badge being asked about.
  const currentQ = phase === "ask" || phase === "style" ? flow[idx] : null
  const family = phase === "style" ? styleFamiliesFor(flow[idx], answers)[styleIdx] ?? null : null
  const previewFamily: DefaultsPreviewFamily | null =
    currentQ === "rank" || family === "rank" ? "rank"
    : currentQ === "extra" ? "extra"
    : currentQ === "pre" ? "pre"
    : family === "rateCompact" ? "genre"
    : currentQ === "rate" || currentQ === "rateMode" || currentQ === "rateSources" ? (answers.rate === "separate" ? "ratings"
      // The genre sample always paints Standard: only when that is the layout on screen.
      : usedLayouts(answers)[0] === "standard" ? "genre" : null)
    : currentQ === "qual" ? "quality"
    : null
  // A title without a rank shows the fallback layout: needed while choosing it, and for the choices
  // the ranked layout ignores (blur and type icon in the scenes, styles in all but Standard).
  const showFallback = answers.rank && (currentQ === "layout" && phase === "ask" ? layoutTarget === "others"
    : phase === "ask" && (currentQ === "atmo" || currentQ === "type") ? isSceneLayout(answers.posterLayout)
    : phase === "style" && (answers.posterLayout ?? "standard") !== "standard")
  const previewValues = useMemo(() => (showFallback ? buildWizardValues(base, { ...answers, rank: false }) : values), [showFallback, base, answers, values])
  const previewUrl = useMemo(() => {
    if (phase === "key") return null
    try {
      const built = buildDefaultsPreviewUrlFromEditor(
        { ...ed, ...previewValues } as unknown as PosterEditorCtx,
        { tmdbKey, userId, configToken: localConfigToken, lang, demoMedia, previewShape: "portrait", previewFamily, neutralSample: !demoMedia, presetOwned: true },
      ).url
      // The demo title has no chart position: give the ranking badge a sample so every style shows.
      return previewValues.defaultSashOrder.includes("rank") && previewFamily !== "pre" ? `${built}&rank=${PREVIEW_SAMPLE_RANK}` : built
    } catch { return null }
  }, [phase, ed, previewValues, tmdbKey, userId, localConfigToken, lang, previewFamily, demoMedia])
  useEffect(() => { setImgFailed(false) }, [previewUrl])

  const q = flow[idx]
  const sources = answers.sources ?? base.defaultRatingSources ?? DEFAULT_SOURCES
  const showStyle = (i: number, question = q) => {
    setSeenStyles(new Set(seenStyles).add(styleFamiliesFor(question, answers)[i]))
    setStyleIdx(i)
    setPhase("style")
  }
  const advance = (done = answered) => {
    setError(null)
    if (!fromReview) {
      if (idx + 1 < flow.length) { setIdx(idx + 1); setPhase("ask") } else setPhase("name")
      return
    }
    // Back to the summary, unless the edit opened a question or a style never asked before.
    for (const [i, x] of flow.entries()) {
      if (!done.has(x)) { setIdx(i); setPhase("ask"); return }
      const unseen = mode === "full" ? styleFamiliesFor(x, answers).findIndex((f) => !seenStyles.has(f)) : -1
      if (unseen >= 0) { setIdx(i); showStyle(unseen, x); return }
    }
    setPhase("name")
  }
  // A tap only selects (the preview updates, so every option can be tried); Next confirms.
  const answer = (patch: Partial<WizardAnswers>) => {
    setAnswers({ ...answers, ...patch })
    const done = new Set(answered).add(q)
    // Ranking turned on: the layout was asked only for titles without a rank, ask it again.
    if (patch.rank && !answers.rank) done.delete("layout")
    setAnswered(done)
  }
  const proceed = () => {
    const done = new Set(answered).add(q)
    setAnswered(done)
    if (mode === "full" && styleFamiliesFor(q, answers).length) { showStyle(0); return }
    advance(done)
  }
  const nextStyle = () => (styleIdx + 1 < styleFamiliesFor(q, answers).length ? showStyle(styleIdx + 1) : advance())
  // Skip leaves this question at its current value (off, or the current look) and moves on. The style of
  // badges already turned on (genre and year, owned by the rating step) is still asked.
  const skip = () => {
    setError(null)
    if (phase === "key") setPhase("ask")
    else proceed()
  }
  const edit = (target: WizardQuestionId) => { setError(null); setFromReview(true); setIdx(flow.indexOf(target)); setPhase("ask") }
  const toggleSource = (id: string) => {
    const nextSources = sources.includes(id) ? sources.filter((x) => x !== id) : [...sources, id]
    if (nextSources.length) setAnswers({ ...answers, sources: nextSources })
  }
  const back = () => {
    setError(null)
    if (phase === "style" && styleIdx > 0) showStyle(styleIdx - 1)
    else if (phase === "style") setPhase("ask")
    else if (phase === "ask" && fromReview) setPhase("name")
    else if (phase === "name") { setFromReview(false); setIdx(flow.length - 1); setPhase("ask") }
    else if (idx > 0) setIdx(idx - 1)
  }
  const canGoBack = phase === "style" || phase === "name" || (phase === "ask" && (fromReview || idx > 0))
  const canProceed = answered.has(q) || q === "rateSources" || q === "layout"

  const submitKey = () => {
    const v = keyInput.trim()
    if (!v) { setError(t("ui.presetWizardKeyEmpty")); return }
    setTmdbKey(v)
    setError(null)
    setPhase("ask")
  }

  const create = async () => {
    const candidate = name.trim()
    if (!candidate) { setError(t("ui.presetWizardNameEmpty")); return }
    setBusy(true)
    setError(null)
    try {
      const res = await http<{ presets: VisualPreset[] }>(ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: candidate, shape: "portrait", mode: "create", values }), retries: 0,
      })
      const created = res.presets.find((p) => p.name === candidate)
      // The preset page consumes the request only while editing its own shape.
      ed.setEditTargetShape("portrait")
      requestPresetApply({ id: created?.id ?? candidate, name: candidate, shape: "portrait", values })
      onFinished(true)
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) { setError(t("ui.presetWizardSaveError")); return }
      // 409 is either a taken name or a full gallery.
      const full = await http<{ presets: VisualPreset[] }>(`${ENDPOINT}?shape=portrait`)
        .then((res) => !res.presets.some((p) => p.name === candidate), () => false)
      setError(t(full ? "ui.presetWizardLimit" : "ui.visualPresetNameExists", { n: MAX_VISUAL_PRESETS }))
    } finally { setBusy(false) }
  }

  const answerText = (key: WizardQuestionId): string => {
    switch (key) {
      case "layout": return usedLayouts(answers).map((l) => t(layoutLabelKey(l))).join(" / ")
      case "atmo": return answers.atmo ? t(ATMO_KEYS[answers.atmo].label) : t("ui.presetWizardKeepCurrent")
      case "net": return t(NET_KEYS[answers.net].label)
      case "rate": return t(answers.rate !== "none" ? "ui.presetWizardYes" : "ui.presetWizardNo")
      case "rateMode": return t(answers.rate === "separate" ? "ui.presetWizardRateSeparate" : "ui.presetWizardRateCompact")
      case "rateSources": return UI_RATING_SOURCES.filter((x) => sources.includes(x.id)).map((x) => t(x.labelKey)).join(", ")
      default: return t(answers[key] ? "ui.presetWizardYes" : "ui.presetWizardNo")
    }
  }
  // Big option cards (title + optional one-line explanation).
  const cards = <V extends string>(options: readonly { v: V; label: string; desc?: string; on: boolean }[], pick: (v: V) => void) => (
    <div className="mt-4 grid gap-2">
      {options.map((o) => (
        <button key={o.v} type="button" className={`${BTN} text-left ${o.on ? BTN_ON : ""}`} onClick={() => pick(o.v)}>
          <span className="block font-semibold text-zinc-100">{t(o.label)}</span>
          {o.desc && <span className="block mt-0.5 text-xs font-normal text-muted">{t(o.desc)}</span>}
        </button>
      ))}
    </div>
  )

  const yesNo = (key: Exclude<WizardQuestionId, "rateMode" | "atmo" | "layout" | "rateSources" | "net">) => (
    <>
      {[true, false].map((v) => (
        <button
          key={String(v)} type="button"
          className={`${BTN} ${answered.has(key) && (key === "rate" ? (answers.rate !== "none") === v : answers[key] === v) ? BTN_ON : ""}`}
          // Yes to ratings keeps the chosen mode (compact by default); no turns them off.
          onClick={() => answer(key === "rate" ? { rate: v ? (answers.rate === "none" ? "compact" : answers.rate) : "none" } : { [key]: v } as Partial<WizardAnswers>)}
        >
          {t(v ? "ui.presetWizardYes" : "ui.presetWizardNo")}
        </button>
      ))}
    </>
  )

  // Same controls as Settings > Badge, bound to the wizard answers (current look as fallback).
  const setStyle = (fam: WizardStyleFamily, v: string) => setAnswers((a) => ({ ...a, styles: { ...a.styles, [fam]: v } }))
  const rankStyle = (answers.styles.rank ?? base.defaultRankingBadgeStyle) as RankingBadgeStyle
  const ribbonEnabled = answers.ribbonEnabled ?? base.defaultRibbonEnabled
  const ribbonSide = answers.ribbonSide ?? base.defaultRibbonSide
  const appearance = resolveRankingAppearance({ rankingBadgeStyle: rankStyle, ribbonEnabled })
  const setRank = (v: { rankingBadgeStyle: RankingBadgeStyle; ribbonEnabled: boolean }) =>
    setAnswers((a) => ({ ...a, styles: { ...a.styles, rank: v.rankingBadgeStyle }, ribbonEnabled: v.ribbonEnabled }))
  const extraRaw = answers.styles.extra ?? base.defaultExtraBadgeStyle
  const extraValue = (extraRaw && extraRaw !== "follow-rank" ? extraRaw : legacyExtraStyleForRank(rankStyle)) as ExtraBadgeStyle
  const styleControls = (fam: WizardStyleFamily) => {
    switch (fam) {
      case "rank":
        return (
          <RankingAppearanceSelector
            appearance={appearance}
            variant={resolveRankVariant(rankStyle)}
            ribbonVariant={resolveRibbonVariant(rankStyle)}
            side={ribbonSide}
            onAppearance={(a) => setRank(rankingAppearanceValue(a))}
            onVariant={(v) => setRank(rankVariantValue(v))}
            onRibbonVariant={(v) => setRank(ribbonVariantValue(v))}
            onSide={(s) => setAnswers((a) => ({ ...a, ribbonSide: s }))}
          />
        )
      case "extra":
        return <BadgeStyleSelector groups={EXTRA_STYLE_GROUPS} value={extraValue} options={extraOptions} onChange={(v) => setStyle("extra", v)} t={t} />
      case "rateCompact":
        return <BadgeStyleSelector groups={GENRE_STYLE_GROUPS} value={(answers.styles.rateCompact ?? base.defaultBadgeStyle) as CompactRatingStyle} options={COMPACT_RATING_OPTIONS} onChange={(v) => setStyle("rateCompact", v)} t={t} />
      case "rateSeparate":
        return <SeparateRatingsStylePicker value={(answers.styles.rateSeparate ?? base.defaultSeparateRatingsStyle) as never} landscape={false} onChange={(v) => setStyle("rateSeparate", v)} t={t} />
      case "qual":
        return <BadgeStyleSelector groups={QUALITY_STYLE_GROUPS} value={(answers.styles.qual ?? base.defaultQualityBadgeStyle) as QualityBadgeStyle} options={QUALITY_BADGE_STYLES} onChange={(v) => setStyle("qual", v)} t={t} />
      case "age":
        return <BadgeStyleSelector groups={QUALITY_STYLE_GROUPS} value={(answers.styles.age ?? base.defaultAgeBadgeStyle ?? "standard") as AgeBadgeStyle} options={AGE_BADGE_STYLES} family="age" onChange={(v) => setStyle("age", v)} t={t} />
      case "net":
        return <NetworkLogoStyleSelector value={(answers.styles.net ?? base.defaultNetworkLogoStyle) as NetworkLogoStyle} onChange={(v) => setStyle("net", v)} t={t} />
    }
  }

  return (
    <div ref={rootRef} className="preset-wizard scroll-mt-4 grid gap-3 sm:gap-5 sm:grid-cols-[200px_minmax(0,1fr)] items-start">
      <div className="w-full" data-testid="preset-wizard-preview">
        {previewUrl && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element -- dynamic poster render URL
          <img src={previewUrl} alt={t("ui.presetWizardPreviewAlt")} onError={() => setImgFailed(true)} className="mx-auto aspect-[2/3] w-28 sm:w-full rounded-xl bg-white/5 object-cover" />
        ) : (
          <div className="mx-auto aspect-[2/3] w-28 sm:w-full rounded-xl bg-white/5 border border-white/10" />
        )}
        {phase !== "key" && (
          <DefaultsPreviewTitleSearch
            tmdbKey={tmdbKey} hasServerKey={serverHasTmdbKey} language={getRegionDef(ed.defaultRegion).lang}
            demoMedia={demoMedia} onDemoMediaChange={setDemoMedia}
          />
        )}
      </div>

      <div className="min-w-0 flex flex-col sm:min-h-full">
        {phase !== "key" && (
          <div className="mb-4">
            <div className="flex items-center justify-between text-[11px] text-muted mb-1.5">
              {phase !== "name" && <span>{t("ui.presetWizardStep", { n: idx + 1, total: flow.length })}</span>}
            </div>
            <div className="flex gap-1" aria-hidden>
              {flow.map((_, i) => (
                <span key={i} className={`h-1 flex-1 rounded-full transition-colors ${phase === "name" || i < idx ? "bg-amber-500" : i === idx ? "bg-amber-500/60" : "bg-white/10"}`} />
              ))}
            </div>
          </div>
        )}
        <div className="flex-1">
        {phase === "key" && (
          <form id={KEY_FORM} onSubmit={(e) => { e.preventDefault(); submitKey() }}>
            <h3 className="text-base font-semibold text-zinc-100">{t("ui.presetWizardKeyTitle")}</h3>
            <p className="text-xs text-muted mt-1">{t("ui.presetWizardKeyDesc")}</p>
            <input
              type="password" autoFocus autoComplete="off" spellCheck={false} value={keyInput}
              onChange={(e) => { setKeyInput(e.target.value); setError(null) }}
              placeholder={t("ui.tmdbKeyPlaceholder")} aria-label={t("ui.tmdbKey")}
              className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-100"
            />
          </form>
        )}

        {phase === "ask" && (
          <div>
            <h3 className="text-base font-semibold text-zinc-100">{t(QUESTION_KEYS[q].q)}</h3>
            {QUESTION_KEYS[q].hint && <p className="text-xs text-muted mt-1">{t(QUESTION_KEYS[q].hint!)}</p>}
            {q === "rateMode" ? cards(
              (["compact", "separate"] as const).map((v) => ({
                v, on: answered.has("rateMode") && answers.rate === v,
                label: v === "compact" ? "ui.presetWizardRateCompact" : "ui.presetWizardRateSeparate",
                desc: v === "compact" ? "ui.presetWizardRateCompactDesc" : "ui.presetWizardRateSeparateDesc",
              })),
              (v) => answer({ rate: v }),
            ) : q === "layout" ? (
              <div className="mt-4">
                <PosterLayoutPicker
                  layout={answers.posterLayout} others={answers.posterLayoutOthers} fallbackOnly={!answers.rank}
                  target={layoutTarget} onTarget={setLayoutTarget}
                  onChange={(v) => answer(answers.rank ? { posterLayout: v.layout, posterLayoutOthers: v.others } : { posterLayoutOthers: v.others })}
                />
              </div>
            ) : q === "atmo" ? cards(
              (["clean", "soft", "cinema"] as const).map((v) => ({ v, on: answers.atmo === v, ...ATMO_KEYS[v] })),
              (v) => answer({ atmo: v }),
            ) : q === "net" ? cards(
              (["none", "network", "watch"] as const).map((v) => ({ v, on: answered.has("net") && answers.net === v, ...NET_KEYS[v] })),
              (v) => answer({ net: v }),
            ) : q === "rateSources" ? (
              <div className="mt-4">
                <div className="flex items-center gap-2 text-xs">
                  <button type="button" onClick={() => setAnswers({ ...answers, sources: UI_RATING_SOURCES.map((s) => s.id) })} className="py-1 font-semibold text-accent-orange hover:underline cursor-pointer">{t("ui.enableAll")}</button>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <button type="button" onClick={() => setAnswers({ ...answers, sources: ["imdb"] })} className="py-1 text-muted hover:text-zinc-200 cursor-pointer">{t("ui.sourcesImdbOnly")}</button>
                </div>
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5" data-testid="preset-wizard-sources">
                  {UI_RATING_SOURCES.map((src) => {
                    const on = sources.includes(src.id)
                    return (
                      <button
                        key={src.id} type="button" aria-pressed={on} onClick={() => toggleSource(src.id)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition active:scale-95 cursor-pointer ${on ? "border-amber-500/60 bg-amber-500/10 text-zinc-100" : "border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07]"}`}
                      >
                        <RatingSourceIcon id={src.id} className="w-4 h-4 shrink-0" />
                        <span className="truncate">{t(src.labelKey)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap gap-2">{yesNo(q)}</div>
                {q === "pre" && answers.pre && (
                  <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3" data-testid="preset-wizard-prefx">
                    <PreEffectsOptions value={answers.preEffects} onChange={(v) => setAnswers((a) => ({ ...a, preEffects: v }))} t={t} />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {phase === "style" && family && (
          <div>
            <h3 className="text-base font-semibold text-zinc-100">{t("ui.presetWizardStyleTitle", { what: t(WHAT_KEYS[family]) })}</h3>
            <div className="mt-3">{styleControls(family)}</div>
          </div>
        )}

        {phase === "name" && (
          <form id={NAME_FORM} onSubmit={(e) => { e.preventDefault(); void create() }}>
            <h3 className="text-base font-semibold text-zinc-100">{t("ui.presetWizardNameTitle")}</h3>
            <p className="text-xs text-muted mt-1">{t("ui.presetWizardNameDesc")}</p>
            <input
              type="text" autoFocus maxLength={40} value={name}
              onChange={(e) => { setName(e.target.value); setError(null) }}
              placeholder={t("ui.presetWizardNamePlaceholder")} aria-label={t("ui.presetWizardNameTitle")}
              className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-100"
            />
            <div className="mt-5" data-testid="preset-wizard-review">
              <p className="text-xs font-semibold text-zinc-200">{t("ui.presetWizardReviewTitle")}</p>
              <p className="text-[11px] text-muted mt-0.5">{t("ui.presetWizardReviewHint")}</p>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {flow.map((x) => (
                  <button
                    key={x} type="button" onClick={() => edit(x)}
                    className="group flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left transition hover:bg-white/[0.07] hover:border-white/20 cursor-pointer"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] text-muted">{t(QUESTION_KEYS[x].q)}</span>
                      <span className="block truncate text-xs font-medium text-zinc-100">{answerText(x)}</span>
                    </span>
                    <Pencil className="w-3.5 h-3.5 shrink-0 text-zinc-500 group-hover:text-zinc-200 transition" />
                  </button>
                ))}
              </div>
            </div>
          </form>
        )}

        {error && <p role="alert" className="mt-3 text-xs text-red-400">{error}</p>}
        </div>

        <div
          // Opaque: content scrolls behind it. `after` covers the panel padding below the bar, where scrolled content would show through.
          className="sticky bottom-0 z-10 -mx-1 mt-6 flex flex-wrap items-center gap-2 border-t border-white/10 px-1 pt-4 pb-1 bg-surface after:absolute after:inset-x-0 after:top-full after:-z-10 after:h-5 sm:after:h-6 after:bg-inherit"
          data-testid="preset-wizard-nav"
        >
          {confirmingExit ? (
            <div className="w-full" data-testid="preset-wizard-exit">
              <p role="alert" className="text-sm text-zinc-300">{t("ui.presetWizardExitConfirm")}</p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => onFinished(false)} className={BTN_SECONDARY}>{t("ui.settingsExitWithoutSaving")}</button>
                <button type="button" autoFocus onClick={() => setConfirmingExit(false)} className={BTN_PRIMARY}>{t("ui.settingsContinueEditing")}</button>
              </div>
            </div>
          ) : (<>
            {canGoBack && (
              <button type="button" onClick={back} className={`${BTN_SECONDARY} pl-3`}>
                <ChevronLeft className="w-4 h-4" />{t("ui.back")}
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              {mode === "setup" && (
                <button type="button" onClick={() => (dirty ? setConfirmingExit(true) : onFinished(false))} className={BTN_GHOST}>
                  {t("ui.presetWizardSkipAll")}
                </button>
              )}
              {(phase === "key" || (phase === "ask" && !canProceed)) && (
                <button type="button" onClick={skip} className={mode === "setup" ? BTN_SECONDARY : BTN_GHOST}>
                  {t("ui.presetWizardSkip")}
                </button>
              )}
              {phase === "key" && (
                <button type="submit" form={KEY_FORM} className={BTN_PRIMARY}>
                  {t("ui.presetWizardKeyContinue")}<ArrowRight className="w-4 h-4" />
                </button>
              )}
              {(phase === "style" || (phase === "ask" && canProceed)) && (
                <button type="button" onClick={phase === "style" ? nextStyle : proceed} className={BTN_PRIMARY}>
                  {t("ui.next")}<ArrowRight className="w-4 h-4" />
                </button>
              )}
              {phase === "name" && (
                <button type="submit" form={NAME_FORM} disabled={busy} className={BTN_PRIMARY}>
                  {t("ui.presetWizardCreate")}<ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </>)}
        </div>
      </div>
    </div>
  )
}

/** Toolbar entry: shared Modal (same entrance/exit, origin, focus trap as the other dialogs). */
export function PresetWizardModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { t } = useT()
  const [dirty, setDirty] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)
  const resume = () => { setConfirming(false); closeRef.current?.focus() }
  // Escape, backdrop and X: ask before losing the answers; while asking, they go back to the questions.
  const requestClose = () => { if (confirming) resume(); else if (dirty) setConfirming(true); else onClose() }
  return (
    <Modal
      isOpen onClose={requestClose} labelledBy="preset-wizard-title" testId="preset-wizard-modal"
      className="!max-w-4xl !bg-surface !p-5 sm:!p-6 !rounded-3xl max-h-[94vh] overflow-y-auto"
    >
      <div>
      <button ref={closeRef} type="button" onClick={requestClose} aria-label={t("ui.cancel")} className="absolute right-4 top-4 rounded-lg p-1 text-zinc-400 hover:text-white hover:bg-white/5 transition cursor-pointer">
        <X className="w-4 h-4" />
      </button>
      <h2 id="preset-wizard-title" className="text-lg font-bold text-zinc-100 pr-8">{t("ui.presetWizardTitle")}</h2>
      {/* Kept mounted while asking: the answers must survive "continue". */}
      <div hidden={confirming}>
        <p className="text-xs text-muted mt-0.5 mb-5">{t("ui.presetWizardIntro")}</p>
        <PresetWizardBody mode="full" onDirtyChange={setDirty} onFinished={(created) => { if (created) onCreated(); else onClose() }} />
      </div>
      {confirming && (
        <div className="mt-3" data-testid="preset-wizard-exit">
          <p role="alert" className="text-sm text-zinc-300">{t("ui.presetWizardExitConfirm")}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>{t("ui.settingsExitWithoutSaving")}</button>
            <button type="button" autoFocus onClick={resume} className={BTN_PRIMARY}>{t("ui.settingsContinueEditing")}</button>
          </div>
        </div>
      )}
      </div>
    </Modal>
  )
}
