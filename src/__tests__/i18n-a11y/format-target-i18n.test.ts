import { describe, expect, it } from "vitest"
import { DICTIONARIES as DICTS } from "../helpers/dictionaries"

describe("format target i18n", () => {
  it("heading reads as edit target, not delivery format", () => {
    expect(DICTS.en["ui.formatTarget"]).toBe("Format to edit")
    expect(DICTS.it["ui.formatTarget"]).toBe("Formato da modificare")
  })
})
