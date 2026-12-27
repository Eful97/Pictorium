import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { UserKeysSection } from "@/components/UserKeysSection"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { renderWithCtx } from "@/__tests__/test-utils"
import {
  __resetUnlockedUsersForTests,
  __resetUserCredentialsForTests,
  setStoredUserPassword,
  USER_UNLOCK_EVENT,
} from "@/lib/user-token"

const UUID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

function setUrl(url: string): void {
  window.history.replaceState({}, "", url)
}

function installStorages(): void {
  const mem = (store: Record<string, string>) => ({
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = String(v)
    },
    removeItem: (k: string) => {
      delete store[k]
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k]
    },
  })
  Object.defineProperty(window, "localStorage", { value: mem({}), configurable: true })
}

function unlock() {
  window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: UUID } }))
}

const realFetch = global.fetch

function stubKeysFetch() {
  global.fetch = (async (url: unknown) => {
    const u = String(url)
    if (u.includes(`/api/users/${UUID}/keys`)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }),
      }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }) as unknown as typeof fetch
}

beforeEach(() => {
  installStorages()
  __resetUnlockedUsersForTests()
  __resetUserCredentialsForTests()
  setUrl(`/u/${UUID}/configure`)
  setStoredUserPassword(UUID, "my-valid-password")
  unlock()
  stubKeysFetch()
})

afterEach(() => {
  global.fetch = realFetch
  __resetUnlockedUsersForTests()
  __resetUserCredentialsForTests()
  setUrl("/")
  vi.restoreAllMocks()
})

const LOGOS = ["tmdb", "mdblist", "tvdb", "simkl", "art", "omdb"]
const addButtons = () => screen.findAllByRole("button", { name: /^ui\.customPosterAdd / })

describe("Space provider logos", () => {
  it("each key has one row with its brand logo, and no Trakt row", async () => {
    renderWithCtx(<UserKeysSection />)
    expect(await addButtons()).toHaveLength(6)
    for (const text of ["TMDB", "MDBList", "TVDB", "Simkl Client ID", "Fanart.tv Project Key"]) {
      expect(screen.getAllByText(text)).toHaveLength(1)
    }
    for (const logo of LOGOS) expect(document.querySelectorAll(`img[src="/rating/${logo}.svg"]`), logo).toHaveLength(1)
    expect(document.querySelector('img[src="/rating/trakt.svg"]')).toBeNull()
  })

  it("the field of each key is labelled, left to right, never filled by the browser", async () => {
    renderWithCtx(<UserKeysSection />)
    const count = (await addButtons()).length
    for (let i = 0; i < count; i++) {
      // The field takes the place of its button; opening another one closes it.
      fireEvent.click((await addButtons())[i > 0 ? i - 1 : 0])
      const inputs = document.querySelectorAll("input")
      expect(inputs).toHaveLength(1)
      expect(inputs[0]).toHaveAccessibleName()
      expect(inputs[0]).toHaveAttribute("dir", "ltr")
      expect(inputs[0]).toHaveAttribute("autocomplete", "off")
    }
  })

  it("RatingSourceIcon maps tvdb/fanart assets and keeps trakt intact", () => {
    for (const [id, file] of [["tvdb", "tvdb"], ["fanart", "art"], ["trakt", "trakt"]] as const) {
      const { unmount } = renderWithCtx(<RatingSourceIcon id={id} />)
      expect(document.querySelector(`img[src="/rating/${file}.svg"]`)).not.toBeNull()
      unmount()
    }
  })
})
