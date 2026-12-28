#!/usr/bin/env node
/**
 * Starts the built app and checks that every page allows all of its own
 * inline scripts: a missing hash or nonce would leave the page blank. The e2e
 * suite cannot see this, because it runs `next dev`, where they stay allowed.
 *
 * Usage: node scripts/check-csp.mjs   (after `npm run build`)
 */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const PAGES = ["/", "/configure", "/status", "/u/csp-check/configure", "/c/csp-check/configure"]
const port = process.env.PORT || "41799"
const base = `http://127.0.0.1:${port}`
const dataDir = mkdtempSync(path.join(tmpdir(), "pictorium-csp-"))

const server = spawn(process.execPath, [path.join(".next", "standalone", "server.js")], {
  env: { ...process.env, PORT: port, HOSTNAME: "127.0.0.1", PICTORIUM_DATA_DIR: dataDir, PICTORIUM_IMDB_DATASETS_URL: "off" },
  stdio: ["ignore", "ignore", "inherit"],
})

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error("The server stopped before answering")
    if (await fetch(`${base}/api/live`).then((r) => r.ok, () => false)) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error("The server did not answer within 30 seconds")
}

/** Problems of one page; an empty list means every inline script can run. */
async function checkPage(page) {
  const res = await fetch(base + page)
  if (!res.ok) return [`HTTP ${res.status}`]
  const policy = res.headers.get("content-security-policy") ?? ""
  const scriptSrc = policy.split(";").find((d) => d.trim().startsWith("script-src")) ?? ""
  const problems = []
  if (!scriptSrc) problems.push("no script-src")
  if (scriptSrc.includes("'unsafe-inline'")) problems.push("inline scripts are not restricted")
  const scripts = [...(await res.text()).matchAll(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g)]
  if (scripts.length === 0) problems.push("no inline script found")
  for (const [, attrs, code] of scripts) {
    const nonce = /\snonce="([^"]+)"/.exec(attrs)?.[1]
    const hash = createHash("sha256").update(code).digest("base64")
    if (nonce && scriptSrc.includes(`'nonce-${nonce}'`)) continue
    if (!scriptSrc.includes(`'sha256-${hash}'`)) problems.push(`blocked script: ${code.slice(0, 60)}`)
  }
  console.log(`${problems.length ? "FAIL" : "ok  "} ${page} (${scripts.length} inline scripts, header ${policy.length} bytes)`)
  return problems
}

let failed = false
try {
  await waitForServer()
  for (const page of PAGES) {
    for (const problem of await checkPage(page)) {
      failed = true
      console.error(`  ${page}: ${problem}`)
    }
  }
} catch (e) {
  failed = true
  console.error(e instanceof Error ? e.message : e)
} finally {
  if (server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve))
    server.kill()
    await stopped
  }
  rmSync(dataDir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
