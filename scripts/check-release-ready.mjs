// Release consistency gate: package.json, lockfile, changelog and (optionally)
// the tag must agree. Usage: node scripts/check-release-ready.mjs [vX.Y.Z]
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseChangelogEntry } from "./release-editorial.mjs"

export function releaseProblems({ pkg, lock, changelog, tag }) {
  const { version } = pkg
  const problems = []
  // X.Y.Z with minor and patch 0-9 (2.0.9 -> 2.1.0, 2.9.9 -> 3.0.0).
  if (!/^\d+\.\d\.\d$/.test(version)) problems.push(`version ${version} breaks the X.Y.Z scheme (minor/patch <= 9)`)
  if (tag && tag !== `v${version}`) problems.push(`tag ${tag} does not match package.json ${version}`)
  for (const [field, value] of [["version", lock.version], ['packages[""].version', lock.packages?.[""]?.version]]) {
    if (value !== version) problems.push(`package-lock.json ${field} is ${value}, expected ${version}`)
  }
  const first = changelog.match(/\bversion:\s*"([^"]+)"/)?.[1]
  if (first !== version) problems.push(`first changelog entry is ${first}, expected ${version}`)
  else if (!parseChangelogEntry(changelog, version)?.items?.length) problems.push(`changelog entry ${version} has no items`)
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8")
  const problems = releaseProblems({
    pkg: JSON.parse(read("package.json")),
    lock: JSON.parse(read("package-lock.json")),
    changelog: read("src/data/changelog.ts"),
    tag: process.argv[2],
  })
  for (const problem of problems) console.error(`release check: ${problem}`)
  if (problems.length) process.exit(1)
  console.log("release check: ok")
  // Warning only: feat/fix newer than the last changelog edit may be missing from the notes.
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
    const since = git("log", "-1", "--format=%H", "--", "src/data/changelog.ts")
    const later = git("log", "--format=%h %s", `${since}..HEAD`).split("\n").filter((l) => /^\S+ (feat|fix)\b/.test(l))
    for (const line of later) console.warn(`release check: warning, not in the changelog yet? ${line}`)
  } catch {}
}
