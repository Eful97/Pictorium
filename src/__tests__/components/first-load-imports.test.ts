import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * One static import is enough to pull a lazily loaded view back into the
 * first bundle, because the bundler then keeps a single eager copy.
 */
describe("first load stays light", () => {
  it.each(["src/components/AppShell.tsx", "src/components/LangPicker.tsx"])("%s loads the heavy views on demand", (file) => {
    const source = readFileSync(file, "utf-8")
    for (const view of ["PresetWizard", "InstallModal", "SettingsPanel", "EditView"]) {
      expect(source).not.toMatch(new RegExp(`^import (?!type).*from "@/components/${view}"`, "m"))
    }
  })
})
