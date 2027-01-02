import { describe, expect, it, vi } from "vitest"
vi.unmock("@/lib/i18n")
import { createT, isRankKey } from "@/lib/i18n"
import { loadLanguage } from "@/lib/i18n-loader"
import { contentLanguageForUiLang, defaultRegionForLang, getRegionDef, regionName, isSupportedUiLang } from "@/lib/regions"
import { parseTitleLang, resolveTitleLang, isTaiwanTitleLang } from "@/lib/title-language"
import { normalizeGenreName } from "@/lib/genre-normalize"
import { fontFamilyFor, isCjkText } from "@/lib/badge-svg/core"
import { fontFilesFor, FONT_CJK_BOLD } from "@/lib/fonts"
import { Resvg } from "@resvg/resvg-js"

describe("Taiwan Traditional Chinese", () => {
  it("loads Taiwanese UI labels, not English or Simplified Chinese", async () => {
    expect(isSupportedUiLang("zh-TW")).toBe(true)
    await loadLanguage("zh-tw")
    const t = createT("zh-tw")
    expect(t("ui.settings")).toBe("設定")
    expect(t("ui.settingsAppLanguage")).toBe("介面語言")
    expect(t("ui.userKeysTitle")).toBe("你的 API 金鑰")
    expect(t("ui.pinLockUnlock")).toBe("解鎖")
    expect(t("ui.installCheckAllPassed")).toBe("所有檢查通過，此安裝連結已可使用。")
    expect(t("ui.selectedCount", {count:3})).toBe("已選取 3 項")
  })
  it("uses TODAY only for the rank badge, recognizing old saved labels", async () => {
    await loadLanguage("zh-tw")
    const t = createT("zh-tw")
    expect(t("badge.today")).toBe("TODAY")
    expect(t("ui.today")).toBe("今日")
    expect(isRankKey("TODAY")).toBe("badge.today")
    expect(isRankKey("今日")).toBe("badge.today")
  })
  it("keeps Taiwanese metadata and charts independent", () => {
    expect(contentLanguageForUiLang("zh-tw","GLOBAL")).toBe("zh-TW")
    expect(contentLanguageForUiLang("zh-tw","TW")).toBe("zh-TW")
    expect(defaultRegionForLang("zh-tw")).toBe("TW")
    expect(defaultRegionForLang("zh-tw", "GLOBAL")).toBe("GLOBAL")
    expect(regionName(getRegionDef("TW"),"zh-tw")).toBe("台灣")
  })
  it("preserves the strict Taiwan title-logo choice", () => {
    expect(parseTitleLang("zh-tw")).toBe("zh-tw")
    expect(isTaiwanTitleLang(resolveTitleLang("zh-tw","auto"))).toBe(true)
    expect(isTaiwanTitleLang(resolveTitleLang("en","zh-tw"))).toBe(true)
  })
  it("uses Taiwanese genre labels and can rasterize Chinese badge text", () => {
    expect(normalizeGenreName("Science Fiction","zh-TW")).toBe("科幻")
    expect(normalizeGenreName("Action & Adventure","zh-TW")).toBe("動作")
    expect(fontFamilyFor("電影")).toBe("Noto Sans CJK TC")
    expect(fontFilesFor({ cjk: true })).toContain(FONT_CJK_BOLD)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90"><text x="0" y="64" font-family="Noto Sans CJK TC" font-weight="700" font-size="56" fill="#fff">熱門影集</text></svg>'
    const image = new Resvg(svg, {font:{fontFiles:fontFilesFor({cjk:true}), loadSystemFonts:false}}).render()
    expect(image.asPng().byteLength).toBeGreaterThan(500)
  })
  // Missing glyphs all draw the same placeholder, so two words of the same
  // length must differ when the font really has them.
  it.each([
    ["traditional Chinese", "熱門", "影集"], ["Japanese", "ドラマ", "ホラー"],
    ["Japanese kanji", "映画", "作品"], ["Korean", "드라마", "코미디"],
  ])("draws real glyphs for %s", (_name, a, b) => {
    const draw = (text: string) => new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90"><text x="0" y="64" font-family="Inter" font-size="56">${text}</text></svg>`,
      { font: { fontFiles: fontFilesFor({ cjk: true }), loadSystemFonts: false } },
    ).render().asPng()
    expect(isCjkText(a)).toBe(true)
    expect(draw(a).equals(draw(b))).toBe(false)
  })
})
