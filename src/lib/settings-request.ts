import type { SettingsPage } from "@/lib/settings-pages"

let pending: SettingsPage | null = null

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
