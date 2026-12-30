import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { screen, fireEvent, waitFor } from "@testing-library/react"
import { ElfHostedTicket, ELFHOSTED_URL } from "@/components/ElfHostedMenu"
import { renderWithCtx } from "@/__tests__/test-utils"
import { resetGuestGuardForTests } from "@/lib/guest-guard"

const DESKTOP_KEY = "pictorium_elfhosted_minimized_desktop"
const MOBILE_KEY = "pictorium_elfhosted_minimized_mobile"

function mockApi(hostedBy: string | null) {
  global.fetch = (async (url: unknown) =>
    String(url).includes("/api/status")
      ? { ok: true, status: 200, json: async () => ({ multiUser: false, hostedBy }) }
      : { ok: false, status: 404, json: async () => ({}) }) as unknown as typeof fetch
}

const realFetch = global.fetch
const toggleButton = () => screen.findByRole("button", { name: /info sponsor/i })

beforeEach(() => {
  resetGuestGuardForTests()
  window.sessionStorage.clear()
})
afterEach(() => {
  global.fetch = realFetch
})

describe("ElfHostedTicket", () => {
  it("is absent when hostedBy is null", async () => {
    const api = vi.fn()
    mockApi(null)
    const inner = global.fetch
    global.fetch = ((...args: Parameters<typeof fetch>) => { api(); return inner(...args) }) as typeof fetch
    const { container } = renderWithCtx(<ElfHostedTicket scope="desktop" />)
    await waitFor(() => expect(api).toHaveBeenCalled())
    expect(container.querySelector(".tkh")).toBeNull()
  })

  it.each(["desktop", "mobile"] as const)("starts open on %s with the orange button as the only link", async (scope) => {
    mockApi("elfhosted")
    renderWithCtx(<ElfHostedTicket scope={scope} />)
    expect(await toggleButton()).toHaveAttribute("aria-expanded", "true")
    const links = screen.getAllByRole("link")
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute("href", ELFHOSTED_URL)
    expect(links[0]).toHaveAttribute("target", "_blank")
  })

  it("closes on a tap anywhere but the link, reopens, and remembers the choice", async () => {
    mockApi("elfhosted")
    const { unmount } = renderWithCtx(<ElfHostedTicket scope="desktop" />)
    const button = await toggleButton()

    fireEvent.click(screen.getByRole("link"))
    expect(button).toHaveAttribute("aria-expanded", "true")

    fireEvent.click(screen.getByText(/ospitato da/i))
    expect(button).toHaveAttribute("aria-expanded", "false")
    expect(window.sessionStorage.getItem(DESKTOP_KEY)).toBe("1")

    unmount()
    renderWithCtx(<ElfHostedTicket scope="desktop" />)
    const again = await toggleButton()
    expect(again).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(again)
    expect(again).toHaveAttribute("aria-expanded", "true")
    expect(window.sessionStorage.getItem(DESKTOP_KEY)).toBe("0")
  })

  it("keeps desktop and mobile state independent", async () => {
    mockApi("elfhosted")
    window.sessionStorage.setItem(MOBILE_KEY, "1")
    renderWithCtx(<ElfHostedTicket scope="desktop" />)
    expect(await toggleButton()).toHaveAttribute("aria-expanded", "true")
  })
})
