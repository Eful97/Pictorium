import type { ExtraBadgeStyle } from "@/lib/badge-styles"

// Extra style options: the full renderer-supported subset (canonical
// EXTRA_BADGE_STYLES order preserved: colored always offered, never gated
// on the current value — the renderer already handles every entry).
// Hoisted above the shared cards (same values, same callbacks).
export const extraOptions: ExtraBadgeStyle[] = ["default", "pill", "corner", "vetro", "bordo", "colored", "plate-vetro", "tinta", "sfumato", "editoriale", "credits", "costola", "gigante", "misura", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]
