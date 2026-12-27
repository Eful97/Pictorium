import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// docker-compose.yml forwards `NAME=` from .env as an empty string: it must
// mean "not set", while an explicit 0 still means "once per process".
const SOURCES = [
  { name: "AV_SPECS", hours: 24, read: async () => (await vi.importActual<typeof import("@/lib/av-specs-remote")>("@/lib/av-specs-remote")).avSpecsRuntimeInfo() },
  { name: "AWARDS", hours: 24, read: async () => (await vi.importActual<typeof import("@/lib/awards-remote")>("@/lib/awards-remote")).awardsRuntimeInfo() },
  { name: "THEATRICAL", hours: 6, read: async () => (await vi.importActual<typeof import("@/lib/theatrical-remote")>("@/lib/theatrical-remote")).theatricalRuntimeInfo() },
  { name: "FILLER_OWN", hours: 24, read: async () => (await vi.importActual<typeof import("@/lib/anime-filler")>("@/lib/anime-filler")).ownFillerRuntimeInfo() },
]

describe.each(SOURCES)("PICTORIUM_$name_REFRESH_HOURS", ({ name, hours, read }) => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv(`PICTORIUM_${name}_URL`, "off")
  })
  afterEach(() => { vi.unstubAllEnvs() })

  it.each([["", hours], [" ", hours], ["0", 0], ["3", 3]])("%j", async (value, expected) => {
    vi.stubEnv(`PICTORIUM_${name}_REFRESH_HOURS`, value)
    expect((await read()).refreshHours).toBe(expected)
  })
})
