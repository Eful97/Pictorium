/** Bounded waits on the rotation lock: saves write anyway, rotations give up. */
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  getEffectiveRotationState,
  rotationLockKey,
  ROTATION_LOCK_WAIT_MS,
  SAVE_LOCK_WAIT_MS,
  tryRotatePoster,
  withRotationLock,
} from "@/lib/poster-rotation"
import { getById, upsert } from "@/lib/store"
import type { Mapping } from "@/lib/types"

vi.mock("@/lib/store", () => ({ getById: vi.fn(), upsert: vi.fn() }))

const key = rotationLockKey("movie", 1, null)

function holdLock(): () => Promise<void> {
  let release!: () => void
  const held = withRotationLock(key, () => new Promise<void>((resolve) => { release = resolve }))
  return () => { release(); return held }
}

describe("rotation lock timeouts", () => {
  afterEach(() => vi.useRealTimers())

  it("a rotation stuck behind a save gives up without reading or writing", async () => {
    vi.useFakeTimers()
    const release = holdLock()
    const mapping = {
      tmdbId: 1, mediaType: "movie", posterPath: "/a.jpg",
      cleanPosters: ["/a.jpg", "/b.jpg"], autoRotateClean: true,
    } as Mapping
    const rotation = tryRotatePoster(mapping, getEffectiveRotationState(mapping))
    await vi.advanceTimersByTimeAsync(ROTATION_LOCK_WAIT_MS + 1)
    await expect(rotation).resolves.toBeNull()
    expect(getById).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
    await release()
  })

  it("a save does not hang: it runs without the lock after the bound", async () => {
    vi.useFakeTimers()
    const release = holdLock()
    const write = vi.fn(async () => "written")
    const save = withRotationLock(key, write, SAVE_LOCK_WAIT_MS)
    await vi.advanceTimersByTimeAsync(SAVE_LOCK_WAIT_MS - 1)
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    await expect(save).resolves.toBe("written")
    await release()
  })
})
