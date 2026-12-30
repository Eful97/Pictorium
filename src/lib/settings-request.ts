import type { SettingsPage } from "@/lib/settings-pages"
import type { PosterOtherLayout } from "@/lib/types"
import type { BadgeStyle, RankingBadgeStyle } from "@/lib/badge-styles"

let pending: SettingsPage | null = null

/** Home comparison style the Layout page must apply (staged, confirmed with Save). */
export interface SettingsStyleRequest {
  readonly layout: PosterOtherLayout
  readonly rs: RankingBadgeStyle
  readonly bs: BadgeStyle
}

let pendingStyle: SettingsStyleRequest | null = null

export function requestSettingsStyle(style: SettingsStyleRequest): void {
  pendingStyle = style
}

/** Reads and clears the requested style. */
export function consumeSettingsStyle(): SettingsStyleRequest | null {
  const style = pendingStyle
  pendingStyle = null
  return style
}

/**
 * Page the settings panel must open on. Module state, no storage: the opener
 * sets it before the panel mounts (dynamic import, so async) and the panel
 * reads it once, with no race between mount and events.
 */
export function requestSettingsPage(page: SettingsPage): void {
  pending = page
}

/** Reads and clears the requested page. */
export function consumeSettingsPage(): SettingsPage | null {
  const page = pending
  pending = null
  return page
}
