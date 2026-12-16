/**
 * Cornice `qfr` sul drag layer (superficie defaults, portrait).
 *
 * Contratto:
 * - il rect della cornice vive in permille (left/top/width/height = x/10 %, …);
 * - drag del corpo = moveFrame, drag da un angolo = resizeFrame; la scrittura
 *   avviene UNA volta al rilascio, in forma canonica `x,y,w,h`;
 * - tastiera: frecce 5 permille, Shift 50, una scrittura per tasto;
 * - una famiglia incorniciata perde il suo handle di gruppo/item (la cornice vince);
 * - landscape: nessun rect (layer inerte per le cornici).
 * Il toggle "Cornice" accende (box riportato o default fisso) e spegne (null).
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

const PREVIEW_URL = "http://localhost:3000/api/poster/movie/1?rv=9&scale=60"

function stubFetch(payload: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => payload })),
  )
}

function payload() {
  return {
    network: null,
    badges: {
      canvasW: 500,
      canvasH: 750,
      kind: "rank",
      layout: "ranked",
      families: {
        rank: { top: 20, left: 190, w: 120, h: 40 },
        quality: { top: 600, left: 50, w: 400, h: 80 },
      },
      fixedX: {},
      items: [],
    },
  }
}

function renderLayer(node: React.ReactElement) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const view = renderWithCtx(
    createElement("div", { style: { position: "relative", width: 250, height: 375 } }, node, createElement(Probe)),
  )
  return { view, ctx: () => ctx as PosterEditorCtx }
}

function stubLayerRect(width = 250, height = 375) {
  const layer = screen.getByTestId("badge-drag-layer")
  vi.spyOn(layer, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, width, height, top: 0, left: 0, right: width, bottom: height,
    toJSON: () => ({}),
  } as DOMRect)
}

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

const LAYER = createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape: "poster", enabled: true })

beforeEach(() => {
  localStorage.clear()
})

describe("badge frames on the drag layer", () => {
  it("draws the framed rect in permille percent and locks the quality handle", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(LAYER)
    const q = await screen.findByTestId("badge-frame-quality")
    expect(q.style.left).toBe("10%")
    expect(q.style.top).toBe("20%")
    expect(q.style.width).toBe("30%")
    expect(q.style.height).toBe("40%")
    expect(screen.queryByTestId("badge-drag-handle-quality")).toBeNull()
    expect(screen.getByTestId("badge-drag-handle-rank")).toBeTruthy()
  })


  it("moves the frame with one canonical write on release (live preview while dragging)", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const frame = await screen.findByTestId("badge-frame-quality")
    stubLayerRect()
    // 25 screen px on a 250 px layer = 50 canvas px = 100 permille.
    fireEvent.pointerDown(frame, { button: 0, clientX: 100, clientY: 100, pointerId: 7 })
    fireEvent.pointerMove(frame, { clientX: 125, clientY: 100, pointerId: 7 })
    expect(screen.getByTestId("badge-frame-quality").getAttribute("data-frame")).toBe("200,200,300,400")
    expect(ctx().defaultQualityFrame).toBe("100,200,300,400")
    fireEvent.pointerUp(frame, { clientX: 125, clientY: 100, pointerId: 7 })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("200,200,300,400"))
  })

  it("resizes from a corner keeping the opposite corner fixed", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    await screen.findByTestId("badge-frame-quality")
    stubLayerRect()
    selectFrame("badge-frame-quality")
    const se = screen.getByTestId("badge-frame-quality-resize-se")
    fireEvent.pointerDown(se, { button: 0, clientX: 100, clientY: 100, pointerId: 8 })
    fireEvent.pointerMove(se, { clientX: 125, clientY: 100, pointerId: 8 })
    fireEvent.pointerUp(se, { clientX: 125, clientY: 100, pointerId: 8 })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("100,200,400,400"))
  })

  it("nudges with arrows (5 permille) and Shift (50), one write per key", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const frame = await screen.findByTestId("badge-frame-quality")
    expect(frame.getAttribute("tabindex")).toBe("0")
    expect(frame.getAttribute("role")).toBe("group")
    fireEvent.keyDown(frame, { key: "ArrowRight" })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("105,200,300,400"))
    fireEvent.keyDown(frame, { key: "ArrowUp", shiftKey: true })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("105,150,300,400"))
  })

  it("clamps a move at the canvas edge and never writes a non-canonical value", async () => {
    seedDefaults({ qualityFrame: "900,900,100,100" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const frame = await screen.findByTestId("badge-frame-quality")
    fireEvent.keyDown(frame, { key: "ArrowRight", shiftKey: true })
    // Already flush against the right/bottom edge: x stays 900, nothing written.
    expect(ctx().defaultQualityFrame).toBe("900,900,100,100")
  })

  it("landscape ignores the portrait frame key: the rect is the virtual (auto) frame", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape: "landscape", enabled: true }))
    const q = await screen.findByTestId("badge-frame-quality")
    expect(q.getAttribute("data-explicit")).toBe("0")
    expect(q.getAttribute("data-frame")).not.toBe("100,200,300,400")
  })

  it("landscape reads and writes ONLY the landscape key", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400", qualityFrameLandscape: "300,100,200,150" })
    stubFetch(payload())
    const { ctx } = renderLayer(createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape: "landscape", enabled: true }))
    const q = await screen.findByTestId("badge-frame-quality")
    expect(q.getAttribute("data-explicit")).toBe("1")
    expect(q.getAttribute("data-frame")).toBe("300,100,200,150")
    fireEvent.keyDown(q, { key: "ArrowRight" })
    await waitFor(() => expect(ctx().defaultQualityFrameLandscape).toBe("305,100,200,150"))
    expect(ctx().defaultQualityFrame).toBe("100,200,300,400")
  })


  it("Card skin (nuvio): reads the Card quality key and ignores the Standard one", async () => {
    seedDefaults({ posterLayout: "nuvio", posterFreshScope: "all", qualityFrame: "60,600,880,80" })
    stubFetch(payload())
    renderLayer(LAYER)
    const q = await screen.findByTestId("badge-frame-quality")
    // Standard key ignored: the virtual box (reported quality box) is drawn.
    expect(q.getAttribute("data-explicit")).toBe("0")
    expect(q.getAttribute("data-frame")).not.toBe("60,600,880,80")
  })

  it("Card skin (nuvio): an explicit Card key is read and written", async () => {
    seedDefaults({ posterLayout: "nuvio", posterFreshScope: "all", qualityFrameCard: "300,100,200,150" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q = await screen.findByTestId("badge-frame-quality")
    expect(q.getAttribute("data-explicit")).toBe("1")
    expect(q.getAttribute("data-frame")).toBe("300,100,200,150")
    fireEvent.keyDown(q, { key: "ArrowRight" })
    await waitFor(() => expect(ctx().defaultQualityFrameCard).toBe("305,100,200,150"))
    expect(ctx().defaultQualityFrame).toBeNull()
  })

  it("per-title surface (adapter) never shows a frame rect", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const adapter = { isLandscape: false } as never
    renderLayer(createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape: "poster", enabled: true, adapter }))
    await screen.findByTestId("badge-drag-layer")
    expect(screen.queryByTestId("badge-frame-quality")).toBeNull()
  })
})

describe("virtual frame and reset (defaults surface)", () => {
  it("without an explicit frame the box is the reported auto box and nothing is written", async () => {
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q = await screen.findByTestId("badge-frame-quality")
    // families.quality {left:50,top:600,w:400,h:80} on 500x750, pad 0, permille.
    expect(q.getAttribute("data-frame")).toBe("100,800,800,107")
    expect(ctx().defaultQualityFrame).toBeNull()
    expect(screen.queryByTestId("badge-frame-quality-reset")).toBeNull()
  })

  it("a body drag on the virtual box writes an explicit frame (virtual + delta)", async () => {
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q = await screen.findByTestId("badge-frame-quality")
    stubLayerRect()
    fireEvent.pointerDown(q, { button: 0, clientX: 100, clientY: 100, pointerId: 9 })
    fireEvent.pointerMove(q, { clientX: 125, clientY: 100, pointerId: 9 })
    fireEvent.pointerUp(q, { clientX: 125, clientY: 100, pointerId: 9 })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("200,800,800,107"))
  })

  it("the reset button clears an explicit frame back to automatic", async () => {
    seedDefaults({ qualityFrame: "60,600,880,80" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    await screen.findByTestId("badge-frame-quality")
    selectFrame("badge-frame-quality")
    const reset = await screen.findByTestId("badge-frame-quality-reset")
    fireEvent.click(reset)
    await waitFor(() => expect(ctx().defaultQualityFrame).toBeNull())
  })
})

describe("frame gestures: double-click reset and snapping", () => {
  // Canvas 500x750, layer 250 px wide: 1 screen px = 2 canvas px; snap radius 6 screen px = 12 canvas px.
  it("double-click on a frame resets it to automatic", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q2 = await screen.findByTestId("badge-frame-quality")
    fireEvent.doubleClick(q2)
    await waitFor(() => expect(ctx().defaultQualityFrame).toBeNull())
  })

  it("moving snaps the frame edge to another family's box edge (rank left = 190 px)", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q2 = await screen.findByTestId("badge-frame-quality")
    stubLayerRect()
    // Right edge 200 px moved by -12 canvas px -> 188 px: snaps to 190 (-10 px) -> left 40 px = 80 permille.
    fireEvent.pointerDown(q2, { button: 0, clientX: 100, clientY: 100, pointerId: 11 })
    fireEvent.pointerMove(q2, { clientX: 94, clientY: 100, pointerId: 11 })
    expect(screen.getByTestId("badge-drag-guide-x")).toBeTruthy()
    fireEvent.pointerUp(q2, { clientX: 94, clientY: 100, pointerId: 11 })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("80,200,300,400"))
  })

  it("moving snaps the frame edge to the canvas edge", async () => {
    seedDefaults({ qualityFrame: "20,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q2 = await screen.findByTestId("badge-frame-quality")
    stubLayerRect()
    // Left edge 10 px moved by -8 canvas px -> 2 px: snaps to 0.
    fireEvent.pointerDown(q2, { button: 0, clientX: 100, clientY: 100, pointerId: 12 })
    fireEvent.pointerMove(q2, { clientX: 98, clientY: 100, pointerId: 12 })
    fireEvent.pointerUp(q2, { clientX: 98, clientY: 100, pointerId: 12 })
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("0,200,300,400"))
  })

  it("Alt disables snapping (raw move, canonical permille)", async () => {
    seedDefaults({ qualityFrame: "20,200,300,400" })
    stubFetch(payload())
    const { ctx } = renderLayer(LAYER)
    const q2 = await screen.findByTestId("badge-frame-quality")
    stubLayerRect()
    fireEvent.pointerDown(q2, { button: 0, clientX: 100, clientY: 100, pointerId: 13 })
    fireEvent.pointerMove(q2, { clientX: 98, clientY: 100, pointerId: 13, altKey: true })
    fireEvent.pointerUp(q2, { clientX: 98, clientY: 100, pointerId: 13, altKey: true })
    // -2 screen px = -4 canvas px = -8 permille: 20 -> 12 (raw, no snap).
    await waitFor(() => expect(ctx().defaultQualityFrame).toBe("12,200,300,400"))
  })
})

/** Selezione = pointerdown (+ pointerup) sulla cornice: il corpo resta fermo. */
function selectFrame(testId: string) {
  const el = screen.getByTestId(testId)
  fireEvent.pointerDown(el, { button: 0, clientX: 0, clientY: 0, pointerId: 77 })
  fireEvent.pointerUp(el, { button: 0, clientX: 0, clientY: 0, pointerId: 77 })
}

describe("frame selection: rest, hover, selected", () => {
  it("a riposo la cornice non mostra angoli ne reset (contorno leggero)", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(LAYER)
    const frame = await screen.findByTestId("badge-frame-quality")
    expect(frame.getAttribute("data-state")).toBe("rest")
    expect(screen.queryByTestId("badge-frame-quality-resize-se")).toBeNull()
    expect(screen.queryByTestId("badge-frame-quality-reset")).toBeNull()
  })

  it("hover cambia lo stato senza selezionare", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(LAYER)
    const frame = await screen.findByTestId("badge-frame-quality")
    fireEvent.pointerEnter(frame)
    expect(screen.getByTestId("badge-frame-quality").getAttribute("data-state")).toBe("hover")
    expect(screen.queryByTestId("badge-frame-quality-resize-se")).toBeNull()
    fireEvent.pointerLeave(frame)
    expect(screen.getByTestId("badge-frame-quality").getAttribute("data-state")).toBe("rest")
  })

  it("clic seleziona: compaiono angoli e reset; Esc deseleziona", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(LAYER)
    await screen.findByTestId("badge-frame-quality")
    selectFrame("badge-frame-quality")
    expect(screen.getByTestId("badge-frame-quality").getAttribute("data-state")).toBe("selected")
    expect(screen.getByTestId("badge-frame-quality-resize-se")).toBeTruthy()
    expect(screen.getByTestId("badge-frame-quality-reset")).toBeTruthy()
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(screen.queryByTestId("badge-frame-quality-resize-se")).toBeNull()
    expect(screen.getByTestId("badge-frame-quality").getAttribute("data-state")).toBe("rest")
  })

  it("clic fuori dalla cornice selezionata la deseleziona", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(LAYER)
    await screen.findByTestId("badge-frame-quality")
    selectFrame("badge-frame-quality")
    fireEvent.pointerDown(document.body, { button: 0, clientX: 1, clientY: 1, pointerId: 78 })
    expect(screen.queryByTestId("badge-frame-quality-resize-se")).toBeNull()
  })

  it("logo: le frecce di fianco alla cornice scrivono l'allineamento (basso -> centro -> alto) e si fermano agli estremi", async () => {
    seedDefaults({ logoFrame: "100,500,300,200" })
    const withLogo = payload()
    ;(withLogo.badges.families as Record<string, unknown>).logo = { top: 400, left: 100, w: 200, h: 80 }
    stubFetch(withLogo)
    const { ctx } = renderLayer(LAYER)
    await screen.findByTestId("badge-frame-logo")
    expect(screen.queryByTestId("logo-frame-align-group")).toBeNull()
    selectFrame("badge-frame-logo")
    const up = await screen.findByTestId("logo-frame-align-up")
    const down = screen.getByTestId("logo-frame-align-down") as HTMLButtonElement
    expect(down.disabled).toBe(true)
    fireEvent.click(up)
    await waitFor(() => expect(ctx().defaultLogoFrame).toBe("100,500,300,200,1"))
    fireEvent.click(screen.getByTestId("logo-frame-align-up"))
    await waitFor(() => expect(ctx().defaultLogoFrame).toBe("100,500,300,200,0"))
    expect((screen.getByTestId("logo-frame-align-up") as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId("logo-frame-align-down"))
    fireEvent.click(screen.getByTestId("logo-frame-align-down"))
    await waitFor(() => expect(ctx().defaultLogoFrame).toBe("100,500,300,200"))
  })

  it("rank: le frecce partono dal centro (default storico) e scrivono alto/basso", async () => {
    seedDefaults({ rankFrame: "100,500,300,200" })
    const withRank = payload()
    ;(withRank.badges.families as Record<string, unknown>).rank = { top: 400, left: 100, w: 200, h: 80 }
    ;(withRank.badges as Record<string, unknown>).kind = "rank"
    stubFetch(withRank)
    const { ctx } = renderLayer(LAYER)
    await screen.findByTestId("badge-frame-rank")
    selectFrame("badge-frame-rank")
    fireEvent.click(await screen.findByTestId("rank-frame-align-up"))
    await waitFor(() => expect(ctx().defaultRankFrame).toBe("100,500,300,200,0"))
    fireEvent.click(screen.getByTestId("rank-frame-align-down"))
    await waitFor(() => expect(ctx().defaultRankFrame).toBe("100,500,300,200"))
    fireEvent.click(screen.getByTestId("rank-frame-align-down"))
    await waitFor(() => expect(ctx().defaultRankFrame).toBe("100,500,300,200,2"))
  })

  it("le altre famiglie non mostrano le frecce di allineamento", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    renderLayer(LAYER)
    await screen.findByTestId("badge-frame-quality")
    selectFrame("badge-frame-quality")
    expect(screen.queryByTestId("logo-frame-align-group")).toBeNull()
  })

})

describe("simple / frames mode (defaults surface)", () => {
  it("opens in frame mode with a saved frame and clears it only after confirmation", async () => {
    seedDefaults({ qualityFrame: "100,200,300,400" })
    stubFetch(payload())
    const slot = document.body.appendChild(document.createElement("div"))
    const { ctx } = renderLayer(createElement(PosterBadgeDragLayer, { previewUrl: PREVIEW_URL, shape: "poster", enabled: true, modeSlot: slot }))
    await screen.findByTestId("badge-frame-quality")
    const toggle = await screen.findByTestId("frame-mode-toggle")
    expect(toggle.getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(toggle)
    fireEvent.click(await screen.findByRole("button", { name: /cancel/i }))
    expect(ctx().defaultQualityFrame).toBe("100,200,300,400")

    fireEvent.click(toggle)
    fireEvent.click(await screen.findByRole("button", { name: /^(delete|ui\.delete)$/i }))
    await waitFor(() => expect(ctx().defaultQualityFrame).toBeNull())
    expect(screen.queryByTestId("badge-frame-quality")).toBeNull()
    expect(screen.getByTestId("badge-drag-handle-quality")).toBeTruthy()
    slot.remove()
  })
})
