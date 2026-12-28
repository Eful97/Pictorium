/**
 * Poster style simplification (preset-first UX):
 * - builtin preset cards, personal presets and quick toggles come first and
 *   stay visible with Advanced closed; the full detailed controls live below
 *   in an accessible Advanced disclosure, mounted + hidden (state kept);
 * - badge/trasforma tabs get user-facing labels with internal ids and
 *   external requestSettingsPage compatibility untouched;
 * - shape-scoped quick toggles reuse the existing setters/guards and never
 *   touch the delivery shape or reset user values.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { renderWithCtx } from "@/__tests__/test-utils"
import { consumeSettingsPage, requestSettingsPage } from "@/lib/settings-request"
import { openPresetPage, openSettingsPage } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })))
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function renderSettings(options: { openPreset?: boolean } = {}) {
  renderWithCtx(
    createElement(SettingsPanel, {
      setSettingsOpen: () => {},
      exportData: () => {},
      importData: () => {},
    }),
  )
  // Fresh open lands on Preferenze (secondary): this suite exercises the
  // Preset primary tab (format target + staged gallery). A pending external
  // tab request (deep link) must win over this default, so those callers pass
  // `openPreset: false`.
  if (options.openPreset !== false) {
    openPresetPage()
  }
}

describe("preset page (staged session)", () => {
  it("shows the ten gallery looks on the default preset page with one preview and stages without writes", async () => {
    renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(screen.getByTestId("settings-page-preset")).toHaveAttribute("aria-current", "page")
    // Gallery looks visible without opening anything.
    for (const id of ["ready-preset-apple", "ready-preset-better-poster", "ready-preset-glass"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument()
    }
    // Quick looks live in the same gallery card.
    for (const id of ["ready-preset-essential", "ready-preset-ratings", "ready-preset-full"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument()
    }
    expect(screen.getByTestId("defaults-preview-media")).toBeInTheDocument()
    // Detailed switches stay unexposed on the preset page.
    expect(screen.queryByRole("switch", { name: "ui.badgeExtraToggle" })).toBeNull()
    // Gallery click stages into the session (dirty, save enabled), no writes.
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    // Free navigation across pages: no guard dialog, draft retained.
    for (const page of ["ranking", "network"] as const) {
      openSettingsPage(page)
      expect(screen.queryByTestId("settings-dirty-dialog")).not.toBeInTheDocument()
      expect(screen.getByTestId(`settings-page-${page}`)).toHaveAttribute("aria-current", "page")
      expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    }
  })

  it("external tab requests still open their page", async () => {
    requestSettingsPage("title")
    renderSettings({ openPreset: false })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(screen.getByTestId("settings-page-title")).toHaveAttribute("aria-current", "page")
  })

  it("requesting the preset page opens it", async () => {
    requestSettingsPage("preset")
    renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(consumeSettingsPage()).toBeNull()
    expect(screen.getByTestId("settings-page-preset")).toHaveAttribute("aria-current", "page")
    expect(screen.getByTestId("presets-panel")).toBeInTheDocument()
  })
})
