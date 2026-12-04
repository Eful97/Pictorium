/**
 * Small preview → enlarged EDITOR (global defaults preview).
 *
 * The small preview exposes no manipulation at all: the poster itself is the
 * clearly labelled edit/enlarge entry and opens the enlarged editor DIRECTLY.
 * Inside that dialog the editor-only layer lives (handles from the rendered
 * poster, never baked into the poster), clicking the poster never closes it,
 * and the drag-MODE toggle is the only pointer-move switch, reachable nowhere
 * else.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { createElement } from "react"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

/** XHR driven by the test: delivers one successful blob response. */
class LoadableXHR {
  static instances: LoadableXHR[] = []
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onprogress: ((e: ProgressEvent) => void) | null = null
  responseType = ""
  timeout = 0
  status = 200
  response: unknown = new Blob()
  constructor() {
    LoadableXHR.instances.push(this)
  }
  open() {}
  send() {}
  abort() {}
  setRequestHeader() {}
  finish() {
    this.onload?.()
  }
}

const BADGES_PAYLOAD = {
  network: null,
  badges: {
    canvasW: 500,
    canvasH: 750,
    kind: "rank",
    layout: "ranked",
    families: {
      rank: { top: 20, left: 190, w: 120, h: 40 },
      genre: { top: 700, left: 150, w: 200, h: 30 },
    },
    fixedX: {},
  },
}

beforeEach(() => {
  localStorage.clear()
  LoadableXHR.instances = []
  vi.stubGlobal("XMLHttpRequest", LoadableXHR as unknown as typeof XMLHttpRequest)
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: () => "blob:pictorium-preview",
    revokeObjectURL: () => {},
  })
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => BADGES_PAYLOAD })),
  )
  vi.useFakeTimers()
})

afterEach(() => {
  // The real waitFor polling needs real timers (the debounce above is advanced
  // explicitly in the helper).
  vi.useRealTimers()
})

async function renderPreviewWithImage() {
  localStorage.setItem("badgeDefaults", JSON.stringify({}))
  renderWithCtx(createElement(DefaultsPosterPreview, {}))
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500)
  })
  const xhr = LoadableXHR.instances[LoadableXHR.instances.length - 1]
  await act(async () => {
    xhr.finish()
  })
  vi.useRealTimers()
}

async function openEditor() {
  await renderPreviewWithImage()
  fireEvent.click(screen.getByLabelText("ui.defaultsPreviewZoomOpen"))
  return await screen.findByTestId("defaults-preview-zoom-drag-area")
}

describe("small preview entry", () => {
  it("exposes the labelled poster entry and no manipulation layer in the small preview", async () => {
    await renderPreviewWithImage()
    expect(screen.getByLabelText("ui.defaultsPreviewZoomOpen")).toBeTruthy()
    // The separate "edit poster" header entry is gone: the poster is the entry.
    expect(screen.queryByLabelText("ui.badgeEditOpen")).toBeNull()
    // No active manipulation in the small preview: no drag layer.
    expect(screen.queryByTestId("badge-drag-layer")).toBeNull()
    expect(screen.queryByTestId("defaults-preview-badge-drag-toggle-zoom")).toBeNull()
  })

  it("opens the enlarged editor DIRECTLY with drag always enabled (no toggle)", async () => {
    const area = await openEditor()
    // The old drag-mode preference is gone: no stored key, no switch.
    expect(localStorage.getItem("previewBadgeDrag")).toBeNull()
    expect(area).toBeTruthy()
    expect(screen.queryByTestId("defaults-preview-badge-drag-toggle-zoom")).toBeNull()
    // Handles come from the reported render, not from a client layout.
    await waitFor(() => expect(screen.getByTestId("badge-drag-handle-rank")).toBeTruthy())
    // Dragging always moves an element: there is no off state any more.
    expect(screen.getByTestId("badge-drag-layer").getAttribute("data-drag-mode")).toBe("on")
    // Selecting also exposes the corner resize.
    fireEvent.pointerDown(screen.getByTestId("badge-drag-handle-rank"), { button: 0, pointerId: 1 })
    fireEvent.pointerUp(screen.getByTestId("badge-drag-handle-rank"), { pointerId: 1 })
    expect(await screen.findByTestId("badge-resize-handle-rank-nw")).toBeTruthy()
  })

  it("never shows a drag-mode toggle in the fullscreen editor", async () => {
    await renderPreviewWithImage()
    fireEvent.click(screen.getByLabelText("ui.defaultsPreviewZoomOpen"))
    await screen.findByTestId("defaults-preview-zoom-drag-area")
    // The layer mounts once the reported geometry resolves: wait for it instead
    // of asserting synchronously (a slow parallel run could still be fetching).
    const layer = await screen.findByTestId("badge-drag-layer")
    expect(screen.queryByTestId("defaults-preview-badge-drag-toggle-zoom")).toBeNull()
    expect(layer.getAttribute("data-drag-mode")).toBe("on")
    // Leaving the editor keeps the small preview clean.
    fireEvent.click(screen.getByTestId("defaults-preview-badge-edit-close"))
    await waitFor(() => expect(screen.queryByTestId("defaults-preview-zoom-drag-area")).toBeNull())
  })
})

describe("enlarged editor", () => {
  it("does not close on poster pointer interaction and keeps an explicit close", async () => {
    const area = await openEditor()
    await waitFor(() => expect(screen.getByTestId("badge-drag-handle-rank")).toBeTruthy())
    fireEvent.pointerDown(area, { button: 0, pointerId: 2 })
    fireEvent.pointerUp(area, { pointerId: 2 })
    fireEvent.click(area)
    // Still open: only the explicit close (or Escape/backdrop) closes it.
    expect(screen.getByTestId("defaults-preview-zoom-drag-area")).toBeTruthy()
    expect(screen.getByLabelText("ui.defaultsPreviewZoomClose")).toBeTruthy()
    fireEvent.click(screen.getByTestId("defaults-preview-badge-edit-close"))
    await waitFor(() => expect(screen.queryByTestId("defaults-preview-zoom-drag-area")).toBeNull())
  })
})
