import { afterEach, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it.each(["", "1"])("render deadline defaults to 30s (VERCEL=%j)", async (vercel) => {
  vi.stubEnv("VERCEL", vercel)
  vi.stubEnv("PICTORIUM_RENDER_TIMEOUT_MS", undefined)
  vi.stubEnv("POSTERIUM_RENDER_TIMEOUT_MS", undefined)
  vi.resetModules()
  const { RENDER_TIMEOUT_MS } = await import("@/app/api/poster/[type]/[id]/constants")
  expect(RENDER_TIMEOUT_MS).toBe(30000)
})
