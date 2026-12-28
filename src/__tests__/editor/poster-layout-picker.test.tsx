import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, screen } from "@testing-library/react"
import { PosterLayoutPicker, type LayoutPair } from "@/components/PosterLayoutPicker"
import { parseBadgeDragGeometry } from "@/lib/badge-drag-geometry"
import { buildDefaultsPreviewUrl } from "@/lib/poster-url"
import { effectivePosterLayout } from "@/lib/poster-layout-resolve"
import { renderWithCtx } from "@/__tests__/test-utils"

const option = (id: string) => screen.getByTestId(`layout-option-${id}`)

function setup(initial: LayoutPair, perTitle = false) {
  const onChange = vi.fn()
  const onTarget = vi.fn()
  function Host() {
    const [pair, setPair] = useState(initial)
    return <PosterLayoutPicker {...pair} perTitle={perTitle} onTarget={onTarget} onChange={(n) => { onChange(n); setPair(n) }} />
  }
  renderWithCtx(<Host />)
  return { last: () => onChange.mock.lastCall?.[0] as LayoutPair, onChange, onTarget }
}

afterEach(cleanup)

describe("PosterLayoutPicker", () => {
  it("each button sets its own titles only", () => {
    const { last, onTarget } = setup({ layout: "standard", others: "standard" })
    expect(screen.getByTestId("layout-target-ranked")).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(option("museo"))
    expect(last()).toEqual({ layout: "museo", others: "standard" })
    fireEvent.click(screen.getByTestId("layout-target-others"))
    expect(onTarget).toHaveBeenLastCalledWith("others")
    fireEvent.click(option("fresh"))
    expect(last()).toEqual({ layout: "museo", others: "fresh" })
  })

  it("Card and its colours exist only for ranked titles", () => {
    const { last } = setup({ layout: "arco", others: "arco" })
    fireEvent.click(option("card"))
    expect(last()).toEqual({ layout: "provider-glass", others: "arco" })
    fireEvent.click(screen.getByTestId("layout-skin-nuvio"))
    expect(last()).toEqual({ layout: "nuvio", others: "arco" })
    fireEvent.click(screen.getByTestId("layout-target-others"))
    expect(screen.queryByTestId("layout-option-card")).toBeNull()
    expect(option("arco")).toHaveAttribute("aria-checked", "true")
  })

  it("Manifesto switches paper and keeps it when picked again", () => {
    const { last } = setup({ layout: "arco", others: "arco" })
    fireEvent.click(option("manifesto"))
    fireEvent.click(screen.getByTestId("layout-tone-manifesto-light"))
    expect(last()).toEqual({ layout: "manifesto-light", others: "arco" })
    fireEvent.click(option("manifesto"))
    expect(last()).toEqual({ layout: "manifesto-light", others: "arco" })
    expect(option("manifesto")).toHaveAttribute("aria-checked", "true")
    fireEvent.click(screen.getByTestId("layout-tone-manifesto"))
    expect(last()).toEqual({ layout: "manifesto", others: "arco" })
  })

  it("mounting never writes and follows the preview state", () => {
    const onChange = vi.fn()
    renderWithCtx(<PosterLayoutPicker layout="fresh" others="museo" target="others" onChange={onChange} />)
    expect(onChange).not.toHaveBeenCalled()
    expect(option("museo")).toHaveAttribute("aria-checked", "true")
  })

  it("per title: no buttons, the pick holds with and without a rank", () => {
    const { last } = setup({ layout: "standard", others: "standard" }, true)
    expect(screen.queryByTestId("layout-target-others")).toBeNull()
    fireEvent.click(option("player"))
    expect(last()).toEqual({ layout: "player", others: "player" })
    fireEvent.click(option("card"))
    expect(last()).toEqual({ layout: "provider-glass", others: "standard" })
  })
})

describe("locked layouts", () => {
  const badges = { canvasW: 500, canvasH: 750, layout: "ranked", kind: "rank", families: {}, fixedX: {}, items: [] }
  it("the reported lock reaches the editor, absent for Standard", () => {
    expect(parseBadgeDragGeometry({ badges: { ...badges, locked: true } })?.locked).toBe(true)
    expect(parseBadgeDragGeometry({ badges })).not.toHaveProperty("locked")
  })
})

describe("effectivePosterLayout", () => {
  it.each([
    ["museo", "ranked", "arco", 5, "museo"],
    ["museo", "ranked", "arco", null, "arco"],
    ["museo", "ranked", "arco", 101, "arco"],
    ["nuvio", "ranked", "player", 20, "nuvio"],
    ["nuvio", "ranked", "player", 21, "player"],
    ["fresh", "all", "player", null, "fresh"],
    ["fresh", "ranked", undefined, null, "standard"],
    ["bogus", "ranked", "nuvio", null, "standard"],
  ] as const)("%s/%s others=%s rank=%s -> %s", (layout, scope, others, rank, expected) => {
    expect(effectivePosterLayout(layout, scope, others, rank)).toBe(expected)
  })
})

describe("extra badge reset reaches the preview", () => {
  it("a followed extra sends the chart values instead of dropping the parameter", () => {
    const url = buildDefaultsPreviewUrl({ lang: "it", defaultTopBadgeOffsetY: 7, defaultExtraBadgeOffsetY: null } as never)
    expect(new URL(url, "http://x").searchParams.get("exoy")).toBe("7")
    const own = buildDefaultsPreviewUrl({ lang: "it", defaultTopBadgeOffsetY: 7, defaultExtraBadgeOffsetY: 288 } as never)
    expect(new URL(own, "http://x").searchParams.get("exoy")).toBe("288")
  })
})
