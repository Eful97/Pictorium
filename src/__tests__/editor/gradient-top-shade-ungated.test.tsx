/**
 * F3 gate: the upper-shade controls (`topShade` / `topShadeHeight`) are applied
 * by the renderer independently of the blur master (`poster-service` topShade
 * composite), so they must stay visible/editable with blur OFF on the
 * Image page of the editor. Blur-only sliders stay gated, and the per-title
 * section reset must never force-enable a blur the user left OFF.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, within } from "@testing-library/react"
import { createElement, type ReactNode } from "react"
import EditView from "@/components/EditView"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function renderWithProbe(ui: ReactNode, overrides?: Parameters<typeof renderWithCtx>[1]) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  renderWithCtx(createElement("div", null, ui, createElement(Probe)), overrides)
  return { ctx: () => ctx as PosterEditorCtx }
}

const SELECTED = { id: 1, media_type: "movie", title: "T", poster_path: "/p.jpg" }

/** Band and top shade live on the Image page of the editor. */
async function openImagePage() {
  const probe = renderWithProbe(createElement(EditView), { selected: SELECTED as never })
  await act(async () => {})
  fireEvent.click(screen.getByTestId("editor-tool-image"))
  await screen.findByTestId("editor-band")
  return probe
}

const slider = (name: string) => screen.getByRole("slider", { name }) as HTMLInputElement

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("upper shade is ungated from the blur master", () => {
  it("per-title: blur OFF keeps topShade/topShadeHeight editable, blur-only sliders gated", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ blurEnabled: false }))
    const { ctx } = await openImagePage()
    expect(ctx().blurEnabled).toBe(false)

    const ts = slider("ui.topShade")
    const tsh = slider("ui.topShadeHeight")
    expect(ts.value).toBe("50")
    expect(tsh.value).toBe("25")
    for (const name of ["ui.height", "ui.blurSection", "ui.fade", "ui.darkness", "ui.tintStrength"]) {
      expect(screen.queryByRole("slider", { name })).toBeNull()
    }

    await act(async () => {
      fireEvent.change(ts, { target: { value: "70" } })
      fireEvent.change(tsh, { target: { value: "40" } })
    })
    expect(ctx().topShade).toBe(70)
    expect(ctx().topShadeHeight).toBe(40)
  })

  it("per-title: section reset restores gradient values without enabling blur", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ blurEnabled: false, gradientHeight: 55 }),
    )
    const { ctx } = await openImagePage()
    expect(ctx().gradientHeight).toBe(55)

    const section = screen.getByTestId("editor-band")
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "ui.reset" }))
    })
    expect(ctx().blurEnabled).toBe(false)
    // …while the gradient recipe returns to its natural (non-clean) defaults.
    expect(ctx().gradientHeight).toBe(20)
  })
})
