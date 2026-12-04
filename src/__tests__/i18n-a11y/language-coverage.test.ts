import { describe, expect, it, vi } from "vitest"
// Real dictionaries and loader: opt out of the global @/lib/i18n mock.
vi.unmock("@/lib/i18n")

import { GENRE_FALLBACK } from "@/lib/badges"
import { COMPOUND_LABELS, MS_GENRE_LABELS, normalizeGenreName } from "@/lib/genre-normalize"
import { baseLangCode, canonicalDictLang, isRankKey } from "@/lib/i18n"
import { loadLanguage } from "@/lib/i18n-loader"
import { SUPPORTED_UI_LANGS, UI_LANG_META } from "@/lib/regions"
import { CHRISTMAS_ALIASES_BY_LOCALE } from "@/lib/seasonal-theme"
import { SUB_GENRES } from "@/lib/subgenres"
import { tvdbLanguageForContentLanguage } from "@/lib/tvdb"
import { LANG_FLAGS, LANG_NAMES } from "@/lib/utils"

/**
 * Single checklist for adding a UI language. UI_LANG_META (regions.ts) is the
 * source of truth; every per-language table elsewhere must cover each of its
 * entries. A new language that forgets one of them fails here, with the
 * missing language named in the assertion message.
 */

const dictModules = import.meta.glob("@/lib/translations/*.json", {
  eager: true,
}) as Record<string, { default: Record<string, string> }>
const DICTS: Record<string, Record<string, string>> = {}
for (const [path, mod] of Object.entries(dictModules)) {
  DICTS[path.split("/").pop()!.replace(/\.json$/, "")] = mod.default
}

const CANONICAL = [...new Set(SUPPORTED_UI_LANGS.map(canonicalDictLang))].sort()
const BASES = [...new Set(SUPPORTED_UI_LANGS.map(baseLangCode))].sort()

describe("UI language coverage (single source: UI_LANG_META)", () => {
  it("every supported language ships its dictionary", () => {
    expect(Object.keys(DICTS).sort()).toEqual(CANONICAL)
  })

  it("the client loader resolves every dictionary (never the English fallback)", async () => {
    for (const lang of CANONICAL) {
      expect(await loadLanguage(lang), lang).toEqual(DICTS[lang])
    }
  })

  it("flags and names come from UI_LANG_META", () => {
    for (const { code, flag, name } of UI_LANG_META) {
      expect(LANG_FLAGS[code], code).toBe(flag)
      // pt keeps the bare TMDB content name on image tabs.
      if (code !== "pt") expect(LANG_NAMES[code], code).toBe(name)
    }
  })

  it("legacy rank labels cover each dictionary's own rank badges", () => {
    const keys = ["badge.today", "badge.anime", "badge.movie", "badge.series"] as const
    for (const lang of CANONICAL) {
      for (const key of keys) {
        expect(isRankKey(DICTS[lang][key]), `${lang}:${key} = ${DICTS[lang][key]}`).toBe(key)
      }
    }
  })

  it("every supported language has a Christmas alias", () => {
    for (const lang of SUPPORTED_UI_LANGS) {
      expect(CHRISTMAS_ALIASES_BY_LOCALE[lang]?.length ?? 0, lang).toBeGreaterThan(0)
    }
  })

  it("every base language maps to its own TVDB language", () => {
    for (const base of BASES) {
      if (base === "it") continue
      expect(tvdbLanguageForContentLanguage(base), base).not.toBe("ita")
    }
  })

  it("every sub-genre has a label in every base language", () => {
    for (const rule of SUB_GENRES) {
      for (const base of BASES) {
        expect(rule.labels[base]?.trim(), `${rule.key}:${base}`).toBeTruthy()
      }
    }
  })

  // TMDB returns the three TV compound genres in English for most languages
  // (verified against /genre/tv/list), so a base language needs a
  // COMPOUND_LABELS row unless TMDB already localizes them (en, he, ro, ar, tr).
  const TMDB_LOCALIZES_COMPOUNDS = ["en", "he", "ro", "ar", "tr"]

  it("every base language localizes the TV compound genres, with a genre color", () => {
    const problems: string[] = []
    for (const base of BASES) {
      if (TMDB_LOCALIZES_COMPOUNDS.includes(base)) continue
      const row = COMPOUND_LABELS[base]
      if (!row) {
        problems.push(`${base}: no COMPOUND_LABELS row`)
        continue
      }
      for (const label of Object.values(row)) {
        if (!GENRE_FALLBACK[label]) problems.push(`${base}: no GENRE_FALLBACK color for "${label}"`)
      }
    }
    expect(problems).toEqual([])
  })

  it("Malay (no TMDB genre names) translates every genre and has a color for each", () => {
    for (const [en, ms] of Object.entries(MS_GENRE_LABELS)) {
      expect(normalizeGenreName(en, "ms-MY"), en).toBe(ms)
      expect(GENRE_FALLBACK[ms], `color for ${ms}`).toBeTruthy()
    }
    expect(normalizeGenreName("Sci-Fi & Fantasy", "ms")).toBe("Fiksyen Sains")
    expect(normalizeGenreName("Perang", "ms")).toBe("Perang")
  })
})
