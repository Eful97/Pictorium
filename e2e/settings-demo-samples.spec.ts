import { test, expect, type Locator, type Page } from "@playwright/test"
import { gotoPage, openSettings } from "./settings-helpers"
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

/** The title search is a button until it is needed. */
async function openTitleSearch(dialog: Locator): Promise<Locator> {
  const search = dialog.getByTestId("defaults-preview-title-search")
  const phone = dialog.getByRole("button", { name: "Cambia titolo di prova", exact: true })
  if (!(await search.isVisible())) await phone.click()
  if ((await search.getByRole("textbox").count()) === 0) await search.getByTestId("defaults-preview-search-toggle").click()
  await expect(search.getByRole("textbox")).toBeVisible()
  return search
}

test.describe("Settings demo samples: search, zoom, badges", () => {
  test("initial Avatar preview carries demosamples=1", async ({ page }) => {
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
  })

  test("delayed stale search never selects the wrong title", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetBadgeToggles(page)
    const dialog = await openSettings(page)
    const search = await openTitleSearch(dialog)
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
    const previewBox = page.getByTestId("settings-shell")
    const search = await openTitleSearch(dialog)
    const box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    const after = await nextPreview(
      seen,
      () => search.getByRole("option", { name: /La casa di carta/ }).click(),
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
    const image = dialog.getByAltText("Avatar")
    await expect(image).toBeVisible({ timeout: 45_000 })
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    const opener = dialog.getByRole("button", { name: "Ingrandisci anteprima" }).filter({ visible: true })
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
    const search = await openTitleSearch(dialog)
    const box = search.getByRole("textbox")
    await box.fill("casa")
    await box.press("Enter")
    await nextPreview(
      seen,
      () => search.getByRole("option", { name: /La casa di carta/ }).click(),
      (u) => u.pathname.includes("/api/poster/tv/1399"),
    )
    await gotoPage(dialog, "image")
    const p = await nextPreview(
      seen,
      () => dialog.getByTestId("format-target-landscape").click(),
      (u) => u.pathname.includes("/api/poster/tv/1399") && u.searchParams.get("shape") === "landscape",
    )
    expect(p.get("demosamples")).toBe("1")
    await expect(dialog.getByTestId("defaults-preview-media")).toHaveClass(/aspect-video/)
  })

  test("phone: the title search takes the place of the poster, then gives it back", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await resetBadgeToggles(page)
    const seen: Seen = { urls: [] }
    collectPreviewRequests(page, seen)
    await page.route("**/api/tmdb/search**", async (route) => {
      await route.fulfill({ json: CASA_PAYLOAD })
    })
    const dialog = await openSettings(page)
    await waitPreview(seen, (u) => u.pathname.includes("/movie/19995"))
    const search = await openTitleSearch(dialog)
    await expect(search.getByRole("textbox")).toBeFocused()
    await expect(dialog.getByTestId("defaults-preview-media")).toBeHidden()
    await search.getByRole("textbox").fill("casa")
    await nextPreview(
      seen,
      () => search.getByRole("option", { name: /La casa di carta/ }).click(),
      (u) => u.pathname.includes("/api/poster/tv/1399") && u.searchParams.get("demosamples") === "1",
    )
    const poster = dialog.getByAltText("La casa di carta")
    await expect(poster).toBeVisible({ timeout: 45_000 })
    await expect.poll(() => poster.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    // Another title to look at is not a change to save.
    await expect(dialog.getByTestId("settings-save")).toBeDisabled()

    await dialog.getByRole("button", { name: "Ingrandisci anteprima" }).filter({ visible: true }).click()
    const dialogs = page.getByRole("dialog")
    await expect(dialogs).toHaveCount(2)
    const zoomed = dialogs.nth(1).getByAltText("La casa di carta")
    await expect(zoomed).toBeVisible()
    const box = (await zoomed.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(391)
    await dialogs.nth(1).getByTestId("defaults-preview-badge-edit-close").click()
    await expect(dialogs).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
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
    // Click inside the action: the preview request leaves ~200ms later and must
    // not slip in before the recorder position is read.
    const p = await nextPreview(
      seen,
      () => dialog.getByTestId("ready-preset-essential").click(),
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
    const search = await openTitleSearch(dialog)
    const box = search.getByRole("textbox")
    await expect(box).toBeVisible()
    const bb = (await box.boundingBox())!
    expect(bb.y).toBeGreaterThanOrEqual(dlgBox.y)
    expect(bb.y + bb.height).toBeLessThanOrEqual(dlgBox.y + dlgBox.height + 1)
    await box.fill("casa")
    await box.press("Enter")
    const option = search.getByRole("option", { name: /La casa di carta/ })
    await expect(option).toBeVisible({ timeout: 15_000 })
    const ob = (await option.boundingBox())!
    // Result reachable inside the dialog (scrolls instead of clipping).
    expect(ob.y).toBeGreaterThanOrEqual(dlgBox.y)
    expect(ob.y + ob.height).toBeLessThanOrEqual(dlgBox.y + dlgBox.height + 1)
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
    let search = await openTitleSearch(dialog)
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
    await expect(dialog.getByAltText("La casa di carta")).toBeVisible({ timeout: 45_000 })

    // Reload: the persisted title is still selected.
    const mark3 = seen.urls.length
    await page.reload()
    dialog = await openSettings(page)
    const third = await tvUrl(mark3)
    expect(third).toBe(first)
    await expect(dialog.getByAltText("La casa di carta")).toBeVisible({ timeout: 45_000 })

    // Reset to Avatar: the preference slot is removed.
    search = await openTitleSearch(dialog)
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
    await expect(dialog.getByAltText("La casa di carta")).toHaveCount(0)
    await expect(dialog.getByAltText("Avatar")).toBeVisible({ timeout: 45_000 })

    // Reload after reset: still Avatar, no stale title.
    await page.reload()
    dialog = await openSettings(page)
    await expect(dialog.getByAltText("Avatar")).toBeVisible({ timeout: 45_000 })
    await expect(dialog.getByAltText("La casa di carta")).toHaveCount(0)
  })
})
