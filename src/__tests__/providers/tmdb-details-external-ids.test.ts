import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET as editorDetails } from "@/app/api/tmdb/[id]/details/route"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache, getDetailsWithExternalIds } from "@/lib/tmdb"

// Isolate TMDB transport from the unrelated background AV snapshot refresh.
vi.mock("@/lib/av-specs-remote", () => ({ lookupAVSpecsServer: () => null }))

describe("getDetailsWithExternalIds (D4)", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    __clearTMDBCache()
    cacheClear()
  })

  it("fetches details + external_ids in a single request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        id: 550,
        title: "Fight Club",
        genres: [{ id: 18, name: "Drama" }],
        vote_average: 8.4,
        vote_count: 100,
        external_ids: { imdb_id: "tt0137523" },
      }),
    )

    const d = await getDetailsWithExternalIds("movie", 550, "it-IT", "test-key")

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][0])).toContain("append_to_response=external_ids")
    expect(d.title).toBe("Fight Club")
    expect(d.external_ids?.imdb_id).toBe("tt0137523")
  })

  it("makes one TMDB request from the editor and shares it with the poster lookup", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(String(input))
      expect(url.pathname).toMatch(/\/movie\/550$/)
      expect(url.searchParams.get("append_to_response")).toBe("external_ids")
      const language = url.searchParams.get("language")
      return Response.json({
        id: 550,
        title: language === "it-IT" ? "Titolo italiano" : "English title",
        vote_average: 8.4,
        external_ids: { imdb_id: "tt0137523", wikidata_id: null },
      })
    })
    const req = new NextRequest("http://localhost:3000/api/tmdb/550/details?language=it-IT&api_key=editor-key&rsrc=tmdb")
    const res = await editorDetails(req, { params: Promise.resolve({ id: "550" }) })
    expect(await res.json()).toMatchObject({ title: "Titolo italiano", imdb_id: "tt0137523", wikidata_id: null })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    expect((await getDetailsWithExternalIds("movie", 550, "it-IT", "poster-key")).title).toBe("Titolo italiano")
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect((await getDetailsWithExternalIds("movie", 550, "en-US", "poster-key")).title).toBe("English title")
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
})
