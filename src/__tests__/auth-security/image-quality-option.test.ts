import { afterEach, describe, expect, it, vi } from "vitest"

async function load(env: Record<string, string | undefined>) {
  vi.resetModules()
  for (const k of ["MULTI_USER", "HOSTED_BY"]) {
    vi.stubEnv(`PICTORIUM_${k}`, env[k] ?? "")
    vi.stubEnv(k, env[k] ?? "")
  }
  return import("@/lib/poster-params-hardening")
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe("image quality option gate", () => {
  it("applies the saved quality without multi-user", async () => {
    const mod = await load({})
    expect(mod.isImageQualityOptionEnabled()).toBe(true)
    expect(mod.effectiveImageQuality("high")).toBe("high")
    expect(mod.effectiveImageQuality("bogus")).toBe("medium")
    expect(mod.effectiveImageQuality(undefined)).toBe("medium")
  })

  it("is hidden and stays medium with multi-user", async () => {
    const mod = await load({ MULTI_USER: "1" })
    expect(mod.isImageQualityOptionEnabled()).toBe(false)
    expect(mod.effectiveImageQuality("high")).toBe("medium")
  })
})

describe("thumbnail delivery width", () => {
  it("is 320/640/1280 by quality, 640 by default", async () => {
    const mod = await load({})
    expect(mod.thumbnailDeliveryWidth("low")).toBe(320)
    expect(mod.thumbnailDeliveryWidth("reduced")).toBe(480)
    expect(mod.thumbnailDeliveryWidth(undefined)).toBe(640)
    // il gradino in più vale solo per le miniature
    expect(mod.effectiveImageQuality("reduced")).toBe("medium")
    expect(mod.thumbnailDeliveryWidth("high")).toBe(1280)
  })

  it("is 480 with multi-user", async () => {
    expect((await load({ MULTI_USER: "1" })).thumbnailDeliveryWidth("high")).toBe(480)
  })
})

describe("thumbnail encode quality", () => {
  it("compresses more as the width grows, unlike posters", async () => {
    const { THUMBNAIL_ENCODE_QUALITY, POSTER_ENCODE_QUALITY } = await import("@/lib/image-quality")
    expect(["low", "reduced", "medium", "high"].map((q) => THUMBNAIL_ENCODE_QUALITY[q as "low"].webp)).toEqual([90, 87, 85, 80])
    expect(["low", "medium", "high"].map((q) => POSTER_ENCODE_QUALITY[q as "low"].webp)).toEqual([72, 85, 92])
  })
})
