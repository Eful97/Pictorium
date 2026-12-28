import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { buildManifestResponse } from "@/lib/build-manifest"
import {
  buildCatalogInventory,
  groupCatalogInventory,
  renameValue,
  rowRenames,
  type CatalogInventoryInput,
} from "@/lib/catalog-inventory"
import { encodeConfig, type PictoriumUserConfig } from "@/lib/config-token"
import { getRegionDef } from "@/lib/regions"
import { genericStreamingCatalogId, genericStreamingCatalogName, streamingCatalogName } from "@/lib/streaming-catalogs"
import { resolveCatalogDisplayName, stripCatalogEmojis } from "@/lib/ranking-source"

const LABELS = ["Film", "Serie TV"]
const MIXED = { id: "abc", name: "Mia lista", type: "mixed" as const, url: "https://mdblist.com/lists/a/b" }

function inventory(extra: Partial<CatalogInventoryInput> = {}) {
  return buildCatalogInventory({
    customCatalogs: [],
    streamingSelections: undefined,
    rankingSourceMovie: "",
    rankingSourceSeries: "",
    disabledCatalogIds: [],
    homeDisabledCatalogIds: [],
    catalogOrder: [],
    catalogRenames: {},
    catalogShowEmojis: true,
    region: getRegionDef("IT"),
    movieLabel: "Film",
    seriesLabel: "Serie TV",
    ...extra,
  })
}

const rowsOf = (extra: Partial<CatalogInventoryInput> = {}) => groupCatalogInventory(inventory(extra), LABELS, "Anime")
const rowIds = (extra: Partial<CatalogInventoryInput> = {}) => rowsOf(extra).map((r) => r.items.map((i) => i.id))

async function manifestIds(config: Record<string, unknown>): Promise<string[]> {
  const token = encodeConfig({
    globalBadges: true,
    rankingBadges: true,
    badgeStyle: "pill",
    rankingBadgeStyle: "default",
    blurEnabled: true,
    blurIntensity: 50,
    blurFade: 30,
    blurDarkness: 40,
    gradientHeight: 35,
    networkLogo: true,
    autoRotateClean: true,
    ...config,
  } as PictoriumUserConfig)
  const req = new NextRequest(`https://pictorium.test/manifest.json?config=${token}&mode=catalogs`)
  const res = await buildManifestResponse(req, null, token)
  const body = (await res.json()) as { catalogs: Array<{ id: string }> }
  return body.catalogs.map((c) => c.id)
}

describe("stesso ordine del manifest", () => {
  const selections = [{ service: "netflix", country: "IT" }]
  const cases: Array<[string, Partial<CatalogInventoryInput>]> = [
    ["ordine vuoto", {}],
    ["ordine parziale con anime in testa", { catalogOrder: ["pictorium-anime", "pictorium-netflix-series", "pictorium-custom-series-abc"] }],
    ["id sconosciuti e liste opt-in", { streamingSelections: selections, catalogOrder: ["non-esiste", "pictorium-custom-movie-abc"] }],
    ["voci spente", { disabledCatalogIds: ["pictorium-jw-movies", "pictorium-netflix-movies"] }],
  ]

  it.each(cases)("%s", async (_label, extra) => {
    const input = { customCatalogs: [MIXED], ...extra }
    const served = await manifestIds({ ...input })
    const listed = inventory(input).filter((c) => c.enabled).map((c) => c.id)
    expect(served.filter((id) => listed.includes(id))).toEqual(listed)
  })
})

describe("unione Film e Serie", () => {
  it("unisce le coppie vicine di base e personali, Film per primo", () => {
    const rows = rowIds({
      customCatalogs: [MIXED],
      catalogOrder: ["pictorium-jw-series", "pictorium-jw-movies"],
    })
    expect(rows[0]).toEqual(["pictorium-jw-movies", "pictorium-jw-series"])
    expect(rows).toContainEqual(["pictorium-custom-movie-abc", "pictorium-custom-series-abc"])
    expect(rowsOf({ customCatalogs: [MIXED] }).find((r) => r.items[0].customBaseId === "abc")?.name).toBe("Mia lista")
  })

  it.each<[string, Partial<CatalogInventoryInput>]>([
    ["lontane", { catalogOrder: ["pictorium-jw-movies", "pictorium-netflix-movies", "pictorium-jw-series"] }],
    ["una spenta", { disabledCatalogIds: ["pictorium-jw-series"] }],
    ["nomi diversi", { catalogRenames: { "pictorium-jw-movies": "Classifica" } }],
  ])("restano separate: %s", (_label, extra) => {
    expect(rowIds(extra)[0]).toEqual(["pictorium-jw-movies"])
  })

  it("unisce anime e Crunchyroll con il loro titolo", () => {
    const rows = rowsOf()
    const rowFor = (id: string) => rows.find((r) => r.items.some((i) => i.id === id))!
    const anime = rowFor("pictorium-anime")
    expect(anime.items.map((i) => i.id)).toEqual(["pictorium-anime-movies", "pictorium-anime"])
    expect(anime.name).toBe("⛩️ Anime")
    const crunchyroll = rowFor("pictorium-crunchyroll-series")
    expect(crunchyroll.items.map((i) => i.type)).toEqual(["movie", "series"])
    expect(crunchyroll.name).toBe("🍥 Crunchyroll")
  })

  it.each<[string, Record<string, string>, number]>([
    ["due rinomine uguali", { "pictorium-anime-movies": "Miei", "pictorium-anime": "Miei" }, 1],
    ["due rinomine diverse", { "pictorium-anime-movies": "Miei", "pictorium-anime": "Altri" }, 2],
    ["una sola rinomina", { "pictorium-anime": "Miei" }, 2],
  ])("anime con %s", (_label, catalogRenames, count) => {
    const rows = rowsOf({ catalogRenames }).filter((r) => r.items.some((i) => i.id.startsWith("pictorium-anime")))
    expect(rows).toHaveLength(count)
    if (count === 1) expect(rows[0].name).toBe("Miei")
  })

  it("unisce le rinomine con lo stesso nome", () => {
    const [row] = rowsOf({
      catalogRenames: { "pictorium-jw-movies": "Top — Film", "pictorium-jw-series": "Top — Serie TV" },
    })
    expect(row.name).toBe("Top")
    expect(row.items).toHaveLength(2)
  })

  it("unisce una Top 10 scelta e accoppia le varianti solo se univoche", () => {
    const rai = (sections: string[], variant?: string) => ({ service: "rai", country: "IT", sections, variant })
    const top10 = (streamingSelections: CatalogInventoryInput["streamingSelections"]) =>
      rowsOf({ streamingSelections }).filter((r) => r.items.some((i) => i.isStreaming))

    expect(top10([{ service: "netflix", country: "IT" }])).toHaveLength(1)
    expect(top10([rai(["movies"]), rai(["series"], "variant-it")])).toHaveLength(1)
    expect(top10([rai(["movies"]), rai(["series"], "variant-it"), rai(["series"], "altra")])).toHaveLength(3)
  })
})

describe("rinomina", () => {
  it("il nome di base cancella la rinomina, il vuoto non fa nulla", () => {
    expect(renameValue(" Netflix ", "Netflix")).toBe("")
    expect(renameValue("Altro", "Netflix")).toBe("Altro")
    expect(renameValue("  ", "Netflix")).toBeNull()
  })

  it("riga unita: suffissi del nome di base, e ritorno al base cancella entrambe", () => {
    const [row] = rowsOf()
    expect(rowRenames(row, "Top", LABELS).map((r) => r.value)).toEqual(["Top — Film", "Top — Serie TV"])
    const [renamed] = rowsOf({
      catalogRenames: { "pictorium-jw-movies": "Top — Film", "pictorium-jw-series": "Top — Serie TV" },
    })
    expect(rowRenames(renamed, row.name, LABELS).map((r) => r.value)).toEqual(["", ""])
  })

  it("nome confermato senza modifiche: nessuna rinomina", () => {
    for (const row of rowsOf()) expect(rowRenames(row, row.name, LABELS)).toEqual([])
  })
})

describe("nomi per fonte di classifica ed emoji", () => {
  const nameOf = (id: string, extra: Partial<CatalogInventoryInput>) => inventory(extra).find((c) => c.id === id)?.name

  it("la fonte dà il nome, la rinomina vince", () => {
    expect(nameOf("pictorium-jw-movies", { rankingSourceMovie: "jw:popular" })).toBe("🇮🇹 I più popolari — Film")
    expect(nameOf("pictorium-jw-series", { rankingSourceMovie: "jw:popular" })).toBe("🇮🇹 Top 20 Italia — Serie TV")
    expect(nameOf("pictorium-jw-movies", { rankingSourceMovie: "jw:trending" })).toBe("🇮🇹 In tendenza — Film")
    expect(nameOf("pictorium-jw-movies", { rankingSourceMovie: "jw:popular", catalogRenames: { "pictorium-jw-movies": "La mia" } })).toBe("La mia")
  })

  it("emoji spente: via anche dalle rinomine a schermo", () => {
    const extra = { catalogShowEmojis: false, catalogRenames: { "pictorium-jw-movies": "🚀 La mia" } }
    expect(nameOf("pictorium-jw-movies", extra)).toBe("La mia")
    expect(nameOf("pictorium-jw-series", extra)).toBe("Top 20 Italia — Serie TV")
  })

  it("matches the manifest canonical name for the same mode and preference (pagina/manifest)", async () => {
    const { buildManifestResponse } = await import("@/lib/build-manifest")
    const { encodeConfig } = await import("@/lib/config-token")
    const { NextRequest } = await import("next/server")
    const token = encodeConfig({
      globalBadges: true,
      rankingBadges: true,
      badgeStyle: "pill",
      rankingBadgeStyle: "default",
      blurEnabled: true,
      blurIntensity: 50,
      blurFade: 30,
      blurDarkness: 40,
      gradientHeight: 35,
      networkLogo: true,
      autoRotateClean: true,
      rankingSourceMovie: "jw:popular",
      rankingSourceSeries: "jw:trending",
    })
    const req = new NextRequest(`https://pictorium.test/manifest.json?config=${token}`)
    const res = await buildManifestResponse(req, null, token)
    const data = (await res.json()) as { catalogs: Array<{ id: string; name: string }> }
    const byId = new Map(data.catalogs.map((c) => [c.id, c.name]))
    expect(byId.get("pictorium-jw-movies")).toBe("🇮🇹 I più popolari — Film")
    expect(byId.get("pictorium-jw-series")).toBe("🇮🇹 In tendenza — Serie TV")
    const names = inventory({ rankingSourceMovie: "jw:popular", rankingSourceSeries: "jw:trending" }).map((c) => c.name)
    expect(names).toContain(byId.get("pictorium-jw-movies"))
    expect(names).toContain(byId.get("pictorium-jw-series"))
  })
})

describe("streaming default Top 10 names (brief contract)", () => {
  it("legacy + generic + mixed share one brief title for the same provider+country", () => {
    // No flag, no section suffix, no bullets: type stays a separate badge/descriptor.
    expect(streamingCatalogName("netflix", "IT", "movies")).toBe("🔴 Netflix Italia - Top 10")
    expect(streamingCatalogName("netflix", "IT", "series")).toBe("🔴 Netflix Italia - Top 10")
    expect(genericStreamingCatalogName("paramount", "italy", "all", null)).toBe("🏔️ Paramount+ Italia - Top 10")
    expect(genericStreamingCatalogName("netflix", "italy", "movies", null)).toBe("🔴 Netflix Italia - Top 10")
    for (const name of [
      streamingCatalogName("netflix", "IT", "movies"),
      genericStreamingCatalogName("paramount", "italy", "all", null),
    ]) {
      expect(name).not.toContain("🇮🇹")
      expect(name).not.toContain("Film")
      expect(name).not.toContain("Serie")
      expect(name).not.toContain("·")
      expect(name).not.toContain("—")
    }
  })

  it("variant suffix is dropped from the name but kept in the id", () => {
    expect(genericStreamingCatalogName("rai", "italy", "series", "it")).toBe("📡 Rai Italia - Top 10")
    expect(genericStreamingCatalogId("rai", "italy", "series", "auto", "it")).toBe(
      "pictorium-stream2-rai--italy--series--auto--it",
    )
  })

  it("unknown generic brands get the honest 📺 fallback (never a guessed brand)", () => {
    expect(genericStreamingCatalogName("hulu", "united-states", "series", null)).toBe("📺 Hulu USA - Top 10")
    expect(genericStreamingCatalogName("tubi", "italy", "movies", null)).toBe("📺 Tubi Italia - Top 10")
    expect(genericStreamingCatalogName("discovery-plus", "italy", "movies", null)).toBe("🌍 Discovery Plus Italia - Top 10")
  })

  it("provider emoji respects showEmojis OFF without padding; renames stay verbatim", () => {
    expect(resolveCatalogDisplayName("🔴 Netflix Italia - Top 10", false)).toBe("Netflix Italia - Top 10")
    expect(resolveCatalogDisplayName("🔴 Netflix Italia - Top 10", true)).toBe("🔴 Netflix Italia - Top 10")
    expect(stripCatalogEmojis("🏔️ Paramount+ Italia - Top 10")).toBe("Paramount+ Italia - Top 10")
    expect(stripCatalogEmojis("📡 Rai Italia - Top 10")).toBe("Rai Italia - Top 10")
    expect(stripCatalogEmojis("🌍 Discovery Plus Italia - Top 10")).toBe("Discovery Plus Italia - Top 10")
    expect(stripCatalogEmojis("📺 Tubi Italia - Top 10")).toBe("Tubi Italia - Top 10")
    expect(resolveCatalogDisplayName("My Custom", false)).toBe("My Custom")
  })

  it("country label follows the existing localization mechanism", () => {
    expect(streamingCatalogName("prime", "US", "movies")).toContain("USA")
    expect(genericStreamingCatalogName("hulu", "united-states", "series", null)).toContain("USA")
  })
})
