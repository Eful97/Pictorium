import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { SettingsRowsContext } from "@/components/settings/SettingsRows"
import { ApiKeysSection } from "@/components/settings/ApiKeysSection"
import { DataPanel } from "@/components/settings/DataPanel"
import { SecurityPanel } from "@/components/settings/SecurityPanel"
import { SeasonalKeywordsSection } from "@/components/SeasonalKeywordsSection"
import { UserKeysSection } from "@/components/UserKeysSection"
import { AppearancePage, EpisodesPage, RotationPage } from "@/components/settings/GeneralPrefs"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import {
  USER_UNLOCK_EVENT,
  __resetUnlockedUsersForTests,
  __resetUserCredentialsForTests,
  setStoredUserPassword,
} from "@/lib/user-token"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

const NO_KEYS = { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
const STORE = { storage: "file", writable: true, decryptable: true }
const UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
type Call = { url: string; method: string; body: Record<string, unknown> }
type Answer = (call: Call) => { status?: number; body: unknown } | undefined

let calls: Call[]
let ed: PosterEditorCtx
const realFetch = global.fetch

function answer(fn: Answer) {
  global.fetch = (async (url: unknown, init?: RequestInit) => {
    const call = { url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : {} }
    calls.push(call)
    const { status = 200, body } = fn(call) ?? { status: 404, body: {} }
    return { ok: status < 400, status, headers: { get: () => null }, json: async () => body }
  }) as unknown as typeof fetch
}
const writes = () => calls.filter((c) => c.method !== "GET" && !c.url.includes("reveal") && !/validate|verify/.test(c.url))

function show(node: ReactNode, ctx?: Parameters<typeof renderWithCtx>[1]) {
  function Probe() {
    ed = usePosterEditor()
    return null
  }
  return renderWithCtx(<SettingsRowsContext value={true}>{node}<Probe /></SettingsRowsContext>, ctx)
}
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el) })

beforeEach(() => {
  calls = []
  localStorage.clear()
  answer(() => undefined)
})
afterEach(() => {
  global.fetch = realFetch
  __resetUnlockedUsersForTests()
  __resetUserCredentialsForTests()
  window.history.replaceState({}, "", "/")
})

describe("general pages: preferences", () => {
  it("episodes: the source changes the default, IMDb plots need an OMDb key", async () => {
    show(<EpisodesPage />)
    const source = screen.getByRole("group", { name: "ui.episodeMetadataSource" })
    const tvdb = [...source.querySelectorAll("button")].find((b) => b.textContent === "TheTVDB")!
    await click(tvdb)
    expect(ed.defaultEpisodeMetadataSource).toBe("tvdb")
    expect(tvdb).toHaveAttribute("aria-pressed", "true")
    expect(button("IMDb")).toBeDisabled()
  })

  it("rotation: the two language choices combine", async () => {
    show(<RotationPage />)
    if (!ed.defaultAutoRotateClean) await click(screen.getByRole("switch", { name: "ui.autoRotateDefaultPortrait" }))
    const before = [ed.defaultRotationIncludeNonClean, ed.defaultRotationIncludeOriginal]
    await click(button("ui.rotationScopeMyLanguage"))
    await click(button("ui.rotationScopeOriginalLanguage"))
    expect([ed.defaultRotationIncludeNonClean, ed.defaultRotationIncludeOriginal]).toEqual(before.map((v) => !v))
  })

  it("appearance: three themes, one chosen", async () => {
    show(<AppearancePage />)
    await click(screen.getByRole("radio", { name: "ui.themeDark" }))
    expect(screen.getAllByRole("radio").filter((r) => (r as HTMLInputElement).checked)).toHaveLength(1)
    expect(screen.getByRole("radio", { name: "ui.themeDark" })).toBeChecked()
  })
})

describe("general pages: seasonal words", () => {
  it("adds with Enter or a comma list, removes with the chip, reports the draft", async () => {
    const onStagedChange = vi.fn()
    show(<SeasonalKeywordsSection staged onStagedChange={onStagedChange} />)
    const field = screen.getByLabelText("ui.seasonalHalloweenKeywords")
    fireEvent.change(field, { target: { value: "zucca, spooky" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(onStagedChange.mock.lastCall?.[0]).toMatchObject({ halloween: ["zucca", "spooky"] }))
    expect(field).toHaveValue("")
    await click(button("ui.remove zucca"))
    expect(onStagedChange.mock.lastCall?.[0]).toMatchObject({ halloween: ["spooky"] })
  })
})

describe("general pages: instance keys", () => {
  it("opens the field on request, saves only the typed key, then closes it", async () => {
    const onSavedCount = vi.fn()
    answer((c) => c.url.includes("/api/instance-keys")
      ? { body: { ...NO_KEYS, ...STORE, mdblist: true, ...(c.method === "PUT" ? { tmdb: true } : {}) } }
      : undefined)
    show(<ApiKeysSection multiUser={false} onSavedCount={onSavedCount} />)
    await waitFor(() => expect(onSavedCount).toHaveBeenCalledWith(1))
    expect(screen.queryByTestId("instance-keys-save")).toBeNull()
    await click(button("ui.customPosterAdd TMDB"))
    expect(screen.getByTestId("instance-keys-save")).toBeDisabled()
    fireEvent.change(screen.getByLabelText("TMDB"), { target: { value: "abc123" } })
    await click(screen.getByTestId("instance-keys-save"))
    expect(writes().map((c) => c.body)).toEqual([{ tmdb: "abc123" }])
    await waitFor(() => expect(screen.queryByLabelText("TMDB")).toBeNull())
    expect(onSavedCount).toHaveBeenLastCalledWith(2)
  })

  it("cancel drops the typed key without a request", async () => {
    answer((c) => c.url.includes("/api/instance-keys") ? { body: { ...NO_KEYS, ...STORE } } : undefined)
    show(<ApiKeysSection multiUser={false} />)
    await click(await screen.findByRole("button", { name: "ui.customPosterAdd TVDB" }))
    fireEvent.change(screen.getByLabelText("TVDB"), { target: { value: "typo" } })
    await click(button("ui.cancel TVDB"))
    await click(button("ui.customPosterAdd TVDB"))
    expect(screen.getByLabelText("TVDB")).toHaveValue("")
    expect(writes()).toHaveLength(0)
  })

  it("reveals a saved key only when asked", async () => {
    answer((c) => c.url.endsWith("/reveal")
      ? { body: { kind: "tmdb", value: "real-key" } }
      : c.url.includes("/api/instance-keys") ? { body: { ...NO_KEYS, ...STORE, tmdb: true } } : undefined)
    show(<ApiKeysSection multiUser={false} />)
    const eye = await screen.findByRole("button", { name: "ui.instanceKeysReveal TMDB" })
    expect(calls.some((c) => c.url.endsWith("/reveal"))).toBe(false)
    await click(eye)
    expect(await screen.findByDisplayValue("real-key")).toHaveAttribute("type", "text")
  })
})

describe("general pages: space keys", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", `/u/${UUID}/configure`)
    setStoredUserPassword(UUID, "my-valid-password")
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: UUID } }))
  })

  it("a saved key can be removed, and only Save deletes it", async () => {
    answer((c) => c.url.includes("/keys") ? { body: { ...NO_KEYS, tmdb: true, hasPassword: true } } : undefined)
    show(<UserKeysSection />)
    await click(await screen.findByRole("button", { name: "ui.orderingEdit TMDB" }))
    await click(button("ui.remove TMDB"))
    expect(writes().map((c) => c.method + c.url)).toEqual([])
    expect(screen.getByLabelText("TMDB")).toHaveAttribute("placeholder", "ui.userKeysUnset")
    await click(button("ui.save"))
    await waitFor(() => expect(writes().map((c) => c.body)).toEqual([{ tmdb: "" }]))
  })
})

describe("general pages: security", () => {
  const pin = (hasPin: boolean): Answer => (c) => c.url.includes("/api/auth/pin") ? { body: { hasPin, unlocked: true } } : undefined

  it("turning the PIN on asks for it first; cancel puts the switch back", async () => {
    const onPinStatus = vi.fn()
    answer(pin(false))
    show(<SecurityPanel active multiUserOn={false} onPinStatus={onPinStatus} />)
    await waitFor(() => expect(onPinStatus).toHaveBeenCalledWith(false))
    const toggle = screen.getByRole("switch", { name: "ui.pinSecurityTitle" })
    await click(toggle)
    expect(toggle).toBeChecked()
    await click(button("ui.cancel"))
    expect(toggle).not.toBeChecked()
    expect(writes()).toHaveLength(0)

    await click(toggle)
    fireEvent.change(screen.getByLabelText("ui.pinNewLabel"), { target: { value: "123456" } })
    await click(button("ui.pinConfigure"))
    expect(writes()).toMatchObject([{ method: "PUT", body: { currentPin: "", newPin: "123456" } }])
  })

  it("turning it off needs the current PIN", async () => {
    answer(pin(true))
    show(<SecurityPanel active multiUserOn={false} />)
    const toggle = screen.getByRole("switch", { name: "ui.pinSecurityTitle" })
    await waitFor(() => expect(toggle).toBeChecked())
    await click(toggle)
    expect(button("ui.pinConfirmRemove")).toBeDisabled()
    fireEvent.change(screen.getByLabelText("ui.pinRemoveConfirmLabel"), { target: { value: "123456" } })
    await click(button("ui.pinConfirmRemove"))
    expect(writes()).toHaveLength(1)
    expect(Object.values(writes()[0].body)).toContain("123456")
  })
})

describe("general pages: backup and status", () => {
  const panel = (part: "backup" | "status", props = {}) => (
    <DataPanel active part={part} exportData={vi.fn()} importData={vi.fn()} setSettingsOpen={vi.fn()} {...props} />
  )

  it("exports the chosen sections, keys only if asked", async () => {
    const exportData = vi.fn()
    show(panel("backup", { exportData }))
    await click(screen.getByRole("checkbox", { name: /^ui\.catalogs/ }))
    await click(button("ui.exportJson"))
    expect(exportData).toHaveBeenCalledWith(expect.objectContaining({
      includePersonalKeys: false,
      sections: expect.objectContaining({ catalogs: false, posters: true }),
    }))
  })

  it("import keys off also switches overwrite off", async () => {
    const importData = vi.fn()
    show(panel("backup", { importData }))
    const keys = screen.getByRole("switch", { name: "ui.backupImportPersonalKeys" })
    const overwrite = screen.getByRole("switch", { name: "ui.backupOverwritePersonalKeys" })
    expect(overwrite).toBeDisabled()
    await click(keys)
    await click(overwrite)
    expect(overwrite).toBeChecked()
    await click(keys)
    expect(overwrite).not.toBeChecked()
  })

  it("asks the services only on request and reads a 503 answer", async () => {
    const ok = { ok: true, time: 120 }
    answer((c) => c.url.includes("/api/health") ? {
      status: 503,
      body: { tmdb: { apiKey: true, search: ok }, streaming: { justwatch: { ok: false, time: 9 }, flixpatrol: ok } },
    } : undefined)
    show(panel("status"))
    expect(calls.some((c) => c.url.includes("/api/health"))).toBe(false)
    await click(button("ui.settingsCheckNow"))
    expect(await screen.findByText("JustWatch")).toBeInTheDocument()
    expect(screen.getAllByText("ui.settingsNoAnswer")).toHaveLength(1)
  })
})
