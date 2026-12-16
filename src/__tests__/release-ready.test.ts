import { describe, expect, it } from "vitest"
import { releaseProblems } from "../../scripts/check-release-ready.mjs"

const input = (version: string, tag?: string, logged = version) => ({
  pkg: { version },
  lock: { version, packages: { "": { version } } },
  changelog: `export const CHANGELOG: ChangelogRelease[] = [
  {
    version: "${logged}",
    date: "2026-01-01",
    title: "R",
    items: [
      { type: "fix", text: "Something fixed here" },
    ],
  },
]`,
  tag,
})

describe("releaseProblems", () => {
  it("accepts a consistent release", () => {
    expect(releaseProblems(input("2.0.3", "v2.0.3"))).toEqual([])
  })
  it("rejects two-digit patch, wrong tag and stale changelog", () => {
    expect(releaseProblems(input("2.0.10"))).toHaveLength(1)
    expect(releaseProblems(input("2.0.3", "v2.0.4"))).toHaveLength(1)
    expect(releaseProblems(input("2.0.3", undefined, "2.0.2"))).toHaveLength(1)
  })
})
