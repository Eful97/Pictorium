/**
 * Space-wide exclusions, part 3: staged settings session + tab UI.
 *
 * - New session setters stage drafts (dirty without PUT/localStorage writes),
 *   persist through the single global Save PUT, and reset on discard.
 * - The "Tag e Network" tab renders the canonical rows with accessible
 *   toggles and per-group enable-all/disable-all controls.
 */
import type { ReactNode } from "react"
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest"
import { act, render, screen, within, fireEvent, renderHook } from "@testing-library/react"
import { PosterEditorProvider } from "@/lib/contexts/PosterEditorContext"
import { TranslationProvider } from "@/lib/contexts/TranslationContext"
import { useSettingsSession, type SettingsSessionResult } from "@/components/settings/useSettingsSession"
import { TagsNetworksSection } from "@/components/settings/TagsNetworksSection"
import { createT } from "@/lib/i18n"
import type { PictoriumCtx } from "@/lib/context"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { shouldSkipServerSync } from "@/lib/guest-guard"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

vi.mock("@/lib/guest-guard", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/guest-guard")>()
  return { ...mod, shouldSkipServerSync: vi.fn(async () => false) }
})

function createStorageStub() {
  const store = new Map<string, string>()
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v))
    },
    removeItem: (k: string) => {
      store.delete(k)
    },
    clear: () => {
      store.clear()
    },
  }
}

function wrapper({ children }: { children: ReactNode }) {
  return <PosterEditorProvider>{children}</PosterEditorProvider>
}

function uiWrapper({ children }: { children: ReactNode }) {
  const fake = { lang: "en", pickLang: () => {}, t: createT("en") } as unknown as PictoriumCtx
  return (
    <PosterEditorProvider>
      <TranslationProvider value={fake}>{children}</TranslationProvider>
    </PosterEditorProvider>
  )
}

describe("exclusions staged session", () => {
  let putBodies: unknown[]

  beforeEach(() => {
    resetGuestGuardForTests()
    window.history.pushState({}, "", "/")
    const storage = createStorageStub()
    vi.stubGlobal("localStorage", storage)
    putBodies = []
    vi.useFakeTimers()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: { method?: string; body?: string }) => {
        if (init?.method === "PUT") {
          putBodies.push(JSON.parse(init.body as string))
          return { ok: true, status: 200, json: async () => ({}) }
        }
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) }
      }),
    )
    vi.mocked(shouldSkipServerSync).mockResolvedValue(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("stages exclusion edits dirty, saves them in one PUT, discards cleanly", async () => {
    const { result } = renderHook(() => useSettingsSession(), { wrapper })
    expect(result.current.dirty).toBe(false)
    act(() => {
      result.current.value.setDefaultDisabledContentTags(["trueStory", "subgenre:heist"])
      result.current.value.setDefaultDisabledNetworks(["netflix"])
    })
    expect(result.current.dirty).toBe(true)
    expect(result.current.value.defaultDisabledContentTags).toEqual(["trueStory", "subgenre:heist"])
    expect(result.current.value.defaultDisabledNetworks).toEqual(["netflix"])
    let res: Awaited<ReturnType<SettingsSessionResult["save"]>> | null = null
    await act(async () => {
      res = await result.current.save()
    })
    expect(res!.ok).toBe(true)
    expect(result.current.dirty).toBe(false)
    expect(putBodies).toHaveLength(1)
    const body = putBodies[0] as Record<string, unknown>
    expect(body.disabledContentTags).toEqual(["trueStory", "subgenre:heist"])
    expect(body.disabledNetworks).toEqual(["netflix"])
  })

  it("discard resets staged exclusions to the outer baseline", async () => {
    const { result } = renderHook(() => useSettingsSession(), { wrapper })
    act(() => {
      result.current.value.setDefaultDisabledContentTags(["award"])
    })
    expect(result.current.dirty).toBe(true)
    act(() => {
      result.current.discard()
    })
    expect(result.current.dirty).toBe(false)
    expect(result.current.value.defaultDisabledContentTags).toEqual([])
  })
})

describe("TagsNetworksSection", () => {
  const isOn = (el: HTMLElement) => el.getAttribute("aria-pressed") === "true"

  it("lists every kind of label, never the ranking", () => {
    render(<TagsNetworksSection part="tags" />, { wrapper: uiWrapper })
    for (const g of ["upcoming", "new", "award", "subgenres", "extra"]) {
      expect(screen.getByTestId(`tag-group-${g}`)).toBeInTheDocument()
    }
    expect(screen.queryByTestId("tag-group-rank")).toBeNull()
    expect(screen.queryByText("Anime")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Tratto da una storia vera" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cyberpunk" })).toBeInTheDocument()
  })

  it("one label off leaves the others on", () => {
    render(<TagsNetworksSection part="tags" />, { wrapper: uiWrapper })
    const cyberpunk = screen.getByRole("button", { name: "Cyberpunk" })
    expect(isOn(cyberpunk)).toBe(true)
    fireEvent.click(cyberpunk)
    expect(isOn(cyberpunk)).toBe(false)
    expect(isOn(screen.getByRole("button", { name: "Tratto da una storia vera" }))).toBe(true)
  })

  it("a whole group goes off with one button", () => {
    render(<TagsNetworksSection part="tags" />, { wrapper: uiWrapper })
    const group = within(screen.getByTestId("tag-group-award"))
    fireEvent.click(group.getByRole("button", { name: /: ui\.disableAll$/ }))
    const labels = group.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"))
    expect(labels.length).toBeGreaterThan(0)
    expect(labels.some(isOn)).toBe(false)
  })
})
