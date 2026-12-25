import { expect, type Locator, type Page, type Request } from "@playwright/test"
import { gotoPresetTab } from "./settings-tab"
import { putDefaultsWithRetry } from "./defaults-retry"

// Shared by settings-layout-ux.spec.ts and settings-mobile-float.spec.ts.

export const DEMO_PROFILE = "e2e-settings-layout"

export const FACTORY_SETUP = {
  badgeStyle: "shadow",
  rankingBadgeStyle: "default",
  extraBadgeStyle: null,
  badgeFont: "inter",
  qualityBadgeStyle: "standard",
  videoFormats: null,
  blurEnabled: true,
  blurIntensity: 20,
  blurFade: 50,
  blurDarkness: 30,
  tintStrength: 20,
  topShade: 50,
  gradientHeight: 30,
  topBadgeScale: 100,
  topBadgeOffsetX: 0,
  topBadgeOffsetY: 0,
  genreBadgeScale: 100,
  qualityBadgeScale: 100,
  separateBadgeScale: 130,
  separateBadgeOffsetX: 0,
  separateBadgeOffsetY: 0,
  networkLogoScale: 100,
  genreBadgeOffsetX: 0,
  genreBadgeOffsetY: 0,
  qualityBadgeOffsetX: -10,
  qualityBadgeOffsetY: 15,
  networkLogoOffsetX: 0,
  networkLogoOffsetY: 0,
  globalBadges: true,
  rankingBadges: true,
  badgeGenre: true,
  badgeYear: true,
  badgeRating: true,
  badgeQuality: true,
  customRatings: true,
  customRatingEndpoint: "",
  customRatingApiKeyHeader: "",
  ratingSources: ["imdb", "tmdb"],
  separateRatings: false,
  separateRatingsStyle: "column",
  sashOrder: ["upcoming", "rank", "new", "award", "extra"],
  networkLogo: true,
  networkLogoPosition: "auto",
  preRelease: false,
  ribbonSide: "left",
  ribbonEnabled: true,
  posterShape: "poster",
  region: "IT",
  dateFormat: "locale",
  episodeMetadataSource: "tmdb",
  logoAlign: null,
  logoScale: null,
  logoOffsetX: null,
  logoOffsetY: null,
  defaultAutoRotateBackdrop: false,
  defaultLandscapeFitEnabled: true,
  defaultPortraitFitEnabled: true,
  disableCleanPosters: false,
  landscape: {
    qualityBadgeOffsetX: 0,
    qualityBadgeOffsetY: 0,
  },
}

export async function seed(page: Page, lang: string, theme: "dark" | "light" = "dark") {
  await page.addInitScript(
    ({ l, p, th }: { l: string; p: string; th: string }) => {
      try {
        localStorage.clear()
        localStorage.setItem("pictorium_profile_id", p)
        localStorage.setItem("pictorium_profile_stateless", "1")
        localStorage.setItem("pictorium_onboarding_done", "true")
        localStorage.setItem("preferred_lang", l)
        localStorage.setItem("pictorium_ui_theme", th)
        localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
      } catch {}
    },
    { l: lang, p: DEMO_PROFILE, th: theme },
  )
}

export async function putFactory(page: Page) {
  // Single boot: the first goto provides the fetch origin; the trailing
  // reload is dropped (the test navigates right after). Each navigation
  // boots ~11 GETs into the shared `defaults` bucket (30 burst, 3/sec
  // refill), so redundant boots trip 429s across the serial file run.
  // The PUT itself retries a legitimate 429 via the shared helper.
  await page.goto("/")
  await putDefaultsWithRetry(page, "setup defaults", FACTORY_SETUP)
}

/**
 * A settings save sent by the panel. The home page also stores the UI language
 * once on a fresh server (`{"lang":"it"}`, use-ui-language-actions.ts), before
 * the settings open: that one is not a settings save.
 */
export function isSettingsPut(req: Request): boolean {
  if (req.method() !== "PUT" || !req.url().includes("/api/defaults")) return false
  return !/^\{"lang":"[^"]*"\}$/.test(req.postData() ?? "")
}

export async function getDefaults(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(async () => {
    const r = await fetch("/api/defaults")
    if (!r.ok) throw new Error(`get defaults: ${r.status}`)
    return (await r.json()) as Record<string, unknown>
  })
}

export async function openSettings(page: Page, dialogName: RegExp): Promise<Locator> {
  // Proven pattern (settings-keyboard): single click, no open/close loop.
  await page
    .getByRole("button", { name: /Configura tutti i poster|Tutti i poster|Impostazioni|Configure all posters|All posters|Settings/i })
    .filter({ visible: true })
    .click({ timeout: 15_000 })
  const dialog = page.getByRole("dialog", { name: dialogName }).filter({ visible: true })
  await expect(dialog).toBeVisible({ timeout: 15_000 })
  await gotoPresetTab(dialog)
  return dialog
}

export async function waitPreview(dialog: Locator) {
  const image = dialog.getByAltText("Avatar").first()
  await expect(image).toBeVisible({ timeout: 45_000 })
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 45_000 })
    .toBeGreaterThan(0)
}

export async function setTab(dialog: Locator, name: string, mobile: boolean) {
  if (mobile) {
    await dialog.locator("#mobile-settings-category").selectOption(name)
  } else if (name === "Preferenze" || name === "Preferences" || name === "Dati & Cache" || name === "Data & Cache") {
    // Secondary nav: compact aria-pressed buttons, never role=tab.
    await dialog.getByRole("button", { name, exact: true }).click()
  } else {
    await dialog.getByRole("tab", { name, exact: true }).click()
  }
  await settleTabSwitch(dialog)
}

export async function settleTabSwitch(dialog: Locator) {
  await dialog.page().waitForTimeout(400)
}

export async function openMobilePanel(page: Page): Promise<Locator> {
  const panel = page.locator(".settings-panel:visible").first()
  await page
    .getByRole("button", { name: /Impostazioni/i })
    .filter({ visible: true })
    .click({ timeout: 15_000 })
  await expect(panel).toBeVisible({ timeout: 15_000 })
  await gotoPresetTab(panel)
  return panel
}

// Slot heights from [primary, primary, secondary, secondary] tab visits.
// Primary tabs share the format selector + its multi-line
// `ui.formatTargetHint` (deliberate since 94540337), so the secondary text
// title is legitimately shorter: compare like with like, and a secondary
// slot must never grow past the primary one.
export function expectCoherentSlotHeights(shapes: Array<{ height: number }>) {
  const [p1, p2, ...secondary] = shapes
  expect(Math.abs(p2.height - p1.height)).toBeLessThanOrEqual(16)
  for (const s of secondary) {
    expect(Math.abs(s.height - secondary[0].height)).toBeLessThanOrEqual(16)
    expect(s.height).toBeLessThanOrEqual(p1.height + 16)
  }
}

export async function slotBox(dialog: Locator) {
  const slot = dialog.getByTestId("settings-tab-header-slot")
  await expect(slot).toBeVisible()
  const box = await slot.boundingBox()
  expect(box).not.toBeNull()
  return box!
}

export async function expectNoOverflow(page: Page, dialog: Locator) {
  const controls = dialog.getByTestId("settings-controls")
  const flat = await controls.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
  expect(flat).toBe(true)
  const box = await dialog.boundingBox()
  const vp = page.viewportSize()
  expect(box).not.toBeNull()
  expect(vp).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(-1)
  expect(box!.y).toBeGreaterThanOrEqual(-1)
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp!.width + 1)
  expect(box!.x + box!.width).toBeGreaterThan(0)
}

// Floating-overlay geometry: the real mini poster stays fully inside the
// allowed body area (below the format selector, above the footer), inside
// the viewport, and never overlapping the Save button.
export async function expectFloatContained(panel: Locator, page: Page) {
  const float = panel.getByTestId("settings-preview")
  const media = panel.getByTestId("defaults-preview-media")
  const format = panel.getByTestId("format-target-selector")
  const footer = panel.locator(".settings-dialog-footer")
  const save = panel.getByTestId("settings-save")
  const vp = page.viewportSize()!
  const floatBox = (await float.boundingBox())!
  const mediaBox = (await media.boundingBox())!
  const formatBox = (await format.boundingBox())!
  const footerBox = (await footer.boundingBox())!
  const saveBox = (await save.boundingBox())!
  // Mini poster fully below the format selector and above the footer…
  expect(mediaBox.y).toBeGreaterThanOrEqual(formatBox.y + formatBox.height - 1)
  expect(mediaBox.y + mediaBox.height).toBeLessThanOrEqual(footerBox.y + 1)
  // …fully inside the viewport and inside its own float card…
  expect(mediaBox.x).toBeGreaterThanOrEqual(0)
  expect(mediaBox.x + mediaBox.width).toBeLessThanOrEqual(vp.width + 1)
  expect(mediaBox.y).toBeGreaterThanOrEqual(0)
  expect(mediaBox.y + mediaBox.height).toBeLessThanOrEqual(vp.height + 1)
  expect(mediaBox.x).toBeGreaterThanOrEqual(floatBox.x - 1)
  expect(mediaBox.x + mediaBox.width).toBeLessThanOrEqual(floatBox.x + floatBox.width + 1)
  // …and the whole float (card + toolbar) above the footer, off the Save.
  expect(floatBox.y).toBeGreaterThanOrEqual(0)
  expect(floatBox.y + floatBox.height).toBeLessThanOrEqual(footerBox.y + 1)
  const overlapsSave = !(
    floatBox.x + floatBox.width <= saveBox.x ||
    saveBox.x + saveBox.width <= floatBox.x ||
    floatBox.y + floatBox.height <= saveBox.y ||
    saveBox.y + saveBox.height <= floatBox.y
  )
  expect(overlapsSave).toBe(false)
}
