import { describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { useDefaultsSetter, type DefaultsState, type DefaultsUpdate } from "@/lib/useDefaults"

function makeUpdate(initial: Partial<DefaultsState>) {
  let state = { ...initial } as DefaultsState
  const update = vi.fn<DefaultsUpdate>((patch) => {
    const resolved = typeof patch === "function" ? patch(state) : patch
    state = { ...state, ...resolved }
  })
  return { update, get: () => state }
}

describe("useDefaultsSetter", () => {
  it("writes a plain value as a direct patch", () => {
    const { update, get } = makeUpdate({ defaultRankTrend: false })
    const { result } = renderHook(() => useDefaultsSetter(update, "defaultRankTrend"))
    result.current(true)
    expect(update).toHaveBeenCalledWith({ defaultRankTrend: true })
    expect(get().defaultRankTrend).toBe(true)
  })

  it("resolves the updater form against the latest state, not a stale render value", () => {
    const { update, get } = makeUpdate({ defaultWatchProvidersMax: 3 })
    const { result } = renderHook(() => useDefaultsSetter(update, "defaultWatchProvidersMax"))
    result.current((n) => n + 1)
    result.current((n) => n + 1)
    expect(get().defaultWatchProvidersMax).toBe(5)
  })

  it("keeps a stable identity across renders", () => {
    const { update } = makeUpdate({ defaultRankTrend: false })
    const { result, rerender } = renderHook(() => useDefaultsSetter(update, "defaultRankTrend"))
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
  })
})
