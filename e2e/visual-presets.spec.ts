import { test, expect, type Locator, type Page } from "@playwright/test"
import { gotoPage, openSettings } from "./settings-helpers"

async function openPanel(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("pictorium_profile_id", "e2e-visual-presets")
    localStorage.setItem("pictorium_profile_stateless", "1")
    localStorage.setItem("pictorium_onboarding_done", "true")
    localStorage.setItem("preferred_lang", "it")
    localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
  })
  await page.goto("/")
  await expect(page.getByPlaceholder(/cerca/i)).toBeVisible()
  return openSettings(page)
}

test("personal styles are saved on the server and can be applied from another device", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const dialog = await openPanel(page)
  await gotoPage(dialog, "title")
  await dialog.locator('input[type="range"]').first().fill("42")
  await gotoPage(dialog, "preset")
  const name = `Cinema ${Date.now()}`
  await dialog.getByRole("textbox", { name: "Nome del preset" }).fill(name)
  const saveResponse = page.waitForResponse((res) => res.url().includes("/api/defaults/presets") && res.request().method() === "POST")
  // Staged like everything else: nothing is sent before the one Save.
  await dialog.getByTestId("visual-preset-create").click()
  await dialog.getByTestId("settings-save").click()
  expect((await saveResponse).ok()).toBeTruthy()

  const apply = (scope: Locator) => scope.getByRole("button", { name: `Applica: ${name}`, exact: true })
  const actions = (scope: Locator) => scope.getByRole("button", { name: `Azioni per ${name}`, exact: true })
  await expect(actions(dialog)).toBeVisible()
  // Updating is offered for the preset in use, and asks twice: saving a new one
  // never replaces an existing one.
  await gotoPage(dialog, "title")
  await dialog.locator('input[type="range"]').first().fill("50")
  await gotoPage(dialog, "preset")
  await apply(dialog).click()
  await gotoPage(dialog, "title")
  await dialog.locator('input[type="range"]').first().fill("66") // min 10, step 2
  await gotoPage(dialog, "preset")
  const update = dialog.getByTestId("visual-preset-update")
  await expect(update).toBeVisible()
  await update.click()
  const overwriteResponse = page.waitForResponse((res) => res.url().includes("/api/defaults/presets") && res.request().method() === "POST")
  await update.click()
  await dialog.getByTestId("settings-save").click()
  const overwritten = await (await overwriteResponse).json()
  expect(overwritten.presets.filter((preset: { name: string }) => preset.name === name)).toHaveLength(1)

  const secondContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const secondPage = await secondContext.newPage()
    const secondDialog = await openPanel(secondPage)
    if (await apply(secondDialog).count()) await apply(secondDialog).click()
    await gotoPage(secondDialog, "title")
    await expect(secondDialog.locator('input[type="range"]').first()).toHaveValue("66")
    await gotoPage(secondDialog, "preset")
    await actions(secondDialog).click()
    const deleted = secondPage.waitForResponse((res) => res.url().includes("/api/defaults/presets") && res.request().method() === "DELETE")
    await secondDialog.getByRole("button", { name: "Elimina", exact: true }).click()
    // Delete is staged too (89a2ec74): the global Save sends it.
    await secondDialog.getByTestId("settings-save").click()
    expect((await deleted).ok()).toBeTruthy()
    await expect(actions(secondDialog)).toHaveCount(0)
  } finally {
    await secondContext.close()
    const stored = await page.request.get("/api/defaults/presets")
    if (stored.ok()) {
      for (const preset of (await stored.json()).presets) {
        if (preset.name === name) await page.request.delete("/api/defaults/presets", { data: { id: preset.id } })
      }
    }
  }
})
