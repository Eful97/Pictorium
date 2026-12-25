import type { ExtraBadgeStyle } from "@/lib/badge-styles"

// Extra style options: the full renderer-supported subset (canonical
// EXTRA_BADGE_STYLES order preserved: colored always offered, never gated
// on the current value — the renderer already handles every entry).
// Hoisted above the shared cards (same values, same callbacks).
export const extraOptions: ExtraBadgeStyle[] = ["default", "pill", "corner", "vetro", "bordo", "colored", "tinta", "sfumato", "editoriale", "credits", "costola", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]
export const EXTRA_STYLE_LABELS: Record<ExtraBadgeStyle, string> = {
  default: "ui.bsDefault",
  pill: "ui.pill",
  corner: "ui.corner",
  vetro: "ui.vetro",
  bordo: "ui.bordo",
  colored: "ui.colored",
  tinta: "ui.tinta",
  sfumato: "ui.sfumato",
  editoriale: "ui.editoriale",
  credits: "ui.credits",
  costola: "ui.costola",
  "notch-crema": "ui.notchCrema",
  "notch-vetro": "ui.notchVetro",
  "notch-inchiostro": "ui.notchInchiostro",
  "notch-sfumato": "ui.notchSfumato",
}
