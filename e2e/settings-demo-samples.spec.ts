import { test, expect, type Page } from "@playwright/test"
import { gotoPresetTab } from "./settings-tab"
import { putDefaultsWithRetry } from "./defaults-retry"

// Settings defaults preview: title search (Avatar -> TV), click-to-zoom and
// demo-samples badges. Transport-level only (mock TMDB via mock-server +
// page.route on /api/tmdb/search); the poster backend is always the real
// route. No snapshots here: isolated screenshots under artifacts/.

const CASA_PAYLOAD = {
  results: [
    {
      id: 1399,
      media_type: "tv",
      name: "La casa di carta",
      poster_path: "/casa.jpg",
      first_air_date: "2017-05-02",
      vote_average: 8.2,
    },
  ],
  total_results: 1,
  total_pages: 1,
}

interface Seen {
  urls: string[]
}

function isPreviewPoster(raw: string): URL | null {
  if (!/\/api\/poster\/(movie|tv)\//.test(raw)) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  return u.searchParams.get("preview") === "1" ? u : null
}

// The settings dialog mounts TWO poster-request producers on the same
// preview path: the dialog preview (DefaultsPosterPreview, XHR blob) and the
// preset-gallery thumbnails (plain <img>). Recorders must capture the dialog
// stream only: resourceType xhr is the HAR-proven discriminator (thumbnails
// are image, geometry/API fetches are fetch and never match preview=1 XHR
// rows). URL-only matching mixes the streams (proven: Apple thumbnail
// bs=minimal latched as the "before" preview vs dialog bs=shadow).
function collectPreviewRequests(page: Page, seen: Seen) {
  page.on("request", (req) => {
    if (req.resourceType() !== "xhr") return
    if (isPreviewPoster(req.url())) seen.urls.push(req.url())
  })
}

function findParams(urls: string[], from: number, pred: (u: URL) => boolean): URLSearchParams | null {
  for (const raw of urls.slice(from)) {
    const u = isPreviewPoster(raw)
    if (u && pred(u)) return u.searchParams
  }
  return null
}

async function waitPreview(seen: Seen, pred: (u: URL) => boolean = () => true) {
  let out: URLSearchParams | null = null
  await expect
    .poll(
      () => {
        out = findParams(seen.urls, 0, pred)
        return out ? "ok" : null
      },
      { timeout: 30_000 },
    )
    .not.toBeNull()
  return out as unknown as URLSearchParams
}

async function nextPreview(seen: Seen, action: () => Promise<unknown>, pred: (u: URL) => boolean = () => true) {
  const n = seen.urls.length
  await action()
  let out: URLSearchParams | null = null
  await expect
    .poll(
      () => {
        out = findParams(seen.urls, n, pred)
        return out ? "ok" : null
      },
      { timeout: 30_000 },
    )
    .not.toBeNull()
  return out as unknown as URLSearchParams
}

async function seed(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.clear()
      localStorage.setItem("pictorium_profile_id", "e2e-demo-samples")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
    } catch {}
  })
}

/** Deterministic badge toggles ON (isolates from other specs' persisted defaults).
 * Resets the full factory surface (same canonical payload as
 * settings-layout-ux / settings-keyboard / badge-format-defaults specs),
 * not just the Essenziale setters: the Essenziale button persists
 * quickTransformPatch via debounced autosave, so a partial reset would leak
 * state into later tests. */
// resetBadgeToggles: shared test helper in this file (not exported).
// 429 retries live in the shared e2e/defaults-retry helper.
async function resetBadgeToggles(page: Page) {
  await page.goto("/")
  await putDefaultsWithRetry(page, "reset defaults", FACTORY_DEFAULTS)
  await page.goto("/")
}

/** Deterministic factory defaults (canonical values shared with
 * settings-layout-ux / settings-keyboard / badge-format-defaults specs).
 * /api/defaults PUT shallow-merges, so a partial reset cannot delete keys:
 * the Essenziale button persists quickTransformPatch (NATURAL_GRADIENT_DEFAULTS
 * gradientHeight 35 + badgeStyle minimal + ranking off) via debounced autosave,
 * and the old 8-field reset left gradientHeight=35 stored — the next test then
 * rendered pre-hydration gradHeight=30 vs post-reload 35. Full payload keeps
 * every autosaveable key at its factory value; landscape is replaced wholesale
 * so frozen portrait echoes are dropped too. */
const FACTORY_DEFAULTS = {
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

/** Seed without clearing storage (persistence across reload must survive). */
async function seedPersist(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("pictorium_profile_id", "e2e-demo-persist")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
    } catch {}
  })
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: /Impostazioni/i }).click()
  const dialog = page.getByRole("dialog").first()
  await expect(dialog).toBeVisible()
  await gotoPresetTab(dialog)
  return dialog
}

test.describe("Settings demo samples: search, zoom, badges", () => {
  test("initial Avatar preview carries demosamples=1 and shows the notice", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    const dialog = await openSettings(page)
    const p = await waitPreview(seen, (u) => u.pathname.includes("/movie/19995"))
    expect(p.get("preview")).toBe("1")
    expect(p.get("demosamples")).toBe("1")
    expect(p.get("rv")).toBeTruthy()
    const image = dialog.getByAltText("Avatar")
    await expect(image).toBeVisible({ timeout: 45_000 })
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    await expect(dialog.getByText(/dati dimostrativi/)).toBeVisible()
  })

  test("delayed stale search never selects the wrong title", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const dialog = await openSettings(page)
    const search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    await expect(search.getByRole("textbox")).toBeVisible()
    let calls = 0
    await page.route("**/api/tmdb/search**", async (route) => {
      calls += 1
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 900))
        await route.fulfill({ json: CASA_PAYLOAD })
      } else {
        await route.continue()
      }
    })
    const box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    await box.fill("")
    await box.fill("avatar")
    await box.press("Enter")
    await expect(search.getByRole("option", { name: /Avatar/ })).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(1500)
    await expect(search.getByRole("option", { name: /La casa di carta/ })).toHaveCount(0)
  })

  test("selecting a TV title switches path, caption, alt and keeps styles", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    await page.route("**/api/tmdb/search**", async (route) => {
      await route.fulfill({ json: CASA_PAYLOAD })
    })
    const dialog = await openSettings(page)
    const before = await waitPreview(seen, (u) => u.pathname.includes("/movie/19995"))
    const previewBox = page.getByTestId("settings-preview")
    const search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    const box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    await search.getByRole("option", { name: /La casa di carta/ }).click()
    const after = await nextPreview(
      seen,
      async () => {},
      (u) => u.pathname.includes("/api/poster/tv/1399") && u.searchParams.get("demosamples") === "1",
    )
    expect(after.get("preview")).toBe("1")
    expect(after.get("shape")).toBe(before.get("shape"))
    expect(after.get("bs")).toBe(before.get("bs"))
    expect(after.get("rs")).toBe(before.get("rs"))
    await expect(previewBox.getByText("La casa di carta", { exact: true }).first()).toBeVisible()
    const image = previewBox.getByAltText("La casa di carta")
    await expect(image).toBeVisible({ timeout: 45_000 })
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    await page.screenshot({ path: "artifacts/settings-demo-tv.png" })
  })

  test("zoom opens the editor, closes via explicit Close, Escape and backdrop; settings survive", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const dialog = await openSettings(page)
    const previewBox = page.getByTestId("settings-preview")
    const image = previewBox.getByAltText("Avatar")
    await expect(image).toBeVisible({ timeout: 45_000 })
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    const opener = previewBox.getByLabel(/Ingrandisci/)
    const dialogs = page.getByRole("dialog")

    // Open: a second dialog with the enlarged image.
    await opener.click()
    await expect(dialogs).toHaveCount(2)
    const zoom = dialogs.nth(1)
    const zoomed = zoom.getByAltText("Avatar")
    await expect(zoomed).toBeVisible()
    await expect.poll(() => zoomed.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    const zb = (await zoomed.boundingBox())!
    expect(zb.x).toBeGreaterThanOrEqual(0)
    expect(zb.x + zb.width).toBeLessThanOrEqual(1280)
    await page.screenshot({ path: "artifacts/settings-demo-zoom.png" })

    // The enlarged view is the badge EDITOR: pointer interaction on the poster
    // never closes it (no accidental loss of an in-progress gesture). Only the
    // explicit Close control, Escape and the backdrop do.
    await page.mouse.click(zb.x + zb.width / 2, zb.y + zb.height / 2)
    await expect(dialogs).toHaveCount(2)
    await expect(zoom.getByTestId("defaults-preview-zoom-drag-area")).toBeVisible()

    // Explicit Close restores: settings stay open, focus returns to the opener.
    await zoom.getByTestId("defaults-preview-badge-edit-close").click()
    await expect(dialogs).toHaveCount(1)
    await expect(dialog).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toContain("Ingrandisci")

    // Escape closes only the zoom.
    await opener.click()
    await expect(dialogs).toHaveCount(2)
    await page.keyboard.press("Escape")
    await expect(dialogs).toHaveCount(1)
    await expect(dialog).toBeVisible()

    // Backdrop closes only the zoom.
    await opener.click()
    await expect(dialogs).toHaveCount(2)
    await page.mouse.click(12, 12)
    await expect(dialogs).toHaveCount(1)
    await expect(dialog).toBeVisible()
  })

  test("landscape stays in sync after a title switch", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    await page.route("**/api/tmdb/search**", async (route) => {
      await route.fulfill({ json: CASA_PAYLOAD })
    })
    const dialog = await openSettings(page)
    await waitPreview(seen, (u) => u.pathname.includes("/movie/19995"))
    const search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    const box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    await nextPreview(
      seen,
      () => search.getByRole("option", { name: /La casa di carta/ }).click(),
      (u) => u.pathname.includes("/api/poster/tv/1399"),
    )
    await dialog.getByRole("tab", { name: "Trasforma", exact: true }).click()
    const panel = dialog.getByRole("tabpanel", { name: "Trasforma" })
    await expect(panel).toBeVisible()
    const p = await nextPreview(
      seen,
      async () => {
        // Single external edit-target selector (T1): the Trasforma panel no
        // longer owns an inner Orizzontale switch.
        await dialog.getByTestId("format-target-selector").getByText("Orizzontale", { exact: true }).click()
      },
      (u) => u.pathname.includes("/api/poster/tv/1399") && u.searchParams.get("shape") === "landscape",
    )
    expect(p.get("demosamples")).toBe("1")
    await expect(page.getByTestId("settings-preview").locator(".aspect-video")).toBeVisible()
  })

  // Mobile 390px: the preview is the user-authorized floating overlay, which
  // by design has NO search (SettingsPanel mobile branch mounts
  // DefaultsPosterPreview floating: same XHR owner/state/zoom, narrower
  // chrome without header, chip or search). The old compact-toggle
  // assertion addressed a mode that is never mounted at <768px, so it is
  // re-scoped here to the real mobile contract: search UI absent, floating
  // minimize/restore + corner-cycle usable, Save/Close never obstructed
  // (the overlay is corner-snapped inside the dialog body, above the
  // footer), zoom still fits, and the TV demo switch done at desktop width
  // keeps its visual params across the flip. Desktop search coverage stays
  // in the tests above (>=768px textbox + option selection proofs).
  test("mobile 390px: floating preview without search, usable overlay, TV params preserved", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    await page.route("**/api/tmdb/search**", async (route) => {
      await route.fulfill({ json: CASA_PAYLOAD })
    })
    const dialog = await openSettings(page)
    await waitPreview(seen, (u) => u.pathname.includes("/movie/19995"))
    // Desktop width: switch to the TV demo via the search below the poster.
    const search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    const box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    await nextPreview(
      seen,
      // Click DENTRO l'azione: la preview TV è emessa dalla selezione, e un
      // poll from-now con noop dopo il click perderebbe il burst già partito
      // (stesso flaw baseline provato su u4: niente refetch senza edit).
      async () => {
        await search.getByRole("option", { name: /La casa di carta/ }).click()
      },
      (u) => u.pathname.includes("/api/poster/tv/1399") && u.searchParams.get("demosamples") === "1",
    )
    // Flip to mobile: the same mounted preview becomes the floating overlay
    // (prop flip, no unmount, no refetch) and the search UI unmounts.
    await page.setViewportSize({ width: 390, height: 844 })
    const floating = dialog.locator('[data-testid="settings-preview"][data-floating="true"]')
    await expect(floating).toBeVisible()
    await expect(dialog.locator('[data-testid="defaults-preview-title-search"]')).toHaveCount(0)
    // The TV switch params survive the flip (last dialog XHR still tv).
    const lastTv = seen.urls.filter((u) => u.includes("/api/poster/tv/1399")).pop()
    expect(lastTv).toBeTruthy()
    const tvImage = dialog.getByAltText("La casa di carta")
    await expect(tvImage).toBeVisible()
    await expect.poll(() => tvImage.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    const overflowX = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(await overflowX()).toBeLessThanOrEqual(1)
    // Floating minimize/restore keeps the single owner mounted.
    const card = dialog.getByTestId("floating-preview-toggle")
    await card.click()
    await dialog.getByTestId("floating-preview-minimize").click()
    await expect(floating).toHaveAttribute("data-size", "mini")
    await card.click()
    await expect(floating).toHaveAttribute("data-size", "small")
    await card.click()
    await expect(floating).toHaveAttribute("data-size", "large")
    await expect(tvImage).toBeVisible()
    // An arrow key moves the overlay (observable state, no sleep).
    const cornerBefore = await floating.getAttribute("data-corner")
    await card.press("ArrowUp")
    await expect.poll(() => floating.getAttribute("data-corner")).not.toBe(cornerBefore)
    // Save/Back stay reachable: the overlay never covers the footer. On mobile
    // the dialog close is the header Back button ("Indietro", ui.back), not
    // the desktop X ("Chiudi") — the footer holds Save (+Install) only. Save is
    // correctly DISABLED here (staged session, "Nessuna modifica": the TV
    // demo switch is preview-only and must not dirty the draft), so the
    // contract is visibility, not enabledness — the staged-save enable path
    // is covered by specs that actually edit settings.
    await expect(page.getByTestId("settings-save")).toBeVisible()
    await expect(page.getByTestId("settings-save")).toBeDisabled()
    await expect(dialog.getByRole("button", { name: "Indietro" })).toBeVisible()
    // Zoom still fits without overflow or shifts.
    const opener = dialog.getByLabel(/Ingrandisci/)
    await opener.click()
    const dialogs = page.getByRole("dialog")
    await expect(dialogs).toHaveCount(2)
    const zoomed = dialogs.nth(1).getByAltText("La casa di carta")
    await expect(zoomed).toBeVisible()
    await expect.poll(() => zoomed.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    const zb = (await zoomed.boundingBox())!
    expect(zb.x).toBeGreaterThanOrEqual(0)
    expect(zb.x + zb.width).toBeLessThanOrEqual(391)
    await page.screenshot({ path: "artifacts/settings-demo-mobile-zoom.png" })
    // Editor contract: a poster click never closes the enlarged view (it only
    // clears the badge selection); the explicit Close control does. Escape and
    // backdrop are covered by the desktop zoom test above.
    await page.mouse.click(zb.x + zb.width / 2, zb.y + zb.height / 2)
    await expect(dialogs).toHaveCount(2)
    await dialogs.nth(1).getByTestId("defaults-preview-badge-edit-close").click()
    await expect(dialogs).toHaveCount(1)
    expect(await overflowX()).toBeLessThanOrEqual(1)
  })

  test("server samples rank/quality for a title without genuine data, real wins otherwise", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    await page.goto("/")
    const api = (qs: string) =>
      page.request.get(`/api/poster/tv/1399?${qs}&lang=it&api_key=mock-tmdb-key-0000000000`)
    // Sampled: tv/1399 is in no mock chart and has no mock offers.
    const sampled = await api("badges=1&ranking=1&preview=1&demosamples=1&debug=1")
    expect(sampled.status()).toBe(200)
    const s = await sampled.json()
    expect(s.rankings.finalRank).toBe(11)
    expect(s.quality.value).toBe("4K")
    // Ratings are genuinely mocked (MDBList): real average wins, not samples.
    expect(s.vote.average).toBeCloseTo(8.3, 5)
    expect(s.genre.name).toBe("Azione")
    // Actual render differs with samples on (rank pill + quality + network).
    const imgOn = await page.request.get(
      "/api/poster/tv/1399?badges=1&ranking=1&preview=1&demosamples=1&lang=it&api_key=mock-tmdb-key-0000000000",
    )
    const imgOff = await page.request.get(
      "/api/poster/tv/1399?badges=1&ranking=1&preview=1&lang=it&api_key=mock-tmdb-key-0000000000",
    )
    expect(imgOn.status()).toBe(200)
    expect(imgOff.status()).toBe(200)
    expect(Buffer.compare(await imgOn.body(), await imgOff.body())).not.toBe(0)
    // Genuine chart rank wins over the sample on Avatar.
    const avatar = await page.request.get(
      "/api/poster/movie/19995?badges=1&ranking=1&preview=1&demosamples=1&debug=1&lang=it&api_key=mock-tmdb-key-0000000000",
    )
    expect(avatar.status()).toBe(200)
    expect((await avatar.json()).rankings.finalRank).toBe(1)
  })

  test("switching badges off disables those slots even with samples", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    const dialog = await openSettings(page)
    await waitPreview(seen, (u) => u.pathname.includes("/movie/19995"))
    const n = seen.urls.length
    // "Configurazioni rapide" is collapsed by default in the Preset tab.
    const quickLooks = dialog.getByTestId("poster-style-cards-toggle")
    if ((await quickLooks.count()) > 0 && (await quickLooks.first().getAttribute("aria-expanded")) === "false") await quickLooks.first().click()
    // Click inside the action: the preview request leaves ~200ms later and must
    // not slip in before the recorder position is read.
    const p = await nextPreview(
      seen,
      () => dialog.getByRole("button", { name: /Essenziale/ }).click(),
      (u) => u.searchParams.get("ranking") === "0",
    )
    expect(p.get("ranking")).toBe("0")
    expect(seen.urls.length).toBeGreaterThan(n)
    // Server gate: no rank badge data with ranking off, samples or not.
    const debug = await page.request.get(
      "/api/poster/movie/19995?badges=1&ranking=0&preview=1&demosamples=1&debug=1&lang=it&api_key=mock-tmdb-key-0000000000",
    )
    expect(debug.status()).toBe(200)
    expect((await debug.json()).rankings.finalRank).toBeNull()
  })

  test("desktop short height keeps search, results and preview usable", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 700 })
    await resetBadgeToggles(page)
    await page.route("**/api/tmdb/search**", async (route) => {
      await route.fulfill({ json: CASA_PAYLOAD })
    })
    const dialog = await openSettings(page)
    const dlgBox = (await dialog.boundingBox())!
    const search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    const box = search.getByRole("textbox")
    await expect(box).toBeVisible()
    const bb = (await box.boundingBox())!
    expect(bb.y).toBeGreaterThanOrEqual(dlgBox.y)
    expect(bb.y + bb.height).toBeLessThanOrEqual(dlgBox.y + dlgBox.height + 1)
    await box.fill("casa")
    await box.press("Enter")
    const option = search.getByRole("option", { name: /La casa di carta/ })
    // The preview column scrolls internally: reach the result, no footer trap.
    const previewCol = page.getByTestId("settings-preview")
    await previewCol.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(option).toBeVisible({ timeout: 15_000 })
    const ob = (await option.boundingBox())!
    // Result reachable inside the dialog (scrolls instead of clipping).
    expect(ob.y).toBeGreaterThanOrEqual(dlgBox.y)
    expect(ob.y + ob.height).toBeLessThanOrEqual(dlgBox.y + dlgBox.height + 1)
    const previewBox = page.getByTestId("settings-preview")
    await expect(previewBox).toBeVisible()
    const pb = (await previewBox.boundingBox())!
    expect(pb.y).toBeGreaterThanOrEqual(dlgBox.y)
    expect(pb.y + pb.height).toBeLessThanOrEqual(dlgBox.y + dlgBox.height + 1)
  })

  test("selected title persists across close, reopen and reload; reset restores Avatar", async ({ page }) => {
    await seedPersist(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    await page.route("**/api/tmdb/search**", async (route) => {
      await route.fulfill({ json: CASA_PAYLOAD })
    })
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    // Settled arrange-state gate: the preview carries the unified topShade
    // default (ts=50, PosterEditorContext:52) both pre-hydration and after
    // the arranged FACTORY_DEFAULTS topShade (ts=50) is adopted — no
    // first/reopen drift on this axis (bs=shadow both = dialog rows, single
    // param delta). Byte-equality must compare settled rows, not transients
    // — same flaw class as the u4 noop baselines.
    const settledTv = (u: URL) => u.searchParams.get("ts") === "50"
    const tvUrl = (from: number, pred: (u: URL) => boolean = settledTv): Promise<string> => {
      let out: string | null = null
      return expect
        .poll(
          () => {
            out =
              seen.urls
                .slice(from)
                .find((raw) => raw.includes("/api/poster/tv/1399") && pred(new URL(raw))) ?? null
            return out
          },
          { timeout: 30_000 },
        )
        .not.toBeNull()
        .then(() => out as string)
    }

    // Select the tv title: records the exact preview URL.
    let dialog = await openSettings(page)
    let search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    let box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    await search.getByRole("option", { name: /La casa di carta/ }).click()
    const first = await tvUrl(0)

    // Close + reopen: same title, byte-identical preview URL.
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    const mark2 = seen.urls.length
    dialog = await openSettings(page)
    const second = await tvUrl(mark2)
    expect(second).toBe(first)
    await expect(dialog.getByText("La casa di carta", { exact: true }).first()).toBeVisible()

    // Reload: the persisted title is still selected.
    const mark3 = seen.urls.length
    await page.reload()
    dialog = await openSettings(page)
    const third = await tvUrl(mark3)
    expect(third).toBe(first)
    await expect(dialog.getByText("La casa di carta", { exact: true }).first()).toBeVisible()

    // Reset to Avatar: the preference slot is removed.
    search = dialog.locator('[data-testid="defaults-preview-title-search"]')
    box = search.getByRole("textbox")
    await expect(box).toBeVisible()
    await dialog.getByLabel(/Torna ad Avatar/).click()
    let avatarUrl: string | null = null
    const aFrom = seen.urls.length
    await expect
      .poll(
        () => {
          avatarUrl = seen.urls.slice(aFrom).find((u) => u.includes("/api/poster/movie/19995")) ?? null
          return avatarUrl
        },
        { timeout: 30_000 },
      )
      .not.toBeNull()
    expect(avatarUrl).toContain("/api/poster/movie/19995")
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    dialog = await openSettings(page)
    await expect(dialog.getByText("La casa di carta", { exact: true })).toHaveCount(0)
    await expect(dialog.getByText(/Campione dimostrativo/)).toBeVisible()

    // Reload after reset: still Avatar, no stale title.
    await page.reload()
    dialog = await openSettings(page)
    await expect(dialog.getByText(/Campione dimostrativo/)).toBeVisible({ timeout: 30_000 })
    await expect(dialog.getByText("La casa di carta", { exact: true })).toHaveCount(0)
  })
})
