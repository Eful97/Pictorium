import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  BADGE_FRAME_FAMILIES,
  BADGE_FRAME_REGISTRY,
  DEFAULT_FRAME_KEYS,
  FRAME_KEYS,
  FRAME_PARAMS,
  LAND_FRAME_KEYS,
  DEFAULT_LAND_FRAME_KEYS,
  defaultFrameFieldSchemas,
  frameFieldSchemas,
} from "@/lib/badge-frame"
import { POSTER_CACHE_ALLOWLIST } from "@/lib/poster-params-hardening"
import { pickVisualDefaults } from "@/lib/server-defaults"

const TRANSLATIONS_DIR = path.resolve(__dirname, "../../lib/translations")

describe("badge frame registry", () => {
  it("has unique URL params and matching flat keys per family", () => {
    const params = BADGE_FRAME_FAMILIES.map((f) => BADGE_FRAME_REGISTRY[f].param)
    expect(new Set(params).size).toBe(params.length)
    // Quattro famiglie: network (logo + "dove guardare"), qualità (badge età incluso), rating separati, logo titolo.
    expect(FRAME_PARAMS).toEqual(["nfr", "qfr", "sfr", "lfr", "rfr", "xfr", "gfr"])
    expect(FRAME_KEYS).toEqual(["networkFrame", "qualityFrame", "separateFrame", "logoFrame", "rankFrame", "extraFrame", "genreFrame"])
    expect(DEFAULT_FRAME_KEYS).toEqual(["defaultNetworkFrame", "defaultQualityFrame", "defaultSeparateFrame", "defaultLogoFrame", "defaultRankFrame", "defaultExtraFrame", "defaultGenreFrame"])
    expect(LAND_FRAME_KEYS).toEqual(["networkFrameLandscape", "qualityFrameLandscape", "separateFrameLandscape", "logoFrameLandscape", "rankFrameLandscape", "extraFrameLandscape", "genreFrameLandscape"])
    expect(DEFAULT_LAND_FRAME_KEYS).toEqual(["defaultNetworkFrameLandscape", "defaultQualityFrameLandscape", "defaultSeparateFrameLandscape", "defaultLogoFrameLandscape", "defaultRankFrameLandscape", "defaultExtraFrameLandscape", "defaultGenreFrameLandscape"])
  })

  it("pins the upscale caps and default boxes (render-visible values)", () => {
    expect(BADGE_FRAME_REGISTRY.quality.shapes.poster.maxUpscale).toBe(1.1)
    expect(BADGE_FRAME_REGISTRY.quality.shapes.poster.defaultBox).toEqual({ x: 60, y: 600, w: 880, h: 80 })
    expect(BADGE_FRAME_REGISTRY.quality.shapes.landscape).toEqual({ maxUpscale: 1.1, defaultBox: { x: 867, y: 51, w: 90, h: 104 } })
    expect(BADGE_FRAME_REGISTRY.network.shapes.poster).toEqual({ maxUpscale: 3, defaultBox: { x: 700, y: 20, w: 260, h: 90 } })
    expect(BADGE_FRAME_REGISTRY.network.shapes.landscape).toEqual({ maxUpscale: 3, defaultBox: { x: 44, y: 37, w: 54, h: 163 } })
    expect(BADGE_FRAME_REGISTRY.separate.shapes.poster).toEqual({ maxUpscale: 1.6, defaultBox: { x: 780, y: 120, w: 160, h: 460 } })
    expect(BADGE_FRAME_REGISTRY.separate.shapes.landscape).toEqual({ maxUpscale: 1.6, defaultBox: { x: 690, y: 40, w: 60, h: 340 } })
    expect(BADGE_FRAME_REGISTRY.logo.shapes.poster).toEqual({ maxUpscale: 2, defaultBox: { x: 150, y: 760, w: 700, h: 200 } })
    expect(BADGE_FRAME_REGISTRY.logo.shapes.landscape).toEqual({ maxUpscale: 2, defaultBox: { x: 47, y: 740, w: 400, h: 240 } })
  })

  it("every family param is accepted by the URL cache allowlist", () => {
    for (const param of FRAME_PARAMS) expect(POSTER_CACHE_ALLOWLIST.has(param)).toBe(true)
  })

  it("generated schemas expose exactly the flat keys and accept null / canonical values", () => {
    const frame = frameFieldSchemas()
    const defaults = defaultFrameFieldSchemas()
    expect(Object.keys(frame).sort()).toEqual([...FRAME_KEYS].sort())
    expect(Object.keys(defaults).sort()).toEqual([...DEFAULT_FRAME_KEYS].sort())
    for (const key of FRAME_KEYS) {
      expect(frame[key as keyof typeof frame].parse(null)).toBeNull()
      expect(frame[key as keyof typeof frame].parse("0")).toBe("0")
    }
  })

  it("each family label key exists in every locale file", () => {
    const locales = readdirSync(TRANSLATIONS_DIR).filter((f) => f.endsWith(".json"))
    expect(locales.length).toBeGreaterThan(0)
    for (const file of locales) {
      const dict = JSON.parse(readFileSync(path.join(TRANSLATIONS_DIR, file), "utf8")) as Record<string, unknown>
      for (const f of BADGE_FRAME_FAMILIES) {
        expect(dict, `${file} missing ${BADGE_FRAME_REGISTRY[f].labelKey}`).toHaveProperty([BADGE_FRAME_REGISTRY[f].labelKey])
      }
    }
  })

  it("pickVisualDefaults skips null flat frame keys", () => {
    const nulls = Object.fromEntries(FRAME_KEYS.map((k) => [k, null])) as Record<string, null>
    const picked = pickVisualDefaults({ badgeStyle: "shadow", ...nulls } as never)
    for (const k of FRAME_KEYS) expect(picked).not.toHaveProperty(k)
    expect(picked).toHaveProperty("badgeStyle", "shadow")
  })
})
