import { describe, expect, it } from "vitest"
import {
  DEFAULT_WIZARD_ANSWERS, WIZARD_ATMOSPHERES, WIZARD_FULL_QUESTIONS, activeQuestions, WIZARD_SHORT_QUESTIONS,
  buildWizardValues, styleFamiliesFor, type WizardAnswers,
} from "@/lib/preset-wizard"
import { READY_PRESET_ENTRIES } from "@/lib/ready-visual-presets"
import { visualPresetValuesSchema } from "@/lib/visual-presets"

const base = READY_PRESET_ENTRIES[0].desired(true)
const answers = (patch: Partial<WizardAnswers> = {}): WizardAnswers => ({ ...DEFAULT_WIZARD_ANSWERS, ...patch, styles: { ...patch.styles } })

describe("preset wizard builder", () => {
  it("starts bare: no badge on until its question is answered", () => {
    const out = buildWizardValues(base, answers())
    expect(out).toMatchObject({
      defaultGlobalBadges: false, defaultRankingBadges: false, defaultBadgeGenre: false, defaultBadgeYear: false,
      defaultBadgeRating: false, defaultBadgeQuality: false, defaultSeparateRatings: false, defaultAgeBadge: false,
      defaultPreRelease: false, defaultNetworkLogo: false, defaultTypeIcon: false, defaultWatchProviders: false,
    })
  })

  it("top badge buckets follow the ranking and extra answers", () => {
    expect(buildWizardValues(base, answers()).defaultSashOrder).toEqual([])
    expect(buildWizardValues(base, answers({ rank: true })).defaultSashOrder).toEqual(["rank"])
    expect(buildWizardValues(base, answers({ extra: true })).defaultSashOrder).toEqual(["upcoming", "new", "award", "extra"])
  })

  it("extras alone open the top slot without showing the ranking", () => {
    const out = buildWizardValues(base, answers({ extra: true }))
    expect(out.defaultRankingBadges).toBe(true)
    expect(out.defaultSashOrder).not.toContain("rank")
  })

  it("forces the standard layout so the ranking styles are visible", () => {
    const fresh = { ...base, defaultPosterLayout: "fresh" as const }
    expect(buildWizardValues(fresh, answers({ rank: true })).defaultPosterLayout).toBe("standard")
  })

  it("keeps a chosen Fresh or Card layout and resets Fresh offsets", () => {
    const fresh = buildWizardValues(base, answers({ rank: true, posterLayout: "fresh" }))
    expect(fresh).toMatchObject({ defaultPosterLayout: "fresh", defaultGenreBadgeOffsetX: 0, defaultLogoOffsetX: null })
    expect(buildWizardValues(base, answers({ rank: true, posterLayout: "nuvio" })).defaultPosterLayout).toBe("nuvio")
    expect(buildWizardValues(base, answers({ rank: false, posterLayout: "fresh" })).defaultPosterLayout).toBe("standard")
  })

  it("each answer turns on only its own badge", () => {
    const out = buildWizardValues(base, answers({ qual: true }))
    expect(out).toMatchObject({ defaultGlobalBadges: true, defaultBadgeQuality: true, defaultRankingBadges: false, defaultBadgeRating: false })
  })

  it("keeps the ranking ribbon state chosen in the picker", () => {
    const out = buildWizardValues(base, answers({ rank: true, ribbonEnabled: false, ribbonSide: "right" }))
    expect(out).toMatchObject({ defaultRibbonEnabled: false, defaultRibbonSide: "right" })
    const noRank = buildWizardValues(base, answers({ rank: false, ribbonEnabled: false }))
    expect(noRank.defaultRibbonEnabled).toBe(base.defaultRibbonEnabled)
  })

  it("always returns a storable preset", () => {
    const out = buildWizardValues(base, answers())
    expect(visualPresetValuesSchema.safeParse(out).success).toBe(true)
  })

  it("maps yes/no answers to the preset keys", () => {
    const on = buildWizardValues(base, answers({ rank: true, extra: true, pre: true, year: true, qual: true, age: true, net: "network" }))
    expect(on).toMatchObject({
      defaultRankingBadges: true, defaultPreRelease: true, defaultBadgeYear: true,
      defaultBadgeQuality: true, defaultAgeBadge: true, defaultNetworkLogo: true,
    })
    const off = buildWizardValues(base, answers({ rank: false, extra: false, year: false, qual: false, age: false, net: "none", rate: "none" }))
    expect(off).toMatchObject({
      defaultRankingBadges: false, defaultPreRelease: false, defaultBadgeYear: false,
      defaultBadgeQuality: false, defaultAgeBadge: false, defaultNetworkLogo: false,
      defaultBadgeRating: false, defaultSeparateRatings: false, defaultGlobalBadges: false,
    })
  })

  it("compact vs separate ratings", () => {
    expect(buildWizardValues(base, answers({ rate: "compact" }))).toMatchObject({ defaultBadgeRating: true, defaultSeparateRatings: false })
    expect(buildWizardValues(base, answers({ rate: "separate" }))).toMatchObject({ defaultBadgeRating: true, defaultSeparateRatings: true })
  })

  it("writes the chosen style only when its badge is on", () => {
    const styled = buildWizardValues(base, answers({ rank: true, extra: true, qual: true, age: true, rate: "compact", styles: { rank: "pill", extra: "vetro", qual: "mono", age: "premium", rateCompact: "bar" } }))
    expect(styled).toMatchObject({
      defaultRankingBadgeStyle: "pill", defaultExtraBadgeStyle: "vetro", defaultQualityBadgeStyle: "mono",
      defaultAgeBadgeStyle: "premium", defaultBadgeStyle: "bar",
    })
    const off = buildWizardValues(base, answers({ rank: false, styles: { rank: "pill" } }))
    expect(off.defaultRankingBadgeStyle).toBe(base.defaultRankingBadgeStyle)
  })

  it("asks Logo or Icon only for the network logo and stores the choice", () => {
    expect(styleFamiliesFor("net", answers({ net: "network" }))).toEqual(["net"])
    expect(styleFamiliesFor("net", answers({ net: "watch" }))).toEqual([])
    expect(buildWizardValues(base, answers({ net: "network", styles: { net: "icon" } })).defaultNetworkLogoStyle).toBe("icon")
    expect(buildWizardValues(base, answers({ net: "watch", styles: { net: "icon" } })).defaultNetworkLogoStyle).toBe(base.defaultNetworkLogoStyle)
  })

  it("genre or year alone keep their chosen style, also next to separate ratings", () => {
    const styles = { rateCompact: "bar" }
    expect(buildWizardValues(base, answers({ genre: true, styles })).defaultBadgeStyle).toBe("bar")
    expect(buildWizardValues(base, answers({ year: true, rate: "separate", styles })).defaultBadgeStyle).toBe("bar")
    expect(buildWizardValues(base, answers({ styles })).defaultBadgeStyle).toBe(base.defaultBadgeStyle)
  })

  it("network logo and watch providers are never both on", () => {
    expect(buildWizardValues(base, answers({ net: "network" }))).toMatchObject({ defaultNetworkLogo: true, defaultWatchProviders: false })
    expect(buildWizardValues(base, answers({ net: "watch" }))).toMatchObject({ defaultNetworkLogo: false, defaultWatchProviders: true })
  })

  it("separate rating style applies only to separate ratings", () => {
    const sep = buildWizardValues(base, answers({ rate: "separate", styles: { rateSeparate: "rings" } }))
    expect(sep.defaultSeparateRatingsStyle).toBe("rings")
    const compact = buildWizardValues(base, answers({ rate: "compact", styles: { rateSeparate: "rings" } }))
    expect(compact.defaultSeparateRatingsStyle).toBe(base.defaultSeparateRatingsStyle)
  })

  it("leaves the landscape profile and unrelated keys untouched", () => {
    const out = buildWizardValues(base, answers())
    expect(out.landscape).toEqual(base.landscape)
    expect(out.defaultBlurEnabled).toBe(base.defaultBlurEnabled)
  })
})

describe("preset wizard flow data", () => {
  it("short flow is a subset of the full flow", () => {
    for (const q of WIZARD_SHORT_QUESTIONS) expect(WIZARD_FULL_QUESTIONS).toContain(q)
  })

  it("asks a style only after a positive answer on a styled badge", () => {
    expect(styleFamiliesFor("rank", answers({ rank: false }))).toEqual([])
    expect(styleFamiliesFor("layout", answers({ rank: true }))).toEqual(["rank"])
  })

  it("asks the genre/year/rating badge style once, when its content is final", () => {
    for (const rate of ["none", "compact", "separate"] as const) {
      const a = answers({ genre: true, year: true, rate })
      expect(styleFamiliesFor("genre", a)).toEqual([])
      expect(styleFamiliesFor("year", a)).toEqual([])
      const asked = [...styleFamiliesFor("rate", a), ...styleFamiliesFor("rateMode", a)]
      expect(asked).toEqual(rate === "separate" ? ["rateCompact", "rateSeparate"] : ["rateCompact"])
    }
    // With a yes to ratings the mode comes first.
    expect(styleFamiliesFor("rate", answers({ genre: true, rate: "compact" }))).toEqual([])
    expect(styleFamiliesFor("rate", answers({ year: true }))).toEqual(["rateCompact"])
    expect(styleFamiliesFor("rate", answers())).toEqual([])
    expect(styleFamiliesFor("rateMode", answers({ rate: "compact" }))).toEqual(["rateCompact"])
    expect(styleFamiliesFor("rateMode", answers({ rate: "separate" }))).toEqual(["rateSeparate"])
  })

  it("asks the extra style only when the fallback layout draws it", () => {
    const a = answers({ rank: true, extra: true, qual: true })
    expect(styleFamiliesFor("extra", a)).toEqual(["extra"])
    expect(styleFamiliesFor("extra", { ...a, posterLayout: "player" })).toEqual(["extra"])
    const sceneFallback = { ...a, posterLayoutOthers: "museo" as const }
    expect(styleFamiliesFor("extra", sceneFallback)).toEqual([])
    // Ranked titles stay Standard: their styles are still asked.
    expect(styleFamiliesFor("layout", sceneFallback)).toEqual(["rank"])
    expect(styleFamiliesFor("qual", sceneFallback)).toEqual(["qual"])
  })

  it("asks the pre-digital effect last", () => {
    expect(WIZARD_FULL_QUESTIONS.at(-1)).toBe("pre")
    expect(WIZARD_SHORT_QUESTIONS.at(-1)).toBe("pre")
  })

  it("asks compact vs column only after a yes to ratings", () => {
    expect(activeQuestions(WIZARD_FULL_QUESTIONS, answers({ rate: "none" }))).not.toContain("rateMode")
    expect(activeQuestions(WIZARD_FULL_QUESTIONS, answers({ rate: "compact" }))).toContain("rateMode")
  })

  it("atmosphere, platforms and type icon map to their keys; title is always centered", () => {
    const v = buildWizardValues(base, answers({ atmo: "cinema", net: "watch", type: true }))
    expect(v).toMatchObject({ ...WIZARD_ATMOSPHERES.cinema, defaultLogoAnchor: "auto", defaultBottomAnchor: "auto", defaultWatchProviders: true, defaultTypeIcon: true })
    const kept = buildWizardValues(base, answers())
    expect(kept.defaultBlurIntensity).toBe(base.defaultBlurIntensity)
    expect(kept).toMatchObject({ defaultLogoAnchor: "auto", defaultBottomAnchor: "auto" })
    expect(kept).toMatchObject({ defaultWatchProviders: false, defaultTypeIcon: false })
  })

  it("pre-digital answer drives the effect, independent from the extra badges", () => {
    expect(buildWizardValues(base, answers({ pre: true })).defaultPreRelease).toBe(true)
    expect(buildWizardValues(base, answers({ extra: true })).defaultPreRelease).toBe(false)
    expect(buildWizardValues(base, answers({ pre: true, preEffects: "b" })).defaultPreEffects).toBe("b")
    expect(buildWizardValues(base, answers({ pre: true })).defaultPreEffects).toBe("bgl")
    expect(buildWizardValues(base, answers({ pre: false, preEffects: "b" })).defaultPreEffects).toBe("bgl")
    expect(WIZARD_FULL_QUESTIONS).toContain("pre")
    expect(WIZARD_SHORT_QUESTIONS).toContain("pre")
  })

  it("rating sources apply only with ratings on, and follow-ups hide with ratings off", () => {
    expect(buildWizardValues(base, answers({ rate: "compact", sources: ["imdb", "trakt"] })).defaultRatingSources).toEqual(["imdb", "trakt"])
    expect(buildWizardValues(base, answers({ rate: "none", sources: ["trakt"] })).defaultRatingSources).toEqual(base.defaultRatingSources)
    expect(activeQuestions(WIZARD_FULL_QUESTIONS, answers({ rate: "none" }))).not.toContain("rateSources")
  })

  it("genre answer drives the genre badge", () => {
    expect(buildWizardValues(base, answers({ genre: true }))).toMatchObject({ defaultBadgeGenre: true, defaultGlobalBadges: true })
    expect(buildWizardValues(base, answers({ genre: false })).defaultBadgeGenre).toBe(false)
  })
})

describe("preset wizard layouts", () => {
  it("writes both layouts, and the fallback everywhere when no title is ranked", () => {
    expect(buildWizardValues(base, answers({ rank: true, posterLayout: "manifesto", posterLayoutOthers: "museo" })))
      .toMatchObject({ defaultPosterLayout: "manifesto", defaultPosterLayoutOthers: "museo" })
    expect(buildWizardValues(base, answers({ rank: false, posterLayout: "manifesto", posterLayoutOthers: "museo" })))
      .toMatchObject({ defaultPosterLayout: "museo", defaultPosterLayoutOthers: "museo" })
  })

  it("asks styles, blur and type icon only while a title can show them", () => {
    const scenes = answers({ rank: true, extra: true, qual: true, posterLayout: "player", posterLayoutOthers: "arco" })
    expect(activeQuestions(WIZARD_FULL_QUESTIONS, scenes)).not.toContain("atmo")
    expect(activeQuestions(WIZARD_FULL_QUESTIONS, scenes)).not.toContain("type")
    expect(styleFamiliesFor("layout", scenes)).toEqual([])
    expect(styleFamiliesFor("qual", scenes)).toEqual([])
    const mixed = { ...scenes, posterLayoutOthers: "standard" as const }
    expect(activeQuestions(WIZARD_FULL_QUESTIONS, mixed)).toContain("atmo")
    expect(styleFamiliesFor("layout", mixed)).toEqual([])
    expect(styleFamiliesFor("qual", mixed)).toEqual(["qual"])
  })
})
