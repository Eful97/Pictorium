import { describe, expect, it } from "vitest"
import { compareArtworkLanguages, parseTitleLang, resolveTitleLang } from "@/lib/title-language"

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
