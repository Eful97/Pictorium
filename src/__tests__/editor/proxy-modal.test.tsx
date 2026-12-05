import React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { ProxyModal } from "@/components/ProxyModal"
import * as userToken from "@/lib/user-token"

vi.mock("@/lib/contexts/TranslationContext", () => ({
  useT: () => ({ t: (k: string) => k }),
}))

describe("ProxyModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    // POST /api/proxy-sign: il link compare solo con la firma del target.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ sig: "test-sig" }), { status: 200, headers: { "Content-Type": "application/json" } }),
    )
  })

  it("generates proxy URL without user token when outside user space", async () => {
    vi.spyOn(userToken, "currentPathUuid").mockReturnValue(null)

    render(<ProxyModal isOpen={true} onClose={() => {}} />)
    const presetBtn = screen.getByText("Cinemeta")
    fireEvent.click(presetBtn)

    const generated = await screen.findByText(/api\/proxy\/manifest\.json/, undefined, { timeout: 2000 })
    expect(generated.textContent).toContain("/api/proxy/manifest.json?url=")
    expect(generated.textContent).toContain("&sig=test-sig")
    expect(generated.textContent).not.toContain("&u=")
  })

  it("generates proxy URL with &u= when inside user space", async () => {
    vi.spyOn(userToken, "currentPathUuid").mockReturnValue("abcd-1234-uuid")

    render(<ProxyModal isOpen={true} onClose={() => {}} />)
    const presetBtn = screen.getByText("Cinemeta")
    fireEvent.click(presetBtn)

    const generated = await screen.findByText(/api\/proxy\/manifest\.json/, undefined, { timeout: 2000 })
    expect(generated.textContent).toContain("&u=abcd-1234-uuid")
  })

  it("shows an error instead of an unsigned link when signing is refused", async () => {
    vi.spyOn(userToken, "currentPathUuid").mockReturnValue(null)
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }))
    render(<ProxyModal isOpen={true} onClose={() => {}} />)
    fireEvent.click(screen.getByText("Cinemeta"))
    expect(await screen.findByText("ui.proxySignError", undefined, { timeout: 2000 })).toBeTruthy()
    expect(screen.queryByText(/api\/proxy\/manifest\.json/)).toBeNull()
  })
})
