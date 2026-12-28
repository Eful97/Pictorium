import { beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { CataloghiView } from "@/components/CataloghiView"
import { MOCK_CTX, renderWithCtx } from "@/__tests__/test-utils"
import { PictoriumProvider } from "@/lib/context"
import { PosterEditorProvider } from "@/lib/contexts/PosterEditorContext"
import { ThemeProvider } from "@/lib/contexts/ThemeContext"
import { userFetch } from "@/lib/http"

vi.mock("@/components/RankingSourceSection", () => ({ RankingSourceSection: () => null }))
vi.mock("@/lib/http", () => ({ userFetch: vi.fn() }))
vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/contexts/TranslationContext")>(),
  useT: () => ({ t: (key: string) => key }),
}))
vi.mock("@/components/CustomCatalogModal", () => ({ CustomCatalogModal: () => null }))
vi.mock("@/components/CatalogManagerModal", () => ({ CatalogManagerModal: () => null }))
// The source picker itself owns identical "ui.movie — Top 20" labels: mock it
// away so row-title queries below can only match the JustWatch pair rows.

const cat = { id: "audit", name: "Audit list", type: "mixed" as const, url: "https://mdblist.com/lists/audit/list" }
const movie = { id: 1, media_type: "movie", title: "Preview movie", poster_path: "/movie.jpg" }
const tv = { id: 2, media_type: "tv", title: "Full series", poster_path: "/tv.jpg" }
const response = (items: unknown[], status = "ok") => new Response(JSON.stringify({ items, status, total: items.length }))
const mockedFetch = vi.mocked(userFetch)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
  mockedFetch.mockImplementation(async url => response(String(url).includes("media_type=tv") ? [tv] : [movie]))
})

describe("catalog browsing", () => {
  it("shows a private-list error instead of presenting it as empty", async () => {
    mockedFetch.mockImplementation(async () => response([], "private"))
    renderWithCtx(<CataloghiView />, { tmdbKey: "k", customCatalogs: [cat] })
    expect((await screen.findAllByText("ui.customErrPrivate"))[0]).toBeInTheDocument()
    expect(screen.queryByText("ui.customNoTitles")).not.toBeInTheDocument()
  })

  it("opens the mixed section absent from preview, reuses page cache, and restores keyboard focus", async () => {
    renderWithCtx(<CataloghiView />, { tmdbKey: "k", customCatalogs: [cat] })
    const row = await screen.findByRole("article", { name: "Audit list" })
    const card = await within(row).findByRole("button", { name: "ui.tvSeries" })
    card.focus()
    fireEvent.click(card)
    const dialog = await screen.findByRole("dialog", { name: "Audit list — ui.tvSeries" })
    expect(await within(dialog).findByAltText("Full series")).toBeInTheDocument()
    expect(within(dialog).queryByAltText("Preview movie")).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe("hidden")
    const close = within(dialog).getByRole("button", { name: "ui.close" })
    const tile = within(dialog).getByRole("button", { name: "Full series" })
    tile.focus()
    fireEvent.keyDown(window, { key: "Tab" })
    expect(close).toHaveFocus()
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(card).toHaveFocus()
    expect(document.body.style.overflow).toBe("")
    fireEvent.click(card)
    await screen.findByRole("dialog")
    expect(mockedFetch.mock.calls.filter(([url]) => String(url).includes("media_type=tv"))).toHaveLength(1)
  })

  it("ignores a page response arriving after the catalog is unmounted", async () => {
    let resolve!: (res: Response) => void
    mockedFetch.mockImplementation(async url => String(url).includes("skip=0")
      ? new Promise<Response>(r => { resolve = r }) : response([movie]))
    const view = renderWithCtx(<CataloghiView />, { tmdbKey: "k", customCatalogs: [{ ...cat, url: cat.url + "-late" }] })
    fireEvent.click(await within(await screen.findByRole("article", { name: "Audit list" })).findByRole("button", { name: "ui.movie" }))
    await waitFor(() => expect(resolve).toBeTypeOf("function"))
    view.unmount()
    await act(async () => { resolve(response([movie, tv])) })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    const fullCall = mockedFetch.mock.calls.find(([url]) => String(url).includes("skip=0"))
    expect(fullCall?.[1]?.signal?.aborted).toBe(true)
  })

  it("loads 400 titles thirty at a time and retries a failed page without losing titles", async () => {
    const offsets: number[] = []
    mockedFetch.mockImplementation(async url => {
      const params = new URL(String(url), "https://test.local").searchParams
      expect(params.get("limit")).toBe("30")
      if (!params.has("skip")) return response([movie])
      expect(params.get("media_type")).toBe("movie")
      const skip = Number(params.get("skip"))
      offsets.push(skip)
      if (skip === 30 && offsets.filter(n => n === 30).length === 1) throw new Error("offline")
      const items = Array.from({ length: 30 }, (_, i) => ({ ...movie, id: skip + i + 1, title: `Title ${skip + i + 1}` }))
      return new Response(JSON.stringify({ status: "ok", total: 400, nextOffset: skip + 30, items }))
    })
    renderWithCtx(<CataloghiView />, { tmdbKey: "k", customCatalogs: [{ ...cat, url: cat.url + "-partial" }] })
    fireEvent.click(await within(await screen.findByRole("article", { name: "Audit list" })).findByRole("button", { name: "ui.movie" }))
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByAltText("Title 30")
    expect(within(dialog).getAllByRole("button", { name: /^Title / })).toHaveLength(30)
    fireEvent.click(within(dialog).getByRole("button", { name: "ui.showMore" }))
    await within(dialog).findByRole("alert")
    expect(within(dialog).getAllByRole("button", { name: /^Title / })).toHaveLength(30)
    fireEvent.click(within(dialog).getByRole("button", { name: "ui.retry" }))
    await within(dialog).findByAltText("Title 60")
    expect(within(dialog).getAllByRole("button", { name: /^Title / })).toHaveLength(60)
    expect(offsets).toEqual([0, 30, 30])
  })

  it("keeps a platform loading independently of JustWatch completion", () => {
    renderWithCtx(<CataloghiView />, { tmdbKey: "k", trendingStatus: "empty" })
    const row = screen.getByRole("article", { name: "🔴 Netflix" })
    expect(within(row).getAllByText("ui.loadingCatalogs")).toHaveLength(2)
    expect(within(row).queryByText("ui.customNoTitles")).not.toBeInTheDocument()
  })

  it("requests a platform only when its row gets near the screen", async () => {
    const rows = new Map<Element, (entries: IntersectionObserverEntry[]) => void>()
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: (entries: IntersectionObserverEntry[]) => void) {}
      observe(el: Element) { rows.set(el, this.callback) }
      disconnect() {}
    })
    const show = async (name: string) => {
      const row = screen.getByRole("article", { name }).parentElement!
      await act(async () => { rows.get(row)!([{ isIntersecting: true } as IntersectionObserverEntry]) })
    }
    try {
      const loadPlatform = vi.fn(async () => true)
      const slugs = () => [...new Set((loadPlatform.mock.calls as unknown as string[][]).map((c) => c[0]))]
      const view = renderWithCtx(<CataloghiView />, { tmdbKey: "k", loadPlatform })
      expect(loadPlatform).not.toHaveBeenCalled()
      await show("🔴 Netflix")
      expect(slugs()).toEqual(["netflix"])
      await show("🏰 Disney+")
      expect(slugs()).toEqual(["netflix", "disney"])
      view.unmount()
    } finally { vi.unstubAllGlobals() }
  })
})

describe("CataloghiView ranking-source names", () => {
  const jwMovie = { id: 11, media_type: "movie" as const, title: "JW Movie", poster_path: "/jwm.jpg", rank: 1 }
  const jwSeries = { id: 22, media_type: "tv" as const, title: "JW Series", poster_path: "/jws.jpg", rank: 2 }
  const trendingBoth = [jwMovie, jwSeries]

  it("mostra il Top 20 di base come una riga sola, con la griglia per Film", async () => {
    const view = renderWithCtx(<CataloghiView />, { tmdbKey: "k", trending: trendingBoth })
    const row = await screen.findByRole("article", { name: "🇮🇹 Top 20 Italia" })
    fireEvent.click(within(row).getByRole("button", { name: "ui.movie" }))
    expect(await screen.findByRole("dialog", { name: "🇮🇹 Top 20 Italia — Film" })).toBeInTheDocument()
    view.unmount()
  })

  it("shows the manifest names of each slot in the row and in its grid", async () => {
    const view = renderWithCtx(<CataloghiView />, {
      tmdbKey: "k",
      trending: trendingBoth,
      rankingSourceMovie: "jw:popular",
      rankingSourceSeries: "jw:trending",
    })
    const row = await screen.findByRole("article", { name: "🇮🇹 I più popolari" })
    fireEvent.click(within(row).getByRole("button", { name: "ui.movie" }))
    expect(await screen.findByRole("dialog", { name: "🇮🇹 I più popolari — Film" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "ui.close" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    fireEvent.click(within(row).getByRole("button", { name: "ui.tvSeries" }))
    expect(await screen.findByRole("dialog", { name: "🇮🇹 In tendenza — Serie TV" })).toBeInTheDocument()
    view.unmount()
  })

  // Live source-switch harness: ONE mounted tree whose provider value follows
  // local state, so the button below performs a REAL same-mounted provider
  // update (no unmount/remount). CataloghiView reads the selection via
  // usePSelector, so the rename must propagate to the already-mounted rows.
  function LiveSourceSwitchHost() {
    const [movieSrc, setMovieSrc] = useState("")
    const animeItem = { id: 33, media_type: "movie" as const, title: "Anime Movie", poster_path: "/a.jpg", rank: 1 }
    const ctx = {
      ...MOCK_CTX,
      tmdbKey: "k",
      trending: trendingBoth,
      mdblistAnimeList: [animeItem],
      rankingSourceMovie: movieSrc,
      rankingSourceSeries: "",
    }
    return (
      <ThemeProvider>
        <PosterEditorProvider>
          <PictoriumProvider value={ctx}>
            <button type="button" onClick={() => setMovieSrc("jw:popular")}>switch-movie-source</button>
            <CataloghiView />
          </PictoriumProvider>
        </PosterEditorProvider>
      </ThemeProvider>
    )
  }

  it("updates names live on a same-mounted provider source change (no remount)", async () => {
    const view = render(<LiveSourceSwitchHost />)
    expect(await screen.findByRole("article", { name: "🇮🇹 Top 20 Italia" })).toBeInTheDocument()
    expect(screen.getByRole("article", { name: "⛩️ ui.trendingAnime" })).toBeInTheDocument()
    // Same mounted tree: flip the movie source through provider state.
    fireEvent.click(screen.getByRole("button", { name: "switch-movie-source" }))
    expect(await screen.findByRole("article", { name: "🇮🇹 I più popolari" })).toBeInTheDocument()
    expect(screen.queryByRole("article", { name: "🇮🇹 Top 20 Italia" })).not.toBeInTheDocument()
    // Scope note: the `trending` fixture rows are source-independent input at
    // this layer — only the effective names react to the selection here. Row
    // content refetch on source change is owned by the context/catalog data
    // layer, not by this view, so this test pins live name propagation only
    // and claims no data-lifecycle coverage.
    view.unmount()
  })

  it("lets an explicit rename win and shows a custom source name independently", async () => {
    const custom = { id: "mylist", name: "La mia lista", type: "movie" as const, url: "https://mdblist.com/lists/u/mylist" }
    const view = renderWithCtx(<CataloghiView />, {
      tmdbKey: "k",
      trending: trendingBoth,
      customCatalogs: [custom],
      rankingSourceMovie: "mylist",
      catalogRenames: { "pictorium-jw-series": "Le mie serie" },
    })
    // Una sola rinomina: Film e Serie restano su due righe.
    const copies = await screen.findAllByRole("article", { name: "La mia lista" })
    expect(copies).toHaveLength(2)
    expect(screen.getByRole("article", { name: "Le mie serie" })).toBeInTheDocument()
    fireEvent.click(within(copies[0]).getByRole("button", { name: "La mia lista" }))
    expect(await screen.findByRole("dialog", { name: "La mia lista" })).toBeInTheDocument()
    view.unmount()
  })


  it("keeps ordinary emojis in custom renames visible by default in browsing", async () => {
    const custom = { id: "mylist", name: "🚀 La mia lista", type: "movie" as const, url: "https://mdblist.com/lists/u/mylist" }
    const view = renderWithCtx(<CataloghiView />, {
      tmdbKey: "k",
      trending: trendingBoth,
      customCatalogs: [custom],
      rankingSourceMovie: "mylist",
    })
    expect((await screen.findAllByText("🚀 La mia lista")).length).toBeGreaterThanOrEqual(2)
    view.unmount()
  })

  it("strips browsing names for display when emojis are off, stored values untouched", async () => {
    const view = renderWithCtx(<CataloghiView />, {
      tmdbKey: "k",
      trending: trendingBoth,
      catalogShowEmojis: false,
      rankingSourceMovie: "jw:popular",
      catalogRenames: { "pictorium-jw-series": "🚀 Le mie serie" },
    })
    expect(await screen.findByText("I più popolari — Film")).toBeInTheDocument()
    expect(screen.getByText("Le mie serie")).toBeInTheDocument()
    expect(screen.queryByText("🚀 Le mie serie")).not.toBeInTheDocument()
    view.unmount()
  })
})
