/**
 * Network framato in LANDSCAPE: la pagina Network blocca le coordinate
 * (nox/noy), ma solo con una cornice dello stato landscape.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const TITLE = { id: 1, media_type: "movie", title: "T", poster_path: "/p.jpg" }
const PREVIEW_URL = "http://localhost:3000/api/poster/movie/1?rv=9&scale=60&shape=landscape"

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify({ networkLogo: true, ...obj }))
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, text: async () => "", json: async () => ({ network: null }) })))
})

async function mount() {
  renderWithCtx(<BadgePartPage part="network" onLayout={() => {}} />, { selected: TITLE, previewUrl: PREVIEW_URL } as never)
  await act(async () => {})
  fireEvent.click(screen.getByRole("button", { name: "ui.settingsPrecise" }))
}

const slider = (name: string) => screen.getByRole("slider", { name })

describe("network frame lock in landscape (nfr)", () => {
  it("a landscape frame locks the X/Y offsets", async () => {
    seedDefaults({ posterShape: "landscape", networkFrameLandscape: "44,37,54,163" })
    await mount()
    expect(slider("ui.settingsMoveX")).toBeDisabled()
    expect(slider("ui.settingsMoveY")).toBeDisabled()
  })

  it("a PORTRAIT frame does not lock the landscape offsets", async () => {
    seedDefaults({ posterShape: "landscape", networkFrame: "700,20,260,90" })
    await mount()
    expect(slider("ui.settingsMoveX")).not.toBeDisabled()
    expect(slider("ui.settingsMoveY")).not.toBeDisabled()
  })
})
