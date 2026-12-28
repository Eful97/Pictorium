import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * Compose hands the container only the variables listed in `environment`:
 * anything else a user writes in `.env` is ignored without a warning. Every
 * documented runtime variable must therefore be listed there.
 */
const read = (file: string) => readFileSync(file, "utf-8")

/** Documented, but not container runtime settings. */
const NOT_RUNTIME = new Set([
  "NODE_MAX_OLD_SPACE", // image build arg (compose uses PICTORIUM_NODE_OLD_SPACE)
  "NEXT_PUBLIC_PICTORIUM_FILLER_CORRECTION", // build time
  "NEXT_PUBLIC_SITE_URL", // build time
  "PICTORIUM_DATA_DIR", // fixed to the /data volume by the image
  "PICTORIUM_ALLOW_DEV_ADMIN", // development only
  "CRON_SECRET", // Vercel Cron only
])

/** First column of the tables, with the ` / _SUFFIX` shorthand spelled out. */
function documentedVars(): string[] {
  const names = new Set<string>()
  for (const line of read("docs/CONFIGURATION.md").split("\n")) {
    if (!line.startsWith("| `")) continue
    const cell = line.split("|")[1] ?? ""
    let first = ""
    for (const [, name] of cell.matchAll(/`([A-Z_][A-Z0-9_]*)`/g)) {
      if (!name.startsWith("_")) {
        first = name
        names.add(name)
      } else if (name.startsWith("_OFFSET")) names.add(first.replace(/_SCALE$/, name))
      else names.add(`PICTORIUM${name}`)
    }
  }
  return [...names]
}

describe("docker-compose.yml environment", () => {
  const compose = read("docker-compose.yml")
  const listed = [...compose.matchAll(/^ {6}- ([A-Z][A-Z0-9_]*)(?:=|$)/gm)].map((m) => m[1])

  it("passes every documented runtime variable to the container", () => {
    const documented = documentedVars()
    expect(documented).toContain("PICTORIUM_TOP_BADGE_OFFSET_X")
    expect(documented).toContain("PICTORIUM_BADGE_YEAR")
    const missing = documented.filter((name) => !NOT_RUNTIME.has(name) && !listed.includes(name) && !compose.includes(`\${${name}:-`))
    expect(missing).toEqual([])
  })

  it("lists each variable once", () => {
    expect(listed.filter((name, i) => listed.indexOf(name) !== i)).toEqual([])
  })
})
