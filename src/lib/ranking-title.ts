import { regionName, GLOBAL_REGION, type RegionDef } from "@/lib/regions"

/** Countries whose name takes another preposition in Italian; other languages reuse one template. */
const SPECIAL: Record<string, string> = { [GLOBAL_REGION.code]: "ui.rankingInWorld", US: "ui.rankingInUS", GB: "ui.rankingInGB", NL: "ui.rankingInNL" }

export function rankingTitle(t: (key: string, params?: Record<string, string>) => string, region: RegionDef, lang: string): string {
  return t(SPECIAL[region.code] ?? "ui.rankingIn", { name: regionName(region, lang, t("ui.regionGlobal")) })
}
