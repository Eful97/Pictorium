/** Pages of the title editor. The parts of the poster keep the ids and the names they have in the settings. */
import { POSTER_PAGES } from "@/lib/settings-pages"

export const EDITOR_TOOLS = [
  { id: "layout", labelKey: "ui.layoutSection" },
  { id: "image", labelKey: "ui.settingsPartImage" },
  { id: "title", labelKey: "ui.settingsPartTitle" },
  { id: "badges", labelKey: "ui.badgeSection" },
  { id: "plot", labelKey: "ui.plotTab" },
  /** Series only. */
  { id: "seasons", labelKey: "ui.orderingAndThumbnails" },
] as const

const BADGE_PART_IDS = ["ranking", "labels", "genre", "ratings", "quality", "network"] as const

/** Parts listed inside the Badge tool. */
export const EDITOR_BADGE_PARTS = POSTER_PAGES.filter(
  (p): p is Extract<(typeof POSTER_PAGES)[number], { id: (typeof BADGE_PART_IDS)[number] }> =>
    (BADGE_PART_IDS as readonly string[]).includes(p.id),
)

export type EditorTool = (typeof EDITOR_TOOLS)[number]["id"]
export type EditorBadgePart = (typeof BADGE_PART_IDS)[number] | "colors"
/** What the panel shows: a tool, or one part opened from the Badge list. */
export type EditorPage = EditorTool | EditorBadgePart
