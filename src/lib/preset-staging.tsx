"use client"

import { createContext, useContext } from "react"
import { http } from "@/lib/http"
import { addCustomGradientPreset } from "@/lib/gradient-presets"
import type { VisualPreset, VisualPresetShape, VisualPresetValues } from "@/lib/visual-presets"

/**
 * Staged preset-library operations (Settings panel only). While the Settings
 * panel provides this context, personal-preset create/update/delete/import and
 * shared-gallery publish/unpublish are queued and applied only by the footer
 * Save; closing without saving drops them. Without a provider (any other
 * mount) the components keep the legacy immediate behavior.
 */
export type PresetOp =
  | { kind: "create"; tempId: string; name: string; shape: VisualPresetShape; values: VisualPresetValues }
  | { kind: "update"; id: string; name: string; shape: VisualPresetShape; values: VisualPresetValues }
  | { kind: "delete"; id: string; shape: VisualPresetShape }
  | { kind: "publish"; name: string; shape: VisualPresetShape; values: VisualPresetValues; authorName: string }
  | { kind: "unpublish"; id: string }
  | { kind: "gradient"; name: string; values: Parameters<typeof addCustomGradientPreset>[1] }

export interface PresetStaging {
  readonly ops: readonly PresetOp[]
  /** Bumped after a successful flush so lists reload from the server. */
  readonly refreshKey: number
  enqueue: (op: PresetOp) => void
}

export const PresetStagingContext = createContext<PresetStaging | null>(null)
export const usePresetStaging = (): PresetStaging | null => useContext(PresetStagingContext)

export const PRESET_TEMP_PREFIX = "pending:"
export const isPendingPresetId = (id: string): boolean => id.startsWith(PRESET_TEMP_PREFIX)

let tempCounter = 0
export const newPresetTempId = (): string => `${PRESET_TEMP_PREFIX}${Date.now().toString(36)}-${++tempCounter}`

/**
 * Queue reducer: edits to a not-yet-saved preset fold into its create op,
 * deleting a pending preset cancels it, and a delete supersedes earlier
 * updates of the same preset.
 */
export function enqueuePresetOp(ops: readonly PresetOp[], op: PresetOp): PresetOp[] {
  if (op.kind === "update" && isPendingPresetId(op.id)) {
    return ops.map((o) => (o.kind === "create" && o.tempId === op.id ? { ...o, name: op.name, values: op.values } : o))
  }
  if (op.kind === "delete") {
    if (isPendingPresetId(op.id)) return ops.filter((o) => !(o.kind === "create" && o.tempId === op.id))
    return [...ops.filter((o) => !(o.kind === "update" && o.id === op.id)), op]
  }
  if (op.kind === "update") {
    return [...ops.filter((o) => !(o.kind === "update" && o.id === op.id)), op]
  }
  return [...ops, op]
}

/** Server list + queued create/update/delete for one orientation. */
export function effectivePresets(base: readonly VisualPreset[], ops: readonly PresetOp[], shape: VisualPresetShape): VisualPreset[] {
  let list = [...base]
  for (const op of ops) {
    if (op.kind === "create" && op.shape === shape) {
      list.push({ id: op.tempId, name: op.name, shape, values: op.values } as VisualPreset)
    } else if (op.kind === "update" && op.shape === shape) {
      list = list.map((p) => (p.id === op.id ? { ...p, name: op.name, values: op.values } : p))
    } else if (op.kind === "delete" && op.shape === shape) {
      list = list.filter((p) => p.id !== op.id)
    }
  }
  return list
}

const personalEndpoint = "/api/defaults/presets"
const sharedEndpoint = "/api/defaults/presets/shared"

/**
 * Applies the queue in order through the existing endpoints. Stops at the first
 * failure and returns what is left (the failed op included) so Save can retry.
 */
export async function flushPresetOps(ops: readonly PresetOp[]): Promise<{ ok: boolean; remaining: PresetOp[] }> {
  const json = { "Content-Type": "application/json" }
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    try {
      if (op.kind === "create") {
        await http(personalEndpoint, { method: "POST", headers: json, body: JSON.stringify({ mode: "create", name: op.name, shape: op.shape, values: op.values }), retries: 0 })
      } else if (op.kind === "update") {
        await http(personalEndpoint, { method: "POST", headers: json, body: JSON.stringify({ mode: "update", id: op.id, name: op.name, shape: op.shape, values: op.values }), retries: 0 })
      } else if (op.kind === "delete") {
        await http(personalEndpoint, { method: "DELETE", headers: json, body: JSON.stringify({ id: op.id, shape: op.shape }), retries: 0 })
      } else if (op.kind === "publish") {
        await http(sharedEndpoint, { method: "POST", headers: json, body: JSON.stringify({ name: op.name, shape: op.shape, values: op.values, authorName: op.authorName }), retries: 0 })
      } else if (op.kind === "unpublish") {
        await http(sharedEndpoint, { method: "DELETE", headers: json, body: JSON.stringify({ id: op.id }), retries: 0 })
      } else if (!addCustomGradientPreset(op.name, op.values, { requirePersistence: true })) {
        throw new Error("gradient not persisted")
      }
    } catch {
      return { ok: false, remaining: ops.slice(i) }
    }
  }
  return { ok: true, remaining: [] }
}
