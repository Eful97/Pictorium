import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, screen, waitFor } from "@testing-library/react"
import { AppShell } from "@/components/AppShell"
import { renderWithCtx } from "@/__tests__/test-utils"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import {
  __resetUnlockedUsersForTests,
  __resetUserCredentialsForTests,
  setStoredUserPassword,
  USER_UNLOCK_EVENT,
} from "@/lib/user-token"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const realFetch = global.fetch

function setUrl(url: string): void {
  window.history.replaceState({}, "", url)
}

function mockApi(multiUser: boolean) {
  global.fetch = (async (url: unknown) => {
    const u = String(url)
    if (u.includes("/api/auth/pin")) return { ok: true, status: 200, json: async () => ({ hasPin: false, authenticated: false }) }
    if (u.includes("/api/status")) return { ok: true, status: 200, json: async () => ({ multiUser }) }
    return { ok: false, status: 404, json: async () => ({}) }
  }) as unknown as typeof fetch
}

beforeEach(() => {
  __resetUnlockedUsersForTests()
  __resetUserCredentialsForTests()
  resetGuestGuardForTests()
  setUrl("/")
})

afterEach(() => {
  global.fetch = realFetch
  resetGuestGuardForTests()
  setUrl("/")
  vi.restoreAllMocks()
})

describe("tutorial parcheggiato finché non c'è uno spazio (tappa 4)", () => {
  it("multi-user senza spazio: il tour non si apre", async () => {
    mockApi(true)
    setUrl("/")
    renderWithCtx(<AppShell />)
    // La toolbar è bloccata (gate chiuso): il tour resta parcheggiato.
    const btns = await screen.findAllByRole("button", { name: "ui.catalogs" })
    for (const b of btns) expect(b).toBeDisabled()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("dopo lo sblocco della sessione il tour può partire (replay preservato)", async () => {
    mockApi(true)
    setUrl(`/u/${UUID}/configure`)
    renderWithCtx(<AppShell />)
    const btns = await screen.findAllByRole("button", { name: "ui.catalogs" })
    for (const b of btns) expect(b).toBeDisabled()
    // Sblocco: toolbar attiva e condizione di parcheggio falsa.
    act(() => {
      setStoredUserPassword(UUID, "pw-12345678")
      window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: UUID } }))
    })
    await waitFor(() => {
      const after = screen.getAllByRole("button", { name: "ui.catalogs" })
      for (const b of after) expect(b).not.toBeDisabled()
    })
  })

  it("single-user: mai parcheggiato", async () => {
    mockApi(false)
    setUrl("/")
    renderWithCtx(<AppShell />)
    const btns = await screen.findAllByRole("button", { name: "ui.catalogs" })
    for (const b of btns) expect(b).not.toBeDisabled()
  })
})
