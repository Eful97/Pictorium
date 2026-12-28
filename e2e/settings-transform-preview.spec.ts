import { test, expect, type Page } from "@playwright/test"
import { gotoPage, openSettings, typeValue } from "./settings-helpers"
import { putDefaultsWithRetry } from "./defaults-retry"

// Settings > Trasforma preview-only (Verticale/Orizzontale).
// Nessuno snapshot: solo trasporto reale (request preview demo) e aspect.
// Le API esterne sono servite dal mock server (playwright.config.ts).

const DEMO_PATH = "/api/poster/movie/19995"

function tryDemoUrl(raw: string): URL | null {
  if (!raw.includes(DEMO_PATH)) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.searchParams.get("preview") !== "1") return null
  // Geometry metadata (`debug=1&netgeo=1`, fetched via fetch() by
  // useNetworkGeometry) returns JSON, not the rendered poster image (loaded
  // via XHR blob, hence resourceType filtering would miss every genuine
  // preview — the debug/netgeo query exclusion is the precise semantic).
  // Counting it as a preview render breaks the no-image-refetch assertions.
  if (u.searchParams.get("netgeo") === "1" || u.searchParams.get("debug") === "1") return null
  return u
}

/** Geometry metadata fetch for the same demo path (JSON, never an image). */
function tryGeometryUrl(raw: string): URL | null {
  if (!raw.includes(DEMO_PATH)) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  return u.searchParams.get("netgeo") === "1" ? u : null
}

interface Seen {
  urls: string[]
  /** resourceType effettivo per ogni riga di urls (parallelo, stessa push). */
  kinds: string[]
  /** Request image sullo stesso path preview (gallery/thumbnail); l'overlap
   * di URL con urls è legittimo e consentito. */
  imageUrls: string[]
  geometryUrls: string[]
}

/** Log di tutte le request preview demo (anche quelle già partite).
 * Il discriminator anti-contaminazione è il resourceType effettivo della
 * request (XHR = dialog preview blob; image = thumbnail gallery/preset;
 * fetch = metadati geometria/API), NON l'unicità URL: main e gallery possono
 * legittimamente chiedere la stessa URL. Le righe predicate (urls) restano
 * solo-XHR; le image sono catturate a parte per la regressione. */
function collectPreviewRequests(page: Page, seen: Seen) {
  page.on("request", (req) => {
    const raw = req.url()
    if (tryDemoUrl(raw)) {
      if (req.resourceType() === "xhr") {
        seen.urls.push(raw)
        seen.kinds.push(req.resourceType())
      } else if (req.resourceType() === "image") {
        seen.imageUrls.push(raw)
      }
      return
    }
    if (tryGeometryUrl(raw)) seen.geometryUrls.push(raw)
  })
}

function findParams(urls: string[], from: number, pred: (u: URL) => boolean): URLSearchParams | null {
  for (const raw of urls.slice(from)) {
    const u = tryDemoUrl(raw)
    if (u && pred(u)) return u.searchParams
  }
  return null
}

/** Qualsiasi request (anche precedente) che soddisfa `pred`. */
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

/**
 * Dopo `action`, attende una NUOVA request che soddisfa `pred`
 * (prova il live update; le request precedenti non contano).
 */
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
      localStorage.setItem("pictorium_profile_id", "e2e-transform")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "")
    } catch {}
  })
}

/**
 * Default server deterministici (merge parziale, pattern di
 * button-interactions.spec.ts): isola dagli altri spec che persistono
 * tuning condiviso nella stessa data-dir. Landscape sostituito in toto
 * (merge shallow), con override diversi dai flat per provare il profilo.
 * networkLogo + follow espliciti: il fetch geometria (netgeo) è gated su di
 * essi e il PUT è merge-only — senza, un networkLogo spento lasciato da uno
 * spec precedente sopprime il fetch per tutto il test (0 request, mai un
 * semplice ritardo).
 */
async function resetServerDefaults(page: Page) {
  await page.goto("/")
  await putDefaultsWithRetry(page, "reset defaults", {
    gradientHeight: 30,
    topBadgeScale: 100,
    qualityBadgeOffsetX: -10,
    qualityBadgeOffsetY: 15,
    networkLogo: true,
    networkLogoFollowTitle: true,
    landscape: {
      gradientHeight: 20,
      topBadgeScale: 120,
      qualityBadgeOffsetX: 7,
      qualityBadgeOffsetY: -7,
    },
  })
  await page.goto("/")
}

test.describe("vertical and horizontal values reach the sample poster", () => {
  test("desktop: horizontal keeps its own values, sliders move the poster, vertical is untouched", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await resetServerDefaults(page)
    const seen: Seen = { urls: [], kinds: [], imageUrls: [], geometryUrls: [] }
    collectPreviewRequests(page, seen)

    // Apro Impostazioni (poi tab Preset): la preview parte subito dai default.
    // Mark delle image pre-apertura: la regressione sotto prova le image
    // gallery emesse dall'apertura stessa.
    const galleryMark = seen.imageUrls.length
    const dialog = await openSettings(page)
    let p = await waitPreview(seen)
    expect(p.get("shape")).toBe("poster")
    expect(p.get("gradHeight")).toBe("30")
    // The ready presets are pictures of their own.
    const gallery = dialog.locator('img[src*="/api/poster/"]')
    await expect.poll(() => gallery.count(), { timeout: 30_000 }).toBeGreaterThan(0)
    await expect
      .poll(
        async () =>
          gallery.evaluateAll((imgs: HTMLImageElement[]) => imgs.filter((im) => im.naturalWidth > 0).length),
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0)

    // Another page of the same poster: the picture is not asked again. The place of
    // the parts is (debug=1&netgeo=1, JSON), on a request of its own.
    const before = seen.urls.length
    await gotoPage(dialog, "image")
    await expect.poll(() => seen.geometryUrls.length, { timeout: 30_000 }).toBeGreaterThan(0)
    expect(seen.urls.length).toBe(before)
    // Regressione: la geometria network è metadata JSON sulla stessa preview
    // (stessi params + debug/netgeo), distinta dal render immagine.
    const geo = new URL(seen.geometryUrls[seen.geometryUrls.length - 1])
    expect(geo.searchParams.get("preview")).toBe("1")
    expect(geo.searchParams.get("debug")).toBe("1")
    expect(geo.searchParams.get("netgeo")).toBe("1")
    expect(geo.searchParams.get("shape")).toBe("poster")
    expect(seen.urls.every((raw) => !new URL(raw).searchParams.has("netgeo"))).toBe(true)
    p = await waitPreview(seen)
    expect(p.get("shape")).toBe("poster")

    // Regressione contaminazione: il discriminator è il resourceType
    // effettivo registrato per ogni request, non l'unicità URL (main e
    // gallery possono legittimamente chiedere la stessa URL). Ogni riga
    // preview è XHR (solo stream dialog); le image sullo stesso path sono
    // osservate a parte dopo l'apertura; la gallery resta montata e
    // renderizzata normalmente (asserita sopra, sul tab Preset che la ospita).
    expect(seen.urls.length).toBeGreaterThan(0)
    expect(seen.kinds.length).toBe(seen.urls.length)
    expect(seen.kinds.every((k) => k === "xhr")).toBe(true)
    expect(seen.imageUrls.length).toBeGreaterThan(galleryMark)

    // Landscape via the single top selector (before the controls): profiled landscape request.
    // The predicate requires the ACTUAL dialog XHR of the new generation
    // (shape=landscape): a pending pre-click portrait XHR settling late must
    // never win as "first new" (stale settle is rejected by the production
    // guards; only the landscape row proves the render followed the edit).
        p = await nextPreview(
      seen,
      async () => {
        await dialog.getByTestId("format-target-landscape").click()
      },
      (u) => u.searchParams.get("shape") === "landscape",
    )
    expect(p.get("shape")).toBe("landscape")
    expect(p.get("gradHeight")).toBe("20")
    expect(p.get("tscale")).toBe("120")
    expect(p.get("qox")).toBe("7")
    expect(p.get("qoy")).toBe("-7")
    // Aspect conforme all'URL.
    const media = dialog.getByTestId("defaults-preview-media")
    await expect(media).toHaveClass(/aspect-video/)

    // Real keys on the slider: 20 → 25.
    const height = dialog.getByRole("slider", { name: "Altezza", exact: true })
    await expect(height).toHaveValue("20")
    await height.focus()
    p = await nextPreview(
      seen,
      async () => {
        for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight")
      },
      (u) => u.searchParams.get("gradHeight") === "25",
    )
    expect(p.get("shape")).toBe("landscape")

    // The exact value of another part: 120 → 125.
    await gotoPage(dialog, "ranking")
    await expect(dialog.getByRole("slider", { name: "Scala", exact: true })).toHaveValue("120")
    p = await nextPreview(seen, () => typeValue(dialog, "Scala", "125"), (u) => u.searchParams.get("tscale") === "125")
    expect(p.get("gradHeight")).toBe("25")

    // Back to Portrait from the single selector: original flats, no mixing
    // (same generation rule: only a poster-shape XHR row counts).
    p = await nextPreview(
      seen,
      async () => {
        await dialog.getByTestId("format-target-portrait").click()
      },
      (u) => u.searchParams.get("shape") === "poster",
    )
    expect(p.get("shape")).toBe("poster")
    expect(p.get("gradHeight")).toBe("30")
    expect(p.get("tscale")).toBe("100")
    // The flats are the ones seeded above (qualityBadgeOffsetX: -10), not the
    // factory -4: the preview must follow the saved default chain, exactly
    // like the Stremio URL does (query > mapping > config > saved defaults).
    expect(p.get("qox")).toBe("-10")
    await expect(media).not.toHaveClass(/aspect-video/)
  })

  test("mobile: Orizzontale → landscape live + aspect, Verticale → flat", async ({ page }) => {
    await seed(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await resetServerDefaults(page)
    const seen: Seen = { urls: [], kinds: [], imageUrls: [], geometryUrls: [] }
    collectPreviewRequests(page, seen)

    const dialog = await openSettings(page)
    let p = await waitPreview(seen)
    expect(p.get("shape")).toBe("poster")

    await gotoPage(dialog, "image")
    // After the switch the test requires the ACTUAL dialog XHR of the new
    // generation (shape=landscape): open→click routinely completes inside
    // the 200ms dialog debounce, so a first-any match would latch the
    // settling pre-click portrait XHR. Post-click thumbnails are landscape
    // (PresetsPanel follows editTargetShape) and image-typed, hence already
    // excluded; the shape predicate is the request-complete gate.
    p = await nextPreview(
      seen,
      async () => {
        await dialog.getByTestId("format-target-landscape").click()
      },
      (u) => u.searchParams.get("shape") === "landscape",
    )
    expect(p.get("shape")).toBe("landscape")
    expect(p.get("gradHeight")).toBe("20")
    expect(p.get("qox")).toBe("7")
    await expect(dialog.getByTestId("defaults-preview-media")).toHaveClass(/aspect-video/)
    const height = dialog.getByRole("slider", { name: "Altezza", exact: true })
    await expect(height).toHaveValue("20")
    await height.focus()
    p = await nextPreview(
      seen,
      async () => {
        for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight")
      },
      (u) => u.searchParams.get("gradHeight") === "25",
    )
    expect(p.get("shape")).toBe("landscape")
    expect(p.get("gradHeight")).toBe("25")

    p = await nextPreview(
      seen,
      async () => {
        await dialog.getByTestId("format-target-portrait").click()
      },
      (u) => u.searchParams.get("shape") === "poster",
    )
    expect(p.get("shape")).toBe("poster")
    expect(p.get("gradHeight")).toBe("30")
    // Regressione: il vincitore è un vero render preview (mai metadata
    // geometria) e nessuna URL geometria è mai finita nel bucket preview.
    expect(p.get("debug")).toBeNull()
    expect(p.get("netgeo")).toBeNull()
    expect(seen.urls.every((raw) => !new URL(raw).searchParams.has("netgeo"))).toBe(true)
    expect(seen.geometryUrls.every((raw) => new URL(raw).searchParams.get("netgeo") === "1")).toBe(true)
  })
})
