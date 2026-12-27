/**
 * Extra badge style task: Fresh keeps its fixed appearance (no renderer
 * changes); the standalone extra-style control reports the dedicated `extra`
 * preview family so the defaults preview shows the extra-bucket sample (whose
 * look `xbs` drives) instead of the Fresh/Coming Soon sample. `colored` —
 * renderer-supported via EXTRA_BADGE_STYLES — is always offered in both extra
 * style selectors.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { createElement } from "react"
import { BadgeControls } from "@/components/BadgeControls"
import { SettingsPanel } from "@/components/SettingsPanel"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import { DEFAULT_SASH_ORDER } from "@/lib/badge-priority"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { EXTRA_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { openSettingsPage, setFormatTarget, styleTile } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

const SELECTED = {
  id: 1,
  media_type: "movie" as const,
  title: "T",
  name: "T",
  poster_path: "/p.jpg",
}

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

let puts: { url: string; body: Record<string, unknown> }[]

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
      const u = String(url)
      if (init?.method === "PUT" && u.includes("/api/defaults")) {
        puts.push({ url: u, body: JSON.parse(init.body as string) })
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) }
      }
      if (u.includes("/api/defaults/presets")) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ presets: [] }) }
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
    }),
  )
}

function storageSnapshot(): string {
  const out: Record<string, string | null> = {}
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i)!
    if (k.includes("badgeDefaults") || k.includes("pictorium")) out[k] = localStorage.getItem(k)
  }
  return JSON.stringify(out)
}

function probe() {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  return { Probe, ctx: () => ctx as unknown as PosterEditorCtx }
}

beforeEach(() => {
  localStorage.clear()
  puts = []
  FakeXHR.opened = []
  vi.clearAllMocks()
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  stubFetch()
  vi.stubGlobal("XMLHttpRequest", FakeXHR as unknown as typeof XMLHttpRequest)
  vi.useFakeTimers()
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 })
})

function renderPreview(props: {
  previewFamily?: DefaultsPreviewFamily | null
  previewShape?: "portrait" | "landscape"
}) {
  renderWithCtx(createElement(DefaultsPosterPreview, { previewShape: "portrait", ...props }))
}

describe("extra preview family prioritizes the extra-bucket sample", () => {
  it("extra family forces __badge.trending + staged xbs (not Coming Soon)", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultExtraBadgeStyle: "vetro", defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPreview({ previewFamily: "extra", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    expect(params.get("extra")).toBe("__badge.trending")
    expect(params.get("xbs")).toBe("vetro")
    // Without-ranking family: rank is dropped (other buckets kept), so the
    // extra sample can never coexist with a rank numeral.
    expect(params.get("sash")).toBe([...DEFAULT_SASH_ORDER].filter((b) => b !== "rank").join(","))
  })

  it("position family drops rank without forcing a sample (anchors visible under Fresh ranked scope)", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultPosterLayout: "fresh", defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPreview({ previewFamily: "position", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    expect(params.get("sash")).toBe([...DEFAULT_SASH_ORDER].filter((b) => b !== "rank").join(","))
    expect(params.get("extra")).toBeNull()
    expect(params.get("freshScope")).toBe("ranked")
  })

  it("info family still forces the first enabled sample (other demos unchanged)", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultExtraBadgeStyle: "vetro", defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPreview({ previewFamily: "info", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    expect(params.get("extra")).toBe("__badge.comingSoon")
    expect(params.get("xbs")).toBe("vetro")
  })

  it("extra family with the extra bucket disabled falls back to the first enabled non-rank sample", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({
        defaultExtraBadgeStyle: "pill",
        defaultSashOrder: ["upcoming", "new", "award"],
      }),
    )
    renderPreview({ previewFamily: "extra", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    // Forced `extra=` samples always render as extra-type top badges, so the
    // staged xbs stays visible without enabling a switched-off category.
    expect(params.get("extra")).toBe("__badge.comingSoon")
    expect(params.get("xbs")).toBe("pill")
  })

  it("extra family with no enabled info bucket emits no sample (no phantom)", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultSashOrder: ["rank"] }))
    renderPreview({ previewFamily: "extra", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(lastPreviewUrl().get("extra")).toBeNull()
  })

  it("extra family with the master off emits no sample (no phantom)", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultRankingBadges: false, defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPreview({ previewFamily: "extra", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    const params = lastPreviewUrl()
    expect(params.get("extra")).toBeNull()
    expect(params.get("ranking")).toBe("0")
  })

  it("extra family respects the effective per-shape sash (cross-shape gate)", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({
        defaultExtraBadgeStyle: "bordo",
        defaultSashOrder: [...DEFAULT_SASH_ORDER],
        landscape: { sashOrder: ["award", "upcoming", "new"] },
      }),
    )
    renderPreview({ previewFamily: "extra", previewShape: "portrait" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(lastPreviewUrl().get("extra")).toBe("__badge.trending")
    renderPreview({ previewFamily: "extra", previewShape: "landscape" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    // Landscape profile drops `extra`: first enabled non-rank bucket wins.
    const land = lastPreviewUrl()
    expect(land.get("extra")).toBe("__badge.absoluteCinema")
    expect(land.get("xbs")).toBe("bordo")
  })
})

describe("colored is always offered in both extra style selectors", () => {

  it("per-title extra selector offers colored with canonical behavior", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({}))
    const p = probe()
    renderWithCtx(createElement("div", null, createElement(BadgeControls), createElement(p.Probe)), {
      selected: SELECTED as never,
    })
    await act(async () => {})
    // `colored` lives in the plate family: open its dropdown first.
    const root = screen.getByText("ui.extraBadgeStyle").closest("div")!
    fireEvent.click(Array.from(root.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes("ui.styleGroupPlate")) as HTMLElement)
    const labels = root.querySelectorAll("button")
    const texts = Array.from(labels).map((b) => b.textContent ?? "")
    expect(texts.some((t) => t.includes("ui.colored"))).toBe(true)
    // Selecting it stores the canonical renderer-supported value.
    const colored = Array.from(labels).find((b) => (b.textContent ?? "").includes("ui.colored")) as HTMLElement
    fireEvent.click(colored)
    expect(p.ctx().extraBadgeStyle).toBe("colored")
  })
})

describe("SettingsPanel: Fresh stays staged while the extra sample previews xbs", () => {
  function renderPanel() {
    const p = probe()
    const rendered = renderWithCtx(
      createElement("div", null,
        createElement(SettingsPanel, {
          setSettingsOpen: () => {},
          exportData: () => {},
          importData: () => {},
        }),
        createElement(p.Probe),
      ),
    )
    return { ...rendered, ctx: p.ctx }
  }

  it("Fresh + extra focus/click previews trending + chosen xbs with layout=fresh, no save yet", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultPosterLayout: "fresh", defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPanel()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const storedAfterMount = storageSnapshot()
    const putsAfterMount = puts.length
    // The labels page owns the extra style.
    openSettingsPage("labels")
    const vetro = styleTile("vetro", EXTRA_STYLE_GROUPS)
    fireEvent.pointerDown(vetro)
    fireEvent.focus(vetro)
    fireEvent.click(vetro)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const params = lastPreviewUrl()
    // Extra-originated family: the extra-bucket sample (not Coming Soon), the
    // staged xbs, and the still-Fresh staged layout travel together. The
    // without-ranking request drops `rank` (kept: every other enabled bucket).
    expect(params.get("extra")).toBe("__badge.trending")
    expect(params.get("xbs")).toBe("vetro")
    expect(params.get("layout")).toBe("fresh")
    expect(params.get("sash")).toBe([...DEFAULT_SASH_ORDER].filter((b) => b !== "rank").join(","))
    // Staged session: no PUT and no storage write before the single Save.
    expect(puts.length).toBe(putsAfterMount)
    expect(storageSnapshot()).toBe(storedAfterMount)
    expect(screen.getByTestId("settings-save")).not.toBeDisabled()
    // Repeated change needs no extra click: new xbs, same extra sample.
    const pill = styleTile("pill", EXTRA_STYLE_GROUPS)
    fireEvent.click(pill)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const again = lastPreviewUrl()
    expect(again.get("xbs")).toBe("pill")
    expect(again.get("extra")).toBe("__badge.trending")
    expect(again.get("layout")).toBe("fresh")
    expect(puts.length).toBe(putsAfterMount)
    expect(storageSnapshot()).toBe(storedAfterMount)
  })

  it("landscape target previews the same extra sample with shape=landscape", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultPosterLayout: "fresh", defaultSashOrder: [...DEFAULT_SASH_ORDER] }),
    )
    renderPanel()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    openSettingsPage("labels")
    const bordo = styleTile("bordo", EXTRA_STYLE_GROUPS)
    fireEvent.pointerDown(bordo)
    fireEvent.click(bordo)
    // Switch the preview/edit target to landscape (free navigation, no save).
    setFormatTarget("landscape")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const params = lastPreviewUrl()
    expect(params.get("shape")).toBe("landscape")
    expect(params.get("extra")).toBe("__badge.trending")
    // Cross-shape isolation: the portrait edit froze the landscape profile to
    // its pre-edit effective (`follow-rank` sentinel for a legacy null flat),
    // so the landscape preview renders the extra sample with the landscape
    // own-rank look — the staged portrait `bordo` never leaks across shapes.
    expect(params.get("xbs")).toBe("follow-rank")
    expect(params.get("layout")).toBe("fresh")
    expect(puts.length).toBe(0)
  })
})
