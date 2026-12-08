import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { useBestFitGlobal, __resetBestFitGlobalForTest } from "@/lib/useBestFitGlobal"

const fetchMock = vi.fn()

beforeEach(() => {
  __resetBestFitGlobalForTest()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  __resetBestFitGlobalForTest()
})

function okJson(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    headers: new Map(),
  }
}

describe("useBestFitGlobal", () => {
  it("espone il flag d'istanza da /api/defaults", async () => {
    fetchMock.mockResolvedValue(okJson({ bestFitGlobal: "on" }))
    const { result } = renderHook(() => useBestFitGlobal())

    await waitFor(() => expect(result.current).toBe("on"))
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/api/defaults")
  })

  it("una sola richiesta per sessione: la cache module-level è condivisa", async () => {
    fetchMock.mockResolvedValue(okJson({ bestFitGlobal: "off" }))

    const first = renderHook(() => useBestFitGlobal())
    await waitFor(() => expect(first.result.current).toBe("off"))

    const second = renderHook(() => useBestFitGlobal())
    await waitFor(() => expect(second.result.current).toBe("off"))

    const defaultsCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes("/api/defaults"))
    expect(defaultsCalls).toHaveLength(1)
  })

  it("resta null con un payload non valido (il chiamante tratta null come auto)", async () => {
    fetchMock.mockResolvedValue(okJson({ bestFitGlobal: "bogus" }))
    const { result } = renderHook(() => useBestFitGlobal())

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(result.current).toBeNull()
  })

  it("un errore di rete non rompe l'hook", async () => {
    fetchMock.mockRejectedValue(new Error("net"))
    const { result } = renderHook(() => useBestFitGlobal())

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(result.current).toBeNull()
  })
})
