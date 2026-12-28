/**
 * Scala voti separati: i raw storici 10/200 si mostrano come UI 8/154 senza
 * essere riscritti alla sola lettura.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { screen, within } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { renderWithCtx } from "@/__tests__/test-utils"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import type { ReactNode } from "react"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

const SEP_ON = {
  globalBadges: true,
  badgeRating: true,
  separateRatings: true,
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })))
})

function renderWithProbe(ui: ReactNode) {
  const box: { ctx: PosterEditorCtx | null } = { ctx: null }
  const capture = (c: PosterEditorCtx) => { box.ctx = c }
  function Probe() {
    capture(usePosterEditor())
    return null
  }
  renderWithCtx(<>{ui}<Probe /></>)
  return { ctx: () => box.ctx as PosterEditorCtx }
}

function RatingsPage() {
  return <BadgePartPage part="ratings" onLayout={() => {}} />
}

const sepCardControls = () => screen.getByTestId("editor-badge-placement")

describe("T1 legacy raw preservati on read", () => {
  it("raw legacy 10 → UI 8 mostrato raw, stato intatto", () => {
    seedDefaults({ ...SEP_ON, separateBadgeScale: 10 })
    const { ctx } = renderWithProbe(<RatingsPage />)
    expect(within(sepCardControls()).getByRole("slider", { name: "ui.scale" }).getAttribute("aria-valuetext")).toBe("8%")
    expect(ctx().separateBadgeScale).toBe(10)
  })

  it("raw legacy 200 → UI 154 mostrato raw, stato intatto", () => {
    seedDefaults({ ...SEP_ON, separateBadgeScale: 200 })
    const { ctx } = renderWithProbe(<RatingsPage />)
    expect(within(sepCardControls()).getByRole("slider", { name: "ui.scale" }).getAttribute("aria-valuetext")).toBe("154%")
    expect(ctx().separateBadgeScale).toBe(200)
  })
})
