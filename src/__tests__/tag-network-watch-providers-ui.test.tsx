/**
 * "Dove guardare" settings: switch + country select in the Tag e Network tab
 * (staged like every other default), translations present in every language.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi, beforeEach } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

describe("watch providers settings", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/")
    window.localStorage.clear()
  })

  it("translation keys exist in every language", () => {
    const dir = path.join(process.cwd(), "src/lib/translations")
    const keys = ["ui.watchProvidersLabel", "ui.watchProvidersHint", "ui.watchRegionLabel", "ui.watchRegionSame"]
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const json = JSON.parse(readFileSync(path.join(dir, f), "utf-8")) as Record<string, string>
      for (const k of keys) expect(typeof json[k], `${f}:${k}`).toBe("string")
    }
  })
})
