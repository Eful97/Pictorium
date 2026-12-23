import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { __setImageDiskCacheForTest, throughImageDisk } from "@/lib/image-disk-cache"

const URL_A = "https://image.tmdb.org/t/p/w780/a.jpg"
const jpeg = (fill = 1, size = 200) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3, fill)])
const binFiles = (dir: string) => fs.readdirSync(dir).filter((n) => n.endsWith(".bin"))

describe("original artwork disk cache", () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pic-img-"))
    __setImageDiskCacheForTest(dir)
  })
  afterEach(() => {
    __setImageDiskCacheForTest(null)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("downloads once, then serves the same bytes from disk after a restart", async () => {
    const fetcher = vi.fn(async () => jpeg())
    await throughImageDisk(URL_A, fetcher)
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))
    __setImageDiskCacheForTest(dir)
    expect(await throughImageDisk(URL_A, fetcher)).toEqual(jpeg())
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it("expires 60 days after the download, however often it is read", async () => {
    const fetcher = vi.fn(async () => jpeg())
    await throughImageDisk(URL_A, fetcher)
    await vi.waitFor(() => expect(binFiles(dir)).toHaveLength(1))
    const file = path.join(dir, binFiles(dir)[0]!)
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)
    fs.utimesSync(file, daysAgo(59), daysAgo(59))
    const utimes = vi.spyOn(fsp, "utimes")
    await throughImageDisk(URL_A, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
    // Await the background write itself: on Linux (relatime) the read alone already moves atime,
    // and a late write would undo the 61 days set below.
    await vi.waitFor(() => expect(utimes).toHaveBeenCalledTimes(1))
    await utimes.mock.results[0]!.value
    utimes.mockRestore()
    expect(fs.statSync(file).atimeMs).toBeGreaterThan(daysAgo(1).getTime())
    expect(fs.statSync(file).mtimeMs).toBeLessThan(daysAgo(58).getTime())
    fs.utimesSync(file, new Date(), daysAgo(61))
    await throughImageDisk(URL_A, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it.each([
    ["user-supplied host", "https://example.com/a.jpg", jpeg()],
    ["query string", `${URL_A}?x=1`, jpeg()],
    ["plain http", "http://image.tmdb.org/t/p/w780/a.jpg", jpeg()],
    ["non-image body", URL_A, Buffer.alloc(200, "<html>")],
  ])("never stores: %s", async (_label, url, body) => {
    const fetcher = vi.fn(async () => body)
    await throughImageDisk(url, fetcher)
    await throughImageDisk(url, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(binFiles(dir)).toHaveLength(0)
  })

  it("a failed download is not stored and stays an error", async () => {
    await expect(throughImageDisk(URL_A, async () => { throw new Error("HTTP 500") })).rejects.toThrow("HTTP 500")
    expect(binFiles(dir)).toHaveLength(0)
  })

  it("stays under the size cap", async () => {
    __setImageDiskCacheForTest(dir, 1000)
    for (let i = 0; i < 6; i++) {
      await throughImageDisk(`https://image.tmdb.org/t/p/w780/${i}.jpg`, async () => jpeg(i, 300))
      await vi.waitFor(() => expect(binFiles(dir).length).toBeGreaterThan(0))
    }
    await vi.waitFor(() => expect(binFiles(dir).length).toBeLessThanOrEqual(3))
  })
})
