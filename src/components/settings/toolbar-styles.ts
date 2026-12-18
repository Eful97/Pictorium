/**
 * Stile condiviso dei controlli della toolbar dell'editor anteprima (zoom e
 * card): stessi raggi, altezze e stato attivo per segmenti, interruttori e
 * switch classifica. Solo presentazione: nessuna logica.
 */
export type ToolbarSize = "md" | "sm"

export const TB_GROUP =
  "inline-flex max-w-full flex-wrap items-center gap-0.5 p-0.5 rounded-xl border border-white/10 bg-black/30"

const SEG_BASE =
  "px-3 rounded-[10px] text-xs font-semibold whitespace-nowrap transition duration-150 cursor-pointer touch-manipulation active:scale-95"
const SEG_ACTIVE = "bg-accent-orange/20 text-accent-orange ring-1 ring-inset ring-accent-orange/35"
const SEG_IDLE = "text-zinc-300 hover:bg-white/10 hover:text-white"

const H: Record<ToolbarSize, string> = { md: "min-h-[40px]", sm: "min-h-[32px]" }

/** Voce di un gruppo segmentato (dentro TB_GROUP). */
export function tbSegment(active: boolean, size: ToolbarSize = "md"): string {
  return `${H[size]} ${SEG_BASE} ${active ? SEG_ACTIVE : SEG_IDLE}`
}

/** Interruttore autonomo (stessa altezza visiva di un gruppo: bordo + padding). */
export function tbToggle(active: boolean, size: ToolbarSize = "md"): string {
  const h = size === "md" ? "min-h-[44px]" : "min-h-[36px]"
  return `inline-flex items-center gap-1.5 ${h} px-3 rounded-xl border text-xs font-semibold whitespace-nowrap transition duration-150 cursor-pointer touch-manipulation active:scale-95 ${
    active
      ? "bg-accent-orange/20 text-accent-orange border-accent-orange/40"
      : "bg-black/30 text-zinc-300 border-white/10 hover:bg-white/10 hover:text-white"
  }`
}
