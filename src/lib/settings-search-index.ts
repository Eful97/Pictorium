import type { SettingsTabId } from "@/lib/settings-tab"

/** Voci cercabili del pannello impostazioni: chiave i18n del controllo → tab che lo ospita. */
export const SETTINGS_SEARCH_INDEX: ReadonlyArray<{ key: string; tab: SettingsTabId }> = [
  // Preferenze — stile poster (formato, basi, loghi) · Informazioni — maiuscolo
  { key: "ui.posterShape", tab: "prefs" },
  { key: "ui.disableCleanPosters", tab: "prefs" },
  { key: "ui.portraitBackdropFallback", tab: "prefs" },
  { key: "ui.autoWordmark", tab: "prefs" },
  { key: "ui.logoFitPortrait", tab: "prefs" },
  { key: "ui.logoFitLandscape", tab: "prefs" },
  { key: "ui.uppercaseBottom", tab: "information" },
  { key: "ui.genreSeparator", tab: "badge" },
  { key: "ui.genreStarTone", tab: "badge" },
  { key: "ui.uppercaseTop", tab: "information" },
  // Informazioni
  { key: "ui.badgeGenre", tab: "information" },
  { key: "ui.badgeGenreShort", tab: "information" },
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
]
