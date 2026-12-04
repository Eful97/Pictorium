/**
 * Network framato in LANDSCAPE: il pannello Trasforma blocca follow-title e
 * coordinate fisse (nox/noy), ma solo con una cornice dello stato landscape.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, screen } from "@testing-library/react"
import { createElement } from "react"
import { TransformControls } from "@/components/TransformControls"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const TITLE = { id: 1, media_type: "movie", title: "T", poster_path: "/p.jpg" }
const PREVIEW_URL = "http://localhost:3000/api/poster/movie/1?rv=9&scale=60&shape=landscape"

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

function followSwitch(): HTMLElement {
  const found = screen.queryAllByRole("switch").find((el) => /followTitleLogo|Segui il logo|Follow the title/i.test(el.getAttribute("aria-label") ?? ""))
  expect(found).toBeDefined()
  return found as HTMLElement
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => "", json: async () => ({ network: null }) })))
})

async function mount() {
  renderWithCtx(createElement(TransformControls), { selected: TITLE, previewUrl: PREVIEW_URL } as never)
  await act(async () => {})
}

describe("TransformControls network frame lock in landscape (nfr)", () => {
  it("a landscape frame locks the follow switch and the fixed X/Y fieldset", async () => {
    seedDefaults({ posterShape: "landscape", networkFrameLandscape: "44,37,54,163" })
    await mount()
    expect(followSwitch().hasAttribute("disabled")).toBe(true)
    const locked = Array.from(document.querySelectorAll("fieldset[disabled]"))
    expect(locked.length).toBeGreaterThan(0)
  })

  it("a PORTRAIT frame does not lock the landscape follow switch", async () => {
    seedDefaults({ posterShape: "landscape", networkFrame: "700,20,260,90" })
    await mount()
    expect(document.querySelectorAll("fieldset[disabled]").length).toBe(0)
  })
})
