import { act } from "@testing-library/react"
import { createElement } from "react"
import { beforeEach, describe, expect, it } from "vitest"
import { usePreviewSample } from "@/components/settings/usePreviewSample"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import type { PosterLayout, PosterOtherLayout } from "@/lib/types"
import { renderWithCtx } from "@/__tests__/test-utils"

let ctx: PosterEditorCtx
let sample: ReturnType<typeof usePreviewSample>
const show = (f: Parameters<typeof sample[1]>[0]) => act(() => sample[1](f))

function mount(layout: PosterLayout, others: PosterOtherLayout) {
  function Probe() {
    ctx = usePosterEditor()
    sample = usePreviewSample("portrait")
    return null
  }
  renderWithCtx(createElement(Probe))
  act(() => {
    ctx.setDefaultPosterLayout(layout)
    ctx.setDefaultPosterLayoutOthers(others)
  })
}

beforeEach(() => localStorage.clear())

describe("title on the stage", () => {
  it("the ranked layout draws everything itself: every part shows a title outside the rankings", () => {
    mount("strappo", "standard")
    for (const part of ["quality", "ratings", "genre", "logo", "gradient"] as const) {
      show("rank")
      show(part)
      expect(sample[0]).toBe("extra")
    }
  })

  it("the other way round it shows a ranked title", () => {
    mount("standard", "strappo")
    show("extra")
    show("quality")
    expect(sample[0]).toBe("rank")
  })

  it("the title already on the stage stays when it shows the part", () => {
    mount("standard", "standard")
    show("extra")
    show("quality")
    expect(sample[0]).toBe("extra")
    show("rank")
    show("genre")
    expect(sample[0]).toBe("rank")
  })

  it("the genre row needs Standard, the quality does not", () => {
    mount("fresh", "standard")
    show("rank")
    show("quality")
    expect(sample[0]).toBe("rank")
    show("genre")
    expect(sample[0]).toBe("extra")
  })

  it("follows a layout changed meanwhile, and the switch under the poster always wins", () => {
    mount("standard", "standard")
    show("rank")
    show("quality")
    act(() => ctx.setDefaultPosterLayout("strappo"))
    expect(sample[0]).toBe("extra")
    show("rank")
    expect(sample[0]).toBe("rank")
  })

  it("without a ranking badge a ranked title is painted like the others", () => {
    mount("standard", "strappo")
    act(() => ctx.setDefaultRankingBadges(false))
    show("extra")
    show("quality")
    expect(sample[0]).toBe("extra")
  })
})
