/**
 * V1 — Settings format target: Verticale / Orizzontale / Miniature.
 *
 * - The existing two-way selector gains a third option (Miniature).
 * - Miniature swaps the LIVE settings preview to the existing
 *   `/api/thumbnail` sample (series S01E01), same panel chrome.
 * - Switching back restores the exact poster preview URL (byte-identical
 *   string, so the poster renderer/cache is untouched).
 * - The target lives in the editor context: it survives tab switches.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, within } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { THUMBNAIL_FILLER_STYLES } from "@/components/settings/thumbnail-preview"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { useThumbnailBadgeGeometry } from "@/components/settings/useThumbnailBadgeGeometry"
import type { BadgeDragGeometryAdapter } from "@/lib/badge-drag-adapter"
import { renderWithCtx } from "@/__tests__/test-utils"
import {
  THUMBNAIL_BADGE_SCALE,
  THUMBNAIL_PREVIEW_DEMO_SERIES_ID,
  THUMBNAIL_PREVIEW_SAMPLE_STILL,
  THUMBNAIL_PREVIEW_WIDTH,
  sanitizeThumbnailBadgeStyle,
} from "@/components/settings/thumbnail-preview"
import { openSettingsPage } from "@/__tests__/helpers/settings-pages"

const serverStatus = vi.hoisted(() => ({ multiUser: false, hostedBy: null, imageQualityOption: false, seriesGraph: true }))
vi.mock("@/lib/guest-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/guest-guard")>()),
  fetchServerStatus: vi.fn(async () => serverStatus),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function paramsOf(url: string): URLSearchParams {
  return new URL(url, "http://localhost").searchParams
}

describe("settings format target: thumbnail", () => {
  const opened: string[] = []
  beforeEach(() => {
    localStorage.clear()
    opened.length = 0
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({
        defaultPosterShape: "poster",
        defaultGradientHeight: 30,
        defaultTopBadgeScale: 100,
        landscape: { gradientHeight: 20, topBadgeScale: 120 },
      }),
    )
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
    serverStatus.seriesGraph = true
    class FakeXHR {
      onprogress: ((e: unknown) => void) | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      ontimeout: (() => void) | null = null
      responseType = ""
      timeout = 0
      status = 0
      response: unknown = null
      open(_method: string, url: string) {
        opened.push(String(url))
      }
      send() {}
      abort() {}
      setRequestHeader() {}
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR as unknown as typeof XMLHttpRequest)
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function settle() {
    // Two passes: the first flushes the thumbnail still fetch, the second
    // lets the resulting URL settle through the 200ms preview debounce.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
  }

  function mountPanel() {
    let ctx: PosterEditorCtx | null = null
    function Probe() {
      ctx = usePosterEditor()
      return null
    }
    renderWithCtx(
      createElement(
        "div",
        null,
        createElement(SettingsPanel, {
          setSettingsOpen: () => {},
          exportData: () => {},
          importData: () => {},
        }),
        createElement(Probe),
      ),
    )
    return () => ctx as unknown as PosterEditorCtx
  }

  async function openRanking() {
    openSettingsPage("ranking")
    await settle()
  }

  async function openThumbnail(page: "thumbnails" | "thumbImage" | "thumbVote" | "thumbFiller") {
    openSettingsPage(page)
    await settle()
  }

  const lastPosterUrl = () => opened.filter((u) => u.includes("/api/poster/")).at(-1)
  const lastThumbnailUrl = () => opened.filter((u) => u.includes("/api/thumbnail/")).at(-1)

  const thumbnailMasterSwitch = () =>
    screen.getByRole("switch", { name: "ui.episodeThumbnails" })
  async function enableThumbnailBadges() {
    const master = thumbnailMasterSwitch()
    if (master.getAttribute("aria-checked") !== "true") fireEvent.click(master)
    await settle()
  }

  function stubFetchWithStills(stills: unknown[]) {
    const fetchMock = vi.fn(async (url: unknown) => {
      if (String(url).includes("/season/1/episode/1/images")) {
        return { ok: true, status: 200, json: async () => ({ stills }) }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    })
    vi.stubGlobal("fetch", fetchMock)
    return fetchMock
  }

  it("renders three options and keeps portrait as the default", async () => {
    mountPanel()
    await openRanking()

    const selector = screen.getByTestId("format-target-selector")
    const buttons = within(selector).getAllByRole("button")
    expect(buttons).toHaveLength(3)
    expect(buttons.map((b) => b.textContent)).toEqual([
      "ui.posterShapePortrait",
      "ui.posterShapeLandscape",
      "ui.thumbnailsNav",
    ])
    expect(screen.getByTestId("format-target-portrait")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByTestId("format-target-landscape")).toHaveAttribute("aria-pressed", "false")
    expect(screen.getByTestId("format-target-thumbnail")).toHaveAttribute("aria-pressed", "false")
  })

  it("swaps the live preview to /api/thumbnail and restores the exact poster URL", async () => {
    const ctx = mountPanel()
    await openRanking()
    const posterBefore = lastPosterUrl()
    expect(posterBefore).toContain("/api/poster/")

    await openThumbnail("thumbnails")
    await enableThumbnailBadges()

    const thumbnail = lastThumbnailUrl()
    expect(thumbnail).toBeDefined()
    expect(thumbnail).toContain(
      `/api/thumbnail/tv/${THUMBNAIL_PREVIEW_DEMO_SERIES_ID}/season/1/episode/1`,
    )
    const thumbnailParams = paramsOf(thumbnail!)
    expect(thumbnailParams.get("still")).toBe(THUMBNAIL_PREVIEW_SAMPLE_STILL)
    expect(thumbnailParams.get("w")).toBe(String(THUMBNAIL_PREVIEW_WIDTH))
    expect(thumbnailParams.get("badges")).toBe("both")
    expect(ctx().editTargetShape).toBe("thumbnail")

    // Back to Verticale: the poster preview URL is the exact same string.
    fireEvent.click(screen.getByTestId("format-target-portrait"))
    await settle()
    expect(lastPosterUrl()).toBe(posterBefore)
    expect(ctx().editTargetShape).toBe("portrait")
  })

  it("uses the previewed TV title's own S01E01 first still", async () => {
    localStorage.setItem(
      "previewDemoMedia",
      JSON.stringify({ mediaType: "tv", id: 424242, title: "Still Test" }),
    )
    const fetchMock = stubFetchWithStills([
      { file_path: "/first-still.jpg" },
      { file_path: "/second-still.jpg" },
    ])
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()

    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/api/tmdb/424242/season/1/episode/1/images")),
    ).toBe(true)
    const thumbnail = lastThumbnailUrl()
    expect(thumbnail).toContain("/api/thumbnail/tv/424242/season/1/episode/1")
    expect(paramsOf(thumbnail!).get("still")).toBe("/first-still.jpg")
  })

  it("falls back to Breaking Bad S01E01 when the TV title has no stills", async () => {
    localStorage.setItem(
      "previewDemoMedia",
      JSON.stringify({ mediaType: "tv", id: 555555, title: "No Stills" }),
    )
    stubFetchWithStills([])
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()

    const thumbnail = lastThumbnailUrl()
    expect(thumbnail).toContain(
      `/api/thumbnail/tv/${THUMBNAIL_PREVIEW_DEMO_SERIES_ID}/season/1/episode/1`,
    )
    expect(paramsOf(thumbnail!).get("still")).toBe(THUMBNAIL_PREVIEW_SAMPLE_STILL)
  })

  it("thumbnail drag adapter writes the same corner offsets (preset/drag parity)", async () => {
    let ctx: PosterEditorCtx | null = null
    let adapter: BadgeDragGeometryAdapter | null = null
    function Probe() {
      ctx = usePosterEditor()
      adapter = useThumbnailBadgeGeometry()
      return null
    }
    renderWithCtx(createElement(Probe))

    act(() => {
      adapter!.applyFamilyMoves([{ family: "genre", offsetX: 24, offsetY: -8 }])
    })
    expect((ctx as unknown as PosterEditorCtx).thumbnailBadgeOffsetX).toBe(12)
    expect((ctx as unknown as PosterEditorCtx).thumbnailBadgeOffsetY).toBe(-4)

    act(() => {
      adapter!.resetFamilies(["genre"])
    })
    expect((ctx as unknown as PosterEditorCtx).thumbnailBadgeOffsetX).toBe(0)
    expect((ctx as unknown as PosterEditorCtx).thumbnailBadgeOffsetY).toBe(0)
  })

  it("a layout reaches the preview", async () => {
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()
    expect(paramsOf(lastThumbnailUrl()!).get("tlayout")).toBe("standard")
    fireEvent.click(screen.getByTestId("thumbnail-layout-filo"))
    await settle()
    expect(screen.getByTestId("thumbnail-layout-filo")).toHaveAttribute("aria-pressed", "true")
    expect(paramsOf(lastThumbnailUrl()!).get("tlayout")).toBe("filo")
  })

  it("master OFF shows the raw still; ON brings the badges and the blur back", async () => {
    mountPanel()
    await openThumbnail("thumbnails")
    const rawStill = () => document.querySelector('img[src^="https://image.tmdb.org/t/p/w780"]')

    // Shown as a plain image: the page policy forbids requests to TMDB.
    expect(thumbnailMasterSwitch()).toHaveAttribute("aria-checked", "false")
    expect(rawStill()).not.toBeNull()
    expect(lastThumbnailUrl()).toBeUndefined()

    await enableThumbnailBadges()
    expect(paramsOf(lastThumbnailUrl()!).get("bstyle")).toBe("pill")
    // Locked to the standard size: no scale, fixed width.
    expect(THUMBNAIL_BADGE_SCALE).toBe(100)
    expect(paramsOf(lastThumbnailUrl()!).has("scale")).toBe(false)
    expect(paramsOf(lastThumbnailUrl()!).get("w")).toBe("640")

    await openThumbnail("thumbImage")
    const blur = screen.getByRole("switch", { name: "ui.settingsThumbBlur" })
    expect(paramsOf(lastThumbnailUrl()!).has("blur")).toBe(false)
    fireEvent.click(blur)
    await settle()
    expect(paramsOf(lastThumbnailUrl()!).get("blur")).toBe("1")
    fireEvent.click(blur)
    await settle()
    expect(paramsOf(lastThumbnailUrl()!).has("blur")).toBe(false)

    await openThumbnail("thumbnails")
    fireEvent.click(thumbnailMasterSwitch())
    await settle()
    expect(rawStill()).not.toBeNull()
  })

  it("filler banner adds a preview-only sample and clears it OFF", async () => {
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()
    await openThumbnail("thumbFiller")

    const filler = screen.getByRole("switch", { name: "Banner filler" })
    expect(filler).toHaveAttribute("aria-checked", "false")
    expect(paramsOf(lastThumbnailUrl()!).has("fill")).toBe(false)

    // Language-neutral `manga` + the UI locale for its label; the style is
    // always explicit, so a saved strip default can never win.
    fireEvent.click(filler)
    await settle()
    const params = paramsOf(lastThumbnailUrl()!)
    expect(params.get("fill")).toBe("manga")
    expect(params.get("flang")).toBe("it")
    expect(params.get("fillStyle")).toBe("corner")

    const styles = within(screen.getByRole("group", { name: "Stile banner filler" })).getAllByRole("button")
    expect(styles).toHaveLength(THUMBNAIL_FILLER_STYLES.length)
    for (const style of ["strip", "corner"] as const) {
      fireEvent.click(styles[THUMBNAIL_FILLER_STYLES.indexOf(style)])
      await settle()
      expect(paramsOf(lastThumbnailUrl()!).get("fillStyle")).toBe(style)
    }

    fireEvent.click(filler)
    await settle()
    for (const key of ["fill", "flang", "fillStyle"]) expect(paramsOf(lastThumbnailUrl()!).has(key), key).toBe(false)
  })

  it("each corner anchors the vote with zero offsets", async () => {
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()
    await openThumbnail("thumbVote")
    expect(paramsOf(lastThumbnailUrl()!).get("anchor")).toBe("tr")
    for (const anchor of ["tl", "bl", "br", "tr"] as const) {
      const corner = screen.getByRole("button", { name: `ui.anchor${anchor.toUpperCase()}` })
      fireEvent.click(corner)
      await settle()
      expect(corner).toHaveAttribute("aria-pressed", "true")
      const params = paramsOf(lastThumbnailUrl()!)
      expect(params.get("anchor")).toBe(anchor)
      expect(params.get("ox")).toBe("0")
      expect(params.get("oy")).toBe("0")
    }
  })

  const STYLE_FAMILY: Array<[string, string[]]> = [
    ["pill", ["colored", "tinta"]],
    ["frame", ["bordo", "vetro"]],
    ["notch", ["notch-crema", "notch-inchiostro"]],
    ["brand", ["branded", "naked"]],
    ["score", ["score", "circle"]],
  ]

  it("every vote style reaches the preview; the retired `dot` still means `circle`", async () => {
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()
    await openThumbnail("thumbVote")
    for (const style of ["bordo", "vetro", "shadow", "tinta", "colored", "notch-crema", "notch-inchiostro", "branded", "naked", "score", "circle"]) {
      const [family] = STYLE_FAMILY.find(([, members]) => members.includes(style)) ?? [style]
      if (!screen.queryByTestId(`style-variant-${style}`)) fireEvent.click(screen.getByTestId(`style-family-${family}`))
      const variant = screen.queryByTestId(`style-variant-${style}`)
      if (variant) fireEvent.click(variant)
      await settle()
      expect(paramsOf(lastThumbnailUrl()!).get("bstyle")).toBe(style)
    }
    expect(sanitizeThumbnailBadgeStyle("dot")).toBe("circle")
    expect(sanitizeThumbnailBadgeStyle(" CIRCLE ")).toBe("circle")
  })

  it("keeps Series Graph visible but disabled when the server has no key", async () => {
    serverStatus.seriesGraph = false
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()
    await openThumbnail("thumbVote")
    expect(screen.getByTestId("thumbnail-provider-seriesgraph")).toBeDisabled()
    expect(screen.getByTestId("thumbnail-provider-imdb")).toBeEnabled()
    expect(screen.getByText("ui.seriesGraphUnavailable")).toBeInTheDocument()
  })

  it("the vote source defaults to IMDb and drives ?source", async () => {
    mountPanel()
    await openThumbnail("thumbnails")
    await enableThumbnailBadges()
    await openThumbnail("thumbVote")
    const options = screen.getAllByTestId(/^thumbnail-provider-/)
    expect(options.map((b) => b.textContent)).toEqual(["ui.source_imdb", "ui.source_tmdb", "ui.thumbnailSourceBoth", "ui.source_seriesgraph"])
    expect(options.map((b) => b.querySelectorAll("img").length)).toEqual([1, 1, 2, 1])
    expect(screen.getByTestId("thumbnail-provider-imdb")).toHaveAttribute("aria-pressed", "true")
    expect(paramsOf(lastThumbnailUrl()!).get("source")).toBe("imdb")
    for (const source of ["tmdb", "imdb", "seriesgraph"]) {
      fireEvent.click(screen.getByTestId(`thumbnail-provider-${source}`))
      await settle()
      expect(paramsOf(lastThumbnailUrl()!).get("source")).toBe(source)
    }
    expect(screen.getByTestId("thumbnail-seriesgraph-credit")).toHaveAttribute("href", "https://seriesgraph.com/")
  })

  it("keeps the target across the general pages", async () => {
    const ctx = mountPanel()
    await openThumbnail("thumbnails")
    fireEvent.click(screen.getByTestId("settings-section-general"))
    await settle()
    fireEvent.click(screen.getByTestId("settings-section-poster"))
    await settle()
    expect(screen.getByTestId("format-target-thumbnail")).toHaveAttribute("aria-pressed", "true")
    expect(ctx().editTargetShape).toBe("thumbnail")
  })

  it("searching a poster control leaves the thumbnails and opens its page", async () => {
    const ctx = mountPanel()
    await openThumbnail("thumbnails")
    const search = screen.getAllByRole("combobox", { name: "ui.settingsSearchPlaceholder" })[0]
    fireEvent.change(search, { target: { value: "ui.blurSection" } })
    fireEvent.keyDown(search, { key: "Enter" })
    await settle()
    expect(ctx().editTargetShape).toBe("portrait")
    expect(screen.getByTestId("settings-page-image")).toHaveAttribute("aria-current", "page")
  })

  it("searching a thumbnail control opens its page", async () => {
    const ctx = mountPanel()
    await openRanking()
    const search = screen.getAllByRole("combobox", { name: "ui.settingsSearchPlaceholder" })[0]
    fireEvent.change(search, { target: { value: "Banner filler" } })
    fireEvent.keyDown(search, { key: "Enter" })
    await settle()
    expect(ctx().editTargetShape).toBe("thumbnail")
    expect(screen.getByTestId("settings-page-thumbFiller")).toHaveAttribute("aria-current", "page")
  })
})
