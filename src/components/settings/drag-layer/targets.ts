import type { BadgeDragFamily } from "@/lib/badge-drag-geometry"
/**
 * One editable target: a whole GROUP (family) or a single ITEM (stable id).
 * Both expose their owning family so snapping/limits reuse the group contract.
 */
type DragTarget =
  | { readonly kind: "family"; readonly family: BadgeDragFamily }
  | { readonly kind: "item"; readonly id: string; readonly family: "quality" | "separate" }

/** Which kind of target the overlay hit-tests (toolbar switch). */
export type BadgeDragTargetLevel = "group" | "item"

function targetKey(target: DragTarget): string {
  return target.kind === "family" ? `f:${target.family}` : `i:${target.id}`
}

function sameTarget(a: DragTarget | null | undefined, b: DragTarget): boolean {
  if (!a) return false
  return targetKey(a) === targetKey(b)
}

/**
 * Normalise a selection: no duplicates, and never a family together with one of
 * its own items (the item is already covered by the family delta, so keeping
 * both would translate that badge twice).
 */
function normalizeTargets(targets: readonly DragTarget[]): readonly DragTarget[] {
  const seen = new Set<string>()
  const families = new Set<BadgeDragFamily>()
  for (const target of targets) {
    if (target.kind === "family") families.add(target.family)
  }
  const out: DragTarget[] = []
  for (const target of targets) {
    const key = targetKey(target)
    if (seen.has(key)) continue
    if (target.kind === "item" && families.has(target.family)) continue
    seen.add(key)
    out.push(target)
  }
  return out
}

/** testid of the element handle of a target (used to find its drawn box). */
function handleTestId(target: DragTarget): string {
  return target.kind === "family" ? `badge-drag-handle-${target.family}` : `badge-item-handle-${target.id}`
}
export type { DragTarget }
export { handleTestId, normalizeTargets, sameTarget, targetKey }
