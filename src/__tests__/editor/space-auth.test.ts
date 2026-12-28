// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { extractSpaceUuid } from "@/lib/space-auth"

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const realFetch = global.fetch

function setUrl(url: string): void {
  window.history.replaceState({}, "", url)
}

beforeEach(() => {
  setUrl("/")
})

afterEach(() => {
  global.fetch = realFetch
  setUrl("/")
  vi.restoreAllMocks()
})

describe("extractSpaceUuid", () => {
  it("codice nudo", () => {
    expect(extractSpaceUuid(UUID)).toEqual({ uuid: UUID, foreignHost: false, incomplete: false })
  })

  it("indirizzo completo sulla stessa istanza", () => {
    const host = window.location.host || "localhost"
    expect(extractSpaceUuid(`https://${host}/u/${UUID}/configure`)).toEqual({
      uuid: UUID,
      foreignHost: false,
      incomplete: false,
    })
  })

  it("indirizzo di un'altra istanza: foreignHost, mai navigato", () => {
    const res = extractSpaceUuid(`https://altra.example/u/${UUID}/configure`)
    expect(res.uuid).toBe(UUID)
    expect(res.foreignHost).toBe(true)
    expect(res.incomplete).toBe(false)
  })

  it("path relativo e query ?u=", () => {
    expect(extractSpaceUuid(`/u/${UUID}/configure`).uuid).toBe(UUID)
    expect(extractSpaceUuid(`/?u=${UUID}`).uuid).toBe(UUID)
    expect(extractSpaceUuid(`/?user=${UUID}`).uuid).toBe(UUID)
  })

  it("incompleto: nessun UUID trovato", () => {
    expect(extractSpaceUuid("non-un-indirizzo").incomplete).toBe(true)
    expect(extractSpaceUuid("").incomplete).toBe(true)
    expect(extractSpaceUuid("https://example.com/u/corto").uuid).toBeNull()
  })

  it("maiuscolo normalizzato in minuscolo", () => {
    expect(extractSpaceUuid(UUID.toUpperCase()).uuid).toBe(UUID)
  })
})
