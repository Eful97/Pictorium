import { expect, type Locator, type Page, type Request } from "@playwright/test"
import { putDefaultsWithRetry } from "./defaults-retry"

// Shared by the specs that drive the settings panel.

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

const GENERAL_PAGES = ["language", "episodes", "rotation", "catalogs", "appearance", "space", "keys", "backup", "security", "status"]

/** Opens one page of the settings, on every screen size. Page ids: src/lib/settings-pages.ts. */
export async function gotoPage(scope: Page | Locator, id: string): Promise<void> {
  const entry = scope.getByTestId(`settings-page-${id}`)
  // Phone: an open general page hides its list.
  const back = scope.getByTestId("settings-shell").getByRole("button", { name: /^(Indietro|Back)/ })
  if (await back.isVisible()) await back.click()
  if (!(await entry.isVisible())) {
    await scope.getByTestId(`settings-section-${GENERAL_PAGES.includes(id) ? "general" : "poster"}`).click()
  }
  await entry.click()
  await expect(scope.getByTestId("settings-body")).toBeVisible()
}

export async function openSettings(page: Page, firstPage = "preset"): Promise<Locator> {
  await page
    .getByRole("button", { name: /Configura tutti i poster|Tutti i poster|Impostazioni|Configure all posters|All posters|Settings/i })
    .filter({ visible: true })
    .first()
    .click({ timeout: 15_000 })
  // By name: the error overlay of Next.js is a dialog too.
  const dialog = page.getByRole("dialog", { name: /^(Impostazioni|Settings)$/ })
  await expect(dialog).toBeVisible({ timeout: 15_000 })
  await gotoPage(dialog, firstPage)
  return dialog
}

/** The one Save of the panel; nothing is written before it. */
export async function saveSettings(scope: Page | Locator): Promise<void> {
  await scope.getByTestId("settings-save").click()
  await expect(scope.getByTestId("settings-save-status")).toContainText(/Sincronizzato/i, { timeout: 15_000 })
}

/** Types an exact value in the field next to a slider. */
export async function typeValue(scope: Locator, label: string, value: string): Promise<void> {
  const field = scope.getByRole("textbox", { name: label, exact: true })
  await field.fill(value)
  await field.press("Enter")
}

export async function waitPreview(dialog: Locator) {
  const image = dialog.getByAltText("Avatar").first()
  await expect(image).toBeVisible({ timeout: 45_000 })
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 45_000 })
    .toBeGreaterThan(0)
}

/** Nothing scrolls sideways and the window stays inside the screen. */
export async function expectNoOverflow(page: Page, dialog: Locator) {
  const body = dialog.getByTestId("settings-body")
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  const box = (await dialog.getByTestId("settings-shell").boundingBox())!
  const vp = page.viewportSize()!
  expect(box.x).toBeGreaterThanOrEqual(-1)
  expect(box.y).toBeGreaterThanOrEqual(-1)
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1)
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1)
}

/** Page of one badge in the title editor. */
export async function openEditorBadge(page: Page, part: string): Promise<Locator> {
  const editor = page.getByTestId("editor-shell")
  await editor.getByTestId("editor-tool-badges").click()
  await editor.getByTestId(`editor-badge-${part}`).click()
  return editor
}
