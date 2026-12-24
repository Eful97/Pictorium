import fsp from "node:fs/promises"
import path from "node:path"
import { DATA_DIR } from "@/lib/data-dir"
import { createLogger } from "@/lib/logger"

const log = createLogger("storage")

/**
 * The storage backend answered with an error (outage, timeout, corrupt file):
 * the saved value is UNKNOWN, which is not the same as absent. Every
 * read-modify-write must stop here, or it would overwrite data it never saw.
 */
export class StorageReadError extends Error {
  constructor(what: string, cause?: unknown) {
    super(`Saved ${what} cannot be read right now: nothing was changed, try again later`, { cause })
    this.name = "StorageReadError"
  }
}

export function storageUnavailableResponse(): Response {
  return Response.json(
    { error: "Storage unavailable: nothing was changed, try again later", code: "storage_unavailable" },
    { status: 503, headers: { "Retry-After": "5" } },
  )
}

/**
 * For writers whose file read failed. Unparsable content (no errno: JSON or
 * shape error) will never heal by itself: the file is moved to
 * `<file>.corrupt-<ms>` for manual recovery and the caller may start afresh.
 * Any real I/O error throws: the data may well be intact.
 */
export async function setAsideCorruptFile(file: string, what: string, error: unknown): Promise<void> {
  if (!(error instanceof Error) || "code" in error) throw new StorageReadError(what, error)
  // Per-user paths carry a request id (already validated by the callers): never
  // rename anything outside the data folder.
  const source = path.resolve(file)
  if (!source.startsWith(path.resolve(DATA_DIR) + path.sep)) throw new StorageReadError(what, error)
  const backup = `${source}.corrupt-${Date.now()}`
  try {
    await fsp.rename(source, backup)
  } catch (e) {
    throw new StorageReadError(what, e)
  }
  log.error(`Corrupt file moved aside, starting from empty ${what}`, { backup })
}
