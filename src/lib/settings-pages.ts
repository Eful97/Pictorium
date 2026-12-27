/** Pages of the settings panel. */
import type { BadgeDragFamily } from "@/lib/badge-drag-geometry"

/** `family` = the part of the poster the page is about, as the renderer names it. */
export const POSTER_PAGES = [
  { id: "preset", labelKey: "ui.settingsTabPreset", family: null },
  { id: "layout", labelKey: "ui.layoutSection", family: null },
  { id: "image", labelKey: "ui.settingsPartImage", family: null },
  { id: "title", labelKey: "ui.settingsPartTitle", family: "logo" },
  { id: "ranking", labelKey: "ui.rankFamily", family: "rank" },
  { id: "labels", labelKey: "ui.settingsPartLabels", family: "extra" },
  { id: "genre", labelKey: "ui.settingsPartGenre", family: "genre" },
  { id: "ratings", labelKey: "ui.settingsPartRatings", family: "separate" },
  { id: "quality", labelKey: "ui.settingsPartQuality", family: "quality" },
  { id: "network", labelKey: "ui.settingsPartNetwork", family: "network" },
] as const satisfies ReadonlyArray<{ id: string; labelKey: string; family: BadgeDragFamily | null }>

/** Pages of the thumbnails format. */
export const THUMBNAIL_PAGES = [
  { id: "thumbnails", labelKey: "ui.layoutSection", family: null },
  { id: "thumbImage", labelKey: "ui.settingsPartImage", family: null },
  { id: "thumbVote", labelKey: "ui.badgeRating", family: "genre" },
  { id: "thumbFiller", labelKey: "ui.thumbnailFillerBadge", family: "extra" },
] as const satisfies ReadonlyArray<{ id: string; labelKey: string; family: BadgeDragFamily | null }>

export const GENERAL_PAGES = [
  { id: "language", labelKey: "ui.settingsPageLanguage" },
  { id: "episodes", labelKey: "ui.settingsPageEpisodes" },
  { id: "rotation", labelKey: "ui.settingsPageRotation" },
  { id: "catalogs", labelKey: "ui.catalogsTitle" },
  { id: "appearance", labelKey: "ui.settingsPageAppearance" },
  { id: "space", labelKey: "ui.userSpaceTitle" },
  { id: "keys", labelKey: "ui.settingsPageKeys" },
  { id: "backup", labelKey: "ui.settingsPageBackup" },
  { id: "security", labelKey: "ui.settingsTabSecurity" },
  { id: "status", labelKey: "ui.settingsPageStatus" },
] as const

export type ThumbnailPage = (typeof THUMBNAIL_PAGES)[number]["id"]
export type PosterPage = (typeof POSTER_PAGES)[number]["id"] | ThumbnailPage
export type GeneralPage = (typeof GENERAL_PAGES)[number]["id"]
export type SettingsPage = PosterPage | GeneralPage

export function isGeneralPage(page: SettingsPage): page is GeneralPage {
  return GENERAL_PAGES.some((p) => p.id === page)
}

export function isThumbnailPage(page: SettingsPage): page is ThumbnailPage {
  return THUMBNAIL_PAGES.some((p) => p.id === page)
}

/** Part of the poster (or of the thumbnail) the page is about. */
export function pageFamily(page: SettingsPage): BadgeDragFamily | null {
  return [...POSTER_PAGES, ...THUMBNAIL_PAGES].find((p) => p.id === page)?.family ?? null
}

/** Page to open when a part is touched on the stage. */
export function pageOfPart(part: BadgeDragFamily | "image" | "layout", thumbnail: boolean): SettingsPage {
  if (part === "layout") return thumbnail ? "thumbnails" : "layout"
  const pages = thumbnail ? THUMBNAIL_PAGES : POSTER_PAGES
  return pages.find((p) => p.family === part)?.id ?? (thumbnail ? "thumbImage" : "image")
}

export function pageLabel(page: SettingsPage | undefined, t: (key: string) => string): string {
  const def = [...POSTER_PAGES, ...GENERAL_PAGES].find((p) => p.id === page)
  if (page && isThumbnailPage(page)) return t("ui.thumbnailsNav")
  return def ? t(def.labelKey) : ""
}
