import { describe, expect, it } from "vitest"
import { buildDescription, buildPersonLinks } from "@/lib/meta-extras"

describe("buildPersonLinks", () => {
  it("emette chip di ricerca Stremio deduplicati", () => {
    expect(buildPersonLinks("Cast", ["Ada Lovelace", "ada lovelace", "Alan Turing"])).toEqual([
      { name: "Ada Lovelace", category: "Cast", url: "stremio:///search?search=Ada%20Lovelace" },
      { name: "Alan Turing", category: "Cast", url: "stremio:///search?search=Alan%20Turing" },
    ])
  })
})

describe("buildDescription", () => {
  const details = {
    credits: { cast: [{ name: "A", character: "X" }, { name: "B" }] },
    production_companies: [{ name: "Studio Uno" }, { name: "Studio Due" }],
    production_countries: [{ name: "Italia" }],
    created_by: [{ name: "Creator" }],
    networks: [{ name: "Net" }],
  }

  it("trama + righe finali in italiano", () => {
    expect(buildDescription("Trama.", details, "it-IT")).toBe(
      "Trama.\n\nCast: A (X), B\nCreato da: Creator\nNetwork: Net\nProduzione: Studio Uno, Studio Due · Italia",
    )
  })

  it("etichette inglesi per lingue non italiane", () => {
    expect(buildDescription("Plot.", { created_by: [{ name: "C" }] }, "en-US")).toBe("Plot.\n\nCreated by: C")
  })

  it("senza dati extra restituisce la sola trama, senza nulla undefined", () => {
    expect(buildDescription("Solo trama", {}, "it-IT")).toBe("Solo trama")
    expect(buildDescription(undefined, {}, "it-IT")).toBeUndefined()
  })

  it("senza trama restano le righe", () => {
    expect(buildDescription(undefined, { networks: [{ name: "Net" }] }, "it-IT")).toBe("Network: Net")
  })
})
