import { test, expect } from "@playwright/test"
import { seed, putFactory } from "./settings-helpers"

// Where the save messages of the editor appear: never over the buttons.

test.beforeEach(async ({ page }) => {
  await putFactory(page)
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
