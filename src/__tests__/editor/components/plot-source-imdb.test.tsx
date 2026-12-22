import { afterEach, describe, expect, it } from "vitest"
import { cleanup, screen } from "@testing-library/react"
import { PrefsPanel } from "@/components/settings/PrefsPanel"
import { renderWithCtx } from "../../test-utils"

const keys = (omdb: boolean) => ({ tmdb: true, mdblist: false, tvdb: false, omdb })
const imdb = () => screen.getByRole("button", { name: "IMDb" }) as HTMLButtonElement

afterEach(cleanup)

describe("IMDb plot source button", () => {
  it.each([
    ["space with a key", { currentUserId: "u1", serverKeyStatus: keys(true) }, false],
    ["space without a key", { currentUserId: "u1", serverKeyStatus: keys(false), instanceHasOmdbKey: true }, true],
    ["instance with a key", { currentUserId: null, instanceHasOmdbKey: true }, false],
    ["instance without a key", { currentUserId: null }, true],
  ])("%s", (_name, ctx, disabled) => {
    renderWithCtx(<PrefsPanel active />, ctx)
    expect(imdb().disabled).toBe(disabled)
  })
})
