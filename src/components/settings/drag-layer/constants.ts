import type { BadgeDragFamily, BadgeProfileExplicit } from "@/lib/badge-drag-geometry"
const FAMILY_LABEL_KEY: Record<BadgeDragFamily, string> = {
  rank: "ui.rankFamily",
  extra: "ui.sash_extra",
  genre: "ui.genreRatingBadge",
  quality: "ui.badgeQuality",
  separate: "ui.separateRatings",
  network: "ui.networkLogo",
  logo: "ui.logoSection",
}

/** Paint order: wide families first, the top slot last. */
const FAMILY_ORDER: readonly BadgeDragFamily[] = ["logo", "separate", "genre", "quality", "network", "rank", "extra"]

const PENDING_TTL_MS = 4000

/** Corner resize handles, in the order they are painted. */
type ResizeCorner = "nw" | "ne" | "sw" | "se"
const RESIZE_CORNERS: readonly ResizeCorner[] = ["nw", "ne", "sw", "se"]
const RESIZE_HANDLE_PX = 18

const NEUTRAL_EXPLICIT: BadgeProfileExplicit = { scale: null, offsetX: null, offsetY: null }
export { FAMILY_LABEL_KEY, FAMILY_ORDER, NEUTRAL_EXPLICIT, PENDING_TTL_MS, RESIZE_CORNERS, RESIZE_HANDLE_PX }
