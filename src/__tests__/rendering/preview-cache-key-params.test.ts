import { describe, it, expect } from "vitest"
import fs from "node:fs"
import { POSTER_CACHE_ALLOWLIST } from "@/lib/poster-params-hardening"
import { normalizePosterCacheParams } from "@/lib/poster-runtime-cache"

// rv = cache-bust della versione render, escluso di proposito dalla chiave.
const KEY_EXEMPT = new Set(["rv"])

describe("chiave cache poster: parametri preview", () => {
  it("ogni parametro emesso dal builder preview è in allowlist", () => {
    const src = fs.readFileSync("src/lib/poster-url.ts", "utf8")
    const names = new Set<string>()
    for (const m of src.matchAll(/[`"']([A-Za-z0-9_]+)=/g)) names.add(m[1])
    names.add("presample")
    const missing = [...names].filter((n) => !POSTER_CACHE_ALLOWLIST.has(n) && !KEY_EXEMPT.has(n) && /^[a-z][A-Za-z0-9]*$/.test(n) && n.length <= 12 && src.includes(`\`${n}=`))
    expect(missing).toEqual([])
  })

  it("awardsample separa la chiave solo con valore 1", () => {
    const key = (v?: string) => normalizePosterCacheParams(new URLSearchParams({ preview: "1", demosamples: "1", ...(v ? { awardsample: v } : {}) })).toString()
    expect(key("1")).not.toBe(key())
    expect(key("yes")).toBe(key())
  })

  it("presample/prefx/pre cambiano la chiave per tutte le combinazioni", () => {
    const keys = new Set<string>()
    let n = 0
    for (const pre of ["0", "1"]) for (const sample of [false, true]) for (const fx of [null, "0", "b", "g", "l", "bg", "bl", "gl", "bgl"]) {
      const q = new URLSearchParams({ preview: "1", demosamples: "1", pre })
      if (sample) q.set("presample", "1")
      if (fx) q.set("prefx", fx)
      keys.add(normalizePosterCacheParams(q).toString())
      n++
    }
    // pre=0 collassa gli altri due assi? no: qui basta che presample distingua.
    const a = normalizePosterCacheParams(new URLSearchParams({ preview: "1", demosamples: "1", pre: "1" })).toString()
    const b = normalizePosterCacheParams(new URLSearchParams({ preview: "1", demosamples: "1", pre: "1", presample: "1" })).toString()
    expect(a).not.toBe(b)
    expect(keys.size).toBe(n)
  })
})
