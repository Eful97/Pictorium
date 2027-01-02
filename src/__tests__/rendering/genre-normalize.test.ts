import { describe, it, expect } from "vitest"
import { normalizeGenreName, localizeTaiwanGenreList, ZH_TW_GENRES_BY_ID } from "@/lib/genre-normalize"
import { GENRE_FALLBACK } from "@/lib/badges"

describe("normalizeGenreName (TV compound genres)", () => {
  it("maps Sci-Fi & Fantasy to Fantascienza in Italian", () => {
    expect(normalizeGenreName("Sci-Fi & Fantasy", "it")).toBe("Fantascienza")
    expect(normalizeGenreName("Sci-Fi & Fantasy", "it-IT")).toBe("Fantascienza")
  })

  it("maps Sci-Fi & Fantasy to Sci-Fi in English/other langs", () => {
    expect(normalizeGenreName("Sci-Fi & Fantasy", "en")).toBe("Sci-Fi")
    expect(normalizeGenreName("Sci-Fi & Fantasy", "en-US")).toBe("Sci-Fi")
    expect(normalizeGenreName("Sci-Fi & Fantasy")).toBe("Sci-Fi")
  })

  it("maps Action & Adventure deterministically (Azione/Action)", () => {
    expect(normalizeGenreName("Action & Adventure", "it")).toBe("Azione")
    expect(normalizeGenreName("Action & Adventure", "en")).toBe("Action")
  })

  it("maps War & Politics deterministically (Guerra/War)", () => {
    expect(normalizeGenreName("War & Politics", "it")).toBe("Guerra")
    expect(normalizeGenreName("War & Politics", "en")).toBe("War")
  })

  it("is case-insensitive and idempotent", () => {
    expect(normalizeGenreName("sci-fi & fantasy", "it")).toBe("Fantascienza")
    expect(normalizeGenreName("Fantascienza", "it")).toBe("Fantascienza")
    expect(normalizeGenreName("Sci-Fi", "en")).toBe("Sci-Fi")
    expect(normalizeGenreName(normalizeGenreName("Sci-Fi & Fantasy", "it"), "it")).toBe("Fantascienza")
  })

  it("passes other genres through (trimmed)", () => {
    expect(normalizeGenreName("Dramma", "it")).toBe("Dramma")
    expect(normalizeGenreName("  Drama  ", "en")).toBe("Drama")
    expect(normalizeGenreName(null, "it")).toBe("")
    expect(normalizeGenreName(undefined, "en")).toBe("")
  })

  it("localizes the TV compounds in Vietnamese", () => {
    expect(normalizeGenreName("Sci-Fi & Fantasy", "vi")).toBe("Viễn tưởng")
    expect(normalizeGenreName("Sci-Fi & Fantasy", "vi-VN")).toBe("Viễn tưởng")
    expect(normalizeGenreName("Action & Adventure", "vi")).toBe("Hành động")
    expect(normalizeGenreName("War & Politics", "vi")).toBe("Chiến tranh")
  })

  it("normalized labels always hit GENRE_FALLBACK (never grey)", () => {
    for (const [raw, lang] of [
      ["Sci-Fi & Fantasy", "it"],
      ["Sci-Fi & Fantasy", "en"],
      ["Action & Adventure", "it"],
      ["Action & Adventure", "en"],
      ["War & Politics", "it"],
      ["War & Politics", "en"],
      ["Sci-Fi & Fantasy", "vi"],
      ["Action & Adventure", "vi"],
      ["War & Politics", "vi"],
    ] as const) {
      const label = normalizeGenreName(raw, lang)
      expect(GENRE_FALLBACK[label]).toBeDefined()
    }
  })

  it("Vietnamese genre names (bare and TMDB \"Phim\" forms) have an accent color", () => {
    for (const g of ["Kinh dị", "Phim Kinh Dị", "Hài", "Phim Hài", "Phim Khoa Học Viễn Tưởng", "Phim Hình Sự", "Phim Gây Cấn", "Phim Miền Tây", "Nhạc"]) {
      expect(GENRE_FALLBACK[g], g).toBeDefined()
    }
    expect(GENRE_FALLBACK["Phim Kinh Dị"]).toBe(GENRE_FALLBACK["Horror"])
  })

  it("raw compound fallbacks exist as safety net for historic mappings", () => {
    expect(GENRE_FALLBACK["Sci-Fi & Fantasy"]).toBe(GENRE_FALLBACK["Fantascienza"])
    expect(GENRE_FALLBACK["Action & Adventure"]).toBeDefined()
    expect(GENRE_FALLBACK["War & Politics"]).toBeDefined()
  })
})

describe("Taiwan genre labels", () => {
  it("repairs the actual Only Murders in the Building zh-TW response", () => {
    const upstream = [{ id: 35, name: "喜剧" }, { id: 9648, name: "悬疑" }, { id: 80, name: "犯罪" }]
    expect(localizeTaiwanGenreList(upstream, "zh-TW").map(x => x.name)).toEqual(["喜劇", "懸疑", "犯罪"])
    expect(upstream[0].name).toBe("喜剧")
    expect(localizeTaiwanGenreList(upstream, "en-US")).toBe(upstream)
  })
  it("keeps full metadata categories but shortens compound badge labels", () => {
    expect(localizeTaiwanGenreList([{ id: 10759, name: "Action & Adventure" }], "zh-tw")[0].name).toBe("動作與冒險")
    expect(normalizeGenreName("動作與冒險", "zh-TW")).toBe("動作")
    expect(normalizeGenreName("科幻与奇幻", "zh-TW")).toBe("科幻")
    expect(normalizeGenreName("战争与政治", "zh-TW")).toBe("戰爭")
  })
  it.each([["喜剧","喜劇"],["悬疑","懸疑"],["剧情","劇情"],["历史","歷史"],["动画","動畫"],["纪录片","紀錄片"],["惊悚","驚悚"],["肥皂剧","連續劇"],["谈话节目","談話節目"],["真人秀","實境"],["音乐","音樂"],["动作","動作"],["冒险","冒險"],["新闻","新聞"],["儿童","兒童"]])("repairs saved legacy badge %s", (raw, expected) => {
    expect(normalizeGenreName(raw, "zh-TW")).toBe(expected)
    expect(normalizeGenreName(expected, "zh-TW")).toBe(expected)
  })
  it("provides stable labels for all 27 official movie/TV genre IDs", () => {
    expect(Object.keys(ZH_TW_GENRES_BY_ID)).toHaveLength(27)
    for (const [id, label] of Object.entries(ZH_TW_GENRES_BY_ID)) {
      expect(localizeTaiwanGenreList([{ id: Number(id), name: "upstream wrong" }], "zh-TW")[0].name).toBe(label)
      expect(GENRE_FALLBACK[normalizeGenreName(label, "zh-TW")], label).toBeDefined()
    }
  })
})
