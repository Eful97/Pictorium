import { describe, expect, it } from "vitest"
import italian from "@/lib/translations/it.json"
import { rankingTitle } from "@/lib/ranking-title"
import { getRegionDef, GLOBAL_REGION } from "@/lib/regions"

const t = (key: string, params: Record<string, string> = {}) =>
  (italian as Record<string, string>)[key].replace(/\{(\w+)\}/g, (_, k: string) => params[k])

describe("rankingTitle", () => {
  it("uses the Italian preposition of each country", () => {
    expect(rankingTitle(t, getRegionDef("IT"), "it")).toBe("In classifica oggi in Italia")
    expect(rankingTitle(t, getRegionDef("US"), "it")).toBe("In classifica oggi negli Stati Uniti")
    expect(rankingTitle(t, getRegionDef("GB"), "it")).toBe("In classifica oggi nel Regno Unito")
    expect(rankingTitle(t, getRegionDef("NL"), "it")).toBe("In classifica oggi nei Paesi Bassi")
    expect(rankingTitle(t, GLOBAL_REGION, "it")).toBe("In classifica oggi nel mondo")
  })
})
