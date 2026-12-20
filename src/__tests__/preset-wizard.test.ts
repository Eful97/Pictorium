import { describe, expect, it } from "vitest"
import {
  DEFAULT_WIZARD_ANSWERS, WIZARD_FULL_QUESTIONS, WIZARD_SHORT_QUESTIONS,
  buildWizardValues, styleFamilyFor, type WizardAnswers,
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
    const on = buildWizardValues(base, answers({ rank: true, extra: true, year: true, qual: true, age: true, net: true }))
    expect(on).toMatchObject({
      defaultRankingBadges: true, defaultPreRelease: true, defaultBadgeYear: true,
      defaultBadgeQuality: true, defaultAgeBadge: true, defaultNetworkLogo: true,
    })
    const off = buildWizardValues(base, answers({ rank: false, extra: false, year: false, qual: false, age: false, net: false, rate: "none" }))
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
    expect(styleFamilyFor("rank", answers({ rank: false }))).toBeNull()
    expect(styleFamilyFor("rank", answers({ rank: true }))).toBe("rank")
    expect(styleFamilyFor("rate", answers({ rate: "none" }))).toBeNull()
    expect(styleFamilyFor("rate", answers({ rate: "separate" }))).toBe("rateSeparate")
    expect(styleFamilyFor("year", answers({ year: true }))).toBeNull()
  })

})
