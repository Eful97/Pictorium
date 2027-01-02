import { describe, expect, it } from "vitest"
import {
  compareArtworkLanguages, parseTitleLang, posterImageLanguages, preferArtworkRegion, resolveArtworkLocale, taiwanTitleText, resolveTitleLang,
} from "@/lib/title-language"
import { selectBestLogo } from "@/lib/logo-selection"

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

describe("artwork country", () => {
  const img = (iso_639_1: string | null, iso_3166_1: string | null, file_path: string) =>
    ({ iso_639_1, iso_3166_1, file_path, vote_average: 0, width: 10, height: 10 })
  const logos = [
    img("en", "US", "/en.png"), img("pt", "PT", "/pt.png"), img("zh", "CN", "/cn.png"), img("es", "ES", "/es.png"),
    img("pt", "BR", "/br.png"), img("zh", "HK", "/hk.png"), img("es", "MX", "/mx.png"), img("zh", "TW", "/tw.png"),
  ]
  const pick = (lang: string, ...choices: string[]) => selectBestLogo(
    preferArtworkRegion({ logos }, resolveArtworkLocale(lang, ...choices)).logos,
    resolveTitleLang(lang, ...choices),
  )?.file_path

  it.each([
    ["pt", "/pt.png"], ["pt-br", "/br.png"], ["pt-BR", "/br.png"],
    ["es", "/es.png"], ["es-419", "/mx.png"], ["es-MX", "/mx.png"], ["en", "/en.png"],
  ])("%s picks the artwork of its own country", (lang, path) => {
    expect(pick(lang)).toBe(path)
  })

  it("lets the title language choose the country, whatever the poster language", () => {
    expect(resolveTitleLang("it", "zh-tw")).toBe("zh-tw")
    expect(pick("it", "zh-tw")).toBe("/tw.png")
    expect(pick("it", "pt-br")).toBe("/br.png")
    expect(pick("pt-br", "pt")).toBe("/pt.png")
    expect(parseTitleLang(" zh-TW ")).toBe("zh-tw")
  })

  it("falls back to another country of the same language, same script first", () => {
    const only = (paths: string[]) => preferArtworkRegion(
      { logos: logos.filter((l) => paths.includes(l.file_path)) }, "zh-tw").logos.map((l) => l.file_path)
    expect(only(["/cn.png", "/hk.png"])).toEqual(["/hk.png", "/cn.png"])
    expect(only(["/en.png", "/cn.png"])).toEqual(["/en.png", "/cn.png"])
  })

  it("keeps each language in its own positions and leaves other locales alone", () => {
    expect(preferArtworkRegion({ logos }, "pt-br").logos.map((l) => l.iso_639_1)).toEqual(logos.map((l) => l.iso_639_1))
    expect(preferArtworkRegion({ logos }, "it").logos).toBe(logos)
  })

  it("asks TMDB for the base language only once", () => {
    expect(posterImageLanguages("pt-br", resolveTitleLang("pt-br"))).toBe("pt-br,en,null")
    expect(posterImageLanguages("it", resolveTitleLang("it", "zh-tw"))).toBe("it,en,zh-tw,null")
  })
})

describe("Taiwan written title", () => {
  const entry = (iso_3166_1: string, title: string) => ({ iso_639_1: "zh", iso_3166_1, data: { title } })

  it("takes Taiwan, then Hong Kong, then the original title, never Mainland China", () => {
    const base = { title: "Spirited Away", original_title: "千と千尋の神隠し" }
    const pickTitle = (...entries: unknown[]) => taiwanTitleText({ ...base, translations: { translations: entries } })
    expect(pickTitle(entry("CN", "千与千寻"), entry("HK", "千與千尋港"), entry("TW", "神隱少女"))).toBe("神隱少女")
    expect(pickTitle(entry("CN", "千与千寻"), entry("HK", "千與千尋港"))).toBe("千與千尋港")
    expect(pickTitle(entry("CN", "千与千寻"), entry("TW", ""))).toBe("千と千尋の神隠し")
  })
})
