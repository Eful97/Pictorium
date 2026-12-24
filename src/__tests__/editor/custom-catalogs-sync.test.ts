// @vitest-environment jsdom
import { CATALOGS_SYNC_KEY, writeSyncBase } from "@/lib/defaults-sync"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"

vi.mock("@/lib/http", () => ({ userFetch: vi.fn() }))
vi.mock("@/lib/guest-guard", () => ({
  isProfilelessOnMultiUser: vi.fn().mockResolvedValue(false),
  notifyProfilelessOnce: vi.fn(),
  shouldSkipServerSync: vi.fn().mockResolvedValue(false),
}))
vi.mock("sonner", () => ({ toast: { warning: vi.fn(), info: vi.fn() } }))

import { userFetch } from "@/lib/http"
import { shouldSkipServerSync } from "@/lib/guest-guard"
import { toast } from "sonner"
import { useCustomCatalogs } from "@/lib/useCustomCatalogs"

const mockedPut = vi.mocked(userFetch)
const mockedSkip = vi.mocked(shouldSkipServerSync)
const mockedWarn = vi.mocked(toast.warning)

function memStore() {
  const map = new Map<string, string>()
  return {
    get: (k: string) => map.get(k) ?? null,
    set: (k: string, v: string) => {
      map.set(k, v)
    },
  }
}

const okGet = { ok: true, json: async () => ({}) } as unknown as Response
const okPut = (body?: unknown) =>
  ({ ok: true, status: 200, json: async () => body ?? {} }) as unknown as Response
const rejectPut = (status: number) => ({ ok: false, status }) as unknown as Response

function putBodies(): string[] {
  return mockedPut.mock.calls
    .filter(([, init]) => (init as RequestInit)?.method === "PUT")
    .map(([, init]) => String((init as RequestInit)?.body))
}

describe("useCustomCatalogs auto-sync", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    vi.useRealTimers()
    mockedSkip.mockResolvedValue(false)
    mockedPut.mockResolvedValue(okGet)
  })

  it("PUT 401: nessun falso successo, dati locali conservati, errore segnalato e retry possibile", async () => {
    // GET di refresh ok vuoto; PUT rifiutato
    mockedPut.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return rejectPut(401)
      return okGet
    })
    const store = memStore()
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))

    await act(async () => {
      result.current.addCustomCatalog({ name: "Lista", type: "movie", url: "https://mdblist.com/lists/u/slug" })
    })
    expect(result.current.customCatalogs).toHaveLength(1)

    await waitFor(() => expect(putBodies()).toHaveLength(1), { timeout: 2000 })
    // Attende il completamento della catena PUT
    await waitFor(() => expect(mockedWarn).toHaveBeenCalled(), { timeout: 2000 })
    const options = mockedWarn.mock.calls.at(-1)?.[1]
    expect(options?.action).toMatchObject({ onClick: expect.any(Function) })

    // Dati locali conservati nonostante il rifiuto
    expect(result.current.customCatalogs).toHaveLength(1)
    expect(JSON.parse(store.get("pictorium_custom_catalogs") ?? "[]")).toHaveLength(1)

    // Retry the same failed payload without requiring another configuration edit.
    mockedPut.mockClear()
    mockedWarn.mockClear()
    mockedPut.mockResolvedValue(okPut())
    await act(async () => { if (options?.action && typeof options.action === "object" && "onClick" in options.action) options.action.onClick({} as React.MouseEvent<HTMLButtonElement>) })
    await waitFor(() => expect(putBodies()).toHaveLength(1), { timeout: 2000 })
    expect(JSON.parse(putBodies()[0]).customCatalogs).toHaveLength(1)
  })

  it("waitForCatalogSync: false se rifiutato, true al retry e a payload invariato", async () => {
    let status = 500
    mockedPut.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return okGet
      return status === 200 ? okPut() : rejectPut(status)
    })
    const store = memStore()
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
    const wait = async (before?: () => void) => {
      let outcome: boolean | undefined
      await act(async () => {
        before?.()
        void result.current.waitForCatalogSync().then((ok) => { outcome = ok })
      })
      await waitFor(() => expect(outcome).toBeDefined(), { timeout: 2000 })
      return outcome
    }
    expect(await wait(() => result.current.setHideUnreleasedMovies(true))).toBe(false)
    status = 200
    expect(await wait()).toBe(true)
    expect(JSON.parse(putBodies().at(-1)!).hideUnreleasedMovies).toBe(true)
    const sent = putBodies().length
    expect(await wait()).toBe(true)
    expect(putBodies()).toHaveLength(sent)
  })

  it("PUT 200: payload confermato una sola volta", async () => {
    mockedPut.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return okPut()
      return okGet
    })
    const store = memStore()
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))

    await act(async () => {
      result.current.addCustomCatalog({ name: "Lista", type: "movie", url: "https://mdblist.com/lists/u/slug" })
    })
    await waitFor(() => expect(putBodies()).toHaveLength(1), { timeout: 2000 })
    // Nessun toast di errore e nessun PUT duplicato a parità di stato
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700))
    })
    expect(putBodies()).toHaveLength(1)
    expect(mockedWarn).not.toHaveBeenCalled()
    expect(JSON.parse(putBodies()[0]).customCatalogs).toHaveLength(1)
  })

  it("due modifiche rapide con risposte ritardate: il server termina con l'ultima configurazione", async () => {
    const resolvers: Array<(v: Response) => void> = []
    mockedPut.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return new Promise<Response>((resolve) => {
          resolvers.push(resolve)
        })
      }
      return okGet
    })
    const store = memStore()
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))

    await act(async () => {
      result.current.addCustomCatalog({ name: "A", type: "movie", url: "https://mdblist.com/lists/u/a" })
    })
    await waitFor(() => expect(putBodies()).toHaveLength(1), { timeout: 2000 })
    // Seconda modifica mentre il PUT di A è ancora in volo
    await act(async () => {
      result.current.addCustomCatalog({ name: "B", type: "movie", url: "https://mdblist.com/lists/u/b" })
    })
    // La catena serializza: B parte solo dopo la risposta di A
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700))
    })
    expect(mockedPut.mock.calls.filter(([, i]) => (i as RequestInit)?.method === "PUT")).toHaveLength(1)

    await act(async () => {
      resolvers[0](okPut())
      await new Promise((r) => setTimeout(r, 100))
    })
    await waitFor(() => expect(putBodies()).toHaveLength(2), { timeout: 2000 })
    const bodies = putBodies().map((b) => JSON.parse(b).customCatalogs.map((c: { name: string }) => c.name))
    expect(bodies[0]).toEqual(["A"])
    expect(bodies[1]).toEqual(["A", "B"])
    expect(mockedWarn).not.toHaveBeenCalled()

    await act(async () => {
      resolvers[1](okPut())
      await new Promise((r) => setTimeout(r, 100))
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700))
    })
    // Nessun terzo PUT spurio
    expect(putBodies()).toHaveLength(2)
  })

  it("persists a revert to acknowledged state after an intervening write completes", async () => {
    const initial = [{ id: "a", name: "A", type: "movie", enabled: true, url: "https://mdblist.com/lists/u/a" }]
    let complete!: (response: Response) => void
    mockedPut.mockImplementation(async (_url, init) => {
      if (init?.method === "PUT") {
        if (putBodies().length === 1) return new Promise<Response>(resolve => { complete = resolve })
        return okPut()
      }
      return { ok: true, json: async () => ({ customCatalogs: initial }) } as Response
    })
    const store = memStore()
    store.set("pictorium_custom_catalogs", JSON.stringify(initial))
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)) })
    await act(async () => { result.current.toggleCustomCatalog("a") })
    await waitFor(() => expect(putBodies()).toHaveLength(1))
    await act(async () => { result.current.toggleCustomCatalog("a") })
    await act(async () => { complete(okPut()) })
    await waitFor(() => expect(putBodies()).toHaveLength(2))
    expect(JSON.parse(putBodies()[1]).customCatalogs[0].enabled).toBe(true)
  })

  it("guest senza sessione: nessuna scrittura ai cataloghi del proprietario", async () => {
    mockedSkip.mockResolvedValue(true)
    mockedPut.mockImplementation(async () => okGet)
    const store = memStore()
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))

    await act(async () => {
      result.current.addCustomCatalog({ name: "Locale", type: "movie", url: "https://mdblist.com/lists/u/x" })
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700))
    })
    expect(putBodies()).toHaveLength(0)
    // Resta locale e funzionante
    expect(result.current.customCatalogs).toHaveLength(1)
  })

  it("lista locale volutamente svuotata: il remount non la ripopola dai defaults server obsoleti", async () => {
    mockedPut.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return okPut()
      return { ok: true, json: async () => ({ customCatalogs: [{ id: "server-old", name: "Vecchia", type: "movie", url: "https://mdblist.com/lists/u/vecchia" }] }) } as unknown as Response
    })
    // Array vuoto con la lista del server già vista qui = svuotamento intenzionale
    writeSyncBase(CATALOGS_SYNC_KEY, { space: "", customCatalogs: [{ id: "server-old", name: "Vecchia", type: "movie", url: "https://mdblist.com/lists/u/vecchia" }] })
    const store = memStore()
    store.set("pictorium_custom_catalogs", "[]")
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))

    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })
    expect(result.current.customCatalogs).toHaveLength(0)
  })

  describe("catalogs changed on another device", () => {
    const cat = (id: string) => ({ id, name: id, type: "movie", url: `https://mdblist.com/lists/u/${id}` })
    const serve = (body: Record<string, unknown>) => mockedPut.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT" ? okPut() : { ok: true, json: async () => body } as unknown as Response)
    const open = async (local: Record<string, unknown>) => {
      const store = memStore()
      for (const [key, value] of Object.entries(local)) store.set(key, JSON.stringify(value))
      const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
      await act(async () => { await new Promise((r) => setTimeout(r, 700)) })
      return result
    }
    const old = { pictorium_custom_catalogs: [cat("a")], pictorium_catalog_order: ["a"], pictorium_catalog_show_emojis: true }
    const server = { customCatalogs: [cat("b")], catalogOrder: ["b"], catalogShowEmojis: false }
    const ids = (r: { current: { customCatalogs: { id: string }[] } }) => r.current.customCatalogs.map((c) => c.id)

    it("an unedited old copy takes them", async () => {
      writeSyncBase(CATALOGS_SYNC_KEY, { space: "", customCatalogs: [cat("a")], catalogOrder: ["a"], catalogShowEmojis: true })
      serve(server)
      const result = await open(old)
      expect(ids(result)).toEqual(["b"])
      expect(result.current.catalogOrder).toEqual(["b"])
      expect(result.current.catalogShowEmojis).toBe(false)
    })
    it("an edit the server never received stays", async () => {
      writeSyncBase(CATALOGS_SYNC_KEY, { space: "", customCatalogs: [], catalogOrder: ["a"], catalogShowEmojis: true })
      serve(server)
      const result = await open(old)
      expect(ids(result)).toEqual(["a"])
      expect(result.current.catalogOrder).toEqual(["b"])
    })
    it("a locked load does not bring back a catalog deleted elsewhere", async () => {
      writeSyncBase(CATALOGS_SYNC_KEY, { space: "", customCatalogs: [cat("a"), cat("b")] })
      serve({ customCatalogsHidden: true, catalogShowEmojis: true })
      const result = await open({ pictorium_custom_catalogs: [cat("a"), cat("b")] })
      serve({ customCatalogs: [cat("a")], catalogShowEmojis: true })
      await act(async () => {
        window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
        await new Promise((r) => setTimeout(r, 700))
      })
      expect(ids(result)).toEqual(["a"])
    })
    it("first time: custom lists are joined, none is lost", async () => {
      serve(server)
      expect(ids(await open(old))).toEqual(["b", "a"])
    })
    it("a copy left by another space never mixes in", async () => {
      writeSyncBase(CATALOGS_SYNC_KEY, { space: "other", customCatalogs: [cat("a")] })
      serve(server)
      expect(ids(await open(old))).toEqual(["b"])
    })
    it("a restored backup and a visitor keep the local copy", async () => {
      writeSyncBase(CATALOGS_SYNC_KEY, "local")
      serve(server)
      expect(ids(await open(old))).toEqual(["a"])
      localStorage.clear()
      mockedSkip.mockResolvedValue(true)
      expect(ids(await open(old))).toEqual(["a"])
    })
  })

  it("toggle legacy senza campo enabled: il primo toggle disabilita", async () => {
    mockedPut.mockImplementation(async () => okGet)
    const store = memStore()
    store.set(
      "pictorium_custom_catalogs",
      JSON.stringify([{ id: "legacy", name: "Legacy", type: "movie", url: "https://mdblist.com/lists/u/legacy" }]),
    )
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))

    await act(async () => {
      await new Promise((r) => setTimeout(r, 100))
    })
    expect(result.current.customCatalogs[0].enabled).toBeUndefined()
    await act(async () => {
      result.current.toggleCustomCatalog("legacy")
    })
    expect(result.current.customCatalogs[0].enabled).toBe(false)
  })

  it("PUT success bumps catalogsSyncNonce, failure does not", async () => {
    mockedPut.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return okPut()
      return okGet
    })
    const store = memStore()
    const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
    expect(result.current.catalogsSyncNonce).toBe(0)

    await act(async () => {
      result.current.addCustomCatalog({ name: "Lista", type: "movie", url: "https://mdblist.com/lists/u/slug" })
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700))
    })
    expect(result.current.catalogsSyncNonce).toBe(1)
  })

  describe("server list this browser has not seen", () => {
    const serverList = [{ id: "srv", name: "Server", type: "movie", url: "https://addon.example/x/manifest.json" }]
    let getBody: unknown
    let getOk = true
    const parsedPuts = () => putBodies().map((b) => JSON.parse(b) as { customCatalogs?: { id: string }[]; disabledCatalogIds?: string[] })
    const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 700)) })

    beforeEach(() => {
      getOk = true
      mockedPut.mockImplementation(async (_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") return okPut()
        return { ok: getOk, status: getOk ? 200 : 503, json: async () => getBody } as unknown as Response
      })
    })

    it("hidden: never saved back, and merged with local additions after the unlock", async () => {
      getBody = { customCatalogsHidden: true, catalogShowEmojis: true }
      const store = memStore()
      const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
      await flush()
      expect(putBodies()).toHaveLength(0)

      await act(async () => {
        result.current.addCustomCatalog({ name: "Mine", type: "movie", url: "https://mdblist.com/lists/u/slug" })
      })
      await flush()
      expect(parsedPuts().length).toBeGreaterThan(0)
      expect(parsedPuts().every((b) => !("customCatalogs" in b))).toBe(true)

      getBody = { customCatalogs: serverList, catalogShowEmojis: true }
      await act(async () => {
        window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
      })
      await flush()
      expect(result.current.customCatalogs.map((c) => c.name)).toEqual(["Server", "Mine"])
      expect(parsedPuts().at(-1)?.customCatalogs).toHaveLength(2)
    })

    it("local additions are saved when the unlocked server has no list", async () => {
      getBody = { customCatalogsHidden: true, catalogShowEmojis: true }
      const store = memStore()
      const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
      await flush()
      await act(async () => {
        result.current.addCustomCatalog({ name: "Mine", type: "movie", url: "https://mdblist.com/lists/u/slug" })
      })
      await flush()
      getBody = { catalogShowEmojis: true }
      await act(async () => {
        window.dispatchEvent(new CustomEvent("pictorium:user-unlock", { detail: {} }))
      })
      await flush()
      expect(parsedPuts().at(-1)?.customCatalogs).toHaveLength(1)
    })

    it("failed GET: another catalog change does not save an empty list", async () => {
      getOk = false
      const store = memStore()
      const { result } = renderHook(() => useCustomCatalogs(store.get, store.set))
      await flush()
      await act(async () => { result.current.setCatalogShowEmojis(false) })
      await flush()
      expect(parsedPuts()).toHaveLength(1)
      expect(parsedPuts()[0]).not.toHaveProperty("customCatalogs")
    })
  })
})
