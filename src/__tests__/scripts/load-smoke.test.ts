import { afterEach, expect, it, vi } from "vitest"
import sharp from "sharp"
import { fetchPoster, runSoak } from "../../../scripts/load-smoke.mjs"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("rejects a broken stream, an empty body and a non-image response", async () => {
  const headers = { "content-type": "image/webp" }
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response(new ReadableStream({ start(c) { c.error(new Error("truncated")) } }), { headers }))
    .mockResolvedValueOnce(new Response(null, { headers }))
    .mockResolvedValueOnce(new Response("not an image")))
  for (const id of [1, 2, 3]) expect((await fetchPoster(id)).status).toBe(0)
})

it("counts a complete WebP as a success", async () => {
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).webp().toBuffer()
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(image), { headers: { "content-type": "image/webp" } })))
  expect((await fetchPoster(1)).status).toBe(200)
})

it("fails a soak with only 503 responses", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/cache/status")
    ? Response.json({ poster: {} })
    : new Response(null, { status: 503, headers: { "retry-after": "5" } })))
  const result = runSoak()
  await vi.runAllTimersAsync()
  expect(await result).toBe(1)
})
