import { afterEach, describe, expect, it, vi } from "vitest"
import { getDetails } from "@/lib/tmdb"

const ARABIC = "بطولة الملوك الستة للتنس"

function mockTmdb(english: string) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
    new Response(JSON.stringify({ id: 1, name: String(input).includes("language=en-US") ? english : ARABIC })),
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

describe("titolo senza traduzione in alfabeto non latino", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("usa il titolo inglese per una lingua latina", async () => {
    mockTmdb("Six Kings Slam")
    expect((await getDetails("tv", 901, "it-IT", "k")).name).toBe("Six Kings Slam")
  })

  it("tiene l'originale per una lingua non latina", async () => {
    const fetchMock = mockTmdb("Six Kings Slam")
    expect((await getDetails("tv", 902, "ar-SA", "k")).name).toBe(ARABIC)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("tiene l'originale se manca anche l'inglese", async () => {
    mockTmdb("")
    expect((await getDetails("tv", 903, "it-IT", "k")).name).toBe(ARABIC)
  })
})
