import { describe, expect, it } from "vitest"
import { redactUrlForLog } from "@/lib/safe-remote-fetch"

describe("redactUrlForLog", () => {
  it.each([
    "key", "api_key", "apikey", "apiKey", "API_KEY", "x-api-key", "mdblist_key", "tvdb_key",
    "token", "access_token", "accessToken", "user_token", "sig", "signature", "client_secret", "password", "pin", "auth",
  ])("hides the value of %s", (name) => {
    const out = redactUrlForLog(`https://a.example/?q=dune&${name}=s3cr3t`)
    expect(out).not.toContain("s3cr3t")
    expect(out).toContain("REDACTED")
    expect(out).toContain("q=dune")
  })

  it("hides every value of a repeated param", () => {
    const out = redactUrlForLog("https://a.example/?token=one1&token=two2")
    expect(out).not.toMatch(/one1|two2/)
  })

  it.each(["keyword", "keywords", "monkey", "page", "design", "author", "pinned"])("keeps %s readable", (name) => {
    expect(redactUrlForLog(`https://a.example/?${name}=visible`)).toContain(`${name}=visible`)
  })

  it("never logs the path or the URL credentials", () => {
    const out = redactUrlForLog("https://user:pw123@a.example/cfg-secret/manifest.json")
    expect(out).toMatch(/^https:\/\/a\.example\/\[path:[0-9a-f]{8}\]$/)
  })
})
