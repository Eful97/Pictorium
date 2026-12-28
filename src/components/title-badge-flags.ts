import type { EffectiveBadgeFlags } from "@/components/settings/SettingsElementAvailability"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"

/** What is on for the open title, as the availability rules read it. */
export const titleBadgeFlags = (ed: PosterEditorCtx): EffectiveBadgeFlags => ({
  globalBadges: ed.globalBadges,
  badgeGenre: ed.badgeGenre,
  badgeYear: ed.badgeYear,
  badgeRating: ed.badgeRating,
  separateRatings: ed.separateRatings,
  separateRatingsStyle: ed.separateRatingsStyle,
  rankingBadges: ed.rankingBadges,
  sashOrder: ed.defaultSashOrder,
  badgeQuality: ed.badgeQuality,
  customRatings: ed.customRatings,
  networkLogo: ed.networkLogo,
  preRelease: ed.preRelease,
})
