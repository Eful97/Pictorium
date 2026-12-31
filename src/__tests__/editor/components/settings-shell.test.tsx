import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, act } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { GENERAL_PAGES, POSTER_PAGES } from "@/lib/settings-pages"
import { requestSettingsPage } from "@/lib/settings-request"
import { renderWithCtx } from "@/__tests__/test-utils"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"

// UserSpaceSection requires the Next app router: same mock as EditViewGate.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: { url: string; body: Record<string, unknown> }[]
let putOk = true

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
          json: async () => ({ presets: [] }),
        }
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
    }),
  )
}

function renderPanel(props?: { setSettingsOpen?: (v: boolean) => void }) {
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

async function makeDirty() {
  fireEvent.click(await screen.findByTestId("ready-preset-apple"))
  expect(screen.getByTestId("settings-save")).not.toBeDisabled()
}

function closeViaX() {
  // One close button per layout (phone/tablet on the stage, desktop on the page).
  fireEvent.click(screen.getAllByRole("button", { name: /Chiudi|Close|ui\.close/i })[0])
}

beforeEach(() => {
  localStorage.clear()
  puts = []
  putOk = true
  vi.clearAllMocks()
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  stubFetch()
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 })
})

const go = (page: string) => fireEvent.click(screen.getByTestId(`settings-page-${page}`))
const section = (id: "poster" | "general") => fireEvent.click(screen.getByTestId(`settings-section-${id}`))
const isShown = (el: Element) => !el.closest("[hidden], .hidden")

/** Controls the open page really shows (the other sections stay mounted, hidden). */
function shownControls() {
  return Array.from(screen.getByTestId("settings-controls").querySelectorAll("button, input, select")).filter(isShown)
}

describe("redesigned settings panel", () => {

  it("every page opens and shows at least one control", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    for (const { id } of POSTER_PAGES) {
      go(id)
      expect(screen.getByTestId(`settings-page-${id}`)).toHaveAttribute("aria-current", "page")
      expect(shownControls().length, id).toBeGreaterThan(0)
    }
    section("general")
    // A single instance keeps PIN and keys under "My space": no separate Security page.
    await waitFor(() => expect(screen.queryByTestId("settings-page-security")).toBeNull())
    for (const { id } of GENERAL_PAGES) {
      if (id === "security") continue
      go(id)
      await waitFor(() => expect(shownControls().length, id).toBeGreaterThan(0))
    }
  })

  it("each section comes back to the page left open", () => {
    renderPanel()
    go("title")
    section("general")
    go("backup")
    section("poster")
    expect(screen.getByTestId("settings-page-title")).toHaveAttribute("aria-current", "page")
    section("general")
    expect(screen.getByTestId("settings-page-backup")).toHaveAttribute("aria-current", "page")
  })

  it("the thumbnails format has its own page and gives the previous one back", () => {
    const { ctx } = renderPanel()
    go("quality")
    fireEvent.click(screen.getByTestId("format-target-thumbnail"))
    expect(screen.getByTestId("settings-page-thumbnails")).toHaveAttribute("aria-current", "page")
    expect(screen.queryByTestId("settings-page-quality")).toBeNull()
    expect(ctx().editTargetShape).toBe("thumbnail")
    fireEvent.click(screen.getByTestId("format-target-landscape"))
    expect(screen.getByTestId("settings-page-quality")).toHaveAttribute("aria-current", "page")
    expect(ctx().editTargetShape).toBe("landscape")
  })

  it("a search result opens the page of its control, also across sections", () => {
    renderPanel()
    section("general")
    const input = screen.getAllByRole("combobox", { name: /settingsSearchPlaceholder|Cerca|Search/i })[0]
    fireEvent.change(input, { target: { value: "logoShadow" } })
    fireEvent.click(screen.getAllByRole("option", { name: /logoShadow/ })[0])
    expect(screen.getByTestId("settings-page-title")).toHaveAttribute("aria-current", "page")
  })

  it("old links land on the page that took the tab's place", async () => {
    requestSettingsPage("security")
    renderPanel()
    await waitFor(() => expect(screen.getByTestId("settings-page-space")).toHaveAttribute("aria-current", "page"))
  })

  it("the save bar shows only with changes; Cancel drops them, Save writes them once", async () => {
    renderPanel()
    expect(screen.getByTestId("settings-save")).toBeDisabled()
    await makeDirty()
    fireEvent.click(screen.getByTestId("settings-discard"))
    expect(screen.getByTestId("settings-save")).toBeDisabled()
    expect(puts).toHaveLength(0)
    await makeDirty()
    await act(async () => { fireEvent.click(screen.getByTestId("settings-save")) })
    await waitFor(() => expect(puts).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId("settings-save")).toBeDisabled())
  })

  it("a failed save keeps the changes and the bar", async () => {
    putOk = false
    renderPanel()
    await makeDirty()
    await act(async () => { fireEvent.click(screen.getByTestId("settings-save")) })
    await waitFor(() => expect(puts.length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.getByTestId("settings-save")).not.toBeDisabled())
  })

  it("closing asks first only when something is not saved", async () => {
    const setSettingsOpen = vi.fn()
    renderPanel({ setSettingsOpen })
    await makeDirty()
    closeViaX()
    expect(setSettingsOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId("settings-dirty-continue"))
    expect(screen.queryByTestId("settings-dirty-dialog")).toBeNull()
    fireEvent.click(screen.getByTestId("settings-discard"))
    closeViaX()
    expect(setSettingsOpen).toHaveBeenCalledWith(false)
  })

  it("a change made elsewhere shows the notice without touching the draft", async () => {
    const { ctx } = renderPanel()
    await makeDirty()
    act(() => ctx().setDefaultBadgeItemTransforms("rating:imdb=130,5,0"))
    expect(screen.getByTestId("settings-conflict")).toBeInTheDocument()
    fireEvent.click(screen.getByTestId("settings-conflict-discard"))
    expect(screen.queryByTestId("settings-conflict")).toBeNull()
  })
})
