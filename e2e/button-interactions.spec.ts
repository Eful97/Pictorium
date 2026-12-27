import { expect, test } from "@playwright/test"
import { putDefaultsWithRetry } from "./defaults-retry"
import { gotoPage, openEditorBadge, openSettings, saveSettings } from "./settings-helpers"
import { DEFAULT_BADGE_STYLE, DEFAULT_RANKING_BADGE_STYLE } from "../src/lib/badge-styles"
import { DEFAULT_RATING_SOURCES } from "../src/lib/rating-weights"

test.describe("Button interactions and immediate updates", () => {
  // The Settings flows below persist through the shared single-instance
  // defaults namespace (MULTI_USER is off in E2E, PUT shallow-merges so
  // omitted keys can never delete). Restore the mutated root keys to the
  // single-source code defaults on exit, otherwise later specs inherit style
  // / sources / rank choices (xbs/rsrc/rs leaks observed in serial runs).
  // Explicit code defaults are absence-equivalent in every resolution chain.
  test.afterEach(async ({ page }) => {
    // Settle trailing debounced UI autosaves (500ms in useDefaults) BEFORE
    // the restore PUT, never after it.
    await page.waitForTimeout(1200)
    await page.goto("/")
    const clean = {
      badgeStyle: DEFAULT_BADGE_STYLE,
      extraBadgeStyle: null,
      ratingSources: [...DEFAULT_RATING_SOURCES],
      rankingBadgeStyle: DEFAULT_RANKING_BADGE_STYLE,
    }
    await putDefaultsWithRetry(page, "restore defaults", clean)
    const got = (await page.evaluate(async () => {
      const r = await fetch("/api/defaults")
      if (!r.ok) throw new Error(`verify defaults: ${r.status}`)
      return (await r.json()) as Record<string, unknown>
    })) as Record<string, unknown>
    expect(got.badgeStyle).toBe(clean.badgeStyle)
    expect(got.extraBadgeStyle).toBe(clean.extraBadgeStyle)
    expect(got.ratingSources).toEqual(clean.ratingSources)
    expect(got.rankingBadgeStyle).toBe(clean.rankingBadgeStyle)
    // The "Salva Poster" flow persists a per-title mapping for the shared
    // fixture id (movie:19995, Avatar) in the data-dir shared by all e2e
    // files. Its saved extraBadgeStyle/rankingBadgeStyle/quality offsets
    // shadow query legacy semantics (xbs-absent `rs` fallback) and the
    // landscape quality-offset factory in later specs (proven G2: with this
    // mapping the F1 pair renders byte-identical and the F2 landscape shot
    // reproduces the recorded actual PNG sha256 exactly). Delete it on exit,
    // mirroring custom-poster.spec.ts cleanup for seeded mappings.
    await page.evaluate(async () => {
      await fetch("/api/mappings/movie:19995", { method: "DELETE" })
    })
  })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
        localStorage.setItem("pictorium_profile_id", "e2e-buttons-profile")
        localStorage.setItem("pictorium_profile_stateless", "1")
        localStorage.setItem("pictorium_onboarding_done", "true")
        localStorage.setItem("preferred_lang", "it")
      } catch {}
    })
  })

  test("Header & navigation buttons respond immediately", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })

    // 1. Installa Hub button opens modal, and modal close button works immediately
    const installBtn = page.getByRole("button", { name: /Installa Hub/i })
    await expect(installBtn).toBeVisible()
    await installBtn.click()
    const modalHeading = page.getByRole("heading", { name: /Collega Pictorium|Installa Pictorium/i })
    await expect(modalHeading).toBeVisible()
    // Close modal via accessible close button
    const closeBtn = page.getByRole("button", { name: "Chiudi" }).first()
    await closeBtn.click()
    await expect(modalHeading).not.toBeVisible()

    // 2. Cataloghi button navigates to cataloghi and toggles back immediately
    const cataloghiBtn = page.getByRole("button", { name: "Cataloghi", exact: true })
    await cataloghiBtn.click()
    await expect(page.getByRole("heading", { name: "Cataloghi", exact: true })).toBeVisible()

    // In Cataloghi: test "Priorità & Nomi" modal open & close
    const managerBtn = page.getByRole("button", { name: /Priorità & Nomi/i })
    await managerBtn.click()
    await expect(page.getByText(/Priorità & Nomi Cataloghi Stremio/i)).toBeVisible()
    const closeManagerBtn = page.getByRole("button", { name: "Chiudi" }).first()
    await closeManagerBtn.click()
    await expect(page.getByText(/Priorità & Nomi Cataloghi Stremio/i)).not.toBeVisible()

    // In Cataloghi: test "Aggiungi Catalogo" modal open & close
    const addCatBtn = page.getByRole("button", { name: "Aggiungi Catalogo", exact: true })
    await addCatBtn.click()
    await page.getByTestId("add-catalog-menu").getByRole("button", { name: "Cataloghi Personalizzati" }).click()
    await expect(page.getByText("Nuovo Catalogo")).toBeVisible()
    const closeAddCatBtn = page.getByRole("button", { name: "Chiudi" }).first()
    await closeAddCatBtn.click()
    await expect(page.getByText("Nuovo Catalogo")).not.toBeVisible()

    // Click Cataloghi again to toggle back immediately
    await cataloghiBtn.click()
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible()

    // 3. I Miei Poster button navigates to myposters and toggles back immediately
    const myPostersBtn = page.getByRole("button", { name: /I miei poster/i })
    await myPostersBtn.click()
    await expect(page.getByRole("heading", { name: /I miei poster/i })).toBeVisible()

    // In MyPosters: test type filter chips
    const filmFilter = page.getByRole("button", { name: "Film", exact: true })
    const tuttiFilter = page.getByRole("button", { name: "Tutti", exact: true })
    await filmFilter.click()
    await expect(filmFilter).toHaveClass(/bg-accent-orange\/8(\s|$)/)
    await expect(tuttiFilter).not.toHaveClass(/bg-accent-orange\/8(\s|$)/)
    await tuttiFilter.click()
    await expect(tuttiFilter).toHaveClass(/bg-accent-orange\/8(\s|$)/)

    // In MyPosters: test Sort dropdown button
    const sortBtn = page.getByRole("button", { name: /Recenti|A-Z/i }).first()
    await sortBtn.click()
    const sortAZBtn = page.getByRole("button", { name: "A-Z" })
    await expect(sortAZBtn).toBeVisible()
    await sortAZBtn.click()

    // In MyPosters: test selection mode toggle button
    const selectModeBtn = page.getByRole("button", { name: "Seleziona" })
    await selectModeBtn.click()
    const cancelSelectBtn = page.getByRole("button", { name: "Annulla" })
    await expect(cancelSelectBtn).toBeVisible()
    await cancelSelectBtn.click()
    await expect(selectModeBtn).toBeVisible()

    // Click I Miei Poster again to toggle back immediately
    await myPostersBtn.click()
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible()

    // 4. Proxy Modal button opens and closes
    const proxyBtn = page.getByRole("button", { name: /Addon Proxy/i })
    if (await proxyBtn.isVisible()) {
      await proxyBtn.click()
      await expect(page.getByRole("heading", { name: /Generatore Addon Proxy/i })).toBeVisible()
      const closeProxy = page.getByRole("button", { name: "Chiudi" }).first()
      await closeProxy.click()
      await expect(page.getByRole("heading", { name: /Generatore Addon Proxy/i })).not.toBeVisible()
    }
  })

  test("Settings panel buttons and toggles update immediately", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })

    const dialog = await openSettings(page, "genre")

    // One family at a time, its variants open below.
    const pill = dialog.getByTestId("style-family-pill")
    const frame = dialog.getByTestId("style-family-frame")
    await pill.click()
    await expect(pill).toHaveAttribute("aria-pressed", "true")
    await frame.click()
    await expect(frame).toHaveAttribute("aria-pressed", "true")
    await expect(pill).toHaveAttribute("aria-pressed", "false")

    const genre = dialog.getByRole("group", { name: "Mostra", exact: true }).getByRole("button", { name: "Genere", exact: true })
    const before = await genre.getAttribute("aria-pressed")
    await genre.click()
    await expect(genre).not.toHaveAttribute("aria-pressed", before!)
    await genre.click()
    await expect(genre).toHaveAttribute("aria-pressed", before!)

    await gotoPage(dialog, "ratings")
    const enableAll = dialog.getByRole("button", { name: "Abilita tutti", exact: true })
    const onlyImdb = dialog.getByRole("button", { name: "Solo IMDb", exact: true })
    const rotten = dialog.getByRole("button", { name: "Rotten Tomatoes", exact: true })
    await enableAll.click()
    await expect(enableAll).toHaveCount(0)
    await expect(rotten).toHaveAttribute("aria-pressed", "true")
    await onlyImdb.click()
    await expect(onlyImdb).toBeDisabled()
    await expect(rotten).toHaveAttribute("aria-pressed", "false")

    await gotoPage(dialog, "ranking")
    await dialog.getByTestId("style-family-number").click()
    const side = dialog.getByRole("group", { name: "Lato", exact: true })
    for (const [pick, other] of [["Destra", "Sinistra"], ["Sinistra", "Destra"]]) {
      await side.getByRole("button", { name: pick, exact: true }).click()
      await expect(side.getByRole("button", { name: pick, exact: true })).toHaveAttribute("aria-pressed", "true")
      await expect(side.getByRole("button", { name: other, exact: true })).toHaveAttribute("aria-pressed", "false")
    }

    await gotoPage(dialog, "episodes")
    const source = dialog.getByRole("group", { name: "Fonte Metadati Episodi", exact: true })
    await source.getByRole("button", { name: /TVDB/ }).click()
    await expect(source.getByRole("button", { name: /TVDB/ })).toHaveAttribute("aria-pressed", "true")
    await source.getByRole("button", { name: "TMDB", exact: true }).click()
    await expect(source.getByRole("button", { name: "TMDB", exact: true })).toHaveAttribute("aria-pressed", "true")
    await expect(source.getByRole("button", { name: /TVDB/ })).toHaveAttribute("aria-pressed", "false")

    await gotoPage(dialog, "image")
    const natural = dialog.getByTestId("band-natural")
    const color = dialog.getByTestId("band-color")
    await color.click()
    await expect(color).toHaveAttribute("aria-pressed", "true")
    await expect(natural).toHaveAttribute("aria-pressed", "false")
    await natural.click()
    await expect(natural).toHaveAttribute("aria-pressed", "true")
    await expect(color).toHaveAttribute("aria-pressed", "false")

    // Nothing was written so far: one Save for everything, then the X just closes.
    await expect(dialog.getByTestId("settings-save-status")).toContainText(/Modifiche non salvate/i)
    await saveSettings(dialog)
    await dialog.getByRole("button", { name: "Chiudi" }).filter({ visible: true }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
  })

  test("Editor view buttons and tabs update immediately upon clicking", async ({ page }) => {
    await page.goto("/")
    // Arrange deterministico via API reale: il test precedente imposta
    // ranking=bordo nei default globali (autosave) e l'editor per-titolo lo
    // eredita — senza reset l'assert su Pill non è significativo.
    await putDefaultsWithRetry(page, "reset defaults", { rankingBadgeStyle: "default" })
    await page.goto("/")
    const search = page.getByPlaceholder(/cerca/i)
    await search.fill("avatar")
    await search.press("Enter")

    await expect(page.getByText(/Avatar/i).first()).toBeVisible({ timeout: 20_000 })
    await page.getByText(/Avatar/i).first().click()

    // Editor is open
    const editor = page.getByTestId("editor-shell")
    await expect(editor).toBeVisible({ timeout: 10_000 })

    // Another poster from the Image page.
    await editor.getByTestId("editor-tool-image").click()
    const posterTiles = page.locator(".poster-tile")
    await expect(posterTiles.first()).toBeVisible({ timeout: 15_000 })
    if ((await posterTiles.count()) > 1) {
      const secondPoster = posterTiles.nth(1)
      await secondPoster.click()
      await expect(secondPoster).toHaveClass(/poster-tile-active/)
    }

    // Ranking page: ribbon, number and frames are one exclusive choice.
    const seen: string[] = []
    page.on("request", (req) => {
      const url = req.url()
      if (/\/api\/poster\/(movie|tv)\//.test(url) && url.includes("preview=1") && !url.includes("demosamples=1")) seen.push(url)
    })
    await openEditorBadge(page, "ranking")
    const families = editor.locator('[data-testid^="style-family-"]')
    const pressed = () => families.evaluateAll((els) => els.filter((el) => el.getAttribute("aria-pressed") === "true").map((el) => el.getAttribute("data-testid")))
    // Arrange checked, never assumed: default + ribbon inherits the ribbon.
    await expect.poll(pressed).toEqual(["style-family-ribbon"])
    // Mark BEFORE the picks: the preview cache skips a URL already loaded.
    const mark = seen.length
    for (const id of ["style-family-number", "style-family-frame", "style-family-ribbon"]) {
      await editor.getByTestId(id).click()
      await expect.poll(pressed).toEqual([id])
    }
    await editor.getByTestId("style-family-frame").click()
    await expect(editor.locator('[data-testid^="style-variant-"]')).toHaveCount(3)
    await editor.getByTestId("style-family-number").click()
    let preview: URLSearchParams | null = null
    await expect
      .poll(
        () => {
          const raw = seen.slice(mark).find((u) => new URL(u).searchParams.get("rs") === "number") ?? null
          preview = raw ? new URL(raw).searchParams : null
          return preview ? "ok" : null
        },
        { timeout: 30_000 },
      )
      .toBe("ok")
    expect((preview as unknown as URLSearchParams).getAll("ribbon")).toEqual(["1"])

    // The switch next to the name of a part.
    const trendSwitch = editor.getByRole("switch", { name: "Badge superiore" })
    const initialTrend = await trendSwitch.getAttribute("aria-checked")
    await trendSwitch.click()
    await expect(trendSwitch).not.toHaveAttribute("aria-checked", initialTrend!)
    await openEditorBadge(page, "network")
    const netLogoSwitch = editor.getByRole("switch", { name: /Logo Network|Network logo/i })
    const initialNetLogo = await netLogoSwitch.getAttribute("aria-checked")
    await netLogoSwitch.click()
    await expect(netLogoSwitch).not.toHaveAttribute("aria-checked", initialNetLogo!)
    await netLogoSwitch.click()
    await expect(netLogoSwitch).toHaveAttribute("aria-checked", initialNetLogo!)

    // Bottone "Testa URL Stremio" sotto il poster: apre il modale con URL + anteprima
    // dell'artefatto finale (ex modale "Testa URL").
    const stremioBtn = page.getByRole("button", { name: "Testa URL Stremio", exact: true })
    await expect(stremioBtn).toBeVisible({ timeout: 15_000 })
    await stremioBtn.click()
    const stremioDialog = page.getByRole("dialog", { name: "Stremio" })
    await expect(stremioDialog).toBeVisible({ timeout: 20_000 })
    await expect(stremioDialog.getByText("/api/poster/", { exact: false }).first()).toBeVisible()
    await stremioDialog.getByRole("button", { name: "Chiudi" }).click()
    await expect(stremioDialog).not.toBeVisible()

    // Test Salva Poster button
    const savePosterBtn = page.getByTestId("editor-save")
    await expect(savePosterBtn).toBeVisible()
    await savePosterBtn.click()
    // After saving, the remove button shows below the poster
    const removeBtn = page.getByRole("button", { name: /Rimuovi/i })
    await expect(removeBtn).toBeVisible({ timeout: 10_000 })
  })
})
