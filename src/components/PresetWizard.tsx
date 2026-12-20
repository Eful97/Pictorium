"use client"

import { useEffect, useMemo, useState } from "react"
import { ChevronLeft, X } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { usePSelector } from "@/lib/context"
import { ApiError, http } from "@/lib/http"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import { requestPresetApply } from "@/lib/community-preset-apply"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { captureVisualPreset, type VisualPreset } from "@/lib/visual-presets"
import {
  DEFAULT_WIZARD_ANSWERS, WIZARD_FULL_QUESTIONS, WIZARD_SHORT_QUESTIONS,
  buildWizardValues, styleFamilyFor,
  type WizardAnswers, type WizardQuestionId, type WizardStyleFamily,
} from "@/lib/preset-wizard"
import { BadgeStyleSelector } from "@/components/ui"
import { SeparateRatingsStylePicker } from "@/components/ui/SeparateRatingsStylePicker"
import {
  RankingAppearanceSelector, legacyExtraStyleForRank, rankingAppearanceValue, rankVariantValue, resolveRankVariant,
  resolveRankingAppearance, resolveRibbonVariant, ribbonVariantValue,
} from "@/components/RankingAppearanceSelector"
import { isCardSkin, type CardSkin } from "@/lib/card-layout-skins"
import { extraOptions } from "@/components/settings/badge-defaults/extra-style-options"
import { EXTRA_STYLE_GROUPS, GENRE_STYLE_GROUPS, QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { AGE_BADGE_STYLES, QUALITY_BADGE_STYLES, type AgeBadgeStyle, type ExtraBadgeStyle, type QualityBadgeStyle, type RankingBadgeStyle } from "@/lib/badge-styles"

/** Same option list the Badge tab offers for the compact rating/genre style. */
const COMPACT_RATING_OPTIONS = ["shadow", "pill", "bar", "colored", "bordo", "vetro", "soft", "minimal", "ink", "tinta", "sfumato", "split", "editoriale", "credits", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"] as const
type CompactRatingStyle = (typeof COMPACT_RATING_OPTIONS)[number]

const ENDPOINT = "/api/defaults/presets"
const PREVIEW_SAMPLE_RANK = 3
type Phase = "key" | "ask" | "style" | "name"

const BTN = "px-4 py-2 rounded-xl text-xs font-medium border border-white/10 text-zinc-200 hover:bg-white/5 transition active:scale-95 cursor-pointer"
const BTN_ON = "border-accent-orange text-white bg-white/5"
const BTN_PRIMARY = "px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black font-semibold text-xs hover:opacity-90 transition active:scale-95 disabled:opacity-30 cursor-pointer"

const QUESTION_KEYS: Record<WizardQuestionId, { q: string; hint?: string }> = {
  rank: { q: "ui.presetWizardQRank", hint: "ui.presetWizardQRankHint" },
  extra: { q: "ui.presetWizardQExtra", hint: "ui.presetWizardQExtraHint" },
  year: { q: "ui.presetWizardQYear" },
  rate: { q: "ui.presetWizardQRate", hint: "ui.presetWizardQRateHint" },
  qual: { q: "ui.presetWizardQQual", hint: "ui.presetWizardQQualHint" },
  age: { q: "ui.presetWizardQAge", hint: "ui.presetWizardQAgeHint" },
  net: { q: "ui.presetWizardQNet" },
}
const WHAT_KEYS: Record<WizardStyleFamily, string> = {
  rank: "ui.presetWizardWhatRank", extra: "ui.presetWizardWhatExtra", rateCompact: "ui.presetWizardWhatRateCompact",
  rateSeparate: "ui.presetWizardWhatRateSeparate", qual: "ui.presetWizardWhatQual", age: "ui.presetWizardWhatAge",
}

/**
 * Guided preset builder. `setup` = short first-run flow (no style sub-steps),
 * `full` = every question with a per-badge style choice. A missing TMDB key is
 * asked first, inline (the live preview needs it). Creating stores a personal
 * portrait preset and queues it for the Preset tab, where it is reviewed and
 * confirmed with Save (`onFinished(true)`); skipping calls `onFinished(false)`.
 */
export function PresetWizardBody({ mode, onFinished }: { mode: "setup" | "full"; onFinished: (created: boolean) => void }) {
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const setTmdbKey = usePSelector((v) => v.setTmdbKey)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  const userId = usePSelector((v) => v.currentUserId)
  const localConfigToken = usePSelector((v) => v.localConfigToken)

  const flow = mode === "setup" ? WIZARD_SHORT_QUESTIONS : WIZARD_FULL_QUESTIONS
  const [phase, setPhase] = useState<Phase>(() => (!tmdbKey && !serverHasTmdbKey ? "key" : "ask"))
  const [idx, setIdx] = useState(0)
  const [answers, setAnswers] = useState<WizardAnswers>(DEFAULT_WIZARD_ANSWERS)
  // Highlight an option only once its question was answered (everything starts off).
  const [answered, setAnswered] = useState<ReadonlySet<WizardQuestionId>>(new Set())
  const [keyInput, setKeyInput] = useState("")
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)

  const base = useMemo(() => captureVisualPreset(ed), [ed])
  const values = useMemo(() => buildWizardValues(base, answers), [base, answers])
  // The demo title is not ranked/flagged: force the sample that shows the badge being asked about.
  const currentQ = phase === "ask" || phase === "style" ? flow[idx] : null
  const previewFamily: DefaultsPreviewFamily | null =
    currentQ === "rank" ? "rank"
    : currentQ === "extra" ? "extra"
    : currentQ === "rate" ? (answers.rate === "separate" ? "ratings" : "genre")
    : currentQ === "qual" ? "quality"
    : null
  const previewUrl = useMemo(() => {
    if (phase === "key") return null
    try {
      const built = buildDefaultsPreviewUrlFromEditor(
        { ...ed, ...values } as unknown as PosterEditorCtx,
        { tmdbKey, userId, configToken: localConfigToken, lang, demoMedia: null, previewShape: "portrait", previewFamily, neutralSample: true, presetOwned: true },
      ).url
      // The demo title has no chart position: give the ranking badge a sample so every style shows.
      return values.defaultRankingBadges ? `${built}&rank=${PREVIEW_SAMPLE_RANK}` : built
    } catch { return null }
  }, [phase, ed, values, tmdbKey, userId, localConfigToken, lang, previewFamily])
  useEffect(() => { setImgFailed(false) }, [previewUrl])

  const q = flow[idx]
  const family = phase === "style" ? styleFamilyFor(q, answers) : null
  const advance = () => { setError(null); if (idx + 1 < flow.length) { setIdx(idx + 1); setPhase("ask") } else setPhase("name") }
  const answer = (patch: Partial<WizardAnswers>) => {
    const next = { ...answers, ...patch }
    setAnswers(next)
    setAnswered(new Set(answered).add(q))
    if (mode === "full" && styleFamilyFor(q, next)) { setPhase("style"); return }
    advance()
  }
  const back = () => {
    setError(null)
    if (phase === "style") setPhase("ask")
    else if (phase === "name") { setIdx(flow.length - 1); setPhase("ask") }
    else if (idx > 0) setIdx(idx - 1)
  }
  const canGoBack = phase === "style" || phase === "name" || (phase === "ask" && idx > 0)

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
      requestPresetApply({ id: created?.id ?? candidate, name: candidate, shape: "portrait", values })
      onFinished(true)
    } catch (err) {
      setError(t(err instanceof ApiError && err.status === 409 ? "ui.visualPresetNameExists" : "ui.presetWizardSaveError"))
    } finally { setBusy(false) }
  }

  const yesNo = (key: "rank" | "extra" | "year" | "qual" | "age" | "net") => (
    <>
      {[true, false].map((v) => (
        <button key={String(v)} type="button" className={`${BTN} ${answered.has(key) && answers[key] === v ? BTN_ON : ""}`} onClick={() => answer({ [key]: v } as Partial<WizardAnswers>)}>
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
  // Ranking presentation, same rules as the Badge tab (Fresh / Card / classic looks).
  const layout = answers.posterLayout ?? "standard"
  const [rememberedSkin, setRememberedSkin] = useState<CardSkin>("provider-glass")
  const appearance = resolveRankingAppearance({ rankingBadgeStyle: rankStyle, ribbonEnabled })
  const presentation = layout === "fresh" ? "fresh" : isCardSkin(layout) ? "card" : appearance
  const setLayout = (posterLayout: WizardAnswers["posterLayout"]) => setAnswers((a) => ({ ...a, posterLayout }))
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
            presentation={presentation}
            onPresentation={(p) => {
              if (p === "fresh") { setLayout("fresh"); return }
              if (p === "card") { setLayout(isCardSkin(layout) ? layout : rememberedSkin); return }
              setLayout("standard")
              setRank(rankingAppearanceValue(p))
            }}
            cardSkin={isCardSkin(layout) ? layout : rememberedSkin}
            onCardSkin={(skin) => { setRememberedSkin(skin); setLayout(skin) }}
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
    }
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[200px_minmax(0,1fr)] items-start">
      <div className="mx-auto w-36 sm:w-full" data-testid="preset-wizard-preview">
        {previewUrl && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element -- dynamic poster render URL
          <img src={previewUrl} alt={t("ui.presetWizardPreviewAlt")} onError={() => setImgFailed(true)} className="aspect-[2/3] w-full rounded-xl bg-white/5 object-cover" />
        ) : (
          <div className="aspect-[2/3] w-full rounded-xl bg-white/5 border border-white/10" />
        )}
      </div>

      <div className="min-w-0">
        {phase === "key" && (
          <form onSubmit={(e) => { e.preventDefault(); submitKey() }}>
            <h3 className="text-base font-semibold text-zinc-100">{t("ui.presetWizardKeyTitle")}</h3>
            <p className="text-xs text-muted mt-1">{t("ui.presetWizardKeyDesc")}</p>
            <input
              type="password" autoFocus autoComplete="off" spellCheck={false} value={keyInput}
              onChange={(e) => { setKeyInput(e.target.value); setError(null) }}
              placeholder={t("ui.tmdbKeyPlaceholder")} aria-label={t("ui.tmdbKey")}
              className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-100"
            />
            <div className="mt-3"><button type="submit" className={BTN_PRIMARY}>{t("ui.presetWizardKeyContinue")}</button></div>
          </form>
        )}

        {phase === "ask" && (
          <div>
            <p className="text-[11px] text-muted">{t("ui.presetWizardStep", { n: idx + 1, total: flow.length })}</p>
            <h3 className="text-base font-semibold text-zinc-100 mt-0.5">{t(QUESTION_KEYS[q].q)}</h3>
            {QUESTION_KEYS[q].hint && <p className="text-xs text-muted mt-1">{t(QUESTION_KEYS[q].hint!)}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {q === "rate" ? (
                (["compact", "separate", "none"] as const).map((v) => (
                  <button key={v} type="button" className={`${BTN} ${answered.has("rate") && answers.rate === v ? BTN_ON : ""}`} onClick={() => answer({ rate: v })}>
                    {t(v === "compact" ? "ui.presetWizardRateCompact" : v === "separate" ? "ui.presetWizardRateSeparate" : "ui.presetWizardRateNone")}
                  </button>
                ))
              ) : yesNo(q)}
            </div>
          </div>
        )}

        {phase === "style" && family && (
          <div>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-zinc-100">{t("ui.presetWizardStyleTitle", { what: t(WHAT_KEYS[family]) })}</h3>
              <button type="button" className={BTN_PRIMARY} onClick={advance}>{t("ui.next")}</button>
            </div>
            <div className="mt-3">{styleControls(family)}</div>
          </div>
        )}

        {phase === "name" && (
          <form onSubmit={(e) => { e.preventDefault(); void create() }}>
            <h3 className="text-base font-semibold text-zinc-100">{t("ui.presetWizardNameTitle")}</h3>
            <p className="text-xs text-muted mt-1">{t("ui.presetWizardNameDesc")}</p>
            <input
              type="text" autoFocus maxLength={40} value={name}
              onChange={(e) => { setName(e.target.value); setError(null) }}
              placeholder={t("ui.presetWizardNamePlaceholder")} aria-label={t("ui.presetWizardNameTitle")}
              className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-100"
            />
            <div className="mt-3"><button type="submit" disabled={busy} className={BTN_PRIMARY}>{t("ui.presetWizardCreate")}</button></div>
          </form>
        )}

        {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}

        <div className="mt-5 flex items-center justify-between">
          {canGoBack ? (
            <button type="button" onClick={back} className="flex items-center gap-1 text-xs text-zinc-400 hover:text-white cursor-pointer">
              <ChevronLeft className="w-3.5 h-3.5" />{t("ui.back")}
            </button>
          ) : <span />}
          <button type="button" onClick={() => onFinished(false)} className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer">
            {t("ui.presetWizardSkip")}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Toolbar entry: modal around the full flow. */
export function PresetWizardModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { t } = useT()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={t("ui.presetWizardTitle")}
        className="surface-card relative w-full max-w-4xl rounded-3xl p-5 sm:p-6 max-h-[94vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} aria-label={t("ui.cancel")} className="absolute right-4 top-4 text-zinc-400 hover:text-white cursor-pointer">
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-lg font-bold text-zinc-100 pr-8">{t("ui.presetWizardTitle")}</h2>
        <p className="text-xs text-muted mt-0.5 mb-4">{t("ui.presetWizardIntro")}</p>
        <PresetWizardBody mode="full" onFinished={(created) => { if (created) onCreated(); else onClose() }} />
      </div>
    </div>
  )
}
