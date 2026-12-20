import { test, expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test"
import { writeFile } from "node:fs/promises"
import { withDefaultsRetry } from "./defaults-retry"

// I test poster girano SENZA TMDB_API_KEY: le chiamate esterne (TMDB, immagini,
// JustWatch, Wikidata, IMDb) vengono servite dal mock server locale
// `e2e/mock-server.mjs`, avviato da playwright.config.ts. Per aggiungere nuovi
// mock, aggiungi un handler in quel file (vedi header del mock server).
//
// TOLLERANZE SNAPSHOT (misurate, non a sentimento): i poster sono renderizzati
// server-side e riletti 1:1 dal browser (nessuna scala/interpolazione), quindi
// due run della stessa versione sono byte-identici. Il bound 0.10 NON è una
// proprietà della resa: è la rete che copre baseline disallineati. Misure sul
// repo (confronto coppie `-chromium-linux` / `-chromium-win32`): molte coppie
// storiche sono identiche byte a byte, altre arrivano a ~8.8%
// (poster-full-feature, placcature badge ~6%), e sui 5 golden
// `separate-ratings-scale*` il render corrente dista 4-6% dal baseline. Sono
// baseline STANTII, non varianza OS. Abbassare questi bound senza rigenerare i
// baseline rompe la CI; aggiornarli alla cieca per far passare il test è
// vietato. Follow-up (fuori da questo task): rigenerare i baseline Linux
// revisionati col workflow `Update visual snapshots`, poi scendere a 0.03.
// Le asserzioni NUOVE devono comunque partire da 0.02-0.03, mai 0.10: la
// parità preview/Stremio (e2e/pictorium-parity.spec.ts) usa bound propri,
// molto più stretti, perché confronta due render della stessa build.

const MOVIE_TMDB = 19995 // Avatar (id usato dai dati fittizi del mock server)
const MEDIA_TYPE = "movie"
// Poster path servito dal mock server sotto /t/p/...
const POSTER_PATH = "/mocked/avatar.jpg"

function posterUrl(params: Record<string, string>, mediaType = MEDIA_TYPE, id: number | string = MOVIE_TMDB): string {
  const qs = new URLSearchParams({ ...params, poster: POSTER_PATH, preview: "1" })
  return `/api/poster/${mediaType}/${id}?${qs.toString()}`
}

/**
 * Shared-live-defaults access for the request-only poster tests below, via
 * the existing 429-tolerant retry helper (same rule as every spec's inline
 * PUT/GET: only 429 is retried with the server's Retry-After, anything else
 * throws with status details — a failed arrange/restore never silently
 * becomes a pass).
 */
async function readDefaultsJson(request: APIRequestContext, label: string): Promise<Record<string, unknown>> {
  let out: Record<string, unknown> | undefined
  await withDefaultsRetry(
    async () => {
      const res = await request.get("/api/defaults")
      const text = await res.text()
      if (res.ok()) {
        try {
          out = JSON.parse(text) as Record<string, unknown>
        } catch {
          return { ok: false, status: res.status(), body: text.slice(0, 200), retryAfter: res.headers()["retry-after"] ?? null }
        }
      }
      return { ok: res.ok(), status: res.status(), body: text.slice(0, 200), retryAfter: res.headers()["retry-after"] ?? null }
    },
    { label },
  )
  if (!out) throw new Error(`${label}: empty defaults payload`)
  return out
}

async function writeDefaultsJson(request: APIRequestContext, label: string, payload: Record<string, unknown>): Promise<void> {
  await withDefaultsRetry(
    async () => {
      const res = await request.put("/api/defaults", { data: payload })
      return { ok: res.ok(), status: res.status(), body: (await res.text()).slice(0, 200), retryAfter: res.headers()["retry-after"] ?? null }
    },
    { label },
  )
}

// Helper: render a poster URL in the page and return a locator for the <img>
async function renderPoster(page: Page, posterUrl: string) {
  await page.setViewportSize({ width: 1280, height: 1600 })
  // Navigate first so the relative src resolves against the app origin:
  // `setContent` alone leaves baseURI on about:blank and the /api/poster URL
  // would never load.
  // Use a same-origin document without a React root: hydration of the home
  // page can otherwise replace the isolated poster after setContent.
  await page.goto("/api/health")
  await page.setContent(`
    <html>
      <body style="margin:0;background:#000;display:flex;align-items:flex-start;justify-content:center;">
        <img id="poster" src="${posterUrl}" style="display:block;max-width:100%;height:auto;" />
      </body>
    </html>
  `)
  // Wait for the image to fully load
  await page.waitForFunction(() => {
    const img = document.getElementById("poster") as HTMLImageElement
    return img && img.complete && img.naturalWidth > 0
  }, { timeout: 30_000 })
  return page.locator("#poster")
}

//
// ─── HOME PAGE (no API key needed) ────────────────────────────
//

test("home — full page", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.clear()
      localStorage.setItem("pictorium_profile_id", "e2e")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "")
    } catch {}
  })
  await page.goto("/")
  const logo = page.getByAltText(/Pictorium/)
  const logoFallback = page.getByText(/Pictorium/)
  await expect(logo.or(logoFallback).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
  await page.waitForFunction(() => document.body.scrollHeight > window.innerHeight, { timeout: 30_000 })
  await expect(page).toHaveScreenshot("home-fullpage.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.03,
  })
})

test("home — hero viewport", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.clear()
      localStorage.setItem("pictorium_profile_id", "e2e")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "")
    } catch {}
  })
  await page.goto("/")
  const logo = page.getByAltText(/Pictorium/)
  const logoFallback = page.getByText(/Pictorium/)
  await expect(logo.or(logoFallback).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(page).toHaveScreenshot("home-viewport.png", {
    maxDiffPixelRatio: 0.03,
  })
})

test("home — mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    try {
      localStorage.clear()
      localStorage.setItem("pictorium_profile_id", "e2e")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "")
    } catch {}
  })
  await page.goto("/")
  const logo = page.getByAltText(/Pictorium/)
  const logoFallback = page.getByText(/Pictorium/)
  await expect(logo.or(logoFallback).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(page).toHaveScreenshot("home-mobile.png", {
    maxDiffPixelRatio: 0.03,
  })
})

test("home with key — hero podium and status strip", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      // Podio: la scelta dei 2 film + 1 serie è random a ogni refresh (Fisher–
      // Yates su Math.random) → stub costante per screenshot deterministici.
      Math.random = () => 0
      localStorage.setItem("pictorium_profile_id", "e2e")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
      localStorage.setItem("tmdb_key", "e2e-key")
    } catch {}
  })
  // Congela marquee/bob/pulse: screenshot deterministici
  await page.emulateMedia({ reducedMotion: "reduce" })
  // M21: i poster del podio vengono scaricati via fetch con la chiave in
  // header x-api-key (object URL) — la URL non compare più nell'attributo src.
  // Registriamo le richieste effettive a /api/poster per verificare i titoli.
  const posterRequests: string[] = []
  page.on("request", (req) => {
    if (req.url().includes("/api/poster/")) posterRequests.push(req.url())
  })
  await page.goto("/")
  await page.evaluate(() => window.scrollTo(0, 0))
  // I titoli giusti devono essere STATI RICHIESTI (niente api_key negli URL:
  // la chiave viaggia nell'header x-api-key). Il podio di fallback statico
  // verrebbe sostituito appena il trending arriva; il fetch conferma che il
  // poster reale è in corso.
  await expect.poll(() => posterRequests.map((u) => new URL(u).pathname).some((p) => p.startsWith("/api/poster/movie/"))).toBe(true)
  posterRequests.forEach((u) => expect(u).not.toContain("api_key"))
  // Attende il decode completo delle img del podio reale (src = object URL).
  await page.waitForFunction(() => {
    const imgs = Array.from(document.querySelectorAll(".p-frame img")) as HTMLImageElement[]
    return imgs.length >= 1 && imgs.every((i) => i.complete && i.naturalWidth > 0)
  }, { timeout: 30_000, polling: 500 })
  // La poster wall è il fondale dell'hero: decorativa e dipendente dal
  // caricamento lazy. Non si può mascherare (coprirebbe tutto l'hero): la si
  // nasconde per questo screenshot.
  await page.addStyleTag({ content: ".home-stage-wall { visibility: hidden !important; }" })
  await expect(page).toHaveScreenshot("home-key-hero.png", {
    maxDiffPixelRatio: 0.03,
  })
  // Strip di stato sotto il carosello
  await page.locator('[data-testid="home-status"]').scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  // Poster wall decorativa (lazy e mescolata, varia per run): già nascosta
  // sopra con lo stile `.home-stage-wall`. Questo screenshot verifica la strip
  // di stato, non la wall: niente maschera (coprirebbe il fondale dell'hero).
  await expect(page).toHaveScreenshot("home-key-status.png", {
    maxDiffPixelRatio: 0.03,
  })
})

//
// ─── STATUS PAGE (no API key needed) ──────────────────────────
//

test("status — page renders", async ({ page }) => {
  // Determinismo: la status page renderizza valori live (time in ms, timestamp,
  // stato cache) che variano a ogni run e con lo stato del server E2E riusato
  // (reuseExistingServer locale) — l'altezza full-page cambiava tra i run.
  // Intercettiamo /api/health e /api/cache/status con payload fissi: lo
  // screenshot non dipende più da timing, cache o piattaforma (node/win32).
  await page.route("**/api/health", (route) => route.fulfill({
    json: {
      status: "healthy",
      timestamp: "2026-08-02T12:00:00.000Z",
      tmdb: {
        apiKey: true,
        trending: { ok: true, status: 200, time: 42 },
        search: { ok: true, status: 200, time: 42 },
        popular: { ok: true, status: 200, time: 41 },
        externalIds: { ok: true, status: 200, time: 41 },
      },
      streaming: {
        justwatch: { ok: true, status: 200, time: 142 },
        flixpatrol: { ok: true, status: 200, time: 36 },
      },
      system: { node: "v26.4.0", platform: "win32", env: "development" },
      storage: {
        mode: "file",
        dataDirExists: true, dataDirWritable: true,
        mappingsFileExists: true, dataFileExists: true,
        mappingsReadable: true, mappingsWritable: true,
        defaultsFileExists: true, defaultsReadable: true, defaultsWritable: true,
        mappingCount: 41, mappingsCount: 41,
        lastMappingUpdatedAt: "2026-08-02T12:00:00.000Z",
      },
      // Anime filler provenance: fixed so the status card content never
      // depends on the local filler DB (fail-open row otherwise). `revision`
      // null: the UI does not render the sha256, keeping the shot stable.
      filler: {
        enabled: true,
        source: "remote",
        refreshedAt: "2026-11-09T14:33:18.000Z",
        refreshHours: 24,
        revision: null,
        snapshotDate: "2026-11-08",
        recordCount: 248,
      },
    },
  }))
  await page.route("**/api/cache/status", (route) => route.fulfill({
    json: { totalEntries: 0, taggedEntries: [], untaggedEntries: 0, totalBytes: 0, maxBytes: 157286400, maxEntries: 2000 },
  }))
  await page.goto("/status")
  // Give the health check time to load (it's async with multiple fetches)
  await page.waitForTimeout(3000)
  await expect(page).toHaveScreenshot("status-page.png", {
    fullPage: true,
    maxDiffPixelRatio: 0.05,
  })
})

//
// ─── POSTER API — functional ──────────────────────────────────
//
// Questi test verificano che l'API restituisca immagini valide per varie
// configurazioni di badge/gradiente/blur. Non richiedono chiave TMDB.

test.describe("poster API — functional", () => {

  test("default badge (shadow style) — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "shadow", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
    expect(res.headers()["content-type"]).toMatch(/image\/(?:png|webp|jpeg)/)
  })

  test("explicit fmt=jpeg — jpeg response in any default mode", async ({ request }) => {
    // Sotto default webp è la variante convertita dal canonico webp, sotto
    // PICTORIUM_IMAGE_FORMAT=jpeg è il canonico: il contratto è identico.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", fmt: "jpeg" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    expect(res.headers()["content-type"]).toBe("image/jpeg")
    expect((await res.body()).length).toBeGreaterThan(1000)
  })

  test("explicit fmt=webp — webp response in any default mode", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", fmt: "webp" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    expect(res.headers()["content-type"]).toBe("image/webp")
    expect((await res.body()).length).toBeGreaterThan(1000)
  })

  test("badge style: pill — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "pill", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("badge style: bar — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "bar", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("badge style: colored — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "colored", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("badge style: bordo — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "bordo", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("badge style: vetro — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "vetro", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("badge style: minimal — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "minimal", badges: "1", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("genre selection: gskip=1 differs from historic (Animation skipped in query branch)", async ({ request }) => {
    const base = { genreName: "Animation", genreName2: "Drama", voteAverage: "7.8", badges: "1", ranking: "0" }
    const off = await request.get(posterUrl({ ...base, gskip: "0" }))
    const on = await request.get(posterUrl({ ...base, gskip: "1" }))
    expect(off.ok()).toBeTruthy()
    expect(on.ok()).toBeTruthy()
    // Query branch carries a single genreName string: gskip affects the
    // server-side selection only on details branches, so bytes stay equal
    // here — the case pins that the flag is accepted and never errors.
    expect((await off.body()).length).toBeGreaterThan(1000)
    expect((await on.body()).length).toBeGreaterThan(1000)
  })

  test("second genre: g2=1 with genreName2 renders a different badge (portrait + landscape)", async ({ request }) => {
    const base = { genreName: "Drama", voteAverage: "7.8", badges: "1", ranking: "0" }
    const single = await request.get(posterUrl(base))
    const dual = await request.get(posterUrl({ ...base, genreName2: "History", g2: "1" }))
    expect(single.ok()).toBeTruthy()
    expect(dual.ok()).toBeTruthy()
    expect(Buffer.compare(await single.body(), await dual.body())).not.toBe(0)
    const dualLand = await request.get(posterUrl({ ...base, genreName2: "History", g2: "1", shape: "landscape" }))
    expect(dualLand.ok()).toBeTruthy()
    expect((await dualLand.body()).length).toBeGreaterThan(1000)
  })

  test("badge style: corners — portrait differs from shadow, landscape degrades to shadow", async ({ request }, testInfo) => {
    const base = { genreName: "Drama", genreName2: "History", g2: "1", voteAverage: "8.3", badges: "1", ranking: "0" }
    const corners = await request.get(posterUrl({ ...base, bs: "corners" }))
    const shadow = await request.get(posterUrl({ ...base, bs: "shadow" }))
    expect(corners.ok()).toBeTruthy()
    const cBody = await corners.body()
    expect(cBody.length).toBeGreaterThan(1000)
    expect(Buffer.compare(cBody, await shadow.body())).not.toBe(0)
    await testInfo.attach("corners-portrait", { body: cBody, contentType: "image/png" })
    const landCorners = await request.get(posterUrl({ ...base, bs: "corners", shape: "landscape" }))
    const landShadow = await request.get(posterUrl({ ...base, bs: "shadow", shape: "landscape" }))
    expect(Buffer.compare(await landCorners.body(), await landShadow.body())).toBe(0)
  })

  test("ranking style: pill — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "2", label: "Top 2", rs: "pill" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("ranking style: colored — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "2", label: "Top 2", rs: "colored" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("ranking style: corner — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "4", label: "Top 4", rs: "corner" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("ranking style: number — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "number" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("ranking number differs from corner and default (same rank)", async ({ request }) => {
    // Avatar is #1 in the mock JW chart: the badge uses the trendRank (wins
    // over the query rank, same for all three) — bytes isolate the style.
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3" }
    const numRes = await request.get(posterUrl({ ...base, rs: "number" }))
    expect(numRes.ok()).toBeTruthy()
    const numBuffer = await numRes.body()
    for (const rs of ["corner", "default"]) {
      const res = await request.get(posterUrl({ ...base, rs }))
      expect(res.ok()).toBeTruthy()
      expect(Buffer.compare(numBuffer, await res.body())).not.toBe(0)
    }
  })

  test("pre-release split: past theatrical date renders the In theaters badge, future stays upcoming", async ({ request }) => {
    // Matrix (id 603) is in the mock JW responses with CINEMA-only offers →
    // jwAvailable false (positive proof of no digital availability; unknown
    // null would NOT qualify). With rd inside the 120-day
    // theatrical window pre=1 renders the pre-digital overlay. The PHASE
    // decides the badge: a past theatrical date is already in theaters
    // (centered "In theaters" extra badge, no ribbon), a future date keeps
    // the upcoming release badge. Both differ from the plain poster and from
    // each other. Ribbon stacking geometry stays covered by unit tests
    // (numberSharesComingSoonCorner).
    // rd is relative to today (never rendered): stable detection.
    const past = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10)
    const future = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString().slice(0, 10)
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "number", title: "Matrix" }
    const inTheatersRes = await request.get(posterUrl({ ...base, rd: past, pre: "1" }, "movie", 603))
    expect(inTheatersRes.ok()).toBeTruthy()
    const inTheatersBuffer = await inTheatersRes.body()
    expect(inTheatersBuffer.length).toBeGreaterThan(1000)
    const upcomingRes = await request.get(posterUrl({ ...base, rd: future, pre: "1" }, "movie", 603))
    expect(upcomingRes.ok()).toBeTruthy()
    const upcomingBuffer = await upcomingRes.body()
    const plainRes = await request.get(posterUrl({ ...base, rd: past }, "movie", 603))
    expect(plainRes.ok()).toBeTruthy()
    expect(Buffer.compare(inTheatersBuffer, await plainRes.body())).not.toBe(0)
    // Two phases never alias: the label/geometry differ.
    expect(Buffer.compare(inTheatersBuffer, upcomingBuffer)).not.toBe(0)
    // side=right specchia comunque il badge (stesso switch del nastro).
    const rightRes = await request.get(posterUrl({ ...base, rd: past, pre: "1", side: "right" }, "movie", 603))
    expect(rightRes.ok()).toBeTruthy()
    expect(Buffer.compare(inTheatersBuffer, await rightRes.body())).not.toBe(0)
  })

  test("type icon: ti=1 draws the movie/TV mark in both shapes, ti=0 keeps the plain poster", async ({ request }) => {
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", title: "Avatar" }
    for (const shape of ["poster", "landscape"]) {
      const plain = await (await request.get(posterUrl({ ...base, shape, ti: "0" }))).body()
      const off = await (await request.get(posterUrl({ ...base, shape }))).body()
      const on = await (await request.get(posterUrl({ ...base, shape, ti: "1" }))).body()
      const tv = await (await request.get(posterUrl({ ...base, shape, ti: "1" }, "tv", 1399))).body()
      expect(Buffer.compare(plain, off)).toBe(0)
      expect(Buffer.compare(plain, on)).not.toBe(0)
      expect(Buffer.compare(on, tv)).not.toBe(0)
      if (process.env.TI_DUMP_DIR) {
        const fs = await import("node:fs")
        fs.writeFileSync(`${process.env.TI_DUMP_DIR}/ti-${shape}-movie.png`, on)
        fs.writeFileSync(`${process.env.TI_DUMP_DIR}/ti-${shape}-tv.png`, tv)
      }
    }
  })

  test("type icon: Fresh and Card draw the glyph in their own genre row", async ({ request }) => {
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "number", title: "Avatar" }
    for (const layout of ["fresh", "provider-glass"]) {
      const off = await (await request.get(posterUrl({ ...base, layout, ti: "0" }))).body()
      const on = await (await request.get(posterUrl({ ...base, layout, ti: "1" }))).body()
      expect(Buffer.compare(off, on)).not.toBe(0)
      if (process.env.TI_DUMP_DIR) {
        const fs = await import("node:fs")
        fs.writeFileSync(`${process.env.TI_DUMP_DIR}/ti-${layout}.png`, on)
      }
    }
  })

  test("quality style: knockout with verified Dolby — stacked group differs from formats=none", async ({ request }) => {
    // tt0068646 (The Godfather) is in the local AV specs DB with 4K +
    // dv/atmos: quality tier AND formats are verified data, no override.
    const withDolby = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0068646", qbs: "knockout" })
    const resDolby = await request.get(withDolby)
    expect(resDolby.ok()).toBeTruthy()
    const bufDolby = await resDolby.body()
    expect(bufDolby.length).toBeGreaterThan(1000)
    // formats=none filters every verified format out: lone knockout tag.
    const noFormats = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0068646", qbs: "knockout", formats: "none" })
    const resNone = await request.get(noFormats)
    expect(resNone.ok()).toBeTruthy()
    const bufNone = await resNone.body()
    expect(bufNone.length).toBeGreaterThan(1000)
    // Vertical stack (tier tag on top, Dolby below) vs lone tag: different bytes.
    expect(Buffer.compare(bufDolby, bufNone)).not.toBe(0)
  })

  test("quality style: knockout without Dolby — lone tag differs from standard", async ({ request }) => {
    // Avatar has no AV specs entry: no Dolby possible, tier via override.
    const ko = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K", qbs: "knockout" })
    const resKo = await request.get(ko)
    expect(resKo.ok()).toBeTruthy()
    const bufKo = await resKo.body()
    expect(bufKo.length).toBeGreaterThan(1000)
    const std = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K", qbs: "standard" })
    const resStd = await request.get(std)
    expect(resStd.ok()).toBeTruthy()
    const bufStd = await resStd.body()
    // Knockout tag is never the standard pill.
    expect(Buffer.compare(bufKo, bufStd)).not.toBe(0)
  })

  test("quality style: naked — plate-less tier differs from the standard pill", async ({ request }) => {
    // Avatar has no AV specs entry: tier via override, no A/V marks. `naked`
    // shares the standard text box but removes the satin plate and inverts
    // the ink against the top polarity, so the bytes can never alias standard.
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K" }
    const resNaked = await request.get(posterUrl({ ...base, qbs: "naked" }))
    expect(resNaked.ok()).toBeTruthy()
    const bufNaked = await resNaked.body()
    expect(bufNaked.length).toBeGreaterThan(1000)
    const resStd = await request.get(posterUrl({ ...base, qbs: "standard" }))
    expect(resStd.ok()).toBeTruthy()
    expect(Buffer.compare(bufNaked, await resStd.body())).not.toBe(0)
  })

  test("quality style: naked is tier-only — formats=none still paints the tier", async ({ request }) => {
    // tt0068646 (The Godfather) is verified 4K + dv/atmos in the local AV
    // specs DB: A/V marks keep their own frame under `naked` (tier-only).
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0068646" }
    const resWithFormats = await request.get(posterUrl({ ...base, qbs: "naked" }))
    expect(resWithFormats.ok()).toBeTruthy()
    const bufWithFormats = await resWithFormats.body()
    expect(bufWithFormats.length).toBeGreaterThan(1000)
    // formats=none drops only the A/V marks: the naked tier must stay painted.
    const resNone = await request.get(posterUrl({ ...base, qbs: "naked", formats: "none" }))
    expect(resNone.ok()).toBeTruthy()
    const bufNone = await resNone.body()
    expect(bufNone.length).toBeGreaterThan(1000)
    expect(Buffer.compare(bufWithFormats, bufNone)).not.toBe(0)
    // Same URL with a different tier label renders different bytes: the tier
    // glyphs are genuinely drawn (never an empty box with formats=none).
    const resHd = await request.get(posterUrl({ ...base, quality: "HD", qbs: "naked", formats: "none" }))
    expect(resHd.ok()).toBeTruthy()
    expect(Buffer.compare(bufNone, await resHd.body())).not.toBe(0)
  })

  test("quality style: premium — colored A/V marks on the dark plate, distinct from every style", async ({ request }) => {
    // tt0068646 (The Godfather) is verified 4K + dv/atmos in the local AV
    // specs DB: tier + formats are real data (no override).
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0068646" }
    const premiumRes = await request.get(posterUrl({ ...base, qbs: "premium" }))
    expect(premiumRes.ok()).toBeTruthy()
    const premium = await premiumRes.body()
    expect(premium.length).toBeGreaterThan(1000)
    // Additive style: never a byte-alias of an existing quality style.
    for (const qbs of ["standard", "mono", "color", "knockout"] as const) {
      const res = await request.get(posterUrl({ ...base, qbs }))
      expect(res.ok(), qbs).toBeTruthy()
      expect(Buffer.compare(premium, await res.body()), qbs).not.toBe(0)
    }
  })

  test("quality style: premium without Dolby — lone premium tier stays valid", async ({ request }) => {
    // Avatar has no AV specs entry: tier only (color asset on the premium style).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K", qbs: "premium" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    expect((await res.body()).length).toBeGreaterThan(1000)
  })

  test("ranking corner + quality knockout together — valid image", async ({ request }) => {
    // Opposite corners, no overlap: top-left rank pill, top-right quality.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "4", label: "Top 4", rs: "corner", quality: "4K", qbs: "knockout" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("ranking badge (removed bar style degrades to default) — valid image", async ({ request }) => {
    // Stile "bar" rimosso: ?rs=bar degrada a default senza 400.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "bar" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("extra badge (custom text) — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Oscar 2024" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("extra corner: new season — valid image", async ({ request }) => {
    // No rank number: the extra label takes the corner anchor (top-left).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Nuova stagione S2", rs: "corner" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("extra corner: returning series — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Serie in corso", rs: "corner" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("extra corner differs from extra default (same label)", async ({ request }) => {
    const corner = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Nuova stagione S2", rs: "corner" })
    const def = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Nuova stagione S2", rs: "default" })
    const resCorner = await request.get(corner)
    const resDef = await request.get(def)
    expect(resCorner.ok()).toBeTruthy()
    expect(resDef.ok()).toBeTruthy()
    expect(Buffer.compare(await resCorner.body(), await resDef.body())).not.toBe(0)
  })

  test("gradient height — valid image", async ({ request }) => {
    // gradColor/gradOpacity/gradDir non sono più letti dal server (parametri
    // morti rimossi dai test): l'unico parametro gradiente attivo è gradHeight.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", gradHeight: "30" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("blur enabled — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", blur: "8", bf: "60", bd: "40" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("top shade (ts) — default 50, off needs explicit ts=0", async ({ request }, testInfo) => {
    // Default 50: omitted and explicit ts=50 render byte-identical; ts=0 (off) differs.
    // A stored ts=80 stays a valid stronger shade, byte-different from both 50 and 0 (stored value preserved, not automigrated).
    // Isolation (serial-run proven 235/236): an omitted ts resolves the shared
    // live /api/defaults topShade (poster-config chain query > mapping >
    // config > esd > 50), so inheriting a foreign topShade from the
    // badge-format-defaults FACTORY_RESTORE would render "omitted" as that
    // value and fail the 50 identity below. Arrange the 50 precondition
    // explicitly and restore the previously stored value afterwards — no
    // production-code change, no factory flips, no assertion weakening.
    const original = await readDefaultsJson(request, "ts-shade: read original defaults")
    const hadTopShade = "topShade" in original
    const originalTopShade = original.topShade
    try {
      await writeDefaultsJson(request, "ts-shade: arrange topShade 50", { topShade: 50 })
      const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" }
    const defRes = await request.get(posterUrl(base))
    expect(defRes.ok()).toBeTruthy()
    const defBuffer = await defRes.body()
    expect(defBuffer.length).toBeGreaterThan(1000)
    const fiftyRes = await request.get(posterUrl({ ...base, ts: "50" }))
    expect(fiftyRes.ok()).toBeTruthy()
    const fiftyBuffer = await fiftyRes.body()
    expect(fiftyBuffer.length).toBeGreaterThan(1000)
    expect(Buffer.compare(defBuffer, fiftyBuffer)).toBe(0)
    const offRes = await request.get(posterUrl({ ...base, ts: "0" }))
    expect(offRes.ok()).toBeTruthy()
    const offBuffer = await offRes.body()
    expect(offBuffer.length).toBeGreaterThan(1000)
    expect(Buffer.compare(defBuffer, offBuffer)).not.toBe(0)
    const eightyRes = await request.get(posterUrl({ ...base, ts: "80" }))
    expect(eightyRes.ok()).toBeTruthy()
    const eightyBuffer = await eightyRes.body()
    expect(eightyBuffer.length).toBeGreaterThan(1000)
    expect(Buffer.compare(eightyBuffer, fiftyBuffer)).not.toBe(0)
    expect(Buffer.compare(eightyBuffer, offBuffer)).not.toBe(0)
    const eightyRepeatRes = await request.get(posterUrl({ ...base, ts: "80" }))
    expect(eightyRepeatRes.ok()).toBeTruthy()
    expect(Buffer.compare(eightyBuffer, await eightyRepeatRes.body())).toBe(0)
    // Live-default semantics (isolation proof, same byte comparison, no
    // tolerance): with 80 stored, omitted tracks the stored value — this is
    // the serial-run state the arrange above neutralizes.
    await writeDefaultsJson(request, "ts-shade: arrange topShade 80 (isolation proof)", { topShade: 80 })
    const storedRes = await request.get(posterUrl(base))
    expect(storedRes.ok()).toBeTruthy()
    const storedBuffer = await storedRes.body()
    expect(storedBuffer.length).toBeGreaterThan(1000)
    expect(Buffer.compare(storedBuffer, eightyBuffer)).toBe(0)
    expect(Buffer.compare(storedBuffer, fiftyBuffer)).not.toBe(0)
    const attachPng = async (info: TestInfo, name: string, body: Buffer, contentType: string) => {
      const file = info.outputPath(name)
      await writeFile(file, body)
      await info.attach(name, { path: file, contentType })
    }
    await attachPng(testInfo, "ts-omitted-default50.png", defBuffer, defRes.headers()["content-type"] ?? "image/png")
    await attachPng(testInfo, "ts-explicit50.png", fiftyBuffer, fiftyRes.headers()["content-type"] ?? "image/png")
    await attachPng(testInfo, "ts-explicit80-stored.png", eightyBuffer, eightyRes.headers()["content-type"] ?? "image/png")
    await attachPng(testInfo, "ts-off-explicit0.png", offBuffer, offRes.headers()["content-type"] ?? "image/png")
    } finally {
      // Restore the pre-test stored value so later specs inherit exactly what
      // this test found. The PUT merge cannot delete keys: when topShade was
      // absent, the 50 arrange is semantically identical to the hardcoded
      // fallback, so it is safely left (re-asserted) in place.
      await writeDefaultsJson(request, "ts-shade: restore original defaults", { topShade: (hadTopShade ? originalTopShade : 50) as number })
    }
    const restored = await readDefaultsJson(request, "ts-shade: verify restore")
    expect(restored.topShade).toBe(hadTopShade ? originalTopShade : 50)
  })

  test("top shade height (tsh) — default 25, 0 disables like ts=0", async ({ request }, testInfo) => {
    // Default 25: omitted and explicit tsh=25 render byte-identical; a custom
    // height (e.g. 60) differs from both; tsh=0 paints nothing so it renders
    // byte-identical to ts=0 (both skip the composite) — the documented
    // "0 disables the upper shadow" contract for the height axis.
    // Same isolation discipline as the ts test above: arrange the 50×25
    // precondition explicitly (omitted inherits live /api/defaults) and
    // restore afterwards.
    const original = await readDefaultsJson(request, "tsh-height: read original defaults")
    const hadTopShade = "topShade" in original
    const originalTopShade = original.topShade
    const hadTopShadeHeight = "topShadeHeight" in original
    const originalTopShadeHeight = original.topShadeHeight
    try {
      await writeDefaultsJson(request, "tsh-height: arrange topShade 50 + height 25", { topShade: 50, topShadeHeight: 25 })
      const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" }
      const defRes = await request.get(posterUrl(base))
      expect(defRes.ok()).toBeTruthy()
      const defBuffer = await defRes.body()
      expect(defBuffer.length).toBeGreaterThan(1000)
      const explicitRes = await request.get(posterUrl({ ...base, ts: "50", tsh: "25" }))
      expect(explicitRes.ok()).toBeTruthy()
      expect(Buffer.compare(defBuffer, await explicitRes.body())).toBe(0)
      const tallRes = await request.get(posterUrl({ ...base, tsh: "60" }))
      expect(tallRes.ok()).toBeTruthy()
      const tallBuffer = await tallRes.body()
      expect(tallBuffer.length).toBeGreaterThan(1000)
      expect(Buffer.compare(defBuffer, tallBuffer)).not.toBe(0)
      const offStrengthRes = await request.get(posterUrl({ ...base, ts: "0" }))
      expect(offStrengthRes.ok()).toBeTruthy()
      const offStrengthBuffer = await offStrengthRes.body()
      const offHeightRes = await request.get(posterUrl({ ...base, tsh: "0" }))
      expect(offHeightRes.ok()).toBeTruthy()
      expect(Buffer.compare(offStrengthBuffer, await offHeightRes.body())).toBe(0)
      expect(Buffer.compare(defBuffer, offStrengthBuffer)).not.toBe(0)
      // Live-default semantics: with 60 stored, omitted tracks the stored value.
      await writeDefaultsJson(request, "tsh-height: arrange height 60 (isolation proof)", { topShadeHeight: 60 })
      const storedRes = await request.get(posterUrl(base))
      expect(storedRes.ok()).toBeTruthy()
      expect(Buffer.compare(tallBuffer, await storedRes.body())).toBe(0)
      const attachPng = async (info: TestInfo, name: string, body: Buffer, contentType: string) => {
        const file = info.outputPath(name)
        await writeFile(file, body)
        await info.attach(name, { path: file, contentType })
      }
      await attachPng(testInfo, "tsh-omitted-default25.png", defBuffer, defRes.headers()["content-type"] ?? "image/png")
      await attachPng(testInfo, "tsh-explicit60.png", tallBuffer, tallRes.headers()["content-type"] ?? "image/png")
    } finally {
      // Restore the pre-test stored values. The PUT merge cannot delete keys:
      // when a key was absent, re-asserting the hardcoded fallback is
      // semantically identical (same render as the fallback chain).
      await writeDefaultsJson(request, "tsh-height: restore original defaults", {
        topShade: (hadTopShade ? originalTopShade : 50) as number,
        topShadeHeight: (hadTopShadeHeight ? originalTopShadeHeight : 25) as number,
      })
    }
    const restored = await readDefaultsJson(request, "tsh-height: verify restore")
    expect(restored.topShade).toBe(hadTopShade ? originalTopShade : 50)
    expect(restored.topShadeHeight).toBe(hadTopShadeHeight ? originalTopShadeHeight : 25)
  })

  test("all badges off (clean poster) — valid image", async ({ request }) => {
    const url = posterUrl({ badges: "0", ranking: "0" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("badge font (bfont) — invalid falls back to inter byte-identical", async ({ request }) => {
    // Parametro assente o non valido → Inter: gli URL esistenti non cambiano.
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" }
    const defRes = await request.get(posterUrl(base))
    expect(defRes.ok()).toBeTruthy()
    const defBuffer = await defRes.body()
    expect(defBuffer.length).toBeGreaterThan(1000)
    const badRes = await request.get(posterUrl({ ...base, bfont: "bebas" }))
    expect(badRes.ok()).toBeTruthy()
    expect(Buffer.compare(defBuffer, await badRes.body())).toBe(0)
  })

  test("badge font barlow-condensed / oswald — valid images, different bytes", async ({ request }) => {
    // Font diversi non condividono bitmap: i byte devono differire da Inter.
    const base = { genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" }
    const defBuffer = await (await request.get(posterUrl(base))).body()
    for (const bfont of ["barlow-condensed", "oswald"]) {
      const res = await request.get(posterUrl({ ...base, bfont }))
      expect(res.ok()).toBeTruthy()
      const buffer = await res.body()
      expect(buffer.length).toBeGreaterThan(1000)
      expect(Buffer.compare(defBuffer, buffer)).not.toBe(0)
    }
  })

  test("full config — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "8.0", badges: "1", ranking: "1", rank: "5", label: "Top 5", bs: "pill", rs: "pill", gradHeight: "25", blur: "5", bf: "50", bd: "30" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("stremio mode (right ribbon) — quality badge left — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", rs: "netflix", side: "right", quality: "4K" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("separate ratings (sep=1) — column replaces average — valid image", async ({ request }) => {
    // Colonna separati: imdbId in query → aggregated dal mock MDBList, media ★
    // sostituita dalla colonna a destra (mai sommate). I byte devono differire
    // dalla media: altrimenti lo stack non è stato renderizzato (fallback).
    const sepUrl = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes" })
    const avgUrl = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", rsrc: "imdb,tmdb,tomatoes" })
    const sepRes = await request.get(sepUrl)
    expect(sepRes.ok()).toBeTruthy()
    const sepBuffer = await sepRes.body()
    expect(sepBuffer.length).toBeGreaterThan(1000)
    const avgRes = await request.get(avgUrl)
    expect(avgRes.ok()).toBeTruthy()
    const avgBuffer = await avgRes.body()
    expect(Buffer.compare(sepBuffer, avgBuffer)).not.toBe(0)
  })

  test("separate ratings off by default — average kept — valid image", async ({ request }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", rsrc: "imdb,tmdb,tomatoes" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("separate ratings (sep=1) — five providers column — valid image", async ({ request }) => {
    // Smoke check only: the five-source and three-source requests both render
    // valid posters with different bytes. Different bytes alone do not prove
    // all five pills are drawn — the five-pill layout is covered by unit
    // geometry in separate-ratings-cap5.test.ts. This guards the end-to-end
    // path (route → aggregation → column) for the five-source request.
    const fiveUrl = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes,popcorntime,metacritic" })
    const threeUrl = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes" })
    const fiveRes = await request.get(fiveUrl)
    expect(fiveRes.ok()).toBeTruthy()
    const fiveBuffer = await fiveRes.body()
    expect(fiveBuffer.length).toBeGreaterThan(1000)
    const threeRes = await request.get(threeUrl)
    expect(threeRes.ok()).toBeTruthy()
    const threeBuffer = await threeRes.body()
    expect(Buffer.compare(fiveBuffer, threeBuffer)).not.toBe(0)
  })

  test("anime ratings (anilist+kitsu) — aggregated + separate column — valid image", async ({ request }) => {
    // imdbId anime in query → snapshot locale mappa tt0388629 (unico:
    // anilist 21/kitsu 12, zero /mappings), voti AniList/Kitsu dal mock,
    // colonna separati renderizzata (byte diversi dalla media ★ sola).
    const sepUrl = posterUrl({ genreName: "Animation", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0388629", sep: "1", rsrc: "anilist,kitsu" })
    const avgUrl = posterUrl({ genreName: "Animation", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0388629", rsrc: "anilist,kitsu" })
    const sepRes = await request.get(sepUrl)
    expect(sepRes.ok()).toBeTruthy()
    const sepBuffer = await sepRes.body()
    expect(sepBuffer.length).toBeGreaterThan(1000)
    const avgRes = await request.get(avgUrl)
    expect(avgRes.ok()).toBeTruthy()
    const avgBuffer = await avgRes.body()
    expect(Buffer.compare(sepBuffer, avgBuffer)).not.toBe(0)
  })

  test("anime ratings on non-anime — graceful miss — valid image", async ({ request }) => {
    // tt0133093 non è mappato dal mock AniZip (404) → fallback media, mai 500.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "anilist,kitsu" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const buffer = await res.body()
    expect(buffer.length).toBeGreaterThan(1000)
  })

  test("cinemeta imdb fallback (no mdblist imdb) — separate column — valid image", async ({ request }) => {
    // tt0000001: il mock MDBList non ha imdb → Cinemeta riempie 8.4, la colonna
    // separati rende (byte diversi dalla media ★ sola). Senza fallback la
    // colonna sarebbe vuota e i byte identici.
    const sepUrl = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0000001", sep: "1", rsrc: "imdb" })
    const avgUrl = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0000001", rsrc: "imdb" })
    const sepRes = await request.get(sepUrl)
    expect(sepRes.ok()).toBeTruthy()
    const sepBuffer = await sepRes.body()
    expect(sepBuffer.length).toBeGreaterThan(1000)
    const avgRes = await request.get(avgUrl)
    expect(avgRes.ok()).toBeTruthy()
    const avgBuffer = await avgRes.body()
    expect(Buffer.compare(sepBuffer, avgBuffer)).not.toBe(0)
  })

  test("landscape shape — 16:9 image rendered from backdrop", async ({ page }) => {
    // ?shape=landscape usa lo sfondo TMDB come base invece del poster
    // verticale: l'immagine risultante è 768×432.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    const size = await poster.evaluate((img: HTMLImageElement) => ({ w: img.naturalWidth, h: img.naturalHeight }))
    expect(size).toEqual({ w: 768, h: 432 })
  })

  test("landscape shape without backdrop — pillarbox fallback, valid image", async ({ page }) => {
    // Senza sfondo TMDB la base diventa pillarbox dal poster: mai 404,
    // nessun riquadro rotto su Stremio. Dimensioni sempre 768×432.
    const url = posterUrl({ shape: "landscape", badges: "0", ranking: "0" })
    const poster = await renderPoster(page, url)
    const size = await poster.evaluate((img: HTMLImageElement) => ({ w: img.naturalWidth, h: img.naturalHeight }))
    expect(size).toEqual({ w: 768, h: 432 })
  })
})

//
// ─── POSTER API — visual regression ───────────────────────────
//
// Questi test rendono il poster in pagina e confrontano gli screenshot per
// intercettare regressioni visive nel rendering di badge, gradiente, blur e
// composizione. Deterministici grazie al mock server.

test.describe("poster API — visual regression", () => {

  test("default badge (shadow style) — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "shadow", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-default-shadow.png", { maxDiffPixelRatio: 0.10 })
  })

  test("pill badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "pill", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-pill.png", { maxDiffPixelRatio: 0.10 })
  })

  test("bar badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "bar", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-bar.png", { maxDiffPixelRatio: 0.10 })
  })

  test("colored badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "colored", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-colored.png", { maxDiffPixelRatio: 0.10 })
  })

  test("bordo badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "bordo", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-bordo.png", { maxDiffPixelRatio: 0.10 })
  })

  test("vetro badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "vetro", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-vetro.png", { maxDiffPixelRatio: 0.10 })
  })

  test("minimal badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", bs: "minimal", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-minimal.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking pill — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "pill" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-pill.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking colored — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "colored" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-colored.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking default — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "default" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-default.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking corner — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "4", label: "Today", rs: "corner" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-corner.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking number — screenshot", async ({ page }) => {
    // Avatar is #1 in the mock JW chart: the numeral shows the trendRank
    // (not the query rank). The 20th Century network mark from the mocks stays
    // in the corner: it used to sit above the pill and now sits below the
    // numeral (corner-shared collision stacking).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "1", label: "Today", rs: "number" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-number.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking number two digits + quality — screenshot", async ({ page }) => {
    // Matrix is off-chart: the explicit two-digit rank applies (details stay
    // the Avatar fixture — the mock ignores the id — like the netflix test).
    // 4K quality badge via override in the opposite corner (no overlap).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "12", label: "Today", rs: "number", quality: "4K" }, "movie", 603)
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-number-quality.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking number right side + quality — screenshot", async ({ page }) => {
    // side=right mirrors the numeral into the top-right corner (same switch
    // as the ribbon, without ribbon). The 4K quality badge translociates left
    // below the network mark instead of overlapping the bare digits.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Today", rs: "number", side: "right", quality: "4K" }, "movie", 603)
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-number-right.png", { maxDiffPixelRatio: 0.10 })
  })

  test("ranking corner + quality knockout — screenshot", async ({ page }) => {
    // Verified Dolby fixture (tt0068646: 4K + dv/atmos in the AV specs DB),
    // so the baseline shows the real vertical stack (baseline lands at the final visual gate).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "4", label: "Today", rs: "corner", imdbId: "tt0068646", qbs: "knockout" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-corner-quality-knockout.png", { maxDiffPixelRatio: 0.10 })
  })

  test("quality knockout without Dolby (formats=none) — screenshot", async ({ page }) => {
    // Same verified title with every format filtered out: lone knockout tag,
    // proving the cutout without the Dolby stack.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0068646", qbs: "knockout", formats: "none" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-quality-knockout-none.png", { maxDiffPixelRatio: 0.10 })
  })

  test("anime ranking (netflix ribbon) — screenshot", async ({ page }) => {
    // media_type=tv + id 19995 (Avatar) nella MDBList anime mockata → animeRankResult=1.
    // Il mock MDBList anime (mock-server.mjs) mette Avatar in posizione #1.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rs: "netflix" }, "tv", 19995)
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-anime.png", { maxDiffPixelRatio: 0.10 })
  })

  test("movie ranking (netflix ribbon) with period subtitle — screenshot", async ({ page }) => {
    // id 603 (Matrix, non anime) + rank=3 esplicito → trendRank: il nastro
    // mostra TOP, numero e periodo ("Oggi"), non la label per media type.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", rs: "netflix" }, "movie", 603)
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-ranking-netflix.png", { maxDiffPixelRatio: 0.10 })
  })

  test("extra badge — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Oscar 2024" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-extra.png", { maxDiffPixelRatio: 0.10 })
  })

  test("extra corner new season — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Nuova stagione S2", rs: "corner" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-extra-corner-new-season.png", { maxDiffPixelRatio: 0.10 })
  })

  test("extra corner returning series — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Serie in corso", rs: "corner" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-extra-corner-returning.png", { maxDiffPixelRatio: 0.10 })
  })

  test("gradient height — screenshot", async ({ page }) => {
    // Renamed: gradDir è un parametro morto (il server legge solo gradHeight),
    // quindi il test verifica l'altezza del gradiente, non la direzione.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", gradHeight: "30" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-gradient-height.png", { maxDiffPixelRatio: 0.10 })
  })

  test("blur enabled — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", blur: "8", bf: "60", bd: "40" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-blur.png", { maxDiffPixelRatio: 0.10 })
  })

  test("clean poster (no badges) — screenshot", async ({ page }) => {
    const url = posterUrl({ badges: "0", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-clean.png", { maxDiffPixelRatio: 0.10 })
  })

  test("full feature poster — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "8.0", badges: "1", ranking: "1", rank: "5", label: "Top 5", bs: "pill", rs: "pill", gradHeight: "25", blur: "5", bf: "50", bd: "30" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-full-feature.png", { maxDiffPixelRatio: 0.10 })
  })

  test("stremio mode (right ribbon) — quality badge left — screenshot", async ({ page }) => {
    // Nastro Netflix a destra (side=right, Stremio): il badge qualità va a
    // sinistra invece che accanto al nastro.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", rs: "netflix", side: "right", quality: "4K" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-quality-stremio-left.png", { maxDiffPixelRatio: 0.10 })
  })

  test("landscape shape — screenshot", async ({ page }) => {
    // Formato orizzontale 16:9 da sfondo TMDB (stile Nuvio): base backdrop +
    // logo/badge adattati al canvas landscape.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-landscape.png", { maxDiffPixelRatio: 0.10 })
  })

  test("landscape shape with rank badge — screenshot", async ({ page }) => {
    // Il badge superiore centrale in landscape è reso al 120% (topBadgePw).
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "pill" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-landscape-rank.png", { maxDiffPixelRatio: 0.10 })
  })

  test("landscape corner rank with title logo — screenshot", async ({ page }) => {
    // Stile corner in 16:9 col logo titolo (default di formato): la pill
    // corner resta all'angolo e il mark network (20th Century Studios dai
    // mock, asset built-in) sta sopra la zona titolo invece che in alto a
    // sinistra. Il centraggio esatto sul box titolo è coperto dai pixel-test
    // `landscape-corner-network` (col mock il logo è invisibile: stessa art
    // del backdrop). NOTA: `align=center` in query non sposta nulla in e2e
    // (da indagare nel plumbing preview/queryPoster) — non forzato qui.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", logo: "/mocked/logo.png", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "corner" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-landscape-corner-title.png", { maxDiffPixelRatio: 0.10 })
  })

  test("landscape corner extra with title, Cinematic Left — screenshot", async ({ page }) => {
    // Extra corner + titolo a sinistra: il mark network segue il centro del
    // titolo, non l'angolo né il centro canvas.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", logo: "/mocked/logo.png", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Nuova stagione S2", rs: "corner", align: "left" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-landscape-corner-title-left.png", { maxDiffPixelRatio: 0.10 })
  })

  test("colored + corner on explicit teal accent — white text priority — screenshot", async ({ page }) => {
    // Tinta Tuner ~#4a9daa via override pubblico `ac` (deterministico, nessun
    // hardcode di produzione): su questo teal il bianco resta leggibile
    // (3.1:1, testi large/bold) e vince sul nero — pill corner e badge
    // colored mostrano testo bianco.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "4", label: "Oggi", bs: "colored", rs: "corner", ac: "#4a9daa" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-corner-teal-white-text.png", { maxDiffPixelRatio: 0.10 })
  })

  test("landscape bakes the logo, genre badge bottom-right - screenshot", async ({ page }) => {
    // Layout landscape con logo baked-in (coi vincoli 16:9) e badge genere
    // a destra: il logo passato via query finisce nel composite.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", logo: "/mocked/logo.png", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-landscape-logo.png", { maxDiffPixelRatio: 0.10 })
  })

  test("separate ratings column (3 providers) — screenshot", async ({ page }) => {
    // Colonna a destra con logo sopra / punteggio sotto (IMDb 8.7, TMDB 7.9,
    // 88%), badge genere senza segmento ★. Soglia 0.02 (non 0.10): il mock è
    // deterministico e un flip di scala/polarità muove il 7-12% dei pixel —
    // con 0.10 passerebbe inosservato (mai allentare). gradHeight/bf espliciti
    // ai code default portrait (30/50) e quality offsets factory espliciti
    // (-4/+6): come nel test landscape, i default salvati da altri spec non
    // devono poter spostare il render (uno spec precedente lascia -10/+15 e
    // trasla l'intero stack qualit��). Formati attesi dai local
    // specs di tt0133093 (4K/dv/atmos/hdr): la riga HDR spinge lo stack in
    // basso; tier tag 1.0fs + riga genere a segmenti (geometrie intenzionali).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", quality: "4K", gradHeight: "30", bf: "50", qox: "-4", qoy: "6" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings.png", { maxDiffPixelRatio: 0.02 })
  })

  test("auto wordmark from title without TMDB logo — screenshot", async ({ page }) => {
    // Senza poster= esplicito e senza loghi TMDB (il mock non ne serve), il
    // renderer deriva il wordmark dal titolo (Avatar) sulla base clean.
    // Soglia 0.02 come gli altri poster deterministici (mai allentare).
    const qs = new URLSearchParams({ genreName: "Action", preview: "1" })
    const url = `/api/poster/movie/19995?${qs.toString()}`
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-auto-wordmark.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings without quality badge (stack rises) — screenshot", async ({ page }) => {
    // Senza badge qualità lo stack parte dall'alto invece che sotto il 4K.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bq: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-noquality.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings column in landscape (average replaced) — screenshot", async ({ page }) => {
    // La colonna segue il badge qualità anche in 16:9 (il badge genere
    // nasconde il segmento ★ come in portrait). gradHeight/bf espliciti ai
    // code default landscape (20/70): i default salvati (echo di fabbrica
    // 30/50 via autosave) li adombrerebbero altrimenti in modo
    // stato-dipendente (stesso motivo dei baseline aggiornati in P4). Come il
    // portrait: formati locali tt0133093 (4K/dv/atmos/hdr) + tier 1.0fs +
    // riga genere a segmenti.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", gradHeight: "20", bf: "70" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-landscape.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings scale 150 portrait, quality on — screenshot", async ({ page }) => {
    // Scala dedicata: stessi 3 provider del baseline a100, colonna ingrandita
    // nativa (font + loghi), ancore invariate.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", quality: "4K", sepscale: "150" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-scale150.png", { maxDiffPixelRatio: 0.10 })
  })

  test("separate ratings scale 200 max, no quality, ribbon right — screenshot", async ({ page }) => {
    // Caso limite: scala max con 3 pill, senza badge qualità (stack in alto
    // a sinistra del nastro a destra) — verifica visiva di non-sovrapposizione.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: "netflix", side: "right", bq: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", sepscale: "200" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-scale200.png", { maxDiffPixelRatio: 0.10 })
  })

  test("separate ratings scale 150 landscape — screenshot", async ({ page }) => {
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", sepscale: "150" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-scale150-landscape.png", { maxDiffPixelRatio: 0.10 })
  })

  test("separate ratings scale 200 landscape, quality on — screenshot", async ({ page }) => {
    // Caso limite 16:9: stack max sotto il badge qualità, badge genere in
    // basso a destra — verifica visiva di non-sovrapposizione.
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", quality: "4K", sepscale: "200" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-scale200-landscape.png", { maxDiffPixelRatio: 0.10 })
  })

  test("separate ratings scale 200 landscape, no quality — screenshot", async ({ page }) => {
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bq: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", sepscale: "200" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-ratings-scale200-landscape-noquality.png", { maxDiffPixelRatio: 0.10 })
  })

  test("separate ratings bottom-bar portrait (3 providers, genre/year on) — screenshot", async ({ page }) => {
    // Fascia adattiva full-width in basso con 3 celle equidistanti (IMDb 8.7,
    // TMDB 7.9, 88%), genere+anno soppressi pur con bg/by=1 — materiale
    // chiaro/scuro secondo bottomLight (sul mock scuro: fascia chiara).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-bar", rsrc: "imdb,tmdb,tomatoes", quality: "4K" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-bottom-bar.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-pills portrait (3 providers, no quality) — screenshot", async ({ page }) => {
    // Riga centrata di 3 pill adattive (logo + valore inline), margine dal bordo.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-pills", rsrc: "imdb,tmdb,tomatoes" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-bottom-pills.png", { maxDiffPixelRatio: 0.02 })
  })

  // Gradino (`sepstyle=notch-*`): rating sul gradino basso, GENERE • ANNO sul
  // gradino alto, una sola sagoma a filo del bordo per ciascun materiale.
  for (const material of ["crema", "vetro", "inchiostro", "sfumato"] as const) {
    test(`separate ratings notch step ${material} portrait — screenshot`, async ({ page }) => {
      const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: `notch-${material}`, rsrc: "imdb,tmdb,tomatoes" })
      const poster = await renderPoster(page, url)
      await expect(poster).toHaveScreenshot(`poster-separate-notch-${material}.png`, { maxDiffPixelRatio: 0.02 })
    })
  }

  test("separate ratings notch step landscape — screenshot", async ({ page }) => {
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "notch-vetro", rsrc: "imdb,tmdb,tomatoes" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-notch-vetro-landscape.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings notch step, genre wider than ratings — screenshot", async ({ page }) => {
    // Un solo provider e genere lungo: il gradino basso si allarga per contenere quello alto.
    const url = posterUrl({ genreName: "Documentary", voteAverage: "7.8", year: "1999", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "notch-crema", rsrc: "imdb" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-notch-wide-genre.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-bar landscape normalizes to pills (byte-identical)", async ({ request }) => {
    // Barra disattivata in 16:9: lo stesso URL con sepstyle=bottom-bar rende
    // byte-identico a bottom-pills (normalizzazione DOPO cascata, stessa
    // chiave bottom normalizzata) — niente screenshot duplicato della barra.
    const base = { backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bg: "1", by: "1", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes" }
    const barRes = await request.get(posterUrl({ ...base, sepstyle: "bottom-bar" }))
    const pillsRes = await request.get(posterUrl({ ...base, sepstyle: "bottom-pills" }))
    expect(barRes.ok()).toBeTruthy()
    expect(pillsRes.ok()).toBeTruthy()
    expect(Buffer.from(await barRes.body()).equals(Buffer.from(await pillsRes.body()))).toBe(true)
  })

  test("separate ratings bottom-rings portrait (5 providers, logo inside ring) — screenshot", async ({ page }) => {
    // Riga di anelli di progresso col logo tondo dentro, niente numero.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-rings", rsrc: "imdb,tmdb,tomatoes,metacritic,letterboxd" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-bottom-rings.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings column rings portrait (logo inside ring) — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "rings", rsrc: "imdb,tmdb,tomatoes" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-column-rings.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-pills forced white (sepcolor=white) — screenshot", async ({ page }) => {
    // Colore forzato: materiale chiaro + testo scuro a prescindere dallo sfondo.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-pills", sepcolor: "white", rsrc: "imdb,tmdb,tomatoes" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-bottom-pills-white.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-pills landscape (right-anchored) — screenshot", async ({ page }) => {
    // In 16:9 le pills sono ancorate a DESTRA con la geometria base del badge
    // genere (non centrate sul canvas).
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-pills", rsrc: "imdb,tmdb,tomatoes" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-bottom-pills-landscape.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-bar scale 200 portrait (fit, no clipping) — screenshot", async ({ page }) => {
    // Scala max: il font si riduce finché le 3 celle entrano — fascia sempre
    // full-width a filo, mai tagliata.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bg: "1", by: "1", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-bar", rsrc: "imdb,tmdb,tomatoes", quality: "4K", sepscale: "200" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-bottom-bar-scale200.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings column offsets (-X, +Y move the group) — screenshot", async ({ page }) => {
    // Offset espliciti sul gruppo colonna (default 0 = baseline invariata):
    // la colonna si sposta in blocco a sinistra e in basso, ancore invariate.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bq: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb", sepox: "-60", sepoy: "60" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-offsets-column.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-pills offsets portrait (+X, -Y move the group) — screenshot", async ({ page }) => {
    // Riga pills spostata in blocco a destra e in alto (stessi 3 provider del
    // baseline pills, dentro il canvas per il clamp).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-pills", rsrc: "imdb,tmdb,tomatoes", sepox: "60", sepoy: "-60" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-offsets-pills.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-pills offsets landscape (-X, -Y move the group) — screenshot", async ({ page }) => {
    // In 16:9 la riga resta ancorata a destra: gli offset la muovono in blocco
    // senza mai uscire dal canvas (clamp).
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-pills", rsrc: "imdb,tmdb,tomatoes", sepox: "-60", sepoy: "-40" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-offsets-pills-landscape.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-bar portrait — X ignored (byte-identical), Y moves the band up — screenshot", async ({ page, request }) => {
    // X sulla barra full-width è ignorata esplicitamente (stessi byte senza
    // offset); Y solleva la fascia dal filo bordo.
    const base = { genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-bar", rsrc: "imdb,tmdb,tomatoes", quality: "4K" }
    const refRes = await request.get(posterUrl(base))
    const xRes = await request.get(posterUrl({ ...base, sepox: "60" }))
    expect(refRes.ok()).toBeTruthy()
    expect(xRes.ok()).toBeTruthy()
    expect(Buffer.from(await xRes.body()).equals(Buffer.from(await refRes.body()))).toBe(true)
    const poster = await renderPoster(page, posterUrl({ ...base, sepoy: "-40" }))
    await expect(poster).toHaveScreenshot("poster-separate-offsets-bar.png", { maxDiffPixelRatio: 0.02 })
  })

  test("separate ratings bottom-bar portrait — band flush at bottom edge (adaptive both polarities)", async ({ request }) => {
    // Prova pixel-reale, polarità forzata via `bl` (nessuna assunzione sul
    // fondo mock). La fascia è a filo in basso per costruzione: le ultime
    // righe sono materiale puro della barra (il testo è centrato
    // verticalmente, non sul bordo) — scure con bl=1, chiare con bl=0.
    // Il contenuto si misura quindi nel corpo barra (rilevato in modo
    // adattivo come regione dove i due render differiscono), mai allentando
    // le soglie per far passare.
    const { default: sharp } = await import("sharp")
    async function render(bl: "0" | "1") {
      const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bg: "1", by: "1", imdbId: "tt0133093", sep: "1", sepstyle: "bottom-bar", rsrc: "imdb,tmdb,tomatoes", bl })
      const res = await request.get(url)
      expect(res.ok()).toBeTruthy()
      const body = await res.body()
      const { data, info } = await sharp(body).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      expect(info.width).toBe(500)
      expect(info.height).toBe(750)
      return { body, data, info }
    }
    function brightFrac(data: Buffer, width: number, y0: number, y1: number) {
      let bright = 0
      const total = (width - 20) * (y1 - y0)
      for (let y = y0; y < y1; y++) {
        for (let x = 10; x < width - 10; x++) {
          const i = (y * width + x) * 4
          if ((data[i] + data[i + 1] + data[i + 2]) / 3 >= 100) bright++
        }
      }
      return bright / total
    }
    const dark = await render("1")
    const light = await render("0")
    // La polarità guida davvero la fascia (render distinti, niente collasso).
    expect(light.body.equals(dark.body)).toBe(false)
    // Flush: ultime 12 righe = materiale barra (scuro vs chiaro per polarità).
    const darkEdge = brightFrac(dark.data, dark.info.width, dark.info.height - 12, dark.info.height)
    const lightEdge = brightFrac(light.data, light.info.width, light.info.height - 12, light.info.height)
    console.log(`bottom-bar edge bright fraction bl=1: ${darkEdge}, bl=0: ${lightEdge}`)
    expect(darkEdge).toBeLessThan(0.4)
    expect(lightEdge).toBeGreaterThan(0.6)
    // Corpo barra: prima riga (dall'alto) dove i due render differiscono —
    // sopra è poster identico, dentro è la barra. Deve arrivare a filo bordo.
    const H = dark.info.height
    const W = dark.info.width
    let barTop = -1
    let lastDiff = -1
    for (let y = 0; y < H; y++) {
      let diff = 0
      for (let x = 10; x < W - 10; x += 2) {
        const i = (y * W + x) * 4
        if (Math.abs(dark.data[i] - light.data[i]) > 12 || Math.abs(dark.data[i + 1] - light.data[i + 1]) > 12 || Math.abs(dark.data[i + 2] - light.data[i + 2]) > 12) diff++
      }
      if (diff / ((W - 20) / 2) > 0.02) {
        if (barTop < 0) barTop = y
        lastDiff = y
      }
    }
    expect(barTop).toBeGreaterThan(H / 2)
    expect(lastDiff).toBe(H - 1)
    // Contenuto nel corpo: testo/loghi chiari su fondo scuro (bl=1) e testo
    // scuro su fondo chiaro (bl=0) — presente ma non dominante.
    const darkBody = brightFrac(dark.data, W, barTop, H)
    let darkPixels = 0
    const bodyTotal = (W - 20) * (H - barTop)
    for (let y = barTop; y < H; y++) {
      for (let x = 10; x < W - 10; x++) {
        const i = (y * W + x) * 4
        if ((light.data[i] + light.data[i + 1] + light.data[i + 2]) / 3 < 100) darkPixels++
      }
    }
    console.log(`bottom-bar body bright frac bl=1: ${darkBody}, dark frac bl=0: ${darkPixels / bodyTotal}`)
    expect(darkBody).toBeGreaterThan(0.03)
    expect(darkBody).toBeLessThan(0.5)
    expect(darkPixels / bodyTotal).toBeGreaterThan(0.02)
    expect(darkPixels / bodyTotal).toBeLessThan(0.5)
  })

  test("separate ratings scale 200 — last pill fully visible (no clipping)", async ({ request }) => {
    // Prova pixel-reale (non solo HTTP 200): a scala max con 3 provider e
    // senza badge qualità, la striscia destra in alto contiene SOLO le 3 pill
    // dello stack — devono essere 3 bande luminose complete, con l'ultima
    // chiusa da bordo arrotondato + gap scuro (mai tagliata dal canvas).
    const { default: sharp } = await import("sharp")
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bq: "0", imdbId: "tt0133093", sep: "1", rsrc: "imdb,tmdb,tomatoes", sepscale: "200" })
    const res = await request.get(url)
    expect(res.ok()).toBeTruthy()
    const { data, info } = await sharp(await res.body()).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect(info.width).toBe(500)
    expect(info.height).toBe(750)
    // Striscia destra alta: solo stack (niente qualità/bordi genere qui).
    const x0 = Math.round(info.width * 0.70)
    const x1 = Math.round(info.width * 0.98)
    const yMax = Math.round(info.height * 0.60)
    const rows: number[] = []
    for (let y = 0; y < yMax; y++) {
      let bright = 0
      for (let x = x0; x < x1; x++) {
        const i = (y * info.width + x) * 4
        if ((data[i] + data[i + 1] + data[i + 2]) / 3 >= 150) bright++
      }
      rows.push(bright / (x1 - x0))
    }
    // Bande: righe luminose (>10%) con tolleranza gap interni di 3 righe.
    const bands: { top: number; bottom: number }[] = []
    let start = -1
    let darkRun = 0
    for (let y = 0; y < rows.length; y++) {
      if (rows[y] > 0.10) {
        if (start < 0) start = y
        darkRun = 0
      } else if (start >= 0) {
        darkRun++
        if (darkRun > 3) {
          bands.push({ top: start, bottom: y - darkRun })
          start = -1
          darkRun = 0
        }
      }
    }
    if (start >= 0) bands.push({ top: start, bottom: rows.length - 1 })
    console.log(`sep200 bands: ${JSON.stringify(bands)}`)
    expect(bands.length).toBe(3)
    for (const b of bands) expect(b.bottom - b.top).toBeGreaterThanOrEqual(20)
    const last = bands[bands.length - 1]
    // Ultima pill interamente dentro la regione + bordo inferiore scuro dopo:
    // se fosse tagliata, le righe luminose arriverebbero a yMax.
    expect(last.bottom).toBeLessThan(yMax - 10)
    for (let y = last.bottom + 1; y <= Math.min(last.bottom + 8, yMax - 1); y++) {
      expect(rows[y]).toBeLessThan(0.10)
    }
  })

  test("badge font barlow-condensed pill — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Fantascienza", voteAverage: "8.7", bs: "pill", bfont: "barlow-condensed", badges: "1", ranking: "0" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-font-barlow-pill.png", { maxDiffPixelRatio: 0.10 })
  })

  test("badge font oswald ranking TOP 10 with decimals — screenshot", async ({ page }) => {
    // TOP 10 a due cifre + voto decimale nel badge genere.
    const url = posterUrl({ genreName: "Action", voteAverage: "8.7", badges: "1", ranking: "1", rank: "10", label: "Top 10", rs: "pill", bfont: "oswald" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-font-oswald-rank.png", { maxDiffPixelRatio: 0.10 })
  })

  test("badge font oswald long accented extra label — screenshot", async ({ page }) => {
    // Dicitura lunga con accenti latini (copertura latin-ext del font).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "Premio speciale Città Proibita èéü", bfont: "oswald" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-font-oswald-extra.png", { maxDiffPixelRatio: 0.10 })
  })

  test("badge font oswald hebrew fallback (Rubik) — screenshot", async ({ page }) => {
    // Oswald non ha glifi ebraici: il testo cade su Rubik allo stesso peso.
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", extra: "עונה חדשה", bfont: "oswald" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-font-oswald-hebrew.png", { maxDiffPixelRatio: 0.10 })
  })

  test("age badge artwork sticker in an artwork quality group — screenshot", async ({ page, request }) => {
    // Adesivo età dinamico (`agebs=artwork`) accanto al tier PNG: altezza come
    // gli adesivi Dolby, stessa colonna. L'età si risolve dalle release_dates
    // del mock TMDB (IT → VM14): serve `api_key` e nessun `poster` esplicito.
    const qs = new URLSearchParams({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K", qbs: "artwork", age: "1", agecountry: "IT", qox: "-4", qoy: "6", agebs: "artwork", api_key: "e2e-mock-key-00000000000000000000000000000001", preview: "1" })
    const src = `/api/poster/${MEDIA_TYPE}/${MOVIE_TMDB}?${qs.toString()}`
    // Il poster viene scaricato via APIRequestContext (stessi byte dell'endpoint
    // Stremio, età inclusa) e mostrato come data URI: l'<img> diretto del
    // browser non riceve la risoluzione età del mock.
    const res = await request.get(src)
    expect(res.status()).toBe(200)
    const dataUri = `data:${res.headers()["content-type"]};base64,${(await res.body()).toString("base64")}`
    const poster = await renderPoster(page, dataUri)
    await expect(poster).toHaveScreenshot("poster-age-artwork.png", { maxDiffPixelRatio: 0.002 })
  })

  test("age badge cinema with severity bar in a standard quality group — screenshot", async ({ page, request }) => {
    // `agebs=cinema`: lastra nera, bordo metallico e barra di severità sotto
    // l'etichetta (IT → VM14 dal mock TMDB → ambra). Stesso download via
    // APIRequestContext del test artwork: l'età si risolve solo così.
    const qs = new URLSearchParams({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K", age: "1", agecountry: "IT", qox: "-4", qoy: "6", agebs: "cinema", api_key: "e2e-mock-key-00000000000000000000000000000001", preview: "1" })
    const res = await request.get(`/api/poster/${MEDIA_TYPE}/${MOVIE_TMDB}?${qs.toString()}`)
    expect(res.status()).toBe(200)
    const dataUri = `data:${res.headers()["content-type"]};base64,${(await res.body()).toString("base64")}`
    const poster = await renderPoster(page, dataUri)
    await expect(poster).toHaveScreenshot("poster-age-cinema.png", { maxDiffPixelRatio: 0.002 })
  })

  test("quality cinema sticker tier with default age as cinema plate — screenshot", async ({ page, request }) => {
    // `qbs=cinema`: adesivo PNG del tier e pill età standard resa come lastra
    // età `cinema` all'altezza degli adesivi (IT → VM14 dal mock TMDB).
    const qs = new URLSearchParams({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", quality: "4K", qbs: "cinema", age: "1", agecountry: "IT", qox: "-4", qoy: "6", api_key: "e2e-mock-key-00000000000000000000000000000001", preview: "1" })
    const res = await request.get(`/api/poster/${MEDIA_TYPE}/${MOVIE_TMDB}?${qs.toString()}`)
    expect(res.status()).toBe(200)
    const dataUri = `data:${res.headers()["content-type"]};base64,${(await res.body()).toString("base64")}`
    const poster = await renderPoster(page, dataUri)
    await expect(poster).toHaveScreenshot("poster-quality-cinema.png", { maxDiffPixelRatio: 0.002 })
  })

  test("quality cinema stickers for tier and dv/atmos/hdr marks — screenshot", async ({ page }) => {
    // Formati dai local specs di tt0133093 (4K/dv/atmos/hdr): adesivi cinema
    // per ogni marchio, DV e Atmos separati (nessun combo).
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", imdbId: "tt0133093", quality: "4K", qbs: "cinema", gradHeight: "30", bf: "50", qox: "-4", qoy: "6" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-quality-cinema-formats.png", { maxDiffPixelRatio: 0.02 })
  })

  test("badge font barlow-condensed landscape — screenshot", async ({ page }) => {
    const url = posterUrl({ backdrop: "/mocked/backdrop.jpg", shape: "landscape", genreName: "Action", voteAverage: "8.7", badges: "1", ranking: "0", bfont: "barlow-condensed" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-font-barlow-landscape.png", { maxDiffPixelRatio: 0.10 })
  })

  // Notch badge (genere / classifica / extra): pillola con lato dritto incollato
  // al bordo del poster + due raccordi concavi. Copertura dedicata perché prima
  // esistevano snapshot solo per il gradino separato (poster-separate-notch-*).
  for (const material of ["crema", "vetro", "inchiostro", "sfumato"] as const) {
    test(`notch genre badge ${material} — screenshot`, async ({ page }) => {
      const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", bs: `notch-${material}`, imdbId: "tt0133093" })
      const poster = await renderPoster(page, url)
      await expect(poster).toHaveScreenshot(`poster-notch-genre-${material}.png`, { maxDiffPixelRatio: 0.10 })
    })
    test(`notch ranking badge ${material} — screenshot`, async ({ page }) => {
      const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "1", rank: "3", label: "Top 3", rs: `notch-${material}`, imdbId: "tt0133093" })
      const poster = await renderPoster(page, url)
      await expect(poster).toHaveScreenshot(`poster-notch-ranking-${material}.png`, { maxDiffPixelRatio: 0.10 })
    })
    test(`notch extra badge ${material} — screenshot`, async ({ page }) => {
      const url = posterUrl({ genreName: "Action", voteAverage: "7.8", badges: "1", ranking: "0", bg: "1", by: "0", br: "0", extra: "Based on a true story", xbs: `notch-${material}`, imdbId: "tt0133093" })
      const poster = await renderPoster(page, url)
      await expect(poster).toHaveScreenshot(`poster-notch-extra-${material}.png`, { maxDiffPixelRatio: 0.10 })
    })
  }

  // Gradino separato con scala bassa (leggibilità del gradino alto).
  test("separate ratings notch step crema low scale — screenshot", async ({ page }) => {
    const url = posterUrl({ genreName: "Action", voteAverage: "7.8", year: "2024", badges: "1", ranking: "0", bg: "1", by: "1", bq: "0", imdbId: "tt0133093", sep: "1", sepstyle: "notch-crema", sepscale: "80", rsrc: "imdb,tmdb,tomatoes" })
    const poster = await renderPoster(page, url)
    await expect(poster).toHaveScreenshot("poster-separate-notch-crema-lowscale.png", { maxDiffPixelRatio: 0.10 })
  })
})
