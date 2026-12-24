import { describe, it, expect, vi, afterEach } from "vitest"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { HomeHero } from "@/components/HomeHero"
import { HomeStatusStrip } from "@/components/HomeStatusStrip"
import { renderWithCtx } from "@/__tests__/test-utils"
import * as posterEditorModule from "@/lib/contexts/PosterEditorContext"

// Spy sul hook opzionale: i test landscape forzano il formato scelto nelle
// impostazioni, gli altri restano sull'implementazione reale.
const real = vi.hoisted(() => ({ hook: null as null | (() => ReturnType<typeof import("@/lib/contexts/PosterEditorContext").usePosterEditorOptional>) }))
vi.mock("@/lib/contexts/PosterEditorContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contexts/PosterEditorContext")>()
  real.hook = actual.usePosterEditorOptional
  return { ...actual, usePosterEditorOptional: vi.fn(actual.usePosterEditorOptional) }
})

function forceDefaultShape(shape: "poster" | "landscape") {
  vi.mocked(posterEditorModule.usePosterEditorOptional).mockImplementation(() => {
    const ctx = real.hook!()
    return ctx ? { ...ctx, defaultPosterShape: shape } : ctx
  })
}

// M21: i poster del podio vengono scaricati via fetch con la chiave in header
// x-api-key (object URL) — mai api_key nel DOM. Nei test il fetch è stub che
// ritorna un blob qualunque.
function stubPosterFetch(images: { backdrops: { file_path: string; iso_639_1: string | null }[] } = { backdrops: [] }) {
  const fetchMock = vi.fn(async (u: RequestInfo | URL) =>
    String(u).includes("/images?")
      ? Response.json(images)
      : new Response(new Blob([new Uint8Array([1, 2, 3, 4])]), { status: 200 }))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

function posterFetchUrls(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return (fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][])
    .map(([u]) => String(u))
    .filter((u) => u.includes("/api/poster/"))
}

afterEach(() => {
  vi.mocked(posterEditorModule.usePosterEditorOptional).mockImplementation(() => real.hook!())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("HomeHero", () => {
  it("renders the split title and subtitle without kicker, pills or duplicate catalogs CTA", () => {
    renderWithCtx(<HomeHero />)
    const title = screen.getByRole("heading", { level: 1 })
    expect(title.textContent).toContain("ui.heroTitleLead")
    expect(title.textContent).toContain("ui.heroTitleAccent")
    expect(title.textContent).toContain("ui.heroTitleTail")
    expect(screen.getByText("ui.heroSubtitle")).toBeInTheDocument()
    expect(screen.queryByText("ui.heroKicker")).toBeNull()
    expect(screen.queryByText("ui.heroPillLogos")).toBeNull()
    expect(screen.queryByText("ui.heroCatalogsCta")).toBeNull()
  })

  it("renders one real poster via /api/poster without leaking api_key (M21)", async () => {
    const fetchMock = stubPosterFetch()
    const { container } = renderWithCtx(<HomeHero />, { tmdbKey: "test-key" })
    await waitFor(() => expect(posterFetchUrls(fetchMock)).toHaveLength(1))
    const imgs = Array.from(container.querySelectorAll(".p-frame img"))
    expect(imgs).toHaveLength(1)
    // La chiave personale NON compare mai nel DOM né negli URL di fetch:
    // viaggia nell'header x-api-key.
    expect(container.innerHTML).not.toContain("api_key")
    expect(container.innerHTML).not.toContain("test-key")
    for (const [url, init] of fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][]) {
      const u = String(url)
      if (u.includes("/api/poster/")) {
        expect(u).not.toContain("api_key")
        expect((init?.headers as Record<string, string> | undefined)?.["x-api-key"]).toBe("test-key")
      }
    }
    imgs.forEach((img) => expect(img.getAttribute("src")).toBeTruthy())
  })

  it("picks a random ranked movie with its real rank and compares it with the raw TMDB poster", async () => {
    const fetchMock = stubPosterFetch()
    const trending = [
      { id: 101, media_type: "movie", title: "Movie B", name: "", poster_path: "/b.jpg", release_date: "2020-01-01", rank: 2 },
      { id: 100, media_type: "movie", title: "Movie A", name: "", poster_path: "/a.jpg", release_date: "2020-01-01", rank: 1 },
      { id: 200, media_type: "tv", title: "", name: "Series A", poster_path: "/s.jpg", release_date: "2020-01-01", rank: 1 },
    ] as const
    const { container } = renderWithCtx(<HomeHero />, { tmdbKey: "test-key", trending: [...trending] })
    await waitFor(() => expect(posterFetchUrls(fetchMock)).toHaveLength(1))
    const [url] = posterFetchUrls(fetchMock)
    const id = url.match(/\/movie\/(\d+)\?/)?.[1]
    expect(["100", "101"]).toContain(id)
    const item = trending.find((i) => String(i.id) === id)!
    expect(url).toContain(`rank=${item.rank}`)
    // Il poster originale TMDB sta sotto lo slider prima/dopo
    expect(container.querySelector(".hero-before")?.getAttribute("src")).toContain(item.poster_path)
    expect(screen.getByRole("slider")).toBeInTheDocument()
  })

  it("style chips re-render the poster with the chosen badge style", async () => {
    const fetchMock = stubPosterFetch()
    const u = userEvent.setup()
    renderWithCtx(<HomeHero />, { tmdbKey: "test-key" })
    await waitFor(() => expect(posterFetchUrls(fetchMock)).toHaveLength(1))
    expect(posterFetchUrls(fetchMock)[0]).toContain("layout=fresh")
    await u.click(screen.getByRole("button", { name: /notch/i }))
    await waitFor(() => expect(posterFetchUrls(fetchMock).some((s) => s.includes("layout=standard&rs=notch-crema&bs=notch-crema"))).toBe(true))
    expect(screen.getByRole("button", { name: /notch/i })).toHaveAttribute("aria-pressed", "true")
  })

  it("retired Badge Lab: no Lab link or route is exposed on the home hero", () => {
    stubPosterFetch()
    renderWithCtx(<HomeHero />)
    expect(screen.queryByRole("link", { name: "ui.labTitle" })).toBeNull()
    const hrefs = screen.queryAllByRole("link").map((a) => a.getAttribute("href") ?? "")
    expect(hrefs.some((h) => h.includes("/lab/badges") || h.includes("/presets"))).toBe(false)
  })

  it("cycles the styles on its own and stops at the first interaction", async () => {
    vi.useFakeTimers()
    const fetchMock = stubPosterFetch()
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    renderWithCtx(<HomeHero />, { tmdbKey: "test-key" })
    await act(async () => { await vi.advanceTimersByTimeAsync(3300) })
    expect(posterFetchUrls(fetchMock).some((u) => u.includes("rs=vetro"))).toBe(true)
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /notch/i })) })
    const after = posterFetchUrls(fetchMock).length
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(posterFetchUrls(fetchMock)).toHaveLength(after)
  })

  it("pause button stops the style rotation and is remembered", async () => {
    vi.useFakeTimers()
    const fetchMock = stubPosterFetch()
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    try {
      const { unmount } = renderWithCtx(<HomeHero />, { tmdbKey: "test-key" })
      const button = () => screen.getByRole("button", { name: "ui.pauseAnimations" })
      expect(button()).toHaveAttribute("aria-pressed", "false")
      await act(async () => { fireEvent.click(button()) })
      expect(button()).toHaveAttribute("aria-pressed", "true")
      await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
      expect(posterFetchUrls(fetchMock).some((u) => u.includes("rs=vetro"))).toBe(false)

      unmount()
      renderWithCtx(<HomeHero />, { tmdbKey: "test-key" })
      expect(button()).toHaveAttribute("aria-pressed", "true")
    } finally {
      localStorage.removeItem("pictorium_home_motion_off")
    }
  })

  describe("default format landscape", () => {
    const trending = [
      { id: 100, media_type: "movie", title: "Movie A", name: "", poster_path: "/a.jpg", release_date: "2020-01-01", rank: 1 },
    ] as const

    it("renders the 16:9 comparison: shape=landscape poster vs the FIRST clean (textless) TMDB backdrop", async () => {
      forceDefaultShape("landscape")
      const fetchMock = stubPosterFetch({
        backdrops: [
          { file_path: "/with-text.jpg", iso_639_1: "en" },
          { file_path: "/clean-1.jpg", iso_639_1: null },
          { file_path: "/clean-2.jpg", iso_639_1: null },
        ],
      })
      const { container } = renderWithCtx(<HomeHero />, { tmdbKey: "test-key", trending: [...trending] })
      await waitFor(() => expect(posterFetchUrls(fetchMock)).toHaveLength(1))
      expect(posterFetchUrls(fetchMock)[0]).toContain("shape=landscape")
      expect(container.querySelector(".hero-stage")?.classList.contains("hero-stage-landscape")).toBe(true)
      await waitFor(() => expect(container.querySelector(".hero-before")).not.toBeNull())
      const before = container.querySelector(".hero-before")?.getAttribute("src") ?? ""
      expect(before).toContain("/clean-1.jpg")
      expect(before).not.toContain("with-text")
      expect(before).not.toMatch(/\/a\.jpg/)
      const imagesCall = (fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][]).find(([u]) => String(u).includes("/images?"))!
      expect(String(imagesCall[0])).not.toContain("api_key")
      expect((imagesCall[1]?.headers as Record<string, string>)["x-api-key"]).toBe("test-key")
    })

    it("still compares (falls back to the TMDB poster) when there is no clean backdrop", async () => {
      forceDefaultShape("landscape")
      const fetchMock = stubPosterFetch({ backdrops: [{ file_path: "/with-text.jpg", iso_639_1: "en" }] })
      const { container } = renderWithCtx(<HomeHero />, { tmdbKey: "test-key", trending: [...trending] })
      await waitFor(() => expect(posterFetchUrls(fetchMock)).toHaveLength(1))
      await waitFor(() => expect(container.querySelector(".hero-before")?.getAttribute("src")).toContain("/a.jpg"))
      expect(screen.getByRole("slider")).toBeInTheDocument()
    })
  })

  it("keeps the portrait comparison (no shape param, w500 poster) with the default portrait format", async () => {
    const fetchMock = stubPosterFetch()
    const { container } = renderWithCtx(<HomeHero />, {
      tmdbKey: "test-key",
      trending: [{ id: 100, media_type: "movie", title: "Movie A", name: "", poster_path: "/a.jpg", release_date: "2020-01-01", rank: 1 }],
    })
    await waitFor(() => expect(posterFetchUrls(fetchMock)).toHaveLength(1))
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/images?"))).toBe(false)
    expect(posterFetchUrls(fetchMock)[0]).not.toContain("shape=")
    expect(container.querySelector(".hero-stage-landscape")).toBeNull()
    expect(container.querySelector(".hero-before")?.getAttribute("src")).toContain("/w500/a.jpg")
  })

  it("has no open-in-editor button: the hero only shows the comparison and style chips", () => {
    stubPosterFetch()
    renderWithCtx(<HomeHero />)
    expect(screen.queryByRole("button", { name: "Apri nell'editor" })).toBeNull()
  })
})

describe("HomeStatusStrip", () => {
  it("renders operational state and service links without the decorative meta label", () => {
    renderWithCtx(<HomeStatusStrip />)
    // The decorative "API poster · TMDB · Add-on" label was removed: the TMDB
    // attribution lives solely in the Credits region (exact legal notice).
    expect(screen.queryByText("ui.statusMeta")).toBeNull()
    expect(
      screen.getByText(
        "This product uses the TMDB API but is not endorsed or certified by TMDB.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "ui.statusTitle" })).toHaveAttribute("href", "/status")
  })

  it("preserves user space uuid in status link when in user space", () => {
    const uuid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    window.history.replaceState({}, "", `/u/${uuid}/configure`)
    renderWithCtx(<HomeStatusStrip />)
    expect(screen.getByRole("link", { name: "ui.statusTitle" })).toHaveAttribute("href", `/status?u=${uuid}`)
    window.history.replaceState({}, "", "/")
  })
})
