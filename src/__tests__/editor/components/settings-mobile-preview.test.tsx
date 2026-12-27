import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, within, waitFor } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { renderWithCtx } from "@/__tests__/test-utils"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { openPresetPage } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: { url: string; body: Record<string, unknown> }[]

/** Deterministic preview-title results for the floating search dialog. */
const FLOATING_SEARCH_RESULTS = [
  {
    id: 1399,
    media_type: "tv",
    name: "La casa di carta",
    poster_path: "/casa.jpg",
    first_air_date: "2017-05-02",
    vote_average: 8.2,
  },
  {
    id: 19995,
    media_type: "movie",
    title: "Avatar",
    poster_path: "/avatar.jpg",
    release_date: "2009-12-10",
    vote_average: 7.6,
  },
]

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
      const u = String(url)
      if (init?.method === "PUT" && u.includes("/api/defaults")) {
        puts.push({ url: u, body: JSON.parse(init.body as string) })
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}), text: async () => "{}" }
      }
      if (u.includes("/api/defaults/presets")) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ presets: [] }), text: async () => '{"presets":[]}' }
      }
      if (u.includes("/api/custom-rating/test")) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true }), text: async () => '{"ok":true}' }
      }
      if (u.includes("/api/tmdb/search")) {
        const q = new URL(u, "http://localhost").searchParams.get("q") ?? ""
        const results = q.toLowerCase().includes("empty")
          ? []
          : FLOATING_SEARCH_RESULTS.filter((r) =>
              (r.title || r.name || "").toLowerCase().includes(q.trim().toLowerCase().slice(0, 4)),
            )
        const payload = { results, total_results: results.length, total_pages: 1 }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => payload,
          text: async () => JSON.stringify(payload),
        }
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}), text: async () => "" }
    }),
  )
}

/** Transport-level fake XHR: serves the real preview blob path in jsdom. */
class FakeXHR {
  static urls: string[] = []
  status = 200
  response: Blob | null = null
  responseType = ""
  timeout = 0
  onprogress: ((e: never) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  open(_method: string, url: string) {
    FakeXHR.urls.push(url)
  }
  send() {
    queueMicrotask(() => {
      this.response = new Blob(["fake-poster"], { type: "image/png" })
      this.onload?.()
    })
  }
  abort() {}
}

function renderPanel() {
  const view = renderWithCtx(
    createElement(SettingsPanel, {
      setSettingsOpen: () => {},
      exportData: () => {},
      importData: () => {},
    }),
  )
  // Fresh open lands on Preferenze (secondary): the floating preview, title
  // search and format target are primary-tab surfaces. Starting on Preset
  // keeps the previous default and still lets tests switch to secondaries.
  openPresetPage()
  return view
}

function setMobileWidth(w: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: w })
}

beforeEach(() => {
  localStorage.clear()
  puts = []
  vi.clearAllMocks()
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  stubFetch()
  setMobileWidth(390)
})

describe("settings phone title search (preview only)", () => {
  beforeEach(() => {
    FakeXHR.urls = []
    let blobN = 0
    vi.stubGlobal("XMLHttpRequest", FakeXHR)
    Object.assign(URL, {
      createObjectURL: vi.fn(() => `blob:fake-${++blobN}`),
      revokeObjectURL: vi.fn(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    stubFetch()
  })

  function searchBox() {
    return within(screen.getByTestId("defaults-preview-title-search")).getByRole("textbox")
  }

  it("selecting a tv title switches only the preview path/alt, keeps shape and draft clean", { timeout: 15000 }, async () => {
    renderPanel()
    await screen.findByTestId("presets-panel")
    const box = searchBox()
    fireEvent.change(box, { target: { value: "casa" } })
    fireEvent.keyDown(box, { key: "Enter" })
    const option = await screen.findByRole("option", { name: /La casa di carta/ })
    await waitFor(() => {
      expect(FakeXHR.urls.some((u) => u.includes("/api/poster/movie/19995"))).toBe(true)
    })
    const n = FakeXHR.urls.length
    fireEvent.click(option)
    // Preview-only: the poster path flips to tv/1399 while the staged draft
    // stays clean (Save disabled) and the shape stays portrait.
    await waitFor(() => {
      expect(FakeXHR.urls.slice(n).some((u) => u.includes("/api/poster/tv/1399"))).toBe(true)
    })
    expect(await screen.findByAltText("La casa di carta")).toBeInTheDocument()
    expect(screen.getByTestId("defaults-preview-media").className).toMatch(/aspect-\[2\/3\]/)
    expect(screen.queryByAltText("Avatar")).toBeNull()
    // Still inside settings: no navigation, no PUT.
    expect(screen.getByTestId("settings-shell")).toBeInTheDocument()
    expect(screen.getByTestId("settings-save")).toBeDisabled()
    expect(puts).toHaveLength(0)
    // Reset restores the Avatar sample without persisting.
    fireEvent.click(screen.getByLabelText("ui.defaultsPreviewReset"))
    await waitFor(() => {
      expect(FakeXHR.urls.filter((u) => u.includes("/api/poster/movie/19995")).length).toBeGreaterThanOrEqual(2)
    })
    expect(await screen.findByAltText("Avatar")).toBeInTheDocument()
    expect(screen.getByTestId("settings-save")).toBeDisabled()
    expect(puts).toHaveLength(0)
  })

  it("shows the no-key notice without credentials and never fails", async () => {
    renderWithCtx(
      createElement(SettingsPanel, {
        setSettingsOpen: () => {},
        exportData: () => {},
        importData: () => {},
      }),
      { tmdbKey: "", serverHasTmdbKey: false },
    )
    await screen.findByTestId("presets-panel")
    openPresetPage()
    expect(screen.getByText("ui.noKey")).toBeInTheDocument()
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(puts).toHaveLength(0)
  })
})
