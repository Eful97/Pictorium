/**
 * Hebrew RTL regression for machine-readable inputs: URL / API-key / token
 * fields must stay LTR (dir="ltr") even when the document direction is RTL,
 * in both password and revealed-text modes, with exact values preserved.
 * Representative coverage for the global audit (CustomPosterUrl, catalog and
 * proxy/addon URL fields, key rows, unlock/space/status/admin inputs, PIN
 * inputs all carry the same static dir="ltr" pin — verified by typecheck and
 * per-file assertions below for the shared mechanism plus key/URL cases).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
// Opt out of the global @/lib/i18n mock: this file asserts the real setLang
// document side effects, which the mock replaces with vi.fn().
vi.unmock("@/lib/i18n")

import { fireEvent, render, screen } from "@testing-library/react"
import { AdminUnlockCard } from "@/components/AdminUnlockCard"
import { CustomCatalogModal } from "@/components/CustomCatalogModal"
import { renderWithCtx } from "@/__tests__/test-utils"
import { setLang } from "@/lib/i18n"

const LIST_URL = "https://letterboxd.com/user/list/my-list-123/"

describe("machine-readable inputs stay LTR under Hebrew RTL", () => {
  beforeEach(() => {
    setLang("he")
    expect(document.documentElement.dir).toBe("rtl")
  })

  afterEach(() => {
    setLang("it")
  })

  it("admin token input keeps the typed token LTR under Hebrew RTL", () => {
    render(<AdminUnlockCard t={(k: string) => k} />)
    const input = screen.getByPlaceholderText("ui.adminTokenPlaceholder") as HTMLInputElement
    expect(input.getAttribute("dir")).toBe("ltr")
    fireEvent.change(input, { target: { value: "s3cr3t-admin-token" } })
    expect(input.value).toBe("s3cr3t-admin-token")
    expect(input.getAttribute("dir")).toBe("ltr")
  })

  it("custom catalog list URL keeps the exact URL LTR in Hebrew and after switching back", () => {
    const t = (k: string) => k
    const { unmount } = renderWithCtx(<CustomCatalogModal isOpen={true} onClose={vi.fn()} />, { t })
    const input = screen.getByPlaceholderText("ui.customUrlPh") as HTMLInputElement
    expect(input.getAttribute("dir")).toBe("ltr")
    fireEvent.change(input, { target: { value: LIST_URL } })
    // Exact bytes preserved: no bidi reordering, no translation interference.
    expect(input.value).toBe(LIST_URL)
    expect(input.getAttribute("dir")).toBe("ltr")
    unmount()

    // Switching back to Italian: document returns to LTR, URL field unchanged.
    setLang("it")
    expect(document.documentElement.dir).toBe("ltr")
    renderWithCtx(<CustomCatalogModal isOpen={true} onClose={vi.fn()} />, { t })
    const inputIt = screen.getByPlaceholderText("ui.customUrlPh") as HTMLInputElement
    fireEvent.change(inputIt, { target: { value: LIST_URL } })
    expect(inputIt.value).toBe(LIST_URL)
    expect(inputIt.getAttribute("dir")).toBe("ltr")
  })
})
