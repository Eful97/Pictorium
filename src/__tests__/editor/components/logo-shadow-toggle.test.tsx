/**
 * Ombra logo (`logoShadow`): toggle globale nella card "Loghi" di Preferenze,
 * default ON, persiste entrambi gli stati (anche false esplicito).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { PosterLogoDefaults } from "@/components/settings/PosterDefaultsSection"
import { shouldSkipServerSync } from "@/lib/guest-guard"
import { t } from "@/lib/i18n"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("@/lib/guest-guard", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/guest-guard")>()
  return { ...mod, shouldSkipServerSync: vi.fn(async () => false) }
})

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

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

type StorageStub = ReturnType<typeof createStorageStub>

describe("logo shadow global toggle", () => {
  let putBodies: Record<string, unknown>[]
  let storage: StorageStub

  beforeEach(() => {
    storage = createStorageStub()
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
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )
    vi.mocked(shouldSkipServerSync).mockResolvedValue(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function settle() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
  }

  function storedPayload(): Record<string, unknown> {
    return JSON.parse(storage.getItem("badgeDefaults") ?? "{}") as Record<string, unknown>
  }

  it("renders in the logos card, defaults ON and persists both states", async () => {
    renderWithCtx(<PosterLogoDefaults active />)
    await settle()
    const toggle = screen.getByRole("switch", { name: t("ui.logoShadow") })
    expect(toggle).toHaveAttribute("aria-checked", "true")
    expect(storedPayload().logoShadow).toBe(true)

    act(() => { fireEvent.click(toggle) })
    expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(storedPayload().logoShadow).toBe(false)
    await settle()
    expect(putBodies.some((b) => b.logoShadow === false)).toBe(true)

    act(() => { fireEvent.click(toggle) })
    expect(storedPayload().logoShadow).toBe(true)
    await settle()
    expect(putBodies.some((b) => b.logoShadow === true)).toBe(true)
  })
})
