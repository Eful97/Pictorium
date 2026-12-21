import { describe, expect, it } from "vitest"
import { resolvePreRegion2 } from "@/lib/poster-config"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { PictoriumUserConfig } from "@/lib/config-token"

const sd = (preRegion2?: string) => ({ preRegion2 }) as unknown as ServerDefaults
const cfg = (preRegion2?: string) => ({ preRegion2 }) as unknown as PictoriumUserConfig
const q = (s: string) => new URLSearchParams(s)

describe("resolvePreRegion2", () => {
  it("chain: query > token > server defaults", () => {
    expect(resolvePreRegion2({ searchParams: q("pr2=us"), configOverride: cfg("GB"), sd: sd("FR") })).toBe("US")
    expect(resolvePreRegion2({ searchParams: q(""), configOverride: cfg("gb"), sd: sd("FR") })).toBe("GB")
    expect(resolvePreRegion2({ searchParams: q(""), configOverride: null, sd: sd("FR") })).toBe("FR")
  })
  it("explicit empty/invalid query = none (beats saved values); invalid saved values ignored", () => {
    expect(resolvePreRegion2({ searchParams: q("pr2="), configOverride: cfg("GB"), sd: sd("FR") })).toBeNull()
    expect(resolvePreRegion2({ searchParams: q("pr2=zz"), configOverride: null, sd: sd("FR") })).toBeNull()
    expect(resolvePreRegion2({ searchParams: q(""), configOverride: cfg("__proto__"), sd: sd("xx") })).toBeNull()
    expect(resolvePreRegion2({ searchParams: q(""), configOverride: null, sd: sd() })).toBeNull()
  })
})
