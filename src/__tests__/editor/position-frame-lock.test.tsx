import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

const h = vi.hoisted(() => ({ ed: {} as Record<string, unknown> }))

vi.mock("@/lib/contexts/TranslationContext", () => ({
  useT: () => ({ t: (k: string) => k }),
}))
vi.mock("@/lib/contexts/PosterEditorContext", () => ({
  usePosterEditor: () => h.ed,
}))
vi.mock("@/lib/context", () => ({
  usePSelector: (sel: (v: { selectedLogo: unknown }) => unknown) => sel({ selectedLogo: null }),
}))

import { PositionControls } from "@/components/PositionControls"

function baseEd(over: Record<string, unknown> = {}) {
  return {
    posterLayout: "standard",
    posterShape: "poster",
    posterFreshScope: null,
    globalBadges: true,
    rankingBadges: false,
    defaultSashOrder: [],
    badgeGenre: false,
    badgeYear: false,
    badgeRating: false,
    badgeQuality: true,
    customRatings: false,
    separateRatings: false,
    separateRatingsStyle: "column",
    preRelease: false,
    networkLogo: true,
    qualityBadgeStyle: "standard",
    ageBadgeStyle: "standard",
    networkLogoPosition: "auto",
    setNetworkLogoPosition: vi.fn(),
    setFrame: vi.fn(),
    qualityAnchor: "auto",
    setQualityAnchor: vi.fn(),
    qualityFrame: null,
    defaultQualityFrame: null,
    badgeStyle: "shadow",
    ...over,
  }
}

const qLocked = () => screen.getByTestId("quality-anchor-group").closest("[inert]") !== null
const G = "60,600,880,80"

describe("PositionControls quality frame lock (per-title)", () => {
  beforeEach(() => {
    h.ed = baseEd()
  })

  it("no frame resolves: not locked, no actions", () => {
    render(<PositionControls />)
    expect(qLocked()).toBe(false)
    expect(screen.queryByTestId("badge-frame-quality-remove-title")).toBeNull()
  })

  it("inherited global frame locks; remove writes 0; no use-global", () => {
    const setFrame = vi.fn()
    h.ed = baseEd({ defaultQualityFrame: G, setFrame })
    render(<PositionControls />)
    expect(qLocked()).toBe(true)
    expect(screen.queryByTestId("badge-frame-quality-use-global")).toBeNull()
    fireEvent.click(screen.getByTestId("badge-frame-quality-remove-title"))
    expect(setFrame).toHaveBeenCalledWith("quality", "0")
  })

  it("use-global clears the per-title override", () => {
    const setFrame = vi.fn()
    h.ed = baseEd({ qualityFrame: "100,100,200,80", defaultQualityFrame: G, setFrame })
    render(<PositionControls />)
    fireEvent.click(screen.getByTestId("badge-frame-quality-use-global"))
    expect(setFrame).toHaveBeenCalledWith("quality", null)
  })

  it("explicit per-title 0 unlocks", () => {
    h.ed = baseEd({ qualityFrame: "0", defaultQualityFrame: G })
    render(<PositionControls />)
    expect(qLocked()).toBe(false)
  })

  it("landscape ignores frames", () => {
    h.ed = baseEd({ posterShape: "landscape", defaultQualityFrame: G })
    render(<PositionControls />)
    expect(screen.queryByTestId("badge-frame-quality-remove-title")).toBeNull()
  })

  it("notch quality tab locks to the frame in Standard", () => {
    h.ed = baseEd({ qualityBadgeStyle: "notch-vetro", ageBadgeStyle: "notch-crema", defaultQualityFrame: G })
    render(<PositionControls />)
    expect(qLocked()).toBe(true)
  })
})

const netLocked = () => screen.getByTestId("badge-netpos-group").closest("[inert]") !== null

describe("PositionControls network frame lock (nfr)", () => {
  it("no frame resolves: network anchor not locked", () => {
    h.ed = baseEd({ networkLogo: true, networkFrame: null, defaultNetworkFrame: null })
    render(<PositionControls />)
    expect(netLocked()).toBe(false)
    expect(screen.queryByTestId("badge-frame-network-remove-title")).toBeNull()
  })

  it("inherited global frame locks; remove writes 0; use-global clears", () => {
    const setFrame = vi.fn()
    h.ed = baseEd({ networkLogo: true, networkFrame: null, defaultNetworkFrame: G, setFrame })
    render(<PositionControls />)
    expect(netLocked()).toBe(true)
    fireEvent.click(screen.getByTestId("badge-frame-network-remove-title"))
    expect(setFrame).toHaveBeenCalledWith("network", "0")
  })

  it("explicit per-title 0 unlocks", () => {
    h.ed = baseEd({ networkLogo: true, networkFrame: "0", defaultNetworkFrame: G })
    render(<PositionControls />)
    expect(netLocked()).toBe(false)
  })

  it("fresh scope all is a fixed section: no network frame lock", () => {
    h.ed = baseEd({ networkLogo: true, posterLayout: "fresh", posterFreshScope: "all", defaultNetworkFrame: G })
    render(<PositionControls />)
    expect(screen.queryByTestId("badge-frame-network-remove-title")).toBeNull()
  })
})

describe("PositionControls landscape frames (from the landscape state only)", () => {
  it("locks network and quality from default*FrameLandscape", () => {
    h.ed = baseEd({ networkLogo: true, posterShape: "landscape", defaultNetworkFrameLandscape: G, defaultQualityFrameLandscape: G })
    render(<PositionControls />)
    expect(netLocked()).toBe(true)
    expect(qLocked()).toBe(true)
  })

  it("a portrait default never locks the landscape controls", () => {
    h.ed = baseEd({ networkLogo: true, posterShape: "landscape", defaultNetworkFrame: G, defaultQualityFrame: G })
    render(<PositionControls />)
    expect(netLocked()).toBe(false)
    expect(qLocked()).toBe(false)
  })

  it("an explicit per-title none unlocks the landscape network controls", () => {
    h.ed = baseEd({ networkLogo: true, posterShape: "landscape", networkFrame: "0", defaultNetworkFrameLandscape: G })
    render(<PositionControls />)
    expect(netLocked()).toBe(false)
  })
})
