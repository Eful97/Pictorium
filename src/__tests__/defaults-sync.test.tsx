/** Settings changed on another device win over an unedited local copy, and only over that. */
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BADGE_FRAME_REGISTRY } from "@/lib/badge-frame"
import { fieldsFromServer, readSyncBase, writeSyncBase } from "@/lib/defaults-sync"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { useDefaults } from "@/lib/useDefaults"

let server: Record<string, unknown> = {}
let puts: Record<string, unknown>[] = []
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
async function open() {
  const view = renderHook(() => useDefaults())
  await wait(80)
  return view
}
const local = (value: object) => localStorage.setItem("badgeDefaults", JSON.stringify(value))

describe("settings across devices", () => {
  beforeEach(() => {
    server = {}; puts = []
    localStorage.clear()
    resetGuestGuardForTests()
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown, init?: RequestInit) => {
      const url = String(input)
      if (url.includes("/api/defaults") && init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        return new Response("{}")
      }
      return new Response(JSON.stringify(url.includes("/api/defaults") ? server
        : url.includes("/api/status") ? { multiUser: false }
        : url.includes("/api/auth/pin") ? { hasPin: false, authenticated: true, hasAdminToken: false } : {}))
    }) as typeof fetch)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it("old device: takes style, gradient, countries and landscape, then sends nothing old back", async () => {
    local({ badgeStyle: "shadow", gradientHeight: 30, region: "IT", landscape: { gradientHeight: 40 } })
    server = { badgeStyle: "colored", gradientHeight: 55, region: "NL", landscape: { gradientHeight: 60 } }
    const { result } = await open()
    expect(result.current).toMatchObject({ defaultBadgeStyle: "colored", defaultGradientHeight: 55, defaultRegion: "NL" })
    expect(result.current.landscape.gradientHeight).toBe(60)
    expect(puts).toEqual([])
    act(() => { result.current.update({ defaultBadgeYear: !result.current.defaultBadgeYear }) })
    await wait(700)
    expect(puts).toHaveLength(1)
    expect(puts[0]).toMatchObject({ badgeStyle: "colored", gradientHeight: 55, region: "NL" })
  })

  it("keeps an edit the server never received, takes the rest", async () => {
    server = { badgeStyle: "shadow", gradientHeight: 30 }
    const first = await open()
    first.unmount()
    local({ ...JSON.parse(localStorage.getItem("badgeDefaults")!) as object, badgeStyle: "bordo" })
    server = { badgeStyle: "colored", gradientHeight: 55 }
    const { result } = await open()
    expect(result.current).toMatchObject({ defaultBadgeStyle: "bordo", defaultGradientHeight: 55 })
  })

  it("an edit made while loading never sends the old values back", async () => {
    local({ badgeStyle: "shadow", badgeYear: true })
    server = { badgeStyle: "colored", badgeYear: true }
    const { result } = renderHook(() => useDefaults())
    act(() => { result.current.update({ defaultBadgeYear: false }) })
    await wait(80)
    await wait(700)
    expect(result.current).toMatchObject({ defaultBadgeStyle: "colored", defaultBadgeYear: false })
    expect(puts.at(-1)).toMatchObject({ badgeStyle: "colored", badgeYear: false })
  })

  it("a value the server does not carry stays", async () => {
    local({ badgeStyle: "colored", gradientHeight: 30 })
    server = { gradientHeight: 55 }
    expect((await open()).result.current).toMatchObject({ defaultBadgeStyle: "colored", defaultGradientHeight: 55 })
  })

  it("a landscape value removed elsewhere follows portrait again", async () => {
    server = { landscape: { gradientHeight: 60, blurFade: 10 } }
    const first = await open()
    first.unmount()
    server = { landscape: { blurFade: 10 } }
    const { result } = await open()
    expect(result.current.landscape.gradientHeight ?? null).toBeNull()
    expect(result.current.landscape.blurFade).toBe(10)
  })

  it("a badge frame removed elsewhere goes away here too", async () => {
    const { key, defaultKey } = BADGE_FRAME_REGISTRY.quality
    const frame = "10,10,200,60"
    server = { badgeStyle: "colored", [key]: frame }
    const first = await open()
    expect((first.result.current as unknown as Record<string, unknown>)[defaultKey]).toBe(frame)
    first.unmount()
    server = { badgeStyle: "colored" }
    expect((((await open()).result.current) as unknown as Record<string, unknown>)[defaultKey] ?? null).toBeNull()
  })

  it("a restored backup is not undone", async () => {
    local({ badgeStyle: "bordo" })
    writeSyncBase("badgeDefaults", "local")
    server = { badgeStyle: "colored" }
    expect((await open()).result.current.defaultBadgeStyle).toBe("bordo")
    expect(readSyncBase("badgeDefaults")).toMatchObject({ badgeStyle: "colored" })
  })

  it("keeps a value changed while the request was in flight", () => {
    expect(fieldsFromServer({ a: 1 }, { a: 2 }, { a: 3 }, null)).toEqual({})
  })
})
