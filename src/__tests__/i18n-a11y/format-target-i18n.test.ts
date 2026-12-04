import { describe, expect, it } from "vitest"
import { DICTIONARIES as DICTS } from "../helpers/dictionaries"

// The edit-target selector must never render a raw key: both labels exist in
// every dictionary, so the English fallback is never needed for them.
const NEW_KEYS = ["ui.formatTarget", "ui.formatTargetHint"] as const

describe("format target i18n", () => {
  it("every dictionary defines the new keys with non-empty values", () => {
    for (const [lang, dict] of Object.entries(DICTS)) {
      for (const key of NEW_KEYS) {
        expect(dict[key]?.trim(), `${lang}:${key}`).toBeTruthy()
      }
    }
  })

  it("heading reads as edit target, not delivery format", () => {
    expect(DICTS.en["ui.formatTarget"]).toBe("Format to edit")
    expect(DICTS.it["ui.formatTarget"]).toBe("Formato da modificare")
  })
})
