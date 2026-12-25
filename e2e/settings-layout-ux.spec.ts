import { test, expect } from "@playwright/test"
import { putDefaultsWithRetry } from "./defaults-retry"
import {
  FACTORY_SETUP,
  seed,
  putFactory,
  getDefaults,
  openSettings,
  waitPreview,
  setTab,
  openMobilePanel,
  expectCoherentSlotHeights,
  slotBox,
  expectNoOverflow,
  expectFloatContained,
} from "./settings-layout-helpers"

// Settings layout UX acceptance (T1-T4, runtime only — no snapshots here):
// responsive grid (portrait/landscape, no overflow), stable tab header slot,
// mobile preview collapse, badge macro-groups, footer Fine + retry.
// Deterministic: factory defaults per test + restore, mock server, no keys.
// The mobile floating preview matrix lives in settings-mobile-float.spec.ts:
// Playwright shards by file, and one file held up the whole CI run.

test.beforeEach(async ({ page }) => {
  await putFactory(page)
})

// Set by tests whose UI writes non-factory server state (autosaved
// switches); read-only tests skip the restore below entirely (canonical
// badge-format-defaults pattern: zero requests keeps the shared `defaults`
// bucket under its 30-burst limit across the serial run).
let defaultsDirty = false

test.afterEach(async ({ page }) => {
  if (!defaultsDirty) return
  defaultsDirty = false
  // Settle trailing debounced UI autosaves (500ms debounce in useDefaults)
  // so they land BEFORE the restore PUT, never after it.
  await page.waitForTimeout(1200)
  await page.goto("/")
  await putDefaultsWithRetry(page, "restore defaults", FACTORY_SETUP)
  const got = await getDefaults(page)
  expect(got).toMatchObject(FACTORY_SETUP)
})

test.describe("desktop layout + header slot", () => {
  test("1280px IT: no overflow on every tab, coherent header slot", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const dialog = await openSettings(page, /Configura tutti i poster/i)
    await waitPreview(dialog)
    const shapes: Array<{ top: number; height: number }> = []
    for (const tab of ["Badge", "Trasforma", "Preferenze", "Dati & Cache"]) {
      await setTab(dialog, tab, false)
      await expectNoOverflow(page, dialog)
      const b = await slotBox(dialog)
      shapes.push({ top: b.y, height: b.height })
    }
    // Same slot position across visual and non-visual tabs…
    for (const s of shapes) {
      expect(Math.abs(s.top - shapes[0].top)).toBeLessThanOrEqual(4)
    }
    // …and comparable height (shared min-height floor, no collapse jump).
    expectCoherentSlotHeights(shapes)
    await page.screenshot({ path: "artifacts/settings-layout-1280-badge.png" })
  })

  test("1280px landscape preview column is wider than portrait (>=300px)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const dialog = await openSettings(page, /Configura tutti i poster/i)
    await waitPreview(dialog)
    const previewCol = dialog.getByTestId("settings-preview")
    await expect(previewCol).toBeVisible()
    const portraitW = (await previewCol.boundingBox())!.width
    const formatTarget = dialog.getByTestId("format-target-selector")
    await formatTarget.getByText("Orizzontale", { exact: true }).click()
    await page.waitForTimeout(400)
    await expectNoOverflow(page, dialog)
    const landscapeW = (await previewCol.boundingBox())!.width
    expect(landscapeW).toBeGreaterThan(portraitW)
    expect(landscapeW).toBeGreaterThanOrEqual(300)
    await formatTarget.getByText("Verticale", { exact: true }).click()
    await page.waitForTimeout(400)
    const backW = (await previewCol.boundingBox())!.width
    expect(Math.abs(backW - portraitW)).toBeLessThanOrEqual(2)
  })

  test("1024px and 768px: no overflow portrait/landscape, coherent slot", async ({ page }) => {
    for (const width of [1024, 768]) {
      await page.setViewportSize({ width, height: 900 })
      await seed(page, "it")
      await page.goto("/")
      await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
      const dialog = await openSettings(page, /Configura tutti i poster/i)
      await waitPreview(dialog)
      const formatTarget = dialog.getByTestId("format-target-selector")
      const badgeBox = await slotBox(dialog)
      await expectNoOverflow(page, dialog)
      await formatTarget.getByText("Orizzontale", { exact: true }).click()
      await page.waitForTimeout(400)
      await expectNoOverflow(page, dialog)
      const landBox = await slotBox(dialog)
      expect(Math.abs(landBox.height - badgeBox.height)).toBeLessThanOrEqual(16)
      await setTab(dialog, "Preferenze", false)
      await expectNoOverflow(page, dialog)
      const prefsBox = await slotBox(dialog)
      expect(prefsBox.height).toBeLessThanOrEqual(badgeBox.height + 16)
      await dialog.getByRole("button", { name: "Chiudi", exact: true }).click()
      await expect(dialog).toBeHidden()
    }
  })

  test("1280px EN: coherent slot + Done primary", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await seed(page, "en")
    await page.goto("/")
    await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 30_000 })
    const dialog = await openSettings(page, /Configure all posters/i)
    await waitPreview(dialog)
    const shapes: Array<{ top: number; height: number }> = []
    for (const tab of ["Badge", "Transform", "Preferences", "Data & Cache"]) {
      await setTab(dialog, tab, false)
      await expectNoOverflow(page, dialog)
      const b = await slotBox(dialog)
      shapes.push({ top: b.y, height: b.height })
    }
    for (const s of shapes) {
      expect(Math.abs(s.top - shapes[0].top)).toBeLessThanOrEqual(4)
    }
    expectCoherentSlotHeights(shapes)
    await expect(dialog.getByRole("button", { name: "Save changes", exact: true })).toBeVisible()
    // Back to Information: the loop ends on Data & Cache, but the overlay
    // macro-group lives on the Information tab (the former Rankings tab was
    // folded into Information/Badge).
    await setTab(dialog, "Information", false)
    // Macro-groups are always open in settings (bare sections, no disclosure
    // toggle): the overlay group stays reachable.
    await expect(dialog.getByTestId("badge-group-overlay").filter({ visible: true })).toBeVisible()
  })
})

test.describe("mobile collapse + groups + footer", () => {
  test("390x844 IT: minimize shrinks the float, controls keep full height, no extra fetch", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const panel = await openMobilePanel(page)
    await waitPreview(panel)
    // Mobile has no header slot (hidden by design: the format switch lives in
    // the dialog header), so no slot-height coherence to check; just switch
    // category back and forth like the old flow did.
    await panel.locator("#mobile-settings-category").selectOption("prefs")
    await page.waitForTimeout(400)
    await panel.locator("#mobile-settings-category").selectOption("badge")
    await waitPreview(panel)
    // Let the remounted preview + any debounce settle before counting.
    await page.waitForTimeout(1500)

    const controls = panel.getByTestId("settings-controls")
    const before = (await controls.boundingBox())!.height
    // The overlay consumes no layout: controls already own the full body.
    expect(before).toBeGreaterThanOrEqual(200)
    await expectFloatContained(panel, page)
    const float = panel.getByTestId("settings-preview")
    const card = panel.getByTestId("floating-preview-toggle")
    await card.click()
    const floatBefore = (await float.boundingBox())!
    const minimize = panel.getByTestId("floating-preview-minimize")
    await expect(minimize).toBeVisible()

    // No extra traffic from minimizing alone: snapshot request counts first.
    // Scope = the preview owner's own fetches. The preview media is an XHR
    // (the <img> shows a blob URL); the preset gallery thumbnails are separate
    // lazy <img> resources that the collapse reflow can reveal — they are
    // legitimate lazy loads, not a preview refetch.
    const previewFetches: string[] = []
    const putUrls: string[] = []
    page.on("request", (req) => {
      // The defaults preview owner's requests carry the demosamples flag
      // (the preset gallery thumbnails do not): only those prove a preview
      // refetch caused by minimizing.
      if (req.url().includes("/api/poster/") && req.url().includes("demosamples=1")) {
        previewFetches.push(req.url())
      }
      if (req.method() === "PUT" && req.url().includes("/api/defaults")) putUrls.push(req.url())
    })
    const putsBefore = putUrls.length
    await minimize.click()
    await expect(float).toHaveAttribute("data-size", "mini")
    await expect(panel.getByTestId("defaults-preview-media")).toBeVisible()
    const floatAfter = (await float.boundingBox())!
    // Minimized footprint is a tiny live thumbnail (much smaller)…
    expect(floatAfter.height).toBeLessThan(floatBefore.height - 40)
    const after = (await controls.boundingBox())!.height
    // …while the controls keep their full height (overlay never owned it).
    expect(Math.abs(after - before)).toBeLessThanOrEqual(4)
    // Minimize alone must not re-render the preview: measure BEFORE the
    // keyboard focus probe below, because Tab from the card lands on
    // the first editing card and focusing a card intentionally switches the
    // preview family (U2 contextual preview) — that render belongs to the
    // probe, not to the collapse.
    await page.waitForTimeout(1800)
    expect(previewFetches.length).toBe(0)
    expect(putUrls.length).toBe(putsBefore)
    // The minimized card is the only stop: Tab from it leaves the float.
    await card.focus()
    await page.keyboard.press("Tab")
    const outside = await page.evaluate(() => {
      const f = document.querySelector('[data-testid="settings-preview"]')
      return !!f && !f.contains(document.activeElement)
    })
    expect(outside).toBe(true)
    // Keyboard restore re-expands (Enter on the focused button), same owner.
    await card.focus()
    await page.keyboard.press("Enter")
    await expect(float).toHaveAttribute("data-size", "small")
    await expect(panel.getByTestId("defaults-preview-media")).toBeVisible()
    await expect(panel.getByTestId("defaults-preview-media")).toHaveCount(1)
    await expectFloatContained(panel, page)
    await page.screenshot({ path: "artifacts/settings-mobile-float-390x844-dark.png" })
  })

  test("390x700: no overflow, footer reachable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const panel = await openMobilePanel(page)
    await waitPreview(panel)
    await expectNoOverflow(page, panel)
    await expectFloatContained(panel, page)
    await panel.getByTestId("floating-preview-toggle").click()
    await panel.getByTestId("floating-preview-minimize").click()
    await page.waitForTimeout(400)
    await expectNoOverflow(page, panel)
    await expect(panel.getByTestId("settings-preview")).toHaveAttribute("data-size", "mini")
    // Mobile footer contract (staged-session era: no Done button): the
    // global Save + sync status stay visible and reachable.
    await expect(panel.getByTestId("settings-save")).toBeVisible()
    await expect(panel.getByTestId("settings-save-status")).toBeVisible()
  })

  test("macro-groups: real switches portrait + landscape write isolated profiles", async ({ page }) => {
    // This test writes non-factory server state (autosaved switches).
    defaultsDirty = true
    await page.setViewportSize({ width: 390, height: 844 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const panel = await openMobilePanel(page)
    await waitPreview(panel)
    // Overlay macro-group is always open in settings (bare section, no
    // disclosure toggle) and its rank switch stages the draft only. The
    // group copies in inactive tabs stay hidden: navigate first (the former
    // Rankings tab was folded into Information).
    await panel.locator("#mobile-settings-category").selectOption("information")
    await waitPreview(panel)
    await expect(panel.getByTestId("badge-group-overlay").filter({ visible: true })).toBeVisible()
    // The mobile float docks top-right over the controls: collapse it (the
    // same affordance the user has) so the rows below stay reachable. The
    // switch itself is keyboard-activated (the minimized thumbnail still sits
    // on that corner). Layout/geometry of the controls is unaffected.
    await panel.getByTestId("floating-preview-toggle").click()
    await panel.getByTestId("floating-preview-minimize").click()
    // Real portrait switch: rank bucket off stages the flat sash.
    // 500ms poll interval (canonical badge-format pattern): the condition
    // follows the explicit Save PUT, and tight polling trips the
    // shared defaults rate limiter (30 burst, 3/sec refill).
    // The mobile float overlays the top-right toggle, and its minimized
    // thumbnail still sits on that corner: keyboard activation is the
    // occlusion-free path (the switch is a real focusable button).
    await panel.getByRole("switch", { name: "Classifiche" }).press("Space")
    // Staged, not saved: the server still carries the rank bucket.
    expect((await getDefaults(page)).sashOrder).toContain("rank")
    await panel.getByTestId("settings-save").click()
    await expect
      .poll(async () => (await getDefaults(page)).sashOrder, { timeout: 15_000, intervals: [500] })
      .not.toContain("rank")
    // The mobile float overlays the top-right toggle, and its minimized
    // thumbnail still sits on that corner: keyboard activation is the
    // occlusion-free path (the switch is a real focusable button).
    await panel.getByRole("switch", { name: "Classifiche" }).press("Space")
    await panel.getByTestId("settings-save").click()
    await expect
      .poll(async () => (await getDefaults(page)).sashOrder, { timeout: 15_000, intervals: [500] })
      .toContain("rank")
    // Landscape target: quality toggle (Informazioni tab) writes the
    // landscape profile only.
    await panel.getByTestId("format-target-landscape").click()
    await panel.locator("#mobile-settings-category").selectOption("information")
    await expect(panel.getByTestId("badge-group-quality").filter({ visible: true })).toBeVisible()
    await panel.getByRole("switch", { name: "Qualità streaming" }).click()
    await panel.getByTestId("settings-save").click()
    await expect
      .poll(
        async () => ((await getDefaults(page)).landscape as Record<string, unknown> | undefined)?.badgeQuality,
        // 500ms poll interval (see above): tight polling trips the limiter.
        { timeout: 15_000, intervals: [500] },
      )
      .toBe(false)
    const d = await getDefaults(page)
    expect(d.badgeQuality).toBe(true)
  })

  test("footer retry recovers a failed PUT (single-instance namespace)", async ({ page }) => {
    // This test writes non-factory server state (switch + retry PUTs).
    defaultsDirty = true
    await page.setViewportSize({ width: 1280, height: 900 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const putUrls: string[] = []
    let failOnce = true
    await page.route("**/api/defaults", async (route) => {
      const req = route.request()
      if (req.method() === "PUT") putUrls.push(req.url())
      if (req.method() === "PUT" && failOnce) {
        failOnce = false
        await route.fulfill({ status: 500, body: "boom" })
        return
      }
      await route.continue()
    })
    const dialog = await openSettings(page, /Configura tutti i poster/i)
    await waitPreview(dialog)
    // No PUT without edits; the single-instance namespace carries no ?u=.
    // The rank switch lives on the Information tab (the former Classifiche
    // tab was folded into Information/Badge; macro-groups are always
    // open in settings: no disclosure toggle). Staged-session era: the
    // footer Save is the only writer, and re-clicking it after a failure is
    // the retry (no separate Riprova button exists).
    await dialog.getByRole("tab", { name: "Informazioni", exact: true }).click()
    await dialog.getByRole("switch", { name: "Classifiche" }).click()
    const save = dialog.getByTestId("settings-save")
    await save.click()
    await expect(dialog.getByTestId("settings-save-status")).toContainText(/Errore nel salvataggio/i, {
      timeout: 15_000,
    })
    // The failed save toasts in-dialog; the error toast must stay real and
    // visible while the pointer retry below runs (a dismissed toast would
    // prove nothing about occlusion: the fault stays armed).
    await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible({ timeout: 5_000 })
    // Pointer regression guard: the toast must never cover the footer Save.
    // elementFromPoint at the Save center must resolve to Save itself — with
    // the toast over the footer this resolves to the toast and the ordinary
    // click below is intercepted (fast RED, no click timeout burned).
    const hitSave = await save.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return !!hit && (hit === el || el.contains(hit))
    })
    expect(hitSave).toBe(true)
    // Ordinary pointer retry: a real mouse click on Save — no focus/Enter
    // workaround, no force, no JS dispatch.
    await save.click()
    await expect(dialog.getByTestId("settings-save-status")).toContainText(/Sincronizzato/i, {
      timeout: 15_000,
    })
    expect(putUrls.length).toBeGreaterThanOrEqual(2)
    for (const u of putUrls) expect(u).not.toContain("u=")
    // Release the owned 500 route before the shared afterEach restore PUT:
    // the restore must prove the server is clean, never inherit the mock.
    await page.unroute("**/api/defaults")
    // Chiudi closes the clean dialog.
    await dialog.getByRole("button", { name: "Chiudi", exact: true }).click()
    await expect(dialog).toBeHidden()
  })
})

test.describe("mobile toast header pointer", () => {
  test("per-title error then retry keeps mobile header Back/Save clickable while toast visible (390 + 768)", async ({
    page,
  }) => {
    // Every viewport under lg (1024px) shows the same sticky mobile header
    // (lg:hidden): the toast offset policy must clear it on phones and
    // tablets alike, while desktop >= 1024 keeps the 24px default.
    for (const vp of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await seed(page, "it")
      await page.goto("/")
      await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
      // Per-title editor context (mobile header owns Back + Save): same
      // search→select pattern as the editor button-interactions spec.
      const search = page.getByPlaceholder(/cerca/i)
      await search.fill("avatar")
      await search.press("Enter")
      await expect(page.getByText(/Avatar/i).first()).toBeVisible({ timeout: 20_000 })
      await page.getByText(/Avatar/i).first().click()
      await expect(page.getByRole("heading", { name: "Anteprima" })).toBeVisible({ timeout: 15_000 })
      const header = page.locator(".sticky.top-0.z-30")
      const back = header.getByRole("button", { name: "Indietro", exact: true })
      const save = header.getByRole("button", { name: "Salva Poster", exact: true })
      await expect(back).toBeVisible()
      await expect(save).toBeVisible()
      // Error case: the first per-title POST fails (500), the retry passes.
      // saveConfig posts via http(), which transparently retries 5xx twice
      // (1s + 2s backoff): the first save burns three failed attempts, so
      // arm that many — a single failOnce would be absorbed by the retry.
      const postUrls: string[] = []
      let postCount = 0
      await page.route("**/api/mappings", async (route) => {
        const req = route.request()
        if (req.method() !== "POST") {
          await route.continue()
          return
        }
        postCount += 1
        postUrls.push(req.url())
        if (postCount <= 3) {
          await route.fulfill({ status: 500, body: "boom" })
          return
        }
        await route.continue()
      })
      try {
        await save.click()
        // First save burns the 1s + 2s http() 5xx backoff before surfacing.
        await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible({ timeout: 15_000 })
        // Settle the entry slide before hit-testing: a mid-flight toast
        // would contaminate elementFromPoint. 600ms keeps ~2s+ of visibility.
        await page.waitForTimeout(600)
        // Pointer regression guard (mobile header): elementFromPoint at the
        // Back/Save centers must resolve to the buttons themselves while the
        // error toast is still visible — never to the toast overlay.
        const hitCenter = (el: Element) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, hit: hit === el || el.contains(hit) }
        }
        const errProbe = {
          toastRect: await page.locator('[data-sonner-toast][data-type="error"]').evaluate((el) => {
            const r = el.getBoundingClientRect()
            return { x: r.x, y: r.y, w: r.width, h: r.height }
          }),
          headerRect: await header.evaluate((el) => {
            const r = el.getBoundingClientRect()
            return { x: r.x, y: r.y, w: r.width, h: r.height }
          }),
          back: await back.evaluate(hitCenter),
          save: await save.evaluate(hitCenter),
        }
        console.log(`mobile-toast-error-probe-${vp.width} ${JSON.stringify(errProbe)}`)
        expect(errProbe.back.hit).toBe(true)
        expect(errProbe.save.hit).toBe(true)
        // Ordinary pointer retry while the error toast is still visible: a
        // real mouse click on Save — no force, no keyboard workaround.
        await save.click()
        await expect(page.locator('[data-sonner-toast][data-type="success"]')).toBeVisible({ timeout: 15_000 })
        // Mobile/tablet success keeps the global top-center section: the
        // desktop bottom-right override must not leak below lg.
        await expect(page.locator('[data-sonner-toaster][data-x-position="center"][data-y-position="top"] [data-sonner-toast][data-type="success"]')).toBeVisible({ timeout: 5_000 })
        expect(await page.locator('[data-sonner-toaster][data-x-position="right"][data-y-position="bottom"] [data-sonner-toast][data-type="success"]').count()).toBe(0)
        // Settle the entry slide (see error probe above) before hit-testing.
        await page.waitForTimeout(600)
        // Steady-state probe: let the exiting error toast detach first —
        // its exit slide travels over the header and would contaminate the
        // hit-test. The success toast (2.5s) stays visible throughout.
        await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeHidden({ timeout: 5_000 })
        const okProbe = {
          toastRect: await page.locator('[data-sonner-toast][data-type="success"]').evaluate((el) => {
            const r = el.getBoundingClientRect()
            return { x: r.x, y: r.y, w: r.width, h: r.height }
          }),
          back: await back.evaluate(hitCenter),
          save: await save.evaluate(hitCenter),
        }
        console.log(`mobile-toast-success-probe-${vp.width} ${JSON.stringify(okProbe)}`)
        expect(okProbe.back.hit).toBe(true)
        expect(okProbe.save.hit).toBe(true)
        // Evidence while VISIBLE (not after dismiss): success toast under the
        // mobile header, top-center.
        await page.screenshot({ path: `test-results/mobile-${vp.width}-save-success.png` })
        // Ordinary Back click while the success toast is still visible closes
        // the editor (the click executes, not just hit-tests).
        await back.click()
        await expect(page.getByRole("heading", { name: "Anteprima" })).toBeHidden({ timeout: 15_000 })
        expect(postUrls.length).toBeGreaterThanOrEqual(2)
        for (const u of postUrls) expect(u).not.toContain("u=")
      } finally {
        await page.unroute("**/api/mappings")
        // Per-title mapping cleanup: the shared fixture id must not leak into
        // later specs (button-interactions mirrors this delete on exit).
        await page.evaluate(async () => {
          await fetch("/api/mappings/movie:19995", { method: "DELETE" }).catch(() => null)
        })
      }
      // Refill window for the shared defaults bucket before the next boot.
      await page.waitForTimeout(1000)
    }
  })

  test("700x900 IT: failed settings PUT keeps mobile panel Back/Save clickable while error toast visible", async ({
    page,
  }) => {
    // This test writes non-factory server state (switch + retry PUTs).
    defaultsDirty = true
    // 700px sits in the true tablet gap: the settings shell is still the
    // mobile panel (innerWidth < 768) while sonner's mobile offset stops at
    // 600px, so the toast uses the 24px desktop offset over the sticky
    // mobile header. (At 768 the shell is already the desktop dialog, which
    // has no mobile header — 700 is the representative tablet width here.)
    await page.setViewportSize({ width: 700, height: 900 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const panel = await openMobilePanel(page)
    await waitPreview(panel)
    // 700px shows the sm+ desktop tablist (sm:flex ≥ 640) inside the mobile
    // panel shell: reach Informazioni via role=tab, not the <640 select.
    await panel.getByRole("tab", { name: "Informazioni", exact: true }).click()
    // The mobile float docks top-right over the controls: collapse it first
    // (same affordance the user has). The switch itself is keyboard-activated
    // because the minimized thumbnail still sits on that corner.
    await panel.getByTestId("floating-preview-toggle").click()
    await panel.getByTestId("floating-preview-minimize").click()
    // The mobile float overlays the top-right toggle, and its minimized
    // thumbnail still sits on that corner: keyboard activation is the
    // occlusion-free path (the switch is a real focusable button).
    await panel.getByRole("switch", { name: "Classifiche" }).press("Space")
    // session.save posts via userFetch (no 5xx retry): one armed 500
    // surfaces the error toast, same as the desktop footer-retry test.
    let failOnce = true
    await page.route("**/api/defaults", async (route) => {
      const req = route.request()
      if (req.method() === "PUT" && failOnce) {
        failOnce = false
        await route.fulfill({ status: 500, body: "boom" })
        return
      }
      await route.continue()
    })
    try {
      const back = panel.getByRole("button", { name: "Indietro", exact: true })
      const save = panel.getByTestId("settings-save")
      await save.click()
      await expect(panel.getByTestId("settings-save-status")).toContainText(/Errore nel salvataggio/i, {
        timeout: 15_000,
      })
      await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible({ timeout: 5_000 })
      // Settle the entry slide before hit-testing (see per-title test).
      await page.waitForTimeout(600)
      const hitCenter = (el: Element) => {
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, hit: hit === el || el.contains(hit) }
      }
      const errProbe = {
        toastRect: await page.locator('[data-sonner-toast][data-type="error"]').evaluate((el) => {
          const r = el.getBoundingClientRect()
          return { x: r.x, y: r.y, w: r.width, h: r.height }
        }),
        back: await back.evaluate(hitCenter),
        save: await save.evaluate(hitCenter),
      }
      console.log(`settings-toast-error-probe-700 ${JSON.stringify(errProbe)}`)
      expect(errProbe.back.hit).toBe(true)
      expect(errProbe.save.hit).toBe(true)
      // Ordinary pointer retry while the error toast is still visible.
      await save.click()
      await expect(panel.getByTestId("settings-save-status")).toContainText(/Sincronizzato/i, {
        timeout: 15_000,
      })
      await expect(page.locator('[data-sonner-toast][data-type="success"]')).toBeVisible({ timeout: 15_000 })
      await page.waitForTimeout(600)
      await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeHidden({ timeout: 5_000 })
      const okProbe = {
        toastRect: await page.locator('[data-sonner-toast][data-type="success"]').evaluate((el) => {
          const r = el.getBoundingClientRect()
          return { x: r.x, y: r.y, w: r.width, h: r.height }
        }),
        back: await back.evaluate(hitCenter),
        save: await save.evaluate(hitCenter),
      }
      console.log(`settings-toast-success-probe-700 ${JSON.stringify(okProbe)}`)
      expect(okProbe.back.hit).toBe(true)
      expect(okProbe.save.hit).toBe(true)
      // Clean draft: Back closes the panel directly while the toast shows.
      await back.click()
      await expect(panel).toBeHidden({ timeout: 15_000 })
    } finally {
      await page.unroute("**/api/defaults")
    }
  })
})

test.describe("desktop save toast position", () => {
  test("1280 IT: per-title save success toasts bottom-right (real POST, ordinary click)", async ({
    page,
  }) => {
    // Desktop (>= lg, 1024px): the per-title save success toast renders in
    // sonner's bottom-right section, while errors and the global Toaster
    // stay top-center (settings footer retry guard unchanged).
    await page.setViewportSize({ width: 1280, height: 900 })
    await seed(page, "it")
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const search = page.getByPlaceholder(/cerca/i)
    await search.fill("avatar")
    await search.press("Enter")
    await expect(page.getByText(/Avatar/i).first()).toBeVisible({ timeout: 20_000 })
    await page.getByText(/Avatar/i).first().click()
    await expect(page.getByRole("heading", { name: "Anteprima" })).toBeVisible({ timeout: 15_000 })
    // Desktop: the sticky mobile header is lg:hidden, so the preview-column
    // Save owns the write (visible filter, no force).
    const save = page.getByRole("button", { name: "Salva Poster", exact: true }).filter({ visible: true }).first()
    await expect(save).toBeVisible()
    const postUrls: string[] = []
    await page.route("**/api/mappings", async (route) => {
      if (route.request().method() === "POST") postUrls.push(route.request().url())
      await route.continue()
    })
    try {
      await save.click()
      const okToast = page.locator('[data-sonner-toaster][data-x-position="right"][data-y-position="bottom"] [data-sonner-toast][data-type="success"]')
      await expect(okToast).toBeVisible({ timeout: 15_000 })
      // Settle the entry slide before measuring (mirrors the mobile probes).
      await page.waitForTimeout(600)
      const probe = await okToast.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, h: r.height }
      })
      const vp = page.viewportSize()!
      console.log(`desktop-save-toast-probe-1280 ${JSON.stringify({ probe, vp })}`)
      // Bottom-right: right edge near the viewport right, below mid-height.
      expect(probe.x).toBeGreaterThan(vp.width / 2)
      expect(probe.x + probe.w).toBeGreaterThan(vp.width - 80)
      expect(probe.y).toBeGreaterThan(vp.height / 2)
      expect(probe.y + probe.h).toBeGreaterThan(vp.height - 160)
      // No success toast leaks into the global top-center section on desktop.
      expect(await page.locator('[data-sonner-toaster][data-x-position="center"][data-y-position="top"] [data-sonner-toast][data-type="success"]').count()).toBe(0)
      // Evidence while VISIBLE (not after dismiss).
      await page.screenshot({ path: "test-results/desktop-1280-save-success.png" })
      expect(postUrls.length).toBeGreaterThanOrEqual(1)
      for (const u of postUrls) expect(u).not.toContain("u=")
    } finally {
      await page.unroute("**/api/mappings")
      // Per-title mapping cleanup: the shared fixture id must not leak into
      // later specs (mirrors the mobile per-title test).
      await page.evaluate(async () => {
        await fetch("/api/mappings/movie:19995", { method: "DELETE" }).catch(() => null)
      })
    }
    // Refill window for the shared defaults bucket before the next boot.
    await page.waitForTimeout(1000)
  })
})
