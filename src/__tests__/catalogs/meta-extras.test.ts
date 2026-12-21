import { describe, expect, it } from "vitest"
import { buildPersonLinks } from "@/lib/meta-extras"

describe("buildPersonLinks", () => {
  it("emette chip di ricerca Stremio deduplicati", () => {
    expect(buildPersonLinks("Cast", ["Ada Lovelace", "ada lovelace", "Alan Turing"])).toEqual([
      { name: "Ada Lovelace", category: "Cast", url: "stremio:///search?search=Ada%20Lovelace" },
      { name: "Alan Turing", category: "Cast", url: "stremio:///search?search=Alan%20Turing" },
    ])
  })
})
