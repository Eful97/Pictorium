import { afterEach, describe, expect, it, vi } from "vitest"
import { catalogLogo } from "@/lib/catalog-handler/meta"
import { getImages } from "@/lib/tmdb"
import { cacheClear } from "@/lib/cache"

vi.mock("@/lib/tmdb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tmdb")>()
  return { ...actual, getImages: vi.fn() }
})

const mockedGetImages = vi.mocked(getImages)
function logos(...sources: Array<[string | null, string, (string | null)?]>) {
  return {
    id: 1234,
    posters: [], backdrops: [],
    logos: sources.map(([iso_639_1, file_path, iso_3166_1]) => ({
      iso_639_1, iso_3166_1, file_path, width: 500, height: 200, aspect_ratio: 2.5, vote_count: 1, vote_average: 5,
    })),
  }
}

afterEach(() => {
  mockedGetImages.mockReset()
  cacheClear()
})

describe("Taiwan-ranked catalog title logo", () => {
  it("never returns generic Chinese or Hong Kong logos if English is available", async () => {
    mockedGetImages.mockResolvedValueOnce(logos(["zh", "/generic.png"], ["zh-HK", "/hk.png"], ["en", "/en.png"]))
    expect(await catalogLogo("movie", 1234, "key", "zh-tw")).toContain("/en.png")
    expect(mockedGetImages.mock.calls[0][2]).toBe("zh,en,null")
  })

  it("prefers explicitly Taiwan-tagged logos", async () => {
    mockedGetImages.mockResolvedValueOnce(logos(["en", "/en.png"], ["zh", "/tw.png", "TW"], ["zh", "/generic.png", "HK"]))
    expect(await catalogLogo("tv", 2345, "key", "zh-TW")).toContain("/tw.png")
  })

  it("omits the separate logo when only unverified Chinese artwork exists (does not reuse generic cache)", async () => {
    mockedGetImages.mockResolvedValueOnce(logos(["zh", "/generic.png"]))
    expect(await catalogLogo("tv", 3456, "key", "zh")).toContain("/generic.png")
    mockedGetImages.mockResolvedValueOnce(logos(["zh", "/generic.png"], ["zh-HK", "/hk.png"]))
    expect(await catalogLogo("tv", 3456, "key", "zh-tw")).toBeUndefined()
    expect(mockedGetImages).toHaveBeenCalledTimes(2)
  })
})
