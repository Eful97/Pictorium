/**
 * Cornici nfr/qfr in LANDSCAPE sul drag layer (superficie defaults).
 *
 * - network e qualita' hanno il rect (canvas 768x432, permille), letto da
 *   `default*FrameLandscape` (idratato da `<family>FrameLandscape`), mai dal portrait;
 * - il drag/tastiera scrive SOLO `default*FrameLandscape` (portrait intatto);
 * - rank/extra/genre non hanno rect in landscape (famiglie inerti).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import { createElement } from "react"
import { PosterBadgeDragLayer } from "@/components/settings/PosterBadgeDragLayer"
import { renderWithCtx } from "@/__tests__/test-utils"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const PREVIEW_URL = "http://localhost:3000/api/poster/movie/1?rv=9&scale=60&shape=landscape"

function payload() {
  return {
    network: null,
    badges: {
      canvasW: 768,
      canvasH: 432,
      kind: "rank",
      layout: "ranked",
      families: {
        network: { top: 20, left: 40, w: 50, h: 150 },
        quality: { top: 50, left: 860, w: 90, h: 100 },
        rank: { top: 10, left: 300, w: 160, h: 40 },
        genre: { top: 380, left: 30, w: 300, h: 40 },
      },
      fixedX: {},
      items: [],
    },
  }
}

function renderLayer(shape: "poster" | "landscape") {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => payload() })))
  renderWithCtx(
    createElement(
      "div",
      { style: { position: "relative", width: 384, height: 216 } },
      createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape, enabled: true }),
      createElement(Probe),
    ),
  )
  return () => ctx as PosterEditorCtx
}

function seed(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

beforeEach(() => {
  localStorage.clear()
})

describe("landscape frames on the drag layer", () => {
  it("draws network and quality rects from the LANDSCAPE state, ignoring portrait frames", async () => {
    seed({
      networkFrame: "700,20,260,90",
      qualityFrame: "60,600,880,80",
      networkFrameLandscape: "100,200,300,400",
      qualityFrameLandscape: "800,50,150,100",
    })
    const ctx = renderLayer("landscape")
    const net = await screen.findByTestId("badge-frame-network")
    expect(net.getAttribute("data-frame")).toBe("100,200,300,400")
    expect(net.getAttribute("data-explicit")).toBe("1")
    expect(screen.getByTestId("badge-frame-quality").getAttribute("data-frame")).toBe("800,50,150,100")
    expect(ctx().defaultNetworkFrameLandscape).toBe("100,200,300,400")
    expect(ctx().defaultNetworkFrame).toBe("700,20,260,90")
  })

  it("a portrait-only frame never draws an explicit landscape rect (virtual box instead)", async () => {
    seed({ networkFrame: "700,20,260,90" })
    renderLayer("landscape")
    const net = await screen.findByTestId("badge-frame-network")
    expect(net.getAttribute("data-explicit")).toBe("0")
    expect(net.getAttribute("data-frame")).not.toBe("700,20,260,90")
  })

  it("landscape draws the explicit rank/genre frames; extra and separate have none here", async () => {
    seed({ rankFrameLandscape: "100,100,200,80", genreFrameLandscape: "100,800,300,80", networkFrameLandscape: "100,200,300,400" })
    renderLayer("landscape")
    await screen.findByTestId("badge-frame-network")
    for (const f of ["extra", "separate"]) {
      expect(screen.queryByTestId(`badge-frame-${f}`)).toBeNull()
    }
    expect(screen.queryByTestId("badge-frame-genre")?.getAttribute("data-frame")).toBe("100,800,300,80")
  })

  it("keyboard nudges write ONLY default*FrameLandscape (portrait value untouched)", async () => {
    seed({ networkFrame: "700,20,260,90", networkFrameLandscape: "100,200,300,400" })
    const ctx = renderLayer("landscape")
    const frame = await screen.findByTestId("badge-frame-network")
    fireEvent.keyDown(frame, { key: "ArrowRight" })
    await waitFor(() => expect(ctx().defaultNetworkFrameLandscape).toBe("105,200,300,400"))
    expect(ctx().defaultNetworkFrame).toBe("700,20,260,90")
  })

  it("a portrait layer writes the portrait key and leaves the landscape one", async () => {
    seed({ networkFrame: "100,200,300,400", networkFrameLandscape: "10,20,30,40" })
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ network: null, badges: { ...payload().badges, canvasW: 500, canvasH: 750 } }),
    })))
    let ctx: PosterEditorCtx | null = null
    function Probe() {
      ctx = usePosterEditor()
      return null
    }
    renderWithCtx(createElement("div", { style: { position: "relative", width: 250, height: 375 } },
      createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape: "poster", enabled: true }), createElement(Probe)))
    const frame = await screen.findByTestId("badge-frame-network")
    fireEvent.keyDown(frame, { key: "ArrowRight" })
    await waitFor(() => expect((ctx as unknown as PosterEditorCtx).defaultNetworkFrame).toBe("105,200,300,400"))
    expect((ctx as unknown as PosterEditorCtx).defaultNetworkFrameLandscape).toBe("10,20,30,40")
  })
})
