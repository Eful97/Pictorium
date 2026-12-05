import { beforeEach, describe, expect, it, vi } from "vitest"

const http = vi.fn()
vi.mock("@/lib/http", () => ({ http: (...a: unknown[]) => http(...a) }))
vi.mock("@/lib/gradient-presets", () => ({ addCustomGradientPreset: vi.fn(() => ({ id: "g" })) }))

import {
  effectivePresets,
  enqueuePresetOp,
  flushPresetOps,
  newPresetTempId,
  type PresetOp,
} from "@/lib/preset-staging"
import type { VisualPreset, VisualPresetValues } from "@/lib/visual-presets"

const values = {} as VisualPresetValues
const server = [{ id: "11111111-1111-4111-8111-111111111111", name: "A", shape: "portrait", values }] as VisualPreset[]

describe("preset staging queue", () => {
  beforeEach(() => http.mockReset())

  it("create → rename → delete of a pending preset cancels out", () => {
    const tempId = newPresetTempId()
    let ops: PresetOp[] = []
    ops = enqueuePresetOp(ops, { kind: "create", tempId, name: "N", shape: "portrait", values })
    ops = enqueuePresetOp(ops, { kind: "update", id: tempId, name: "N2", shape: "portrait", values })
    expect(ops).toHaveLength(1)
    expect(effectivePresets(server, ops, "portrait").map((p) => p.name)).toEqual(["A", "N2"])
    ops = enqueuePresetOp(ops, { kind: "delete", id: tempId, shape: "portrait" })
    expect(ops).toEqual([])
  })

  it("delete of a saved preset supersedes its updates and hides it", () => {
    let ops: PresetOp[] = []
    ops = enqueuePresetOp(ops, { kind: "update", id: server[0].id, name: "B", shape: "portrait", values })
    ops = enqueuePresetOp(ops, { kind: "delete", id: server[0].id, shape: "portrait" })
    expect(ops.map((o) => o.kind)).toEqual(["delete"])
    expect(effectivePresets(server, ops, "portrait")).toEqual([])
    expect(effectivePresets(server, ops, "landscape")).toHaveLength(1)
  })

  it("flush sends ops in order and stops at the first failure keeping the rest", async () => {
    http.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("x"))
    const ops: PresetOp[] = [
      { kind: "create", tempId: "pending:1", name: "N", shape: "portrait", values },
      { kind: "delete", id: server[0].id, shape: "portrait" },
      { kind: "unpublish", id: "s1" },
    ]
    const res = await flushPresetOps(ops)
    expect(res.ok).toBe(false)
    expect(res.remaining.map((o) => o.kind)).toEqual(["delete", "unpublish"])
    expect(JSON.parse(http.mock.calls[0][1].body)).toMatchObject({ mode: "create", name: "N" })
  })

  it("flush succeeds with an empty remainder", async () => {
    http.mockResolvedValue({})
    const res = await flushPresetOps([{ kind: "unpublish", id: "s1" }])
    expect(res).toEqual({ ok: true, remaining: [] })
  })
})
