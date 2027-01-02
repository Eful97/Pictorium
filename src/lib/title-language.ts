import { isSupportedUiLang } from "./regions"
import type { TMDBImage } from "./types"

/** Saved/query value meaning "same language as the rest of the poster" (the default). */
export const TITLE_LANG_AUTO = "auto"

/**
 * Taiwan keeps its full code as title language: only logos in Traditional
 * Chinese count, otherwise the title is written with the Taiwan name.
 */
export const TITLE_LANG_TAIWAN = "zh-tw"

export function isTaiwanTitleLang(lang: string | null | undefined): boolean {
  return lang?.toLowerCase() === TITLE_LANG_TAIWAN
}

/** Taiwan title from TMDB translations, then Hong Kong, then the original one. */
export function taiwanTitleText(details: {
  title?: string | null
  name?: string | null
  original_title?: string | null
  original_name?: string | null
  translations?: unknown
}): string | undefined {
  const entries = (details.translations as { translations?: unknown } | null | undefined)?.translations
  const list = (Array.isArray(entries) ? entries : []) as Array<{ iso_639_1?: string; iso_3166_1?: string; data?: { title?: string; name?: string } }>
  for (const country of ["TW", "HK"]) {
    const data = list.find((e) => e?.iso_639_1 === "zh" && e.iso_3166_1 === country)?.data
    const title = (data?.title || data?.name)?.trim()
    if (title) return title
  }
  return (details.original_title || details.original_name || details.title || details.name)?.trim() || undefined
}

/** A supported language code, `auto`, or null when the value is absent or unknown. */
export function parseTitleLang(value: unknown): string | null {
  if (typeof value !== "string") return null
  const code = value.trim().toLowerCase()
  return code === TITLE_LANG_AUTO || isSupportedUiLang(code) ? code : null
}

/**
 * Locale of the title artwork, country included (`pt-br`, `zh-tw`, `pt`).
 * The first valid choice wins (query > config token > defaults); `auto` or no
 * choice at all follows `lang`, the language of labels and metadata.
 */
export function resolveArtworkLocale(lang: string, ...choices: unknown[]): string {
  for (const choice of choices) {
    const code = parseTitleLang(choice)
    if (!code) continue
    return code === TITLE_LANG_AUTO ? lang.toLowerCase() : code
  }
  return lang.toLowerCase()
}

/**
 * Language of the title artwork (title logos and posters with a printed title).
 * A choice equal to `lang`, or `auto`, keeps the exact spelling of `lang`.
 * The country of the choice is not here: see `resolveArtworkLocale`.
 * Shared by the renderer and the editor so both pick the same artwork.
 */
export function resolveTitleLang(lang: string, ...choices: unknown[]): string {
  const locale = resolveArtworkLocale(lang, ...choices)
  if (locale === lang.toLowerCase()) return lang
  return isTaiwanTitleLang(locale) ? locale : locale.split("-")[0]
}

/** The code TMDB tags images with: "pt" for pt-br, "es" for es-419. */
export function artworkBaseLang(lang: string): string {
  return lang.toLowerCase().split(/[-_]/)[0]
}

const LATIN_AMERICA = ["MX", "AR", "CO", "CL", "PE", "VE", "EC", "UY", "US"]

/** Countries to try first for a locale, best first. Empty = keep TMDB order. */
function artworkRegions(locale: string): string[] {
  const [language, region] = locale.toLowerCase().split(/[-_]/)
  const country = region?.toUpperCase()
  if (language === "pt") return [country ?? "PT"]
  if (language === "fr") return [country ?? "FR"]
  if (language === "es") {
    if (!country || country === "ES") return ["ES"]
    return country === "419" ? LATIN_AMERICA : [country, ...LATIN_AMERICA.filter((c) => c !== country)]
  }
  if (language === "zh") {
    // Same script first: Traditional (TW, HK) or Simplified (CN, SG).
    if (country === "TW") return ["TW", "HK"]
    if (country === "HK") return ["HK", "TW"]
    if (country === "SG") return ["SG", "CN"]
    return country ? [country, "SG"] : []
  }
  return []
}

/**
 * Puts the artwork of the user's country first within its own language. The
 * other countries stay as fallback, and the positions held by each language do
 * not change, so "first of this language" picks the right country everywhere.
 */
function orderByRegion<T extends { iso_639_1: string | null; iso_3166_1?: string | null }>(
  images: T[], language: string, regions: string[],
): T[] {
  const rank = (image: T) => {
    const i = regions.indexOf(image.iso_3166_1 ?? "")
    return i === -1 ? regions.length : i
  }
  const ordered = images.filter((image) => image.iso_639_1 === language).sort((a, b) => rank(a) - rank(b))
  let next = 0
  return images.map((image) => image.iso_639_1 === language ? ordered[next++] : image)
}

export function preferArtworkRegion<
  I extends { iso_639_1: string | null; iso_3166_1?: string | null },
  T extends { posters?: I[]; logos?: I[]; backdrops?: I[] },
>(images: T, locale: string): T {
  const regions = artworkRegions(locale)
  if (regions.length === 0) return images
  const language = locale.toLowerCase().split(/[-_]/)[0]
  const order = (list: I[] | undefined) => list && orderByRegion(list, language, regions)
  return { ...images, posters: order(images.posters), logos: order(images.logos), backdrops: order(images.backdrops) }
}

/** TMDB image languages for a poster, with the title language only when it adds one. */
export function posterImageLanguages(lang: string, titleLang: string): string {
  const adds = titleLang !== "en" && titleLang !== lang && titleLang !== artworkBaseLang(lang)
  return adds ? `${lang},en,${titleLang},null` : `${lang},en,null`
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
