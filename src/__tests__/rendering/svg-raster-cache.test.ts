import { beforeEach, describe, expect, it, vi } from "vitest"

const renderAsync = vi.fn()
vi.mock("@resvg/resvg-js", () => ({ renderAsync: (...args: unknown[]) => renderAsync(...args) }))

import { __resetSvgCache, __svgCacheStats, renderSVG } from "@/lib/svg-badge"

const png = (bytes: number) => ({ asPng: () => Buffer.alloc(bytes, 1) })

describe("renderSVG cache", () => {
  beforeEach(() => {
    __resetSvgCache()
    renderAsync.mockReset()
    renderAsync.mockImplementation(async () => png(100))
  })

  it("rasterizes the same svg and width once, also when requested concurrently", async () => {
    const [a, b] = await Promise.all([renderSVG("<svg/>", 10), renderSVG("<svg/>", 10)])
    expect(await renderSVG("<svg/>", 10)).toBe(a)
    expect(b).toBe(a)
    expect(renderAsync).toHaveBeenCalledTimes(1)
  })

  it("keeps different widths and different content apart", async () => {
    await renderSVG("<svg/>", 10)
    await renderSVG("<svg/>", 20)
    await renderSVG("<svg></svg>", 10)
    expect(renderAsync).toHaveBeenCalledTimes(3)
  })

  it("does not cache a failure", async () => {
    renderAsync.mockRejectedValueOnce(new Error("boom"))
    await expect(renderSVG("<svg/>", 10)).rejects.toThrow("boom")
    await expect(renderSVG("<svg/>", 10)).resolves.toHaveLength(100)
  })

  it("stays within its limits and evicts the least recently used entry", async () => {
    for (let i = 0; i < 256; i++) await renderSVG(`<svg id="${i}"/>`, 10)
    await renderSVG('<svg id="0"/>', 10) // recently used again
    await renderSVG('<svg id="new"/>', 10)
    expect(__svgCacheStats().entries).toBe(256)
    renderAsync.mockClear()
    await renderSVG('<svg id="0"/>', 10)
    expect(renderAsync).not.toHaveBeenCalled()
    await renderSVG('<svg id="1"/>', 10)
    expect(renderAsync).toHaveBeenCalledTimes(1)
  })

  it("bounds memory and never keeps an oversized raster", async () => {
    renderAsync.mockImplementation(async () => png(3 * 1024 * 1024))
    await renderSVG("<svg/>", 10)
    expect(__svgCacheStats()).toEqual({ entries: 0, bytes: 0 })
    renderAsync.mockImplementation(async () => png(1024 * 1024))
    for (let i = 0; i < 40; i++) await renderSVG(`<svg id="${i}"/>`, 10)
    expect(__svgCacheStats().bytes).toBeLessThanOrEqual(16 * 1024 * 1024)
  })
})
