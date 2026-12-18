import { describe, expect, it, beforeEach, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const m = vi.hoisted(() => ({
  http: vi.fn(),
  loadMappings: vi.fn(async () => {}),
  navigateToPoster: vi.fn(),
  mappings: [] as unknown[],
}))
vi.mock("@/lib/http", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/http")>(),
  http: (...args: unknown[]) => m.http(...args),
  userFetch: async () => ({ json: async () => ({}) }),
}))
vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/contexts/TranslationContext")>(),
  useT: () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key}:${JSON.stringify(vars)}` : key, lang: "it" }),
}))
vi.mock("@/lib/context", () => ({
  usePSelector: (pick: (v: Record<string, unknown>) => unknown) => pick({
    allMappings: m.mappings, loadMappings: m.loadMappings, navigateToPoster: m.navigateToPoster,
    tmdbKey: "", tvdbApiKey: "", lang: "it", router: { push: vi.fn() },
  }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { OrderingsView } from "@/components/OrderingsView"

const tv = (tmdbId: number, title: string, episodeGroupId: string | null = "standard") => ({
  mediaType: "tv", tmdbId, title, posterPath: "/p.jpg", episodeGroupId, updatedAt: "2026-12-01T00:00:00.000Z",
})

describe("OrderingsView bulk select + restore", () => {
  beforeEach(() => {
    m.http.mockReset().mockResolvedValue({})
    m.loadMappings.mockClear()
    m.mappings = [tv(1, "Alpha"), tv(2, "Beta"), tv(3, "Gamma"), tv(4, "NoOrder", null)]
  })

  it("selects rows, select-all follows the filter, and one confirm restores them all", async () => {
    render(<OrderingsView />)
    expect(screen.getAllByTestId("ordering-row")).toHaveLength(3)

    fireEvent.click(screen.getByTestId("orderings-select-toggle"))
    expect(screen.getByTestId("orderings-bulk-reset")).toHaveProperty("disabled", true)

    fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Beta" }))
    expect(screen.getByTestId("orderings-bulk-bar").textContent).toContain('"count":2')

    // select-all acts on the filtered rows only
    fireEvent.change(screen.getByPlaceholderText("ui.filterPlaceholder"), { target: { value: "gam" } })
    fireEvent.click(screen.getByRole("checkbox", { name: "ui.selectAll" }))
    expect(screen.getByRole("checkbox", { name: "Gamma" }).getAttribute("aria-checked")).toBe("true")

    fireEvent.change(screen.getByPlaceholderText("ui.filterPlaceholder"), { target: { value: "" } })
    fireEvent.click(screen.getByTestId("orderings-bulk-reset"))
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(within(dialog).getByText("ui.orderingReset"))

    await waitFor(() => expect(m.http).toHaveBeenCalledTimes(3))
    const urls = m.http.mock.calls.map((c) => c[0]).sort()
    expect(urls).toEqual(["/api/mappings/tv:1", "/api/mappings/tv:2", "/api/mappings/tv:3"])
    for (const call of m.http.mock.calls) {
      expect(call[1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ episodeGroupId: null }) })
    }
    await waitFor(() => expect(m.loadMappings).toHaveBeenCalledTimes(1))
  })

  it("keeps failed rows selected and exits select mode only on full success", async () => {
    m.http.mockImplementation(async (url: string) => {
      if (url.endsWith("tv:2")) throw new Error("boom")
      return {}
    })
    render(<OrderingsView />)
    fireEvent.click(screen.getByTestId("orderings-select-toggle"))
    fireEvent.click(screen.getByRole("checkbox", { name: "ui.selectAll" }))
    fireEvent.click(screen.getByTestId("orderings-bulk-reset"))
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("ui.orderingReset"))

    await waitFor(() => expect(m.loadMappings).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId("orderings-bulk-bar").textContent).toContain('"count":1'))
    expect(screen.getByRole("checkbox", { name: "Beta" }).getAttribute("aria-checked")).toBe("true")
  })

  it("outside select mode the row keeps edit/reset actions and no checkbox", () => {
    render(<OrderingsView />)
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0)
    expect(screen.getAllByTestId("ordering-edit")).toHaveLength(3)
  })
})
