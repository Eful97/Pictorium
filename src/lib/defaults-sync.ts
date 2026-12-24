/**
 * Settings across devices.
 *
 * Local settings normally win over the server ones, so an old browser kept
 * showing (and could send back) values changed elsewhere. The last values seen
 * on the server are remembered per space: a local value that still equals them
 * was not edited here, so the server wins; a different one is an edit that
 * never reached the server and is kept.
 */
export type SyncFields = Record<string, unknown>
/** `"local"`: the local copy was restored on purpose, the server must not replace it. */
export type SyncBase = SyncFields | "local"

/** Catalog settings share one local copy between spaces: their base also carries `space`. */
export const CATALOGS_SYNC_KEY = "pictorium_catalogs"

export const syncBaseKey = (storageKey: string) => `${storageKey}:serverBase`

export function readSyncBase(storageKey: string): SyncBase | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(syncBaseKey(storageKey)) ?? "null")
    if (parsed === "local") return "local"
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as SyncFields : null
  } catch {
    return null
  }
}

export function writeSyncBase(storageKey: string, base: SyncBase): void {
  try {
    localStorage.setItem(syncBaseKey(storageKey), JSON.stringify(base))
  } catch { /* localStorage not available */ }
}

/** Equal once saved; key order inside an object does not matter. */
export function sameValue(a: unknown, b: unknown): boolean {
  const stable = (value: unknown) => JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
      : v)
  return stable(a) === stable(b)
}

/** True when the local value was not edited here since the server last had it. */
export function isUnedited(key: string, local: unknown, base: SyncBase | null): boolean {
  if (base === "local") return false
  return base === null || !(key in base) || sameValue(base[key], local)
}

/**
 * Fields to take from the server instead of the local copy. `atStart` is the
 * local copy when the request left: a value changed meanwhile stays.
 */
export function fieldsFromServer(server: SyncFields, local: SyncFields, atStart: SyncFields, base: SyncBase | null): SyncFields {
  return Object.fromEntries(Object.entries(server).filter(([key, value]) =>
    !sameValue(local[key], value) && sameValue(local[key], atStart[key]) && isUnedited(key, local[key], base)))
}
