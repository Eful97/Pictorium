import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const G = "60,600,880,80"
const REMOVE = "ui.badgeFrameRemoveForTitle"
const USE_GLOBAL = "ui.badgeFrameUseGlobal"

/** Seed keys are the global ones; `own` is the frame of the open title. */
async function mount(part: "quality" | "network", seed: Record<string, unknown> = {}, own?: string) {
  localStorage.setItem("badgeDefaults", JSON.stringify({ globalBadges: true, badgeQuality: true, networkLogo: true, ...seed }))
  const ref = {} as { ed: PosterEditorCtx }
  function Probe() { ref.ed = usePosterEditor(); return null }
  renderWithCtx(<><BadgePartPage part={part} onLayout={() => {}} /><Probe /></>)
  await act(async () => {})
  if (own !== undefined) act(() => ref.ed.setFrame(part, own))
  return ref
}

/** A frame takes the position away: the anchor grid is not offered. */
const locked = () => screen.queryByRole("group", { name: "ui.position" }) === null
const button = (name: string) => screen.queryByRole("button", { name })

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
})

describe("quality frame lock (per-title)", () => {
  it("no frame resolves: not locked, no actions", async () => {
    await mount("quality")
    expect(locked()).toBe(false)
    expect(button(REMOVE)).toBeNull()
  })

  it("inherited global frame locks; remove writes 0; no use-global", async () => {
    const ref = await mount("quality", { qualityFrame: G })
    expect(locked()).toBe(true)
    expect(button(USE_GLOBAL)).toBeNull()
    fireEvent.click(button(REMOVE)!)
    expect(ref.ed.qualityFrame).toBe("0")
  })

  it("use-global clears the per-title override", async () => {
    const ref = await mount("quality", { qualityFrame: G }, "100,100,200,80")
    expect(ref.ed.qualityFrame).toBe("100,100,200,80")
    fireEvent.click(button(USE_GLOBAL)!)
    expect(ref.ed.qualityFrame).toBeNull()
  })

  it("explicit per-title 0 unlocks", async () => {
    await mount("quality", { qualityFrame: G }, "0")
    expect(locked()).toBe(false)
  })

  it("landscape ignores portrait frames", async () => {
    await mount("quality", { posterShape: "landscape", qualityFrame: G })
    expect(button(REMOVE)).toBeNull()
  })

  it("notch quality style locks to the frame in Standard", async () => {
    await mount("quality", { qualityBadgeStyle: "notch-vetro", ageBadgeStyle: "notch-crema", qualityFrame: G })
    expect(locked()).toBe(true)
  })
})

describe("network frame lock (nfr)", () => {
  it("no frame resolves: network anchor not locked", async () => {
    await mount("network")
    expect(locked()).toBe(false)
    expect(button(REMOVE)).toBeNull()
  })

  it("inherited global frame locks; remove writes 0", async () => {
    const ref = await mount("network", { networkFrame: G })
    expect(locked()).toBe(true)
    fireEvent.click(button(REMOVE)!)
    expect(ref.ed.networkFrame).toBe("0")
  })

  it("explicit per-title 0 unlocks", async () => {
    await mount("network", { networkFrame: G }, "0")
    expect(locked()).toBe(false)
  })

  it("fresh scope all is a fixed section: no network frame actions", async () => {
    await mount("network", { posterLayout: "fresh", posterFreshScope: "all", networkFrame: G })
    expect(button(REMOVE)).toBeNull()
  })
})

describe("landscape frames (from the landscape state only)", () => {
  const BOTH = { posterShape: "landscape", networkFrameLandscape: G, qualityFrameLandscape: G }

  it.each(["network", "quality"] as const)("locks %s from the landscape default frame", async (part) => {
    await mount(part, BOTH)
    expect(locked()).toBe(true)
  })

  it.each(["network", "quality"] as const)("a portrait default never locks the landscape %s", async (part) => {
    await mount(part, { posterShape: "landscape", networkFrame: G, qualityFrame: G })
    expect(locked()).toBe(false)
  })

  it("an explicit per-title none unlocks the landscape network", async () => {
    await mount("network", { posterShape: "landscape", networkFrameLandscape: G }, "0")
    expect(locked()).toBe(false)
  })
})
