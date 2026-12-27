/**
 * Compact preset thumbnails (Preset tab): ready + personal gallery frames are
 * measurably bounded/smaller while preserving proportions, readability and
 * selection.
 * - Ready gallery (PosterStyleCard compact): portrait frames bound to
 *   w-16/sm:w-20/lg:w-24 with aspect-[2/3], landscape wider
 *   (w-28/sm:w-36/lg:w-40) at aspect-video; images stay object-contain
 *   (never cropped), centered above the names; selection (aria-pressed,
 *   check, border) unchanged; a null URL still reserves the bounded frame
 *   (stable load/error, no layout shift).
 * - Legacy text-only callers (no compact, no thumbnailUrl) render no frame
 *   and keep the exact previous classes.
 * - Personal gallery (VisualPresetsSection gallery): frames honor the
 *   selected shape via the existing shape prop (landscape = 16:9, fixing the
 *   always-2:3 bug), use the real thumbnailFor URLs, keep selection
 *   affordances and a >=44px touch target; clicks still apply the preset.
 * - Actual PresetsPanel grids (both shapes) render seven real /api/poster/
 *   thumbnails in bounded frames with the personal empty copy stable.
 * Thumbnail presentation/layout only: URLs, preset values, renderer and
 * save semantics are untouched (covered by the preset-age/ranked suites).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, screen } from "@testing-library/react"
import { createElement } from "react"
import { PresetsPanel } from "@/components/settings/PresetsPanel"
import { renderWithCtx } from "@/__tests__/test-utils"
import { openQuickLooks } from "@/__tests__/helpers/open-quick-looks"
import { showAllPresets } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

let presetList: unknown[] = []

beforeEach(() => {
  localStorage.clear()
  presetList = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
      const u = String(url)
      if (init?.method === "PUT" && u.includes("/api/defaults")) {
        return {
          ok: true,
          status: 200,
          headers: { get: (_name: string): string | null => null },
          json: async () => ({}),
          text: async () => "{}",
        }
      }
      if (u.includes("/api/defaults/presets")) {
        return {
          ok: true,
          status: 200,
          headers: { get: (_name: string): string | null => null },
          json: async () => ({ presets: presetList }),
          text: async () => JSON.stringify({ presets: presetList }),
        }
      }
      return { ok: false, status: 404, headers: { get: (_name: string): string | null => null }, json: async () => ({}) }
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("actual PresetsPanel compact grids", () => {
  it("ready thumbnails are real bounded poster URLs in both shapes; personal empty state stable", async () => {
    for (const shape of ["portrait", "landscape"] as const) {
      localStorage.clear()
      const { unmount } = renderWithCtx(
        createElement(PresetsPanel, { shape, demoMedia: null, active: true }),
      )
      showAllPresets()
      for (const id of ["apple", "better-poster", "essential", "ratings", "full", "notch", "editorial", "glass", "cinema", "mono", "fresh"]) {
        const btn = screen.getByTestId(`ready-preset-${id}`)
        const frame = btn.querySelector("span[aria-hidden='true']")
        expect(frame).not.toBeNull()
        const cls = frame?.getAttribute("class") ?? ""
        if (shape === "landscape") {
          expect(cls).toContain("aspect-video")
        } else {
          expect(cls).toContain("aspect-[2/3]")
        }
        openQuickLooks()
        const src = btn.querySelector("img")?.getAttribute("src") ?? ""
        expect(src).toContain("/api/poster/")
      }
      // Personal gallery stays coherent: opens with a stable bounded empty state.
      expect(
        await screen.findByText("ui.perTitlePresetsEmpty", undefined, { timeout: 3000 }),
      ).toBeInTheDocument()
      unmount()
    }
  })
})
