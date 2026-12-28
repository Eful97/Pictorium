import { test, expect } from "@playwright/test"
import { expectNoOverflow, gotoPage, openSettings, putFactory, saveSettings, seed } from "./settings-helpers"

// The settings window itself: it fits every screen, the poster stays in view,
// the Save bar is always there and a failed save can be tried again.

const POSTER_PAGES = ["preset", "layout", "image", "title", "ranking", "labels", "genre", "ratings", "quality", "network"]

test.beforeEach(async ({ page }) => {
  await putFactory(page)
  await seed(page, "it")
})

for (const [width, height] of [[1440, 900], [1024, 768], [820, 1180], [390, 844]] as const) {
  test(`${width}x${height}: every page fits, with the poster and Save in view`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height })
    await page.goto("/")
    const dialog = await openSettings(page)
    for (const shape of ["portrait", "landscape"]) {
      await dialog.getByTestId(`format-target-${shape}`).click()
      for (const id of POSTER_PAGES) {
        await gotoPage(dialog, id)
        await expectNoOverflow(page, dialog)
        await expect(dialog.getByTestId("defaults-preview-media")).toBeInViewport()
        await expect(dialog.getByTestId("settings-save")).toBeInViewport({ ratio: 1 })
      }
    }
    for (const id of ["language", "catalogs", "appearance", "keys", "backup", "status"]) {
      await gotoPage(dialog, id)
      await expectNoOverflow(page, dialog)
      await expect(dialog.getByTestId("settings-save")).toBeInViewport({ ratio: 1 })
    }
  })
}

test("a failed save says so, keeps the change and can be tried again", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/")
  const dialog = await openSettings(page, "image")
  const save = dialog.getByTestId("settings-save")
  await expect(save).toBeDisabled()
  const height = dialog.getByRole("slider", { name: "Altezza", exact: true })
  await height.fill("35")
  await expect(save).toBeEnabled()

  let fail = true
  await page.route("**/api/defaults**", async (route) => {
    if (fail && route.request().method() === "PUT") await route.fulfill({ status: 503, json: { error: "down" } })
    else await route.fallback()
  })
  await save.click()
  await expect(dialog.getByTestId("settings-save-status")).toContainText(/Errore/i, { timeout: 30_000 })
  await expect(height).toHaveValue("35")
  fail = false
  await saveSettings(dialog)
  await expect(save).toBeDisabled()
})
