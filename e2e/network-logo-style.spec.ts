import { test, expect } from "@playwright/test"
import { openSettings } from "./settings-helpers"
import { putDefaultsWithRetry } from "./defaults-retry"

// Scelta Logo/Icona del network: dal bottone in Impostazioni all'URL di preview.
test("network icon style reaches the settings preview", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pictorium_profile_id", "e2e-network-style")
    localStorage.setItem("pictorium_profile_stateless", "1")
    localStorage.setItem("pictorium_onboarding_done", "true")
    localStorage.setItem("preferred_lang", "it")
    localStorage.setItem("tmdb_key", "mock-tmdb-key-0000000000")
  })
  await page.goto("/")
  await putDefaultsWithRetry(page, "reset network style", { networkLogo: true, networkLogoStyle: "logo" })
  await page.goto("/")
  const dialog = await openSettings(page, "network")
  const group = dialog.getByRole("group", { name: "Logo Network", exact: true })
  await expect(group.getByRole("button", { name: "Logo", exact: true })).toHaveAttribute("aria-pressed", "true")
  const preview = page.waitForRequest((r) => r.url().includes("/api/poster/") && r.url().includes("netStyle=icon"))
  await group.getByRole("button", { name: "Icona", exact: true }).click()
  await preview
  await expect(group.getByRole("button", { name: "Icona", exact: true })).toHaveAttribute("aria-pressed", "true")
  await page.screenshot({ path: test.info().outputPath("network-style.png") })
  await putDefaultsWithRetry(page, "restore network style", { networkLogoStyle: "logo" })
})
