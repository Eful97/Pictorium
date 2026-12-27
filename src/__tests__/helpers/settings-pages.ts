import { fireEvent, screen, within } from "@testing-library/react"
import type { StyleGroup } from "@/lib/badge-style-groups"
import { isGeneralPage, isThumbnailPage, type SettingsPage } from "@/lib/settings-pages"

/** Opens a page of the mounted settings panel, switching section when needed. */
export function openSettingsPage(page: SettingsPage): void {
  if (!screen.queryByTestId(`settings-page-${page}`)) {
    fireEvent.click(screen.getByTestId(`settings-section-${isGeneralPage(page) ? "general" : "poster"}`))
  }
  if (!screen.queryByTestId(`settings-page-${page}`)) {
    fireEvent.click(screen.getByTestId(`format-target-${isThumbnailPage(page) ? "thumbnail" : "portrait"}`))
  }
  fireEvent.click(screen.getByTestId(`settings-page-${page}`))
}

/** Preset page with every ready preset in view (the page starts from the first six). */
export function openPresetPage(): void {
  openSettingsPage("preset")
  showAllPresets()
}

export function showAllPresets(): void {
  const all = screen.queryByTestId("presets-show-all")
  if (all?.getAttribute("aria-expanded") === "false") fireEvent.click(all)
}

/** The panel draws its close button twice, one per screen size (CSS shows one). */
export function closeSettings(): void {
  fireEvent.click(screen.getAllByRole("button", { name: /^(ui\.close|Chiudi|Close)$/ })[0])
}

export function setFormatTarget(target: "portrait" | "landscape" | "thumbnail"): void {
  fireEvent.click(screen.getByTestId(`format-target-${target}`))
}

/** Tile of one style on the open page; its family is opened first when it has one. */
export function styleTile(style: string, groups: readonly StyleGroup[]): HTMLElement {
  const variant = screen.queryByTestId(`style-variant-${style}`)
  if (variant) return variant
  const family = groups.find((g) => g.members.includes(style))
  if (!family) return screen.getByTestId(`style-family-${style}`)
  fireEvent.click(screen.getByTestId(`style-family-${family.id}`))
  return screen.getByTestId(`style-variant-${style}`)
}

const ITEM_FIELD = { scale: "ui.scale", offsetX: "ui.settingsMoveX", offsetY: "ui.settingsMoveY" } as const

/** Controls of one place (quality home or rating slot) in the "one by one" list. */
export const badgeItem = {
  row: (id: string) => screen.getByTestId(`badge-item-control-${id}`),
  field: (id: string, name: keyof typeof ITEM_FIELD) =>
    within(badgeItem.row(id)).getByRole<HTMLInputElement>("textbox", { name: new RegExp(`, ${ITEM_FIELD[name]}$`) }),
  reset: (id: string) => within(badgeItem.row(id)).getByRole("button", { name: /^ui\.reset: [^,]+$/ }),
  /** Offered only where the place has a correction of its own. */
  rejoin: (id: string) => within(badgeItem.row(id)).queryByRole("button", { name: /^ui\.badgeItemRejoin/ }),
}

/** Row of a saved look on the preset page: apply button, or "in use". */
export function savedLook(name: string) {
  // The name is also the summary of the page in the list.
  const row = screen.getAllByText(name).map((el) => el.closest<HTMLElement>(".py-3")).find(Boolean)!
  const apply = () => within(row).queryByRole("button", { name: `ui.communityApply: ${name}` })
  return {
    apply: () => {
      const button = apply()
      if (button) fireEvent.click(button)
    },
    inUse: () => apply() === null,
    thumbnail: () => row.querySelector("img")?.getAttribute("src") ?? "",
  }
}
