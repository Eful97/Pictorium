import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { SpaceEntry } from "@/components/space-home/SpaceEntry"
import { renderWithCtx } from "@/__tests__/test-utils"
import {
  __resetUnlockedUsersForTests,
  __resetUserCredentialsForTests,
  isUserUnlocked,
} from "@/lib/user-token"

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
}))

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const realFetch = global.fetch

function setUrl(url: string): void {
  window.history.replaceState({}, "", url)
}

function installStorages(): void {
  const mem = (store: Record<string, string>) => ({
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = String(v) },
    removeItem: (k: string) => { delete store[k] },
    clear: () => { for (const k of Object.keys(store)) delete store[k] },
  })
  const local: Record<string, string> = {}
  Object.defineProperty(window, "localStorage", { value: mem(local), configurable: true })
}

function mockApi(opts: { verifyStatus?: number } = {}) {
  const verifyStatus = opts.verifyStatus ?? 200
  global.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url)
    if (u.includes("/api/status")) return { ok: true, status: 200, json: async () => ({ multiUser: true }) }
    if (u.includes("/api/users") && (init as RequestInit)?.method === "POST" && !u.includes("/verify")) {
      return { ok: true, status: 200, json: async () => ({ uuid: UUID, secret: "new-secret-1" }) }
    }
    if (u.includes(`/api/users/${UUID}/verify`)) {
      const ok = verifyStatus === 200
      return { ok, status: verifyStatus, json: async () => (ok ? { ok: true } : {}) }
    }
    if (u.includes(`/api/users/${UUID}/keys`)) {
      const headers = ((init?.headers ?? {}) as Record<string, string>)
      const ok = headers["x-user-token"] === "good-secret"
      return { ok, status: ok ? 200 : 401, json: async () => (ok ? { hasPassword: true } : {}) }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }) as unknown as typeof fetch
}

beforeEach(() => {
  installStorages()
  __resetUnlockedUsersForTests()
  __resetUserCredentialsForTests()
  pushMock.mockClear()
  setUrl("/")
  mockApi()
  window.sessionStorage.removeItem("pictorium_active_space")
})

afterEach(() => {
  global.fetch = realFetch
  setUrl("/")
  window.sessionStorage.removeItem("pictorium_active_space")
  vi.restoreAllMocks()
})

describe("SpaceEntry ingresso a tutta pagina", () => {
  it("schermata iniziale: crea / ho già uno spazio", async () => {
    renderWithCtx(<SpaceEntry />)
    expect(await screen.findByText("I tuoi poster, nel tuo spazio.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Crea il tuo spazio" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Ho già uno spazio" })).toBeInTheDocument()
  })

  it("keeps the poster and the pause preference when opening a form", async () => {
    renderWithCtx(<SpaceEntry />)
    const create = await screen.findByRole("button", { name: "Crea il tuo spazio" })
    const scene = screen.getByTestId("space-home")
    const pause = within(scene).getByRole("button", { name: "ui.pauseAnimations" })
    expect(pause).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(pause)
    expect(pause).toHaveAttribute("aria-pressed", "true")
    expect(window.localStorage.getItem("pictorium_home_motion_off")).toBe("1")

    const poster = scene.querySelector(".space-home-poster img")
    fireEvent.click(create)
    expect(screen.getByPlaceholderText("••••••••").closest("form")).toHaveClass("space-home-step")
    expect(scene.querySelector(".space-home-poster img")).toBe(poster)
    expect(pause).toHaveAttribute("aria-pressed", "true")
  })

  it("creazione: dati di accesso con riga scadenza e salvataggio", async () => {
    renderWithCtx(<SpaceEntry />)
    fireEvent.click(await screen.findByRole("button", { name: "Crea il tuo spazio" }))
    const pw = screen.getByPlaceholderText("••••••••")
    fireEvent.change(pw, { target: { value: "new-password-1" } })
    fireEvent.click(screen.getByRole("button", { name: "Crea lo spazio" }))
    expect(await screen.findByText("new-secret-1")).toBeInTheDocument()
    expect(await screen.findByText((text) => text.includes(UUID))).toBeInTheDocument()
    await waitFor(() => expect(isUserUnlocked(UUID)).toBe(true))
    // La nota scadenza sta nel passo dei dati di accesso, senza numeri.
    expect(screen.getByText("Uno spazio inutilizzato può essere rimosso.")).toBeInTheDocument()
    // «Entra» spento finché non si salva; «Entra senza salvare» resta.
    expect(screen.getByRole("button", { name: "Entra" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Entra senza salvare" })).toBeInTheDocument()
  })

  it("entra con indirizzo intero: estrae il codice e naviga allo spazio", async () => {
    renderWithCtx(<SpaceEntry />)
    fireEvent.click(await screen.findByRole("button", { name: "Ho già uno spazio" }))
    const link = screen.getByPlaceholderText("Incolla qui")
    fireEvent.change(link, { target: { value: `https://example.test/u/${UUID}/configure` } })
    // jsdom senza origin: host «example.test» ≠ host corrente (vuoto) →
    // foreignHost. Per il login vero l'host deve combaciare: uso l'host corrente.
    const here = window.location.host
    fireEvent.change(link, {
      target: { value: here ? `https://${here}/u/${UUID}/configure` : `/u/${UUID}/configure` },
    })
    const pwInputs = screen.getAllByPlaceholderText("••••••••")
    fireEvent.change(pwInputs[pwInputs.length - 1], { target: { value: "right-password-1" } })
    fireEvent.click(screen.getByRole("button", { name: "Entra" }))
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(`/u/${UUID}/configure`))
    expect(isUserUnlocked(UUID)).toBe(true)
  })

  it("entra con indirizzo incompleto: errore sotto il campo, niente navigazione", async () => {
    renderWithCtx(<SpaceEntry />)
    fireEvent.click(await screen.findByRole("button", { name: "Ho già uno spazio" }))
    fireEvent.change(screen.getByPlaceholderText("Incolla qui"), {
      target: { value: "non-un-indirizzo" },
    })
    const pwInputs = screen.getAllByPlaceholderText("••••••••")
    fireEvent.change(pwInputs[pwInputs.length - 1], { target: { value: "right-password-1" } })
    fireEvent.click(screen.getByRole("button", { name: "Entra" }))
    expect(await screen.findByText("Indirizzo incompleto.")).toBeInTheDocument()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it("indirizzo di altra istanza: avviso e nessuna navigazione/fetch di login", async () => {
    const fetchSpy = vi.fn(global.fetch)
    global.fetch = fetchSpy as unknown as typeof fetch
    renderWithCtx(<SpaceEntry />)
    fireEvent.click(await screen.findByRole("button", { name: "Ho già uno spazio" }))
    fireEvent.change(screen.getByPlaceholderText("Incolla qui"), {
      target: { value: `https://altra.example/u/${UUID}/configure` },
    })
    const pwInputs = screen.getAllByPlaceholderText("••••••••")
    fireEvent.change(pwInputs[pwInputs.length - 1], { target: { value: "right-password-1" } })
    fireEvent.click(screen.getByRole("button", { name: "Entra" }))
    expect(await screen.findByText("Altra istanza Pictorium.")).toBeInTheDocument()
    expect(pushMock).not.toHaveBeenCalled()
    const loginCalls = fetchSpy.mock.calls.filter((c) => String(c[0]).includes("/verify"))
    expect(loginCalls).toHaveLength(0)
  })

  it("password sbagliata / 429: errori distinti sotto il campo", async () => {
    mockApi({ verifyStatus: 401 })
    renderWithCtx(<SpaceEntry />)
    fireEvent.click(await screen.findByRole("button", { name: "Ho già uno spazio" }))
    fireEvent.change(screen.getByPlaceholderText("Incolla qui"), {
      target: { value: UUID },
    })
    const pwInputs = screen.getAllByPlaceholderText("••••••••")
    fireEvent.change(pwInputs[pwInputs.length - 1], { target: { value: "wrong-password" } })
    fireEvent.click(screen.getByRole("button", { name: "Entra" }))
    expect(await screen.findByText("Password sbagliata.")).toBeInTheDocument()
    expect(pushMock).not.toHaveBeenCalled()

    mockApi({ verifyStatus: 429 })
    fireEvent.click(screen.getByRole("button", { name: "Entra" }))
    expect(await screen.findByText("Troppi tentativi.")).toBeInTheDocument()
  })

  it("sessione già aperta: «Il tuo spazio è pronto»", async () => {
    window.sessionStorage.setItem("pictorium_active_space", UUID)
    const { setStoredUserPassword } = await import("@/lib/user-token")
    const { USER_UNLOCK_EVENT } = await import("@/lib/user-token")
    setStoredUserPassword(UUID, "pw-1")
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: UUID } }))
    renderWithCtx(<SpaceEntry />)
    expect(await screen.findByText("Il tuo spazio è pronto.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Entra" }))
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(`/u/${UUID}/configure`))
  })
})
