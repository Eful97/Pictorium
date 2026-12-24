/** UI language and countries stay the chosen ones across devices, failed saves and language changes. */
import { useEffect } from "react"
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PictoriumRoot, useP, type PictoriumCtx } from "@/lib/context"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { resetGuestGuardForTests } from "@/lib/guest-guard"

let ctx: PictoriumCtx | null = null
let ed: PosterEditorCtx | null = null
function Probe() {
  const c = useP()
  const e = usePosterEditor()
  useEffect(() => { ctx = c; ed = e })
  return null
}

let server: Record<string, unknown> = {}
let putStatus = 200
let puts: Record<string, unknown>[] = []

async function open() {
  const view = render(<PictoriumRoot><Probe /></PictoriumRoot>)
  await act(async () => { await new Promise((r) => setTimeout(r, 100)) })
  return view
}
const langPuts = () => puts.filter((p) => "lang" in p).map((p) => p.lang)

describe("UI language saved in the space", () => {
  beforeEach(() => {
    ctx = null; ed = null; server = {}; putStatus = 200; puts = []
    localStorage.clear()
    resetGuestGuardForTests()
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: unknown, init?: RequestInit) => {
      const url = String(input)
      if (url.includes("/api/defaults") && init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        return new Response("{}", { status: putStatus })
      }
      const body = url.includes("/api/defaults") ? server
        : url.includes("/api/status") ? { multiUser: false }
        : url.includes("/api/auth/pin") ? { hasPin: false, authenticated: true, hasAdminToken: false }
        : {}
      return new Response(JSON.stringify(body), { status: 200 })
    }) as typeof fetch)
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it("new browser: takes the saved language and skips the first-visit picker", async () => {
    server = { lang: "nl", region: "US" }
    await open()
    await vi.waitFor(() => expect(ctx!.lang).toBe("nl"))
    expect(ctx!.showLangPicker).toBe(false)
    expect(localStorage.getItem("preferred_lang")).toBe("nl")
    expect(ed!.defaultRegion).toBe("US")
    expect(langPuts()).toEqual([])
  })

  it("language never received by the server is sent at the next load", async () => {
    localStorage.setItem("preferred_lang", "nl")
    server = { region: "US" }
    await open()
    await vi.waitFor(() => expect(langPuts()).toEqual(["nl"]))
    expect(ctx!.lang).toBe("nl")
  })

  it("an old device never puts its old language back in the space", async () => {
    localStorage.setItem("preferred_lang", "en")
    localStorage.setItem("badgeDefaults", JSON.stringify({ region: "NL" }))
    server = { lang: "nl", region: "NL" }
    await open()
    await vi.waitFor(() => expect(ctx!.lang).toBe("nl"))
    expect(langPuts()).toEqual([])
  })

  it("a failed save is retried and never undone by the old server language", async () => {
    localStorage.setItem("preferred_lang", "en")
    localStorage.setItem("preferred_lang_sync", "ok")
    server = { lang: "en", region: "US" }
    const first = await open()
    putStatus = 503
    await act(async () => { ctx!.pickLang("nl") })
    await vi.waitFor(() => expect(langPuts()).toEqual(["nl"]))
    first.unmount()
    putStatus = 200
    await open()
    await vi.waitFor(() => expect(langPuts()).toEqual(["nl", "nl"]))
    await vi.waitFor(() => expect(localStorage.getItem("preferred_lang_sync")).toBe("ok"))
    expect(ctx!.lang).toBe("nl")
  })

  it("language and countries changed on another device are adopted", async () => {
    localStorage.setItem("preferred_lang", "it")
    localStorage.setItem("preferred_lang_sync", "ok")
    localStorage.setItem("badgeDefaults", JSON.stringify({ region: "IT", preRegion2: "" }))
    server = { lang: "nl", region: "NL", preRegion2: "GB" }
    await open()
    await vi.waitFor(() => expect(ctx!.lang).toBe("nl"))
    expect(ed!.defaultRegion).toBe("NL")
    expect(ed!.defaultPreRegion2).toBe("GB")
  })

  it("changing language later never moves the chart country", async () => {
    localStorage.setItem("preferred_lang", "en")
    localStorage.setItem("preferred_lang_sync", "ok")
    server = { lang: "en", region: "US" }
    await open()
    await act(async () => { ctx!.pickLang("nl") })
    await vi.waitFor(() => expect(ctx!.lang).toBe("nl"))
    expect(ed!.defaultRegion).toBe("US")
  })
})
