// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import fsp from "node:fs/promises"
import path from "node:path"
import { DATA_DIR } from "@/lib/data-dir"
import {
  __resetMediaServerTokenCache,
  createMediaServerToken,
  getMediaServerTokenStatus,
  isMediaServerTokenFormat,
  resolveMediaServerToken,
  revokeMediaServerToken,
} from "@/lib/media-server-token"
import { createUser } from "@/lib/user-auth"
import { deleteUser } from "@/lib/user-activity"

beforeEach(() => {
  vi.stubEnv("PICTORIUM_MULTI_USER", "1")
  __resetMediaServerTokenCache()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("media server token (file store)", () => {
  it("creates an opaque token that resolves to its space", async () => {
    const { uuid } = await createUser()
    const { token, createdAt } = await createMediaServerToken(uuid)
    expect(isMediaServerTokenFormat(token)).toBe(true)
    expect(token).not.toContain(uuid)
    expect(token).not.toContain(uuid.replace(/-/g, ""))
    expect(await resolveMediaServerToken(token)).toBe(uuid)
    expect(await getMediaServerTokenStatus(uuid)).toEqual({ active: true, createdAt })
  })

  it("stores only the hash", async () => {
    const { uuid } = await createUser()
    const { token } = await createMediaServerToken(uuid)
    const files = [
      path.join(DATA_DIR, "media-server-tokens.json"),
      path.join(DATA_DIR, "users", uuid, "media-server-token.json"),
    ]
    for (const f of files) expect(await fsp.readFile(f, "utf-8")).not.toContain(token)
  })

  it("regenerating revokes the previous token, immediately in this process", async () => {
    const { uuid } = await createUser()
    const first = await createMediaServerToken(uuid)
    expect(await resolveMediaServerToken(first.token)).toBe(uuid)
    const second = await createMediaServerToken(uuid)
    expect(await resolveMediaServerToken(first.token)).toBeNull()
    expect(await resolveMediaServerToken(second.token)).toBe(uuid)
  })

  it("revoking stops the token and reports the status", async () => {
    const { uuid } = await createUser()
    const { token } = await createMediaServerToken(uuid)
    await resolveMediaServerToken(token)
    expect(await revokeMediaServerToken(uuid)).toBe(true)
    expect(await resolveMediaServerToken(token)).toBeNull()
    expect(await getMediaServerTokenStatus(uuid)).toEqual({ active: false, createdAt: null })
    expect(await revokeMediaServerToken(uuid)).toBe(false)
  })

  it("keeps spaces apart", async () => {
    const a = await createUser()
    const b = await createUser()
    const ta = await createMediaServerToken(a.uuid)
    const tb = await createMediaServerToken(b.uuid)
    await revokeMediaServerToken(a.uuid)
    expect(await resolveMediaServerToken(ta.token)).toBeNull()
    expect(await resolveMediaServerToken(tb.token)).toBe(b.uuid)
  })

  it("dies with its space", async () => {
    const { uuid } = await createUser()
    const { token } = await createMediaServerToken(uuid)
    await deleteUser(uuid)
    __resetMediaServerTokenCache()
    expect(await resolveMediaServerToken(token)).toBeNull()
  })

  it("rejects malformed and unknown tokens without a store hit", async () => {
    for (const bad of [null, undefined, "", "mst_", "mst_short", `mst_${"A".repeat(42)}!`, `x${"A".repeat(46)}`]) {
      expect(await resolveMediaServerToken(bad)).toBeNull()
    }
    expect(await resolveMediaServerToken(`mst_${"A".repeat(43)}`)).toBeNull()
  })
})
