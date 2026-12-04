/**
 * Editor-only alignment grid for dragging badges (pure, browser-safe).
 *
 * Never a render value: the snapped delta goes through the normal drag path
 * (containment, write). Units are whatever the caller passes (canvas px or
 * percent); this module does not know the poster size.
 */

/**
 * Grid divisions per axis. 12 is chosen so the spacing is UNIFORM: centre
 * (6/12) and the rule-of-thirds lines (4/12, 8/12) fall exactly on grid lines,
 * so every gap is identical. Mixing a round step with extra third lines (e.g.
 * every 10% plus 33.3/66.7) produces uneven gaps and is deliberately avoided.
 */
export const DRAG_GRID_DIVISIONS = 12

/** Grid spacing, percent of the poster size on each axis (uniform). */
export const DRAG_GRID_STEP_PCT = 100 / DRAG_GRID_DIVISIONS

/** Snap radius for grid lines, percent of the poster size on that axis. */
export const DRAG_GRID_SNAP_PCT = 1.5

/**
 * Grid line positions in percent: evenly spaced divisions. Centre and thirds are
 * already present because they coincide with divisions (no extra lines, no
 * uneven gaps).
 */
export function dragGridLinePcts(): readonly number[] {
  const lines: number[] = []
  for (let i = 0; i <= DRAG_GRID_DIVISIONS; i++) lines.push((100 * i) / DRAG_GRID_DIVISIONS)
  return lines
}

/** Snap radius actually used for a move: Alt held disables snapping (0). */
export function effectiveSnapThreshold(threshold: number, altHeld: boolean): number {
  return altHeld ? 0 : threshold
}
