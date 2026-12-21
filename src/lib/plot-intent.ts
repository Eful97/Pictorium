/**
 * One-shot intent: the "Trame" list opens the editor directly on the Plot tab.
 * Module-level (not history state) so the shared `sourceView`/router contract
 * stays untouched: the list still comes back to the Orderings zone on Back.
 * `peek` is non-consuming (React may run state initializers twice); the editor
 * clears it once mounted.
 */
let pending = false

export function requestPlotTab(): void {
  pending = true
}

export function peekPlotTab(): boolean {
  return pending
}

export function clearPlotTab(): void {
  pending = false
}
