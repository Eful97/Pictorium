import { describe, expect, it } from "vitest"
import { compareArtworkLanguages, parseTitleLang, resolveTitleLang, posterImageLanguages, taiwanTitleArtworkPool, selectLandscapeBackdrop, artworkGalleryLanguage, taiwanTitleText } from "@/lib/title-language"

import { selectBestLogo, selectLogoTier } from "@/lib/logo-selection"

describe("title artwork language", () => {
  it("orders artwork tabs by the preferred title language, English, then other languages", () => {
    const languages = ["en", "es", "it", "de"]
    expect([...languages].sort((a, b) => compareArtworkLanguages(a, b, "it"))).toEqual(["it", "en", "de", "es"])
    expect([...languages].sort((a, b) => compareArtworkLanguages(a, b, "es-419"))).toEqual(["es", "en", "de", "it"])
  })
  it("accepts supported languages and auto, rejects everything else", () => {
    expect(parseTitleLang("en")).toBe("en")
    expect(parseTitleLang(" PT-BR ")).toBe("pt-br")
    expect(parseTitleLang("auto")).toBe("auto")
    for (const bad of ["", "xx", "english", null, undefined, 5]) expect(parseTitleLang(bad)).toBeNull()
  })

  it("follows the poster language when nothing is chosen", () => {
    expect(resolveTitleLang("pt")).toBe("pt")
    expect(resolveTitleLang("pt", null, undefined)).toBe("pt")
    expect(resolveTitleLang("pt", "xx")).toBe("pt")
  })

  it("the first valid choice wins, and auto means the poster language", () => {
    expect(resolveTitleLang("pt", "en")).toBe("en")
    expect(resolveTitleLang("pt", "fr", "en")).toBe("fr")
    expect(resolveTitleLang("pt", "xx", "en")).toBe("en")
    expect(resolveTitleLang("pt", "auto", "en")).toBe("pt")
  })

  it("keeps the exact spelling of the poster language when both match", () => {
    expect(resolveTitleLang("pt-BR", "pt-br")).toBe("pt-BR")
  })

  it("a chosen regional language uses the code TMDB gives its images", () => {
    expect(resolveTitleLang("en", "pt-br")).toBe("pt")
    expect(resolveTitleLang("en", "es-419")).toBe("es")
  })
})

describe("Taiwan title artwork preference", () => {
  const img = (iso_639_1: string | null, file_path: string) => ({ iso_639_1, file_path, vote_average: 0, width: 10, height: 10 })

  it("preserves the title-only locale instead of collapsing to generic Chinese", () => {
    expect(parseTitleLang(" zh-TW ")).toBe("zh-tw")
    expect(resolveTitleLang("en", "zh-TW")).toBe("zh-tw")
    expect(parseTitleLang("zh-HK")).toBeNull()
    expect(parseTitleLang("zh-CN")).toBeNull()
  })

  it("requests Chinese artwork including artwork-country metadata", () => {
    expect(posterImageLanguages("en", "zh-tw")).toBe("en,zh,null")
  })

  it("does not select a more popular or earlier generic Chinese logo", () => {
    const logos = [img("zh", "/unknown.png"), img("zh-HK", "/hk.png"), img("zh-CN", "/cn.png"), img("en", "/en.png"), img("ja", "/ja.png")]
    expect(selectBestLogo(logos, "zh-tw", "ja")).toBeUndefined()
    expect(selectBestLogo(logos, "zh-tw", "zh")).toBeUndefined()
    expect(selectBestLogo(logos.slice(0, 3), "zh-tw", "zh")).toBeUndefined()
  })

  it("prefers explicitly Taiwan-tagged artwork when supplied, and never foreign fallback logos", () => {
    const logos = [img("ja", "/ja.png"), img("en", "/en.png"), img("zh-TW", "/tw.png"), img("zh", "/unknown.png")]
    expect(selectBestLogo(logos, "zh-tw", "ja")?.file_path).toBe("/tw.png")
    expect(selectBestLogo(logos.slice(0, 2), "zh-tw", "ja")).toBeUndefined()
    expect(selectBestLogo(logos.slice(0, 1), "zh-tw", "ja")).toBeUndefined()
    expect(selectBestLogo([img("it", "/it.png")], "zh-tw", "ja")).toBeUndefined()
  })

  it("does not use unverified Chinese printed posters or arbitrary translations", () => {
    const posters = [img("zh", "/zh.jpg"), img("zh-HK", "/hk.jpg"), img("ja", "/ja.jpg"), img("en", "/en.jpg"), img("fr", "/fr.jpg"), img(null, "/clean.jpg")]
    expect(taiwanTitleArtworkPool(posters, "ja").map((x) => x.file_path)).toEqual(["/clean.jpg", "/en.jpg", "/ja.jpg"])
    expect(selectLandscapeBackdrop(posters, "zh-tw", "ja", true)?.file_path).toBe("/clean.jpg")
    expect(selectLandscapeBackdrop(posters, "zh-tw", "ja", false)?.file_path).toBe("/clean.jpg")
    expect(selectLandscapeBackdrop(posters.slice(0, 2), "zh-tw", "zh", true)).toBeUndefined()
  })
})

describe("TMDB image country metadata (XRDB-compatible)", () => {
  const logo = (country: string | null, file_path: string, lang = "zh") => ({
    iso_639_1: lang, iso_3166_1: country, file_path, width: 220, height: 80, vote_average: 5,
  })
  const hk = logo("HK", "/hk.png")
  const cn = logo("CN", "/cn.png")
  const unknown = logo(null, "/unknown.png")
  const tw = logo("TW", "/1BNfeuv2rlNgmeeUGtJykhnAZfC.png")
  const en = logo("US", "/en.png", "en")
  const original = logo("JP", "/jp.png", "ja")
  it("prefers the real Avatar Taiwan country tag over mainland, HK, unknown and English", () => {
    const logos = [hk, cn, unknown, en, tw, original]
    expect(selectBestLogo(logos, "zh-tw", "en")).toEqual(tw)
    expect(selectLogoTier(logos, "zh-tw", "en")).toEqual([tw])
    expect(selectBestLogo(logos.filter(x => x !== tw), "zh-tw", "ja")).toBeUndefined()
    expect(selectBestLogo([hk, cn, unknown, original], "zh-tw", "ja")).toBeUndefined()
    expect(selectBestLogo([hk, cn, unknown], "zh-tw", "zh")).toBeUndefined()
    expect(selectBestLogo([logo("HK", "/conflict.png", "zh-TW"), tw], "zh-tw")).toEqual(tw)
  })
  it("keeps Taiwan logos in a separate gallery group and uses regional posters", () => {
    expect(artworkGalleryLanguage(tw, "zh-tw")).toBe("zh-tw")
    expect(artworkGalleryLanguage(hk, "zh-tw")).toBe("zh")
    expect(taiwanTitleArtworkPool([cn, hk, en, tw], "en")).toEqual([tw, en])
    expect(selectLandscapeBackdrop([en, hk, tw], "zh-tw", "en", true)).toEqual(tw)
  })
})

describe("Taiwan wordmark title source", () => {
  const translations = { translations: [
    { iso_639_1: "zh", iso_3166_1: "HK", data: { title: "香港片名" } },
    { iso_639_1: "zh", iso_3166_1: "CN", data: { title: "简体片名" } },
    { iso_639_1: "zh", iso_3166_1: "TW", data: { title: "台灣片名" } },
  ] }
  it("takes only the explicit TW title independently of provider locale fallback", () => {
    expect(taiwanTitleText({ title: "English", original_title: "原題", translations })).toBe("台灣片名")
  })
  it("preserves literal original title when no nonblank Taiwan title exists", () => {
    expect(taiwanTitleText({
      name: "英文翻譯", original_name: "ファーストキス",
      translations: { translations: translations.translations.slice(0, 2) },
    })).toBe("ファーストキス")
  })
})
