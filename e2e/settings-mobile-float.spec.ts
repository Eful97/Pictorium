import { test, expect } from "@playwright/test"
import {
  seed,
  putFactory,
  waitPreview,
  openMobilePanel,
  expectNoOverflow,
  expectFloatContained,
} from "./settings-layout-helpers"

// Mobile floating preview geometry, split from settings-layout-ux.spec.ts so CI
// can run the two files on different shards. Read-only: no defaults restore.

test.beforeEach(async ({ page }) => {
  await putFactory(page)
})

test.describe("mobile collapse + groups + footer", () => {
  // Matrix split: ten independent cases (was one 10-combo loop overrunning
  // the 60s test budget at the refill sleep with zero assertion failures).
  // Each case runs the full original scenario for its viewport/theme.
  const mobileFloatCombos: Array<{ width: number; height: number; theme: "dark" | "light" }> = []
  for (const width of [320, 360, 390, 430]) {
    mobileFloatCombos.push({ width, height: 568, theme: "dark" })
    mobileFloatCombos.push({ width, height: 568, theme: "light" })
  }
  mobileFloatCombos.push({ width: 390, height: 700, theme: "dark" })
  mobileFloatCombos.push({ width: 390, height: 700, theme: "light" })
  for (const { width, height, theme } of mobileFloatCombos) {
    test(`mobile floating preview: full poster in safe corners, tall controls (${width}x${height}, ${theme})`, async ({
      page,
    }) => {
      // Read-only geometry (no server writes): no defaultsDirty flag.
      // Track PUTs for this viewport/theme: this contract never stages a save.
      const putUrls: string[] = []
      page.on("request", (req) => {
        if (req.method() === "PUT" && req.url().includes("/api/defaults")) putUrls.push(req.url())
      })
      await page.setViewportSize({ width, height })
      await seed(page, "it", theme)
      await page.goto("/")
      await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
      const panel = await openMobilePanel(page)
      await waitPreview(panel)
      const float = panel.getByTestId("settings-preview")
      const controls = panel.getByTestId("settings-controls")
      const media = panel.getByTestId("defaults-preview-media")
      await expect(float).toBeVisible()
      // Default: floating overlay snapped bottom-right; single preview owner.
      await expect(float).toHaveAttribute("data-floating", "true")
      await expect(float).toHaveAttribute("data-corner", "br")
      await expect(media).toHaveCount(1)
      // The overlay consumes no layout: controls own a materially taller
      // body than the old clipped strip ever left (~52px).
      const minUseful = height >= 700 ? 260 : 180
      const controlsBox = (await controls.boundingBox())!
      expect(controlsBox.height).toBeGreaterThanOrEqual(minUseful)
      // Portrait keeps the 2/3 ratio, fully visible in the safe area.
      const mediaBox = (await media.boundingBox())!
      expect(mediaBox.width).toBeGreaterThan(0)
      expect(mediaBox.height / mediaBox.width).toBeGreaterThan(1.3)
      expect(mediaBox.height / mediaBox.width).toBeLessThan(1.7)
      await expectFloatContained(panel, page)
      await expectNoOverflow(page, panel)
      // Save stays visible + reachable via the safe-area footer (mobile
      // footer contract: global Save + sync status, no Done button).
      await expect(panel.getByTestId("settings-save")).toBeVisible()
      await expect(panel.getByTestId("settings-save-status")).toBeVisible()
      // Landscape edit target: 16/9 bounds, same safe-area containment.
      await panel.getByTestId("format-target-landscape").click()
      await page.waitForTimeout(400)
      const landBox = (await media.boundingBox())!
      expect(landBox.width / landBox.height).toBeGreaterThan(1.5)
      expect(landBox.width / landBox.height).toBeLessThan(1.9)
      await expectFloatContained(panel, page)
      await expectNoOverflow(page, panel)
      await expect(panel.getByTestId("settings-save")).toBeVisible()
      // Tap: large card, still contained even on short phones.
      await panel.getByTestId("floating-preview-toggle").click()
      await expect(float).toHaveAttribute("data-size", "large")
      await expectFloatContained(panel, page)
      await expectNoOverflow(page, panel)
      // Landscape zoom: the same overlay shows the true 16/9 image fully
      // contained, then closes without any PUT.
      await panel.getByTestId("defaults-preview-zoom-open").click()
      const landDialogs = page.getByRole("dialog")
      await expect(landDialogs).toHaveCount(2)
      const landZoom = page.locator('[role="dialog"][aria-labelledby="defaults-preview-zoom-title"]')
      await expect(landZoom).toBeVisible()
      const enlargedLand = landZoom.getByAltText("Avatar")
      await expect(enlargedLand).toHaveCount(1)
      await expect(enlargedLand).toBeVisible()
      // Decode wait (same pattern as waitPreview): visibility alone can pass
      // on the alt-text placeholder box before the blob decodes.
      await expect
        .poll(() => enlargedLand.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 45_000 })
        .toBeGreaterThan(0)
      const naturalLand = await enlargedLand.evaluate((el: HTMLImageElement) => ({
        w: el.naturalWidth, h: el.naturalHeight,
      }))
      expect(naturalLand.w).toBeGreaterThan(0)
      expect(naturalLand.w / naturalLand.h).toBeGreaterThan(1.5)
      expect(naturalLand.w / naturalLand.h).toBeLessThan(1.9)
      const enlargedLandBox = (await enlargedLand.boundingBox())!
      const vpLand = page.viewportSize()!
      expect(enlargedLandBox.x).toBeGreaterThanOrEqual(-1)
      expect(enlargedLandBox.x + enlargedLandBox.width).toBeLessThanOrEqual(vpLand.width + 1)
      expect(enlargedLandBox.y).toBeGreaterThanOrEqual(-1)
      expect(enlargedLandBox.y + enlargedLandBox.height).toBeLessThanOrEqual(vpLand.height + 1)
      await page.keyboard.press("Escape")
      await expect(landDialogs).toHaveCount(1)
      await expect(media).toBeVisible()
      await panel.getByTestId("format-target-portrait").click()
      await page.waitForTimeout(400)
      await expectFloatContained(panel, page)
      // Last control scrolls clear of the large card.
      await controls.evaluate((el) => { el.scrollTop = el.scrollHeight })
      const lastBottom = await controls.evaluate((el) =>
        Math.max(...[...el.children].map((child) => child.getBoundingClientRect().bottom)))
      expect(lastBottom).toBeLessThanOrEqual((await float.boundingBox())!.y + 1)
      // Pointer drag snaps to the nearest safe corner (bottom-left here),
      // staying contained and off the Save.
      const from = (await float.boundingBox())!
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(width / 4, height - 80, { steps: 10 })
      await page.mouse.up()
      await expect(float).toHaveAttribute("data-corner", "bl")
      await expectFloatContained(panel, page)
      // Scrolling the controls never moves the float (stays visible).
      const floatBeforeScroll = await float.boundingBox()
      await controls.evaluate((el) => { el.scrollTop = el.scrollHeight })
      await page.waitForTimeout(300)
      const floatAfterScroll = await float.boundingBox()
      expect(Math.abs(floatAfterScroll!.x - floatBeforeScroll!.x)).toBeLessThanOrEqual(2)
      expect(Math.abs(floatAfterScroll!.y - floatBeforeScroll!.y)).toBeLessThanOrEqual(2)
      // Arrow keys on the focused card move it (bl -> tl).
      await panel.getByTestId("floating-preview-toggle").press("ArrowUp")
      await expect(float).toHaveAttribute("data-corner", "tl")
      await expectFloatContained(panel, page)
      // Full screen button: the zoomed preview fits the viewport with the
      // full image ratio, then closes without any PUT.
      await panel.getByTestId("defaults-preview-zoom-open").click()
      const dialogs = page.getByRole("dialog")
      await expect(dialogs).toHaveCount(2)
      // Scope to the zoom overlay via its labelledby identity (the settings
      // shell uses settings-dialog-title): a page-wide nth() matches the
      // background home scroller's Avatar cards instead of the zoom image.
      const zoomDialog = page.locator('[role="dialog"][aria-labelledby="defaults-preview-zoom-title"]')
      await expect(zoomDialog).toBeVisible()
      const enlarged = zoomDialog.getByAltText("Avatar")
      await expect(enlarged).toHaveCount(1)
      await expect(enlarged).toBeVisible()
      // Decode wait (same pattern as waitPreview): visibility alone can pass
      // on the alt-text placeholder box before the blob decodes.
      await expect
        .poll(() => enlarged.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 45_000 })
        .toBeGreaterThan(0)
      const natural = await enlarged.evaluate((el: HTMLImageElement) => ({
        w: el.naturalWidth, h: el.naturalHeight,
      }))
      expect(natural.w).toBeGreaterThan(0)
      expect(natural.h / natural.w).toBeGreaterThan(1.3)
      expect(natural.h / natural.w).toBeLessThan(1.7)
      // The zoom modal scrolls: on short viewports the editor toolbar sits above
      // the poster, so bring the image into view before measuring containment.
      await enlarged.scrollIntoViewIfNeeded()
      const enlargedBox = (await enlarged.boundingBox())!
      const vp = page.viewportSize()!
      expect(enlargedBox.x).toBeGreaterThanOrEqual(-1)
      expect(enlargedBox.x + enlargedBox.width).toBeLessThanOrEqual(vp.width + 1)
      expect(enlargedBox.y).toBeGreaterThanOrEqual(-1)
      expect(enlargedBox.y + enlargedBox.height).toBeLessThanOrEqual(vp.height + 1)
      await page.keyboard.press("Escape")
      await expect(dialogs).toHaveCount(1)
      await expect(media).toBeVisible()
      // Minimize to the live thumbnail, then tap back: same single owner.
      await panel.getByTestId("floating-preview-minimize").click()
      await expect(float).toHaveAttribute("data-size", "mini")
      await expect(media).toBeVisible()
      await panel.getByTestId("floating-preview-toggle").click()
      await expect(float).toHaveAttribute("data-size", "small")
      await expect(media).toHaveCount(1)
      await page.screenshot({ path: `artifacts/settings-mobile-float-${width}x${height}-${theme}.png` })
      // Clean session: the header back button closes with no guard dialog.
      await panel.getByRole("button", { name: "Indietro", exact: true }).click()
      await expect(panel).toBeHidden()
      // Refill window for the shared defaults bucket before the next boot.
      await page.waitForTimeout(1000)
      expect(putUrls).toEqual([])
    })
  }
})
