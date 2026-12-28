import { test, expect, type Page } from "@playwright/test"
import { openSettings } from "./settings-helpers"

// Exit-confirm modal acceptance (unit-covered in
// src/__tests__/editor/components/settings-exit-confirm.test.tsx; this spec pins the
// real-browser behavior and is intentionally save-free: no PUT is issued on
// any path below). RUN DEFERRED to the final pre-push batch (see AGENTS.md
// Verification Strategy): do not run per-edit.

async function openPanel(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("pictorium_profile_id", "e2e-settings-exit-confirm")
    localStorage.setItem("pictorium_profile_stateless", "1")
    localStorage.setItem("pictorium_onboarding_done", "true")
    localStorage.setItem("preferred_lang", "it")
    localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
  })
  await page.goto("/")
  await expect(page.getByPlaceholder(/cerca/i)).toBeVisible()
  const dialog = await openSettings(page, "title")
  // Draft staged: the one Save is enabled, no PUT happened yet.
  await dialog.locator('input[type="range"]').first().fill("42")
  await expect(dialog.getByTestId("settings-save")).toBeEnabled()
  return dialog
}

const closeButton = (page: Page) => page.getByTestId("settings-shell").getByRole("button", { name: "Chiudi" }).filter({ visible: true })

test.describe("settings exit-confirm centered modal", () => {
  test("dirty X opens a centered blocking overlay; backdrop is blocked, Escape continues, discard closes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const dialog = await openPanel(page)
    await closeButton(page).click()

    const modal = page.getByTestId("settings-dirty-dialog")
    await expect(modal).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId("settings-dirty-save")).toContainText("Salva e chiudi")
    await expect(page.getByTestId("settings-dirty-continue")).toContainText("Continua a modificare")
    await expect(page.getByTestId("settings-dirty-discard")).toContainText("Esci senza salvare")

    // Centered card: its center sits near the viewport center.
    const card = await modal.boundingBox()
    const vp = page.viewportSize()
    expect(card).not.toBeNull()
    expect(vp).not.toBeNull()
    const cx = card!.x + card!.width / 2
    const cy = card!.y + card!.height / 2
    expect(Math.abs(cx - vp!.width / 2)).toBeLessThan(vp!.width * 0.2)
    expect(Math.abs(cy - vp!.height / 2)).toBeLessThan(vp!.height * 0.25)

    // Backdrop click (top-left corner, outside the centered card) is blocked:
    // the modal stays open and the draft is intact.
    await page.mouse.click(12, 12)
    await expect(modal).toBeVisible()
    await expect(page.getByTestId("settings-save")).toBeEnabled()

    // Escape resolves to continue-editing: modal gone, settings still open.
    await page.keyboard.press("Escape")
    await expect(modal).toBeHidden()
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId("settings-save")).toBeEnabled()

    // Discard exits without saving: the settings dialog closes.
    await closeButton(page).click()
    await expect(modal).toBeVisible()
    await page.getByTestId("settings-dirty-discard").click()
    await expect(dialog).toBeHidden({ timeout: 10_000 })
  })

  test("the phone X opens the same centered modal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const panel = await openPanel(page)
    await closeButton(page).click()

    const modal = page.getByTestId("settings-dirty-dialog")
    await expect(modal).toBeVisible({ timeout: 10_000 })
    const card = await modal.boundingBox()
    const vp = page.viewportSize()
    expect(card).not.toBeNull()
    expect(vp).not.toBeNull()
    const cx = card!.x + card!.width / 2
    expect(Math.abs(cx - vp!.width / 2)).toBeLessThan(vp!.width * 0.2)
    // Continue keeps the panel open with the draft intact.
    await page.getByTestId("settings-dirty-continue").click()
    await expect(modal).toBeHidden()
    await expect(panel).toBeVisible()
  })
})
