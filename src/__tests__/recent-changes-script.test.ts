import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const SCRIPT = path.resolve("scripts/write-recent-changes.mjs")

describe("write-recent-changes", () => {
  let dir: string

  // Isolated from the caller: git hooks export GIT_DIR and friends.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))
  ) as NodeJS.ProcessEnv

  const git = (args: string[], date?: string) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args],
      {
        cwd: dir,
        stdio: "ignore",
        env: date ? { ...env, GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` } : env,
      }
    )
  const commit = (subject: string, date: string) => git(["commit", "--allow-empty", "-m", subject], date)
  const generate = () => {
    execFileSync(process.execPath, [path.join(dir, "scripts", "write-recent-changes.mjs")], { cwd: dir, stdio: "ignore", env })
    const out = fs.readFileSync(path.join(dir, "src", "generated", "recent-changes.ts"), "utf-8")
    return [...out.matchAll(/text: "([^"]+)"/g)].map((m) => m[1])
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "recent-changes-"))
    fs.mkdirSync(path.join(dir, "scripts"))
    fs.mkdirSync(path.join(dir, "src", "data"), { recursive: true })
    fs.copyFileSync(SCRIPT, path.join(dir, "scripts", "write-recent-changes.mjs"))
    fs.writeFileSync(path.join(dir, "src", "data", "changelog.ts"), `version: "9.0.1",\ndate: "2026-01-10",\n`)
    git(["init"])
    commit("fix: Before the notes", "2026-01-10")
    commit("fix: Released a day after the notes", "2026-01-11")
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("lists nothing on the release tag, even when commits are newer than the notes", () => {
    git(["tag", "v9.0.1"])
    expect(generate()).toEqual([])
  })

  it("lists only what landed after the tag, even on the same day as the notes", () => {
    git(["tag", "v9.0.1"])
    commit("feat: After the release", "2026-01-10")
    expect(generate()).toEqual(["After the release"])
  })

  it("falls back to dates while the curated release has no tag", () => {
    expect(generate()).toEqual(["Released a day after the notes"])
  })
})
