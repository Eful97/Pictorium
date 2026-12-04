import { describe, expect, it } from "vitest"
import { badgeFrameFieldSchema, normalizeStoredFrame, titleFrameToSave } from "@/lib/badge-frame"
import { defaultsToPayload, type DefaultsState } from "@/lib/useDefaults"
import { hardenPosterSearchParams, type HardenPosterQueryInput } from "@/lib/poster-params-hardening"
import { pickVisualDefaults } from "@/lib/server-defaults"

// Persistenza globale: il PUT fa merge, quindi il payload deve SEMPRE portare le
// chiavi cornice (null = nessuna, valore canonico altrimenti).
describe("badge frames: global persistence", () => {
  it("defaultsToPayload always emits qualityFrame (null clears the stored value)", () => {
    const off = defaultsToPayload({ defaultQualityFrame: null } as unknown as DefaultsState)
    expect(off).toHaveProperty("qualityFrame", null)
    expect(defaultsToPayload({ defaultQualityFrame: "100,200,300,400" } as unknown as DefaultsState).qualityFrame).toBe("100,200,300,400")
    expect(defaultsToPayload({ defaultQualityFrame: "0" } as unknown as DefaultsState).qualityFrame).toBe("0")
  })

  it("the PUT schema accepts null and the canonical / none forms", () => {
    const schema = badgeFrameFieldSchema.nullable().optional()
    expect(schema.safeParse(null).success).toBe(true)
    expect(schema.safeParse("0").success).toBe(true)
    expect(schema.safeParse("100, 200, 300, 400").data).toBe("100,200,300,400")
    expect(schema.safeParse("garbage").success).toBe(false)
  })

  it("a saved global frame survives the stored-value normalisation used for server defaults", () => {
    expect(normalizeStoredFrame("100,200,300,400")).toBe("100,200,300,400")
    expect(normalizeStoredFrame(null)).toBeNull()
  })
})

// Hardening: forma canonica, garbage rimosso.
describe("badge frames: hardening", () => {
  const input = {
    presets: true,
    preview: false,
    anonymous: false,
    publicInstance: false,
    hasMapping: false,
  } as HardenPosterQueryInput
  it("keeps canonical frames on a portrait request and drops garbage", () => {
    const out = hardenPosterSearchParams(new URLSearchParams("shape=poster&qfr=100, 200,300,400"), input)
    expect(out.get("qfr")).toBe("100,200,300,400")
    expect(hardenPosterSearchParams(new URLSearchParams("qfr=garbage"), input).has("qfr")).toBe(false)
    expect(hardenPosterSearchParams(new URLSearchParams("qfr="), input).get("qfr")).toBe("0")
  })
})

// Per-titolo: salvare senza toccare la cornice NON deve congelare il globale.
describe("badge frames: per-title save does not freeze the global frame", () => {
  it("no title value and no draft is not written (inherit)", () => {
    expect(titleFrameToSave(null, undefined)).toBeUndefined()
    expect(titleFrameToSave(null, null)).toBeUndefined()
  })
  it("a draft is the title's own value and is saved, even equal to the global", () => {
    expect(titleFrameToSave("100,200,300,400", undefined)).toBe("100,200,300,400")
    expect(titleFrameToSave("100,200,300,400", "100,200,300,400")).toBe("100,200,300,400")
  })
  it("'none' stays explicit and clearing a saved title frame writes null (inherit)", () => {
    expect(titleFrameToSave("0", undefined)).toBe("0")
    expect(titleFrameToSave(null, "100,200,300,400")).toBeNull()
  })
})

// Hash dei default: una cornice null (mai usata) NON cambia l'hash; una cornice vera sì.
describe("badge frames: defaults hash", () => {
  it("null frames do not change the visual defaults hash input", () => {
    const plain = pickVisualDefaults({ badgeStyle: "shadow" } as never)
    const withNull = pickVisualDefaults({ badgeStyle: "shadow", qualityFrame: null } as never)
    expect(withNull).toEqual(plain)
    expect(JSON.stringify(withNull)).toBe(JSON.stringify(plain))
  })
  it("a real frame is part of the hash input", () => {
    const plain = pickVisualDefaults({ badgeStyle: "shadow" } as never)
    const framed = pickVisualDefaults({ badgeStyle: "shadow", qualityFrame: "100,200,300,400" } as never)
    expect(framed).not.toEqual(plain)
  })
})
