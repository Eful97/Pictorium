import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, within, act } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import {
  __resetAdminTokenForTests,
  clearAdminToken,
  setAdminToken,
} from "@/lib/admin-token"

// UserSpaceSection requires the Next app router: same mock as EditViewGate.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

import { toast } from "sonner"
import { closeSettings, openSettingsPage, setFormatTarget } from "@/__tests__/helpers/settings-pages"

let puts: { url: string; body: Record<string, unknown> }[]
let putOk = true
let presetList: unknown[] = []

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
      const u = String(url)
      if (init?.method === "PUT" && u.includes("/api/defaults")) {
        puts.push({ url: u, body: JSON.parse(init.body as string) })
        return {
          ok: putOk,
          status: putOk ? 200 : 500,
          headers: { get: () => null },
          json: async () => ({}),
        }
      }
      if (u.includes("/api/defaults/presets")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({ presets: presetList }),
        }
      }
      if (u.includes("/api/custom-rating/test")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({ ok: true, status: 200, ms: 3, ratings: [] }),
        }
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
    }),
  )
}

function storageSnapshot(): string {
  const out: Record<string, string | null> = {}
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i)!
    if (k.includes("badgeDefaults") || k.includes("pictorium")) out[k] = localStorage.getItem(k)
  }
  return JSON.stringify(out)
}

function renderPanel(props?: { setSettingsOpen?: () => void }) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const setSettingsOpen = props?.setSettingsOpen ?? (() => {})
  const rendered = renderWithCtx(
    createElement(
      "div",
      null,
      createElement(SettingsPanel, {
        setSettingsOpen,
        exportData: () => {},
        importData: () => {},
      }),
      createElement(Probe),
    ),
  )
  return { ctx: () => ctx as unknown as PosterEditorCtx, setSettingsOpen, container: rendered.container }
}

beforeEach(() => {
  localStorage.clear()
  puts = []
  putOk = true
  presetList = []
  vi.clearAllMocks()
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  stubFetch()
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 })
})

describe("SettingsPanel navigation", () => {

  it("the space page appears with multi-user on", async () => {
    resetGuestGuardForTests()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
        const u = String(url)
        if (u.includes("/api/status")) {
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ multiUser: true }) }
        }
        if (init?.method === "PUT" && u.includes("/api/defaults")) {
          puts.push({ url: u, body: JSON.parse(init.body as string) })
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) }
        }
        if (u.includes("/api/defaults/presets")) {
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ presets: [] }) }
        }
        return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
      }),
    )
    renderPanel()
    await screen.findByTestId("presets-panel")
    fireEvent.click(screen.getByTestId("settings-section-general"))
    fireEvent.click(await screen.findByTestId("settings-page-space"))
    expect(await screen.findByRole("button", { name: "ui.userSpaceCreate" })).toBeInTheDocument()
    // The keys live in the space: no instance keys page.
    expect(screen.queryByTestId("settings-page-keys")).toBeNull()
    resetGuestGuardForTests()
  })

  it("fresh open lands on the presets", async () => {
    renderPanel()
    await screen.findByTestId("presets-panel")
    expect(screen.getByTestId("settings-page-preset")).toHaveAttribute("aria-current", "page")
    expect(screen.queryByTestId("settings-page-space")).toBeNull()
  })

  it("does not render API key inputs", async () => {
    renderPanel()
    await screen.findByTestId("presets-panel")
    expect(screen.queryByPlaceholderText("ui.tmdbKeyPlaceholder")).toBeNull()
    expect(screen.queryByPlaceholderText("ui.mdblistKeyPlaceholder")).toBeNull()
    expect(screen.queryByPlaceholderText("ui.tvdbKeyPlaceholder")).toBeNull()
  })
})

describe("SettingsPanel staged session + global save", () => {
  it("preset clicks stage locally: no PUT and no local writes until Save", async () => {
    const { ctx } = renderPanel()
    await screen.findByTestId("ready-preset-apple")
    const before = storageSnapshot()
    const putsBefore = puts.length
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    // Staged highlight, still on the same page.
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByTestId("presets-panel")).toBeInTheDocument()
    expect(puts).toHaveLength(putsBefore)
    expect(storageSnapshot()).toBe(before)
    // Outer live truth untouched (staged only).
    expect(ctx().defaultBadgeStyle).not.toBe("minimal")
    // Save is now enabled with an unsaved status.
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    expect(screen.getByTestId("settings-save-status")).toHaveTextContent("ui.unsavedChanges")
  })

  it("one Save persists every page with a single PUT and stays on the page", async () => {
    const { ctx } = renderPanel()
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    openSettingsPage("genre")
    const rating = screen.getByRole("button", { name: "ui.badgeRating" })
    if (rating.getAttribute("aria-pressed") !== "true") fireEvent.click(rating)
    expect(puts).toHaveLength(0)
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.synced")
    expect(puts).toHaveLength(1)
    // Still on the page (no close, no navigation).
    expect(screen.getByTestId("settings-page-genre")).toHaveAttribute("aria-current", "page")
    expect(screen.getByTestId("settings-save")).toBeDisabled()
    expect(toast.success).toHaveBeenCalledWith("ui.saved")
    // Outer truth converged on the staged values.
    expect(ctx().defaultBadgeRating).toBe(true)
  })

  it("stages seasonal keywords until Save, then persists on the single footer Save", async () => {
    const setHalloween = vi.fn()
    const setChristmas = vi.fn()
    renderWithCtx(
      createElement(SettingsPanel, {
        setSettingsOpen: () => {},
        exportData: () => {},
        importData: () => {},
      }),
      {
        seasonalHalloweenKeywords: [],
        seasonalChristmasKeywords: [],
        setSeasonalHalloweenKeywords: setHalloween,
        setSeasonalChristmasKeywords: setChristmas,
      } as never,
    )
    await screen.findByTestId("presets-panel")
    openSettingsPage("catalogs")
    const input = screen.getByLabelText("ui.seasonalHalloweenKeywords") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "spooky night" } })
    fireEvent.blur(input)
    // Staged: no live write and no defaults PUT before the footer Save.
    expect(setHalloween).not.toHaveBeenCalled()
    expect(setChristmas).not.toHaveBeenCalled()
    expect(puts).toHaveLength(0)
    // A keyword-only draft enables the single Save and marks it unsaved.
    const save = screen.getByTestId("settings-save")
    expect(save).not.toBeDisabled()
    expect(screen.getByTestId("settings-save-status")).toHaveTextContent("ui.unsavedChanges")
    fireEvent.click(save)
    await vi.waitFor(() => expect(setHalloween).toHaveBeenCalledWith(["spooky night"]))
    expect(setChristmas).toHaveBeenCalledWith([])
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("ui.saved"))
  })

  it("catalog draft refused by the server: no success toast, still dirty, Save retries", async () => {
    vi.mocked(toast.success).mockClear()
    const waitForCatalogSync = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const setHide = vi.fn()
    renderWithCtx(
      createElement(SettingsPanel, { setSettingsOpen: () => {}, exportData: () => {}, importData: () => {} }),
      { hideUnreleasedMovies: false, setHideUnreleasedMovies: setHide, waitForCatalogSync } as never,
    )
    await screen.findByTestId("presets-panel")
    openSettingsPage("catalogs")
    fireEvent.click(screen.getByRole("switch", { name: "ui.hideUnreleasedMovies" }))
    fireEvent.click(screen.getByTestId("settings-save"))
    await vi.waitFor(() => expect(screen.getByTestId("settings-save-status")).toHaveTextContent("ui.saveError"))
    expect(setHide).toHaveBeenCalledWith(true)
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()

    fireEvent.click(screen.getByTestId("settings-save"))
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("ui.saved"))
    expect(waitForCatalogSync).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId("settings-save")).toBeDisabled()
  })

  it("failed save keeps the editable draft and the global Save retries on the same page", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-full"))
    expect(screen.getByTestId("ready-preset-full")).toHaveAttribute("aria-pressed", "true")
    putOk = false
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.saveError")
    expect(toast.error).toHaveBeenCalledWith("ui.saveError")
    expect(puts).toHaveLength(1)
    // Draft retained and still editable: still dirty, selection kept, no
    // extra retry button — the single global Save retries.
    expect(screen.queryByTestId("settings-retry")).not.toBeInTheDocument()
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    expect(screen.getByTestId("ready-preset-full")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByTestId("settings-save-status")).toHaveTextContent("ui.saveError")
    // Retry via the same global Save persists and clears the error.
    putOk = true
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.synced")
    expect(puts).toHaveLength(2)
    expect(toast.success).toHaveBeenCalledWith("ui.saved")
  })

  it("save is disabled while clean with an honest pre-save status", async () => {
    renderPanel()
    await screen.findByTestId("presets-panel")
    expect(screen.getByTestId("settings-save")).toBeDisabled()
    expect(screen.getByTestId("settings-save-status")).toHaveTextContent("ui.settingsNotSavedYet")
    expect(screen.queryByTestId("settings-retry")).not.toBeInTheDocument()
  })

  it("custom rating test is disabled while dirty and never flushes the draft", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    openSettingsPage("ratings")
    const customSwitch = screen.getByRole("switch", { name: "ui.customRatings" })
    if (customSwitch.getAttribute("aria-checked") !== "true") fireEvent.click(customSwitch)
    fireEvent.change(screen.getByPlaceholderText("https://example.com/ratings/{imdbId}"), {
      target: { value: "https://example.com/ratings/{imdbId}" },
    })
    const testBtn = screen.getByRole("button", { name: "ui.customRatingTest" })
    expect(testBtn).toBeDisabled()
    expect(screen.getByText("ui.customRatingSaveFirstHint")).toBeInTheDocument()
    // The endpoint writes nothing and the staged draft was never flushed.
    expect(puts).toHaveLength(0)
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.synced")
    expect(puts).toHaveLength(1)
    // Clean session: testing is available again.
    expect(screen.getByRole("button", { name: "ui.customRatingTest" })).not.toBeDisabled()
  })
})

describe("SettingsPanel dirty-guard close paths", () => {
  it("page switch with a dirty draft navigates freely with no dialog (edits retained)", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    openSettingsPage("ranking")
    // Free navigation: the tab applied immediately, no guard dialog.
    expect(screen.queryByTestId("settings-dirty-dialog")).not.toBeInTheDocument()
    expect(screen.getByTestId("settings-page-ranking")).toHaveAttribute("aria-current", "page")
    // Draft retained across the switch: still dirty, Save enabled.
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    openSettingsPage("preset")
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "true")
  })

  it("X, Escape and the external toolbar path all warn when dirty; backdrop clicks are blocked", async () => {
    const closeSpy = vi.fn()
    renderPanel({ setSettingsOpen: closeSpy })
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    // X close.
    closeSettings()
    expect(screen.getByTestId("settings-dirty-dialog")).toBeInTheDocument()
    expect(closeSpy).not.toHaveBeenCalled()
    // Backdrop click on the centered overlay never resolves (no silent
    // discard): the modal stays open with the draft intact. The settings
    // shell underneath is aria-hidden while the modal owns the dialog role.
    fireEvent.click(screen.getByRole("dialog"))
    expect(screen.getByTestId("settings-dirty-dialog")).toBeInTheDocument()
    expect(closeSpy).not.toHaveBeenCalled()
    expect(puts).toHaveLength(0)
    fireEvent.click(screen.getByTestId("settings-dirty-continue"))
    // Escape close.
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.getByTestId("settings-dirty-dialog")).toBeInTheDocument()
    fireEvent.click(screen.getByTestId("settings-dirty-continue"))
    // External toolbar toggle path (shell event, never a direct unmount).
    act(() => { window.dispatchEvent(new CustomEvent("pictorium:settings-close-request")) })
    expect(screen.getByTestId("settings-dirty-dialog")).toBeInTheDocument()
    // Confirmed discard closes exactly once with no PUT.
    fireEvent.click(screen.getByTestId("settings-dirty-discard"))
    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(closeSpy).toHaveBeenCalledWith(false)
    expect(puts).toHaveLength(0)
  })

  it("clean close needs no warning on any path", async () => {
    const closeSpy = vi.fn()
    renderPanel({ setSettingsOpen: closeSpy })
    await screen.findByTestId("presets-panel")
    closeSettings()
    expect(closeSpy).toHaveBeenCalledWith(false)
    expect(screen.queryByTestId("settings-dirty-dialog")).not.toBeInTheDocument()
  })

  it("guarded action runs only on confirmed close, never implicitly", async () => {
    const closeSpy = vi.fn()
    renderPanel({ setSettingsOpen: closeSpy })
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    fireEvent.click(screen.getByTestId("settings-open-catalog-order"))
    // Guarded: nothing ran yet.
    expect(closeSpy).not.toHaveBeenCalled()
    expect(screen.getByTestId("settings-dirty-dialog")).toBeInTheDocument()
    // Continue: pending action dropped, still open.
    fireEvent.click(screen.getByTestId("settings-dirty-continue"))
    expect(closeSpy).not.toHaveBeenCalled()
    // Confirmed: close first, then the action.
    fireEvent.click(screen.getByTestId("settings-open-catalog-order"))
    fireEvent.click(screen.getByTestId("settings-dirty-discard"))
    expect(closeSpy).toHaveBeenCalledWith(false)
  })
})

describe("SettingsPanel shape and resize", () => {
  it("edit target survives page switches and never touches the delivery format", async () => {
    const { ctx } = renderPanel()
    await screen.findByTestId("presets-panel")
    openSettingsPage("preset")
    const deliveryBefore = ctx().defaultPosterShape
    setFormatTarget("landscape")
    // Preset apply on landscape: portrait flats untouched, delivery intact.
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    expect(puts).toHaveLength(0)
    expect(ctx().defaultPosterShape).toBe(deliveryBefore)
    openSettingsPage("ranking")
    expect(screen.getByTestId("format-target-landscape")).toHaveAttribute("aria-pressed", "true")
    openSettingsPage("preset")
    expect(screen.getByTestId("format-target-landscape")).toHaveAttribute("aria-pressed", "true")
  })

  it("single responsive owner: page and draft survive resize with one dialog", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    openSettingsPage("ranking")
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 })
    act(() => { window.dispatchEvent(new Event("resize")) })
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    // Same page, same staged draft after the form-factor switch.
    expect(screen.getByTestId("settings-page-ranking")).toHaveAttribute("aria-current", "page")
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 })
    act(() => { window.dispatchEvent(new Event("resize")) })
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
  })

  it("traps focus inside the desktop dialog on Tab and Shift+Tab", async () => {
    renderPanel()
    await screen.findByTestId("presets-panel")
    const dialog = screen.getByRole("dialog")
    const focusable = dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    expect(focusable.length).toBeGreaterThan(1)
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    last.focus()
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false })
    expect(document.activeElement).toBe(first)
    first.focus()
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it("dirty dialog traps focus and restores it on resolve", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    // Close path (not tab navigation) owns the guard dialog.
    closeSettings()
    const dialog = screen.getByTestId("settings-dirty-dialog")
    expect(document.activeElement).toBe(screen.getByTestId("settings-dirty-continue"))
    const buttons = within(dialog).getAllByRole("button")
    // Three actions: save first (primary), safe continue, exit-discard.
    expect(buttons.map((b) => b.getAttribute("data-testid"))).toEqual([
      "settings-dirty-save",
      "settings-dirty-continue",
      "settings-dirty-discard",
    ])
    const last = buttons[buttons.length - 1]
    last.focus()
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false })
    expect(document.activeElement).toBe(screen.getByTestId("settings-dirty-save"))
    fireEvent.click(screen.getByTestId("settings-dirty-continue"))
    expect(screen.queryByTestId("settings-dirty-dialog")).not.toBeInTheDocument()
  })
})

describe("SettingsPanel data pages", () => {
  it("keeps export/import apart from the diagnostics", async () => {
    renderPanel()
    await screen.findByTestId("presets-panel")
    openSettingsPage("backup")
    expect(screen.getByText("ui.exportJson")).toBeInTheDocument()
    expect(screen.getByText("ui.importJson")).toBeInTheDocument()
    const clear = { name: "ui.settingsEmpty: ui.clearCache" }
    expect(screen.queryByRole("button", clear)).toBeNull()
    openSettingsPage("status")
    expect(screen.getByRole("button", clear)).toBeInTheDocument()
  })

  it("shows the admin token card only when the server has ADMIN_TOKEN", async () => {
    resetGuestGuardForTests()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown) =>
        String(url).includes("/api/auth/pin")
          ? { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ hasPin: false, hasAdminToken: true }) }
          : { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) },
      ),
    )
    renderPanel()
    await screen.findByTestId("presets-panel")
    openSettingsPage("status")
    expect(await screen.findByText("ui.adminTokenTitle")).toBeInTheDocument()
    resetGuestGuardForTests()
  })

  it("shows server resources only with admin token when cache status answers", async () => {
    setAdminToken("test-token")
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: unknown) => {
          const u = String(url)
          if (u.includes("/api/cache/status")) {
            return {
              ok: true,
              status: 200,
              headers: { get: () => null },
              json: async () => ({
                totalEntries: 7,
                system: {
                  memory: { rssMb: 110, heapUsedMb: 54, heapTotalMb: 78 },
                  uptimeSeconds: 195,
                },
              }),
            }
          }
          return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
        }),
      )
      renderPanel()
      await screen.findByTestId("presets-panel")
      openSettingsPage("status")
      expect(await screen.findByText(/ui\.statusMemoryRss/)).toBeInTheDocument()
      const link = screen.getByRole("link", { name: "ui.settingsOpen" })
      expect(link).toHaveAttribute("href", "/status")
    } finally {
      clearAdminToken()
    }
  })

  it("hides server resources without admin token even when the endpoint is open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown) => {
        const u = String(url)
        if (u.includes("/api/cache/status")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => ({
              totalEntries: 7,
              system: {
                memory: { rssMb: 110, heapUsedMb: 54, heapTotalMb: 78 },
                uptimeSeconds: 195,
              },
            }),
          }
        }
        return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
      }),
    )
    renderPanel()
    await screen.findByTestId("presets-panel")
    openSettingsPage("status")
    await screen.findByText("ui.clearCache")
    expect(screen.queryByText(/ui\.statusMemoryRss/)).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "ui.settingsOpen" })).not.toBeInTheDocument()
  })
})
