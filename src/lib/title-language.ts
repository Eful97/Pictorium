import { isSupportedUiLang } from "./regions"
import type { TMDBImage } from "./types"

/** Saved/query value meaning "same language as the rest of the poster" (the default). */
export const TITLE_LANG_AUTO = "auto"

/**
 * Title-only locale: TMDB's generic "zh" image tag cannot identify a
 * Taiwanese release or distinguish Traditional from Simplified Chinese.
 * A saved manual artwork choice is still an explicit override.
 */
export const TITLE_LANG_TAIWAN = "zh-tw"

export function isTaiwanTitleLang(lang: string | null | undefined): boolean {
  return lang?.toLowerCase() === TITLE_LANG_TAIWAN
}

/** Strict automatic artwork pool, ordered: explicitly Taiwan-tagged, English,
 * the non-Chinese original language, then genuinely textless artwork.
 * Generic zh/yue and regional Chinese variants are never guessed. */
export function taiwanTitleArtworkPool<T extends { iso_639_1: string | null }>(
  images: readonly T[], originalLang?: string | null,
): T[] {
  const original = originalLang?.toLowerCase() ?? ""
  const safeOriginal = original && !/^(zh|zho|chi|cmn|yue|wuu|nan|hak|gan|hsn|lzh|cdo|cjy|cpx|mnp)([-_]|$)/.test(original)
  const rank = (code: string | null) => {
    if (code === null) return 3
    const key = code.toLowerCase()
    if (key === TITLE_LANG_TAIWAN) return 0
    if (key === "en") return 1
    if (safeOriginal && key === original) return 2
    return 4
  }
  return images.filter((image) => rank(image.iso_639_1) < 4)
    .sort((a, b) => rank(a.iso_639_1) - rank(b.iso_639_1))
}


/** A supported language code, `auto`, or null when the value is absent or unknown. */
export function parseTitleLang(value: unknown): string | null {
  if (typeof value !== "string") return null
  const code = value.trim().toLowerCase()
  return code === TITLE_LANG_AUTO || code === TITLE_LANG_TAIWAN || isSupportedUiLang(code) ? code : null
}

/**
 * Language of the title artwork (title logos and posters with a printed title).
 * The first valid choice wins (query > config token > defaults); `auto` or no
 * choice at all follows `lang`, the language of labels and metadata.
 * Shared by the renderer and the editor so both pick the same artwork.
 */
export function resolveTitleLang(lang: string, ...choices: unknown[]): string {
  for (const choice of choices) {
    const code = parseTitleLang(choice)
    if (!code) continue
    if (code === TITLE_LANG_TAIWAN) return TITLE_LANG_TAIWAN
    if (code === TITLE_LANG_AUTO || code === lang.toLowerCase()) return lang
    // TMDB tags its images with the base language only: "pt" for pt-br, "es" for es-419.
    return code.split("-")[0]
  }
  return lang
}

/** TMDB image languages for a poster, with the title language only when it adds one. */
export function posterImageLanguages(lang: string, titleLang: string): string {
  // Query generic Chinese artwork only to make it available for manual selection.
  if (isTaiwanTitleLang(titleLang)) return [...new Set([lang, "en", "zh", "null"])].join(",")
  return titleLang === lang || titleLang === "en" ? `${lang},en,null` : `${lang},en,${titleLang},null`
}

/** Preferred title language first, then English, then other language tabs. */
export function compareArtworkLanguages(a: string, b: string, titleLang: string): number {
  const preferred = titleLang.split("-")[0]
  const priority = (lang: string) => lang === preferred ? 0 : lang === "en" ? 1 : 2
  return priority(a) - priority(b) || a.localeCompare(b)
}

/** Automatic 16:9 artwork, shared by the editor and renderer. */
export function selectLandscapeBackdrop(
  backdrops: TMDBImage[],
  titleLang: string,
  originalLang: string | null | undefined,
  preferPrintedTitle: boolean,
): TMDBImage | undefined {
  if (isTaiwanTitleLang(titleLang)) {
    const safe = taiwanTitleArtworkPool(backdrops, originalLang)
    return (!preferPrintedTitle && safe.find((image) => image.iso_639_1 === null))
      || safe[0]
  }
  const clean = backdrops.find((image) => image.iso_639_1 === null)
  if (!preferPrintedTitle && clean) return clean

  const languages = new Set([titleLang.split("-")[0], "en", originalLang])
  for (const language of languages) {
    if (!language) continue
    const localized = backdrops.find((image) => image.iso_639_1 === language)
    if (localized) return localized
  }
  return backdrops.find((image) => image.iso_639_1 !== null) ?? clean
}
