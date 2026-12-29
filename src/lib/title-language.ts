import { isSupportedUiLang } from "./regions"
import type { TMDBImage } from "./types"

/** Saved/query value meaning "same language as the rest of the poster" (the default). */
export const TITLE_LANG_AUTO = "auto"

/** A supported language code, `auto`, or null when the value is absent or unknown. */
export function parseTitleLang(value: unknown): string | null {
  if (typeof value !== "string") return null
  const code = value.trim().toLowerCase()
  return code === TITLE_LANG_AUTO || isSupportedUiLang(code) ? code : null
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
    if (code === TITLE_LANG_AUTO || code === lang.toLowerCase()) return lang
    // TMDB tags its images with the base language only: "pt" for pt-br, "es" for es-419.
    return code.split("-")[0]
  }
  return lang
}

/** TMDB image languages for a poster, with the title language only when it adds one. */
export function posterImageLanguages(lang: string, titleLang: string): string {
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
