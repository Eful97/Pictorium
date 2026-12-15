/**
 * Whether the ribbon side control (Nuvio/Stremio) is visible. The side
 * switch also mirrors the `number` rank numeral, so it stays reachable
 * when the ranking style is `number` even with the ribbon itself off.
 * Every other style keeps the historic ribbon-only rule.
 */
export function isSideControlVisible(args: {
  ribbonEnabled: boolean | null | undefined
  rankingBadgeStyle: string | null | undefined
}): boolean {
  return !!args.ribbonEnabled || args.rankingBadgeStyle === "number"
}
