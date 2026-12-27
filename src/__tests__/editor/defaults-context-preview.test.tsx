/**
 * U2 scoped defaults screen: editing-family preview context.
 * - SettingsPanel owns the preview-only family (`auto` default); cards report
 *   it on focus/hover (text-only lift, no focus moves, no unmounts).
 * - The defaults preview always carries the effective sash order by shape
 *   (WYSIWYG for category/priority edits); `rank` family narrows to `rank`
 *   when the configured preview can paint one and otherwise falls back to the
 *   ACTUAL without-ranking composition (effective sash minus rank + the
 *   extra-family sample), so the two Settings preview states are exactly
 *   with-rank / real fallback; `info`/`extra` are the without-ranking states
 *   and drop `rank` from the effective sash (other enabled buckets kept, no
 *   fabricated sample), so they can never paint a rank numeral; `info` family
 *   forces a pertinent `extra=` sample from the first enabled informational
 *   bucket (existing badge keys, server-resolved) and emits nothing when no
 *   info bucket is enabled.
 * - Landscape separate-ratings numerics gate on the effective (`land ?? flat`)
 *   flags, matching the Badge tab and the preview.
 * - Same render endpoint everywhere (buildDefaultsPreviewUrl); no persisted,
 *   storage, or delivery changes from family switches.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"
import { createElement } from "react"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import { buildDefaultsPreviewUrl, type DefaultsPreviewFamily } from "@/lib/poster-url"
import { DEFAULT_SASH_ORDER } from "@/lib/badge-priority"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function paramsOf(url: string): URLSearchParams {
  return new URL(String(url), "http://localhost").searchParams
}

class FakeXHR {
  static opened: string[] = []
  onload: (() => void) | null = null
  responseType = ""
  timeout = 0
  status = 0
  response: unknown = null
  open(_method: string, url: string) {
    FakeXHR.opened.push(String(url))
  }
  send() {}
  abort() {}
  setRequestHeader() {}
}

function lastPreviewUrl(): URLSearchParams {
  expect(FakeXHR.opened.length).toBeGreaterThan(0)
  return paramsOf(FakeXHR.opened[FakeXHR.opened.length - 1])
}

function renderPreview(props: {
  previewFamily?: DefaultsPreviewFamily | null
  previewShape?: "portrait" | "landscape"
}) {
  renderWithCtx(createElement(DefaultsPosterPreview, { previewShape: "portrait", ...props }))
}

beforeEach(() => {
  localStorage.clear()
  FakeXHR.opened = []
  vi.stubGlobal("XMLHttpRequest", FakeXHR as unknown as typeof XMLHttpRequest)
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
  vi.useFakeTimers()
})

describe("buildDefaultsPreviewUrl sash + family (same endpoint)", () => {
  it("always emits the effective sash order, empty included (master OFF)", () => {
    expect(paramsOf(buildDefaultsPreviewUrl({})).get("sash")).toBe([...DEFAULT_SASH_ORDER].join(","))
    expect(
      paramsOf(buildDefaultsPreviewUrl({ defaultSashOrder: ["extra", "rank"] })).get("sash"),
    ).toBe("extra,rank")
    // Explicit empty (master OFF cleared the sash) stays explicit: the server
    // must render all-off, never fall back to its default chain.
    expect(paramsOf(buildDefaultsPreviewUrl({ defaultSashOrder: [] })).get("sash")).toBe("")
  })

  it("follows the landscape profile override only in landscape", () => {
    const portrait = paramsOf(
      buildDefaultsPreviewUrl({
        defaultSashOrder: ["extra"],
        landscape: { sashOrder: ["award"] },
      }),
    )
    expect(portrait.get("sash")).toBe("extra")
    const landscape = paramsOf(
      buildDefaultsPreviewUrl({
        defaultSashOrder: ["extra"],
        landscape: { sashOrder: ["award"] },
        previewShape: "landscape",
      }),
    )
    expect(landscape.get("sash")).toBe("award")
  })

  it("rank family narrows to rank only when rank is enabled", () => {
    const narrowed = paramsOf(
      buildDefaultsPreviewUrl({
        defaultSashOrder: [...DEFAULT_SASH_ORDER],
        defaultRankingBadges: true,
        previewFamily: "rank",
      }),
    )
    expect(narrowed.get("sash")).toBe("rank")
  })

  it("rank family falls back to the actual without-ranking composition when rank cannot be painted", () => {
    // Rank bucket switched off: the targeted preview is the ACTUAL fallback
    // (effective sash minus rank + the same info sample as the extra family) —
    // never an empty third state, and never a phantom rank.
    const bucketOff = paramsOf(
      buildDefaultsPreviewUrl({
        defaultSashOrder: ["extra", "new", "award"],
        defaultRankingBadges: true,
        previewFamily: "rank",
      }),
    )
    expect(bucketOff.get("sash")).toBe("extra,new,award")
    // Master off: same fallback sash; the ranking master still gates the top
    // slot (nothing painted), so no extra sample is emitted either.
    const masterOff = paramsOf(
      buildDefaultsPreviewUrl({
        defaultSashOrder: [...DEFAULT_SASH_ORDER],
        defaultRankingBadges: false,
        previewFamily: "rank",
      }),
    )
    expect(masterOff.get("sash")).toBe([...DEFAULT_SASH_ORDER].filter((b) => b !== "rank").join(","))
    expect(masterOff.get("ranking")).toBe("0")
    expect(masterOff.get("extra")).toBeNull()
  })

  it("auto and the remaining families keep the saved priority untouched", () => {
    for (const family of ["auto", "ratings", "quality", "logo", "gradient"] as const) {
      const p = paramsOf(
        buildDefaultsPreviewUrl({
          defaultSashOrder: ["extra", "rank"],
          defaultRankingBadges: true,
          previewFamily: family,
        }),
      )
      expect(p.get("sash"), family).toBe("extra,rank")
    }
    // The without-ranking families are the exception: rank is dropped, every
    // other enabled bucket stays (the actual fallback composition).
    for (const family of ["info", "extra"] as const) {
      const p = paramsOf(
        buildDefaultsPreviewUrl({
          defaultSashOrder: ["extra", "rank"],
          defaultRankingBadges: true,
          previewFamily: family,
        }),
      )
      expect(p.get("sash"), family).toBe("extra")
    }
  })

  it("emits the info extra sample only when explicitly provided", () => {
    expect(paramsOf(buildDefaultsPreviewUrl({})).get("extra")).toBeNull()
    expect(paramsOf(buildDefaultsPreviewUrl({ previewExtra: "__badge.newMovie" })).get("extra")).toBe(
      "__badge.newMovie",
    )
  })
})

describe("defaults preview context (real context, same endpoint)", () => {
  it("info family forces the first enabled info sample + xbs", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultExtraBadgeStyle: "vetro", defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPreview({ previewFamily: "info", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    // First enabled informational bucket in saved order is `upcoming`.
    expect(params.get("extra")).toBe("__badge.comingSoon")
    expect(params.get("xbs")).toBe("vetro")
    // Without-ranking family: rank is dropped so no sample numeral can paint.
    expect(params.get("sash")).toBe([...DEFAULT_SASH_ORDER].filter((b) => b !== "rank").join(","))
  })

  it("info family with all info buckets off emits no sample (no phantom)", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultSashOrder: [] }))
    renderPreview({ previewFamily: "info", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    expect(params.get("extra")).toBeNull()
    expect(params.get("sash")).toBe("")
  })

  it("rank family narrows an enabled rank", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultSashOrder: [...DEFAULT_SASH_ORDER] }))
    renderPreview({ previewFamily: "rank", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(lastPreviewUrl().get("sash")).toBe("rank")
  })

  it("rank family with rank disabled shows the actual fallback composition (no empty third state)", async () => {
    // Info buckets enabled in the saved priority, but the targeted rank
    // family cannot paint (rank bucket removed): the preview falls back to the
    // effective sash minus rank with the existing extra-family sample.
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultSashOrder: ["extra", "upcoming", "new", "award"] }))
    renderPreview({ previewFamily: "rank", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    expect(params.get("sash")).toBe("extra,upcoming,new,award")
    expect(params.get("extra")).toBe("__badge.trending")
    // Auto restores the effective saved priority (info visible again).
    renderPreview({ previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(lastPreviewUrl().get("sash")).toBe("extra,upcoming,new,award")
  })

  it("switching target retains the family but follows the effective shape", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({
        defaultSashOrder: [...DEFAULT_SASH_ORDER],
        landscape: { sashOrder: ["award", "extra", "upcoming", "new"] },
      }),
    )
    const ui = renderWithCtx(
      createElement(DefaultsPosterPreview, { previewShape: "portrait", previewFamily: "info" }),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const portraitParams = lastPreviewUrl()
    expect(portraitParams.get("extra")).toBe("__badge.comingSoon")
    // Without-ranking family: rank is dropped, the other buckets stay.
    expect(portraitParams.get("sash")).toBe([...DEFAULT_SASH_ORDER].filter((b) => b !== "rank").join(","))
    ui.rerender(createElement(DefaultsPosterPreview, { previewShape: "landscape", previewFamily: "info" }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const landscapeParams = lastPreviewUrl()
    // Same family retained; effective landscape order wins (first info bucket
    // is now `award`).
    expect(landscapeParams.get("sash")).toBe("award,extra,upcoming,new")
    expect(landscapeParams.get("extra")).toBe("__badge.absoluteCinema")
  })
})
