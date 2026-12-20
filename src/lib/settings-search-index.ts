import type { SettingsTabId } from "@/lib/settings-tab"

/** Voci cercabili del pannello impostazioni: chiave i18n del controllo → tab che lo ospita. */
export const SETTINGS_SEARCH_INDEX: ReadonlyArray<{ key: string; tab: SettingsTabId }> = [
  // Poster — formato, basi, loghi, maiuscolo
  { key: "ui.posterShape", tab: "poster" },
  { key: "ui.disableCleanPosters", tab: "poster" },
  { key: "ui.portraitBackdropFallback", tab: "poster" },
  { key: "ui.logoShadow", tab: "poster" },
  { key: "ui.autoWordmark", tab: "poster" },
  { key: "ui.logoFitPortrait", tab: "poster" },
  { key: "ui.logoFitLandscape", tab: "poster" },
  { key: "ui.uppercaseBottom", tab: "poster" },
  { key: "ui.genreSeparator", tab: "badge" },
  { key: "ui.genreStarTone", tab: "badge" },
  { key: "ui.uppercaseTop", tab: "poster" },
  // Informazioni
  { key: "ui.badgeGenre", tab: "information" },
  { key: "ui.badgeGenreShort", tab: "information" },
  { key: "ui.badgeSkipAnimationGenre", tab: "information" },
  { key: "ui.badgeSecondGenre", tab: "information" },
  { key: "ui.badgeYear", tab: "information" },
  { key: "ui.badgeRating", tab: "information" },
  { key: "ui.badgeQuality", tab: "information" },
  { key: "ui.ageBadge", tab: "information" },
  { key: "ui.customRatings", tab: "information" },
  { key: "ui.separateRatings", tab: "information" },
  { key: "ui.watchProvidersLabel", tab: "information" },
  { key: "ui.typeIconLabel", tab: "information" },
  { key: "ui.rankTrendLabel", tab: "information" },
  { key: "ui.preRelease", tab: "information" },
  // Badge
  { key: "ui.ageBadgeStyle", tab: "badge" },
  { key: "ui.separateRatingsStyle", tab: "badge" },
  { key: "ui.sepColor", tab: "badge" },
  { key: "ui.separateNativeScale", tab: "information" },
  // Tag & reti
  { key: "ui.networkLogo", tab: "tags" },
  { key: "ui.settingsTabTagsNetworks", tab: "tags" },
  // Trasforma / Posizione
  { key: "ui.blurSection", tab: "trasforma" },
  { key: "ui.darkness", tab: "trasforma" },
  { key: "ui.fade", tab: "trasforma" },
  { key: "ui.topShade", tab: "trasforma" },
  { key: "ui.tintStrength", tab: "trasforma" },
  { key: "ui.position", tab: "position" },
  { key: "ui.badgeOverflow", tab: "position" },
  // Preferenze
  { key: "ui.chooseLanguage", tab: "prefs" },
  { key: "ui.region", tab: "prefs" },
  { key: "ui.dateFormat", tab: "prefs" },
  { key: "ui.episodeMetadataSource", tab: "prefs" },
  { key: "ui.episodeThumbnails", tab: "prefs" },
  { key: "ui.autoRotate", tab: "prefs" },
  { key: "ui.commonAppearance", tab: "prefs" },
  { key: "ui.uiAccentDynamic", tab: "prefs" },
  // Dati & cache
  { key: "ui.exportJson", tab: "data" },
  { key: "ui.importJson", tab: "data" },
  { key: "ui.settingsTabData", tab: "data" },
  { key: "ui.settingsTabSecurity", tab: "security" },
  { key: "ui.pinSecurityTitle", tab: "security" },
  { key: "ui.adminTokenTitle", tab: "security" },
]
