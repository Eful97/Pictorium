import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cacheFetchedAt, cacheGetStale, cacheInvalidate } from "@/lib/cache"
import { __setPosterDiskCacheDirForTest, hydratePosterFromDisk, persistPosterToDisk } from "@/lib/poster-disk-cache"

const binFiles = (dir: string) => fs.readdirSync(dir).filter((n) => n.endsWith(".bin"))

describe("poster disk cache", () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pic-disk-"))
    __setPosterDiskCacheDirForTest(dir)
  })
  afterEach(() => {
    __setPosterDiskCacheDirForTest(null)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("restores bytes + headers with the original timestamp after an L1 loss", async () => {
    const key = "poster:test:restore"
    const ts = Date.now() - 60_000
    persistPosterToDisk(key, Buffer.from("WEBP"), { etag: "e1" }, ["poster", "disk-t1"], 60 * 60 * 1000, ts)
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))

    await hydratePosterFromDisk(key)
    expect(cacheGetStale<Buffer>(key).data?.toString()).toBe("WEBP")
    expect(cacheGetStale<{ etag: string }>(`${key}:headers`).data?.etag).toBe("e1")
    expect(cacheFetchedAt(key)).toBe(ts)
    cacheInvalidate("disk-t1")
  })

  it("after an update, restores the previous build's render under its own key and overwrites it later", async () => {
    const oldKey = "poster:vaaaaaaaaaa:movie:1:x"
    const newKey = "poster:vbbbbbbbbbb:movie:1:x"
    const tags = ["poster", "disk-ver"]
    persistPosterToDisk(oldKey, Buffer.from("OLD"), { etag: "e-old" }, tags, 3_600_000, Date.now())
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))

    expect(await hydratePosterFromDisk("poster:vbbbbbbbbbb:movie:2:x")).toBeNull()
    expect(await hydratePosterFromDisk(newKey)).toBe(oldKey)
    expect(cacheGetStale(newKey).data).toBeNull()
    expect(cacheGetStale<Buffer>(oldKey).data?.toString()).toBe("OLD")

    // Wait on the size, not by reading: an open handle makes the rename fail on Windows.
    const size = () => fs.statSync(path.join(dir, binFiles(dir)[0])).size
    const oldSize = size()
    persistPosterToDisk(newKey, Buffer.from("NEW RENDER"), { etag: "e-new" }, tags, 3_600_000, Date.now())
    await vi.waitFor(() => expect(size()).not.toBe(oldSize), { timeout: 10_000 })
    expect(await hydratePosterFromDisk(newKey)).toBeNull()
    expect(cacheGetStale<Buffer>(newKey).data?.toString()).toBe("NEW RENDER")
    expect(binFiles(dir)).toHaveLength(1)
    cacheInvalidate("disk-ver")
  })

  it("finds a poster whatever A/V epoch it was saved with, but keeps formats apart", async () => {
    const saved = "poster:vaaaaaaaaaa:movie:3:x:fmtwebp:av11111111"
    persistPosterToDisk(saved, Buffer.from("AV"), { etag: "e" }, ["poster", "disk-av"], 3_600_000, Date.now())
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))
    expect(await hydratePosterFromDisk("poster:vaaaaaaaaaa:movie:3:x:fmtwebp")).toBe(saved)
    expect(await hydratePosterFromDisk("poster:vbbbbbbbbbb:movie:3:x:fmtwebp:av22222222")).toBe(saved)
    expect(await hydratePosterFromDisk("poster:vaaaaaaaaaa:movie:3:x:fmtwebp:av11111111:fmtjpeg")).toBeNull()
    cacheInvalidate("disk-av")
  })

  it("never persists ephemeral (<10min) entries", async () => {
    persistPosterToDisk("poster:test:short", Buffer.from("x"), {}, ["poster"], 60_000, Date.now())
    persistPosterToDisk("poster:test:long", Buffer.from("y"), {}, ["poster", "disk-t2"], 3_600_000, Date.now())
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))
    cacheInvalidate("disk-t2")
  })

  it("a whole-poster invalidation wipes disk: nothing comes back", async () => {
    const key = "poster:test:wipe"
    persistPosterToDisk(key, Buffer.from("OLD"), {}, ["poster"], 3_600_000, Date.now())
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))
    cacheInvalidate("poster")
    await hydratePosterFromDisk(key)
    expect(cacheGetStale(key).data).toBeNull()
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(0))
  })
})
