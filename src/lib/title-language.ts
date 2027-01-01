import { isSupportedUiLang } from "./regions"
import type { TMDBImage } from "./types"

/** Saved/query value meaning "same language as the rest of the poster" (the default). */
export const TITLE_LANG_AUTO = "auto"

/**
 * Title-only locale: the TMDB image language "zh" alone is ambiguous.
 * The image country (iso_3166_1 = TW) identifies the Taiwan release.
 * A saved manual artwork choice is still an explicit override.
 */
export const TITLE_LANG_TAIWAN = "zh-tw"

export function isTaiwanTitleLang(lang: string | null | undefined): boolean {
  return lang?.toLowerCase() === TITLE_LANG_TAIWAN
}

/** Taiwan artwork needs an explicit language/territory combination; an
 * unspecified Chinese image or a conflicting country is not a Taiwan match. */
export type ArtworkLocale = { iso_639_1?: string | null; iso_3166_1?: string | null }
export function isTaiwanArtwork(image: ArtworkLocale): boolean {
  const lang = image.iso_639_1?.toLowerCase()
  const region = image.iso_3166_1?.toUpperCase()
  return (lang === "zh" && region === "TW")
    || (lang === TITLE_LANG_TAIWAN && (!region || region === "TW"))
}

/** Strict automatic artwork pool: Taiwan or genuinely textless first, then
 * unavoidable English/non-Chinese original artwork. Never rank CN/HK/unknown Chinese as Taiwan. */
export function taiwanArtworkRank(image: ArtworkLocale, originalLang?: string | null): number {
  if (isTaiwanArtwork(image)) return 0
  const key = image.iso_639_1?.toLowerCase()
  if (image.iso_639_1 === null) return 1
  if (key === "en") return 2
  const original = originalLang?.toLowerCase() ?? ""
  const safeOriginal = original && !/^(zh|zho|chi|cmn|yue|wuu|nan|hak|gan|hsn|lzh|cdo|cjy|cpx|mnp)([-_]|$)/.test(original)
  if (safeOriginal && key === original) return 3
  return 4
}
export function taiwanTitleArtworkPool<T extends ArtworkLocale>(
  images: readonly T[], originalLang?: string | null,
): T[] {
  return images.filter((image) => taiwanArtworkRank(image, originalLang) < 4)
    .sort((a, b) => taiwanArtworkRank(a, originalLang) - taiwanArtworkRank(b, originalLang))
}

/** Separate the Taiwan gallery from Chinese artwork of unknown/other regions. */
export function artworkGalleryLanguage(image: ArtworkLocale, titleLang: string): string | null {
  if (isTaiwanTitleLang(titleLang) && isTaiwanArtwork(image)) return TITLE_LANG_TAIWAN
  return image.iso_639_1 ?? null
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
  // Request Chinese artworks and use their country field to determine Taiwan eligibility.
  if (isTaiwanTitleLang(titleLang)) return [...new Set([lang, "en", "zh", "null"])].join(",")
  return titleLang === lang || titleLang === "en" ? `${lang},en,null` : `${lang},en,${titleLang},null`
}

/** Preferred title language first, then English, then other language tabs. */
export function compareArtworkLanguages(a: string, b: string, titleLang: string): number {
  const preferred = isTaiwanTitleLang(titleLang) ? TITLE_LANG_TAIWAN : titleLang.split("-")[0]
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


/** TMDB's locale request can silently fall back to other translations. Use
 * only a region-tagged Taiwan title; otherwise preserve the original title.
 * The last fallback is for old/mocked metadata lacking the original field. */
export function taiwanTitleText(details: {
  title?: string | null
  name?: string | null
  original_title?: string | null
  original_name?: string | null
  translations?: unknown
}): string | undefined {
  const entries = (details.translations as { translations?: unknown } | null)?.translations
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      if (!entry || typeof entry !== "object" || entry.iso_639_1 !== "zh" || entry.iso_3166_1 !== "TW") continue
      const title = entry.data?.title || entry.data?.name
      if (typeof title === "string" && title.trim()) return title.trim()
    }
  }
  return details.original_title?.trim() || details.original_name?.trim() || details.title?.trim() || details.name?.trim() || undefined
}
