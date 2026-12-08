import type { Mapping } from "@/lib/types"
import { upsert } from "@/lib/store"
import { normalizeRotationLanguage } from "@/lib/rotation-language"
import { createLogger } from "@/lib/logger"

export interface EffectiveRotationState {
  readonly availablePosters: readonly string[]
  readonly isRotating: boolean
}

export interface EffectiveBackdropRotationState {
  readonly availableBackdrops: readonly string[]
  readonly isRotating: boolean
}

function hasRotationLanguage(languages: Record<string, string> | null | undefined, path: string): boolean {
  return !!languages && Object.prototype.hasOwnProperty.call(languages, path)
}

/**
 * Portrait rotation pool after exclusions/language filtering.
 *
 * - Legacy mappings (no opt-in metadata) keep the historical "all
 *   cleanPosters" behavior, byte-identical: every path is treated as clean
 *   because the saved list never carried language posters before the opt-in.
 * - Opt-out (`rotationIncludeNonClean` not true): recorded non-clean paths
 *   (list or language map) are filtered out, never resurrected.
 * - Opt-in: the clean paths stay, plus ONLY the non-clean posters whose saved
 *   language matches `selectedLang` (case-insensitive primary subtag). Other
 *   languages and non-clean paths without language metadata stay inert.
 *   Absent/empty `selectedLang` = clean-only (fail-closed).
 */
function availablePosterRotationPaths(mapping: Mapping, selectedLang?: string | null): string[] {
  const excludedSet = new Set(mapping.excludedPosters || [])
  const includeMy = mapping.rotationIncludeNonClean === true
  const includeOriginal = mapping.rotationIncludeOriginal === true
  const nonCleanSet = new Set(mapping.rotationNonCleanPosters || [])
  const languages = mapping.rotationPosterLanguages
  const wantedLang = includeMy ? normalizeRotationLanguage(selectedLang) : null
  const originalLang = includeOriginal ? normalizeRotationLanguage(mapping.rotationOriginalLanguage) : null
  return (mapping.cleanPosters || []).filter((path) => {
    if (excludedSet.has(path)) return false
    const hasLang = hasRotationLanguage(languages, path)
    const knownLang = hasLang ? normalizeRotationLanguage(languages![path]) : null
    const isNonClean = nonCleanSet.has(path) || hasLang
    if (!includeMy && !includeOriginal) return !isNonClean
    if (!isNonClean) return true
    return knownLang !== null && (knownLang === wantedLang || knownLang === originalLang)
  })
}

/**
 * True when the CURRENT portrait base (or an explicitly requested `path`) is
 * a non-clean poster that entered the rotation through the explicit opt-in.
 * Such a base already has a baked-in title: the renderer must not compose the
 * logo image or the text wordmark on top. Manual non-clean selections (no
 * rotation metadata) keep the historical manual-logo behavior.
 *
 * When `selectedLang` is provided, a path with saved language metadata only
 * counts for its own language (never suppress a clean/other-language base);
 * a recorded non-clean path without a language code keeps the historic
 * suppression (it still has a baked title).
 */
export function isRotatedNonCleanPoster(
  mapping: Mapping | null,
  path?: string | null,
  selectedLang?: string | null,
): boolean {
  const includeMy = mapping?.rotationIncludeNonClean === true
  const includeOriginal = mapping?.rotationIncludeOriginal === true
  if (!mapping || (!includeMy && !includeOriginal)) return false
  const candidate = path ?? mapping.posterPath
  if (!candidate) return false
  const nonClean = mapping.rotationNonCleanPosters
  const hasLang = hasRotationLanguage(mapping.rotationPosterLanguages, candidate)
  const listed = Array.isArray(nonClean) && nonClean.includes(candidate)
  if (!listed && !hasLang) return false
  if (selectedLang == null || !hasLang) return true
  const known = normalizeRotationLanguage(mapping.rotationPosterLanguages![candidate])
  if (known === null) return false
  return (includeMy && known === normalizeRotationLanguage(selectedLang))
    || (includeOriginal && known === normalizeRotationLanguage(mapping.rotationOriginalLanguage))
}

/**
 * Effective portrait rotation state.
 *
 * `defaultEnabled` is the space default (`defaultAutoRotateClean`): it is the
 * fallback for titles WITHOUT an explicit per-title override (`autoRotateClean`
 * null/absent = inherit). An explicit `true`/`false` in the mapping always
 * wins, so saved titles keep their own choice (no migration). Omitting the
 * argument keeps the historical behavior (absent flag = off), byte-identical
 * for every existing caller/test.
 */
export function getEffectiveRotationState(
  mapping: Mapping | null,
  selectedLang?: string | null,
  defaultEnabled: boolean = false,
): EffectiveRotationState {
  const enabled = mapping?.autoRotateClean ?? defaultEnabled
  if (!enabled || !mapping?.cleanPosters || mapping.cleanPosters.length < 2) {
    return { availablePosters: [], isRotating: false }
  }

  const availablePosters = availablePosterRotationPaths(mapping, selectedLang)
  return {
    availablePosters,
    isRotating: availablePosters.length >= 2,
  }
}

/**
 * Stato di rotazione degli sfondi landscape (mirror dei poster verticali):
 * richiede autoRotateBackdrop + almeno 2 backdrop non esclusi.
 * `defaultEnabled` è il default di spazio: fallback per i titoli SENZA un
 * override per-titolo (`autoRotateBackdrop` null/assente = eredita), come il
 * portrait. Un `true`/`false` esplicito vince sempre; omettere l'argomento
 * mantiene il comportamento storico (eredità spenta).
 */
export function getEffectiveBackdropRotationState(
  mapping: Mapping | null,
  defaultEnabled: boolean = false,
): EffectiveBackdropRotationState {
  const enabled = mapping?.autoRotateBackdrop ?? defaultEnabled
  if (!enabled || !mapping?.cleanBackdrops || mapping.cleanBackdrops.length < 2) {
    return { availableBackdrops: [], isRotating: false }
  }

  const excludedSet = new Set(mapping.excludedBackdrops || [])
  const availableBackdrops = mapping.cleanBackdrops.filter((path) => !excludedSet.has(path))
  return {
    availableBackdrops,
    isRotating: availableBackdrops.length >= 2,
  }
}

// ---- Per-poster mutex for safe concurrent rotation ----

const rotationLocks = new Map<string, Promise<void>>()
const log = createLogger("rotation")

/** Attesa massima di un salvataggio prima di scrivere senza lock. */
export const SAVE_LOCK_WAIT_MS = 5000
/** Attesa massima di una rotazione (dentro il render): poi rinuncia. */
export const ROTATION_LOCK_WAIT_MS = 2000

/** Canonical per-title lock key shared by rotation and the save endpoints. */
export function rotationLockKey(mediaType: string, tmdbId: number, userId?: string | null): string {
  return `${userId ?? "global"}:${mediaType}:${tmdbId}`
}

/**
 * Acquire a per-id lock, run `fn`, then release.
 * Guarantees at most one rotation/save write per poster at a time.
 *
 * `timeoutMs` (optional) bounds the WAIT when the holder is stuck (e.g. a KV
 * write that never settles). On expiry `onTimeout` runs instead; by default it
 * is `fn` without the lock (a user save must not hang), logged. Rotation passes
 * a no-op: it can always retry on a later request.
 */
export async function withRotationLock<T>(
  key: string,
  fn: () => Promise<T>,
  timeoutMs?: number,
  onTimeout: () => Promise<T> = () => {
    log.warn("Rotation lock timeout, writing without lock", { key })
    return fn()
  },
): Promise<T> {
  const deadline = timeoutMs !== undefined ? Date.now() + timeoutMs : null
  while (true) {
    const existing = rotationLocks.get(key)
    if (!existing) {
      // No lock — create one
      let resolveLock: () => void = () => {}
      const lock = new Promise<void>((resolve) => { resolveLock = resolve })
      rotationLocks.set(key, lock)
      try {
        return await fn()
      } finally {
        rotationLocks.delete(key)
        resolveLock()
      }
    }
    if (deadline === null) {
      // Wait for the existing lock to finish, then retry
      await existing
      continue
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      // Holder stuck past the bound: never hang the caller.
      return await onTimeout()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), remaining) })
    const outcome = await Promise.race([existing.then(() => "released" as const), timeout])
    if (timer) clearTimeout(timer)
    if (outcome === "timeout") return await onTimeout()
  }
}

/**
 * Rotazione dovuta quando l'ultimo avanzamento cade in un bucket giorno
 * precedente (cut fisso 02:00 UTC, stesso dei poster dinamici): l'orario non
 * deriva più con l'ora della richiesta e una richiesta ripetuta/concorrente
 * nello stesso bucket è un no-op idempotente.
 */
function isRotationDue(lastUpdateIso: string | null | undefined, nowMs: number): boolean {
  const last = lastUpdateIso ? new Date(lastUpdateIso).getTime() : NaN
  if (!Number.isFinite(last)) return true
  return dynamicRotationBucket(last) < dynamicRotationBucket(nowMs)
}

/**
 * Check if a poster needs rotation, and atomically advance it.
 * Returns the updated mapping if rotation occurred, or null if no change needed.
 * The caller should replace their local mapping reference with the returned one.
 * `userId` scopes the re-read/write to the caller's namespace (null = global,
 * same default as the store); it is also part of the lock key so namespaces
 * never block each other.
 * `selectedLang` is the same "my language" value used to build the passed
 * state: the store re-read recomputes the pool with it, so a concurrent save
 * cannot rotate into another language's poster.
 */
export async function tryRotatePoster(
  mapping: Mapping,
  rotationState: EffectiveRotationState,
  userId?: string | null,
  selectedLang?: string | null,
): Promise<Mapping | null> {
  if (!rotationState.isRotating || rotationState.availablePosters.length < 2) {
    return null
  }
  // Pre-check sul mapping già letto: non dovuta → niente lock né rilettura.
  // Monotono: se questo snapshot non è dovuto, uno più recente non lo è.
  if (!isRotationDue(mapping.cleanPosterUpdatedAt, Date.now())) return null

  const key = rotationLockKey(mapping.mediaType, mapping.tmdbId, userId)
  return withRotationLock<Mapping | null>(key, async () => {
    // Re-read mapping from store to get the latest state
    const { getById } = await import("@/lib/store")
    const currentMapping = await getById(mapping.mediaType, mapping.tmdbId, userId ?? null, { fresh: true })
    if (!currentMapping) return null

    const now = Date.now()
    if (!isRotationDue(currentMapping.cleanPosterUpdatedAt, now)) return null

    // Recompute rotation state with current data
    const currentAvailable = availablePosterRotationPaths(currentMapping, selectedLang)
    if (currentAvailable.length < 2) return null

    // Copia: `getById` può restituire l'oggetto della cache in memoria. Mutarlo
    // prima della persist riuscita lascerebbe la cache sporca su scrittura
    // fallita (e renderebbe il "save perso" visibile anche in-process).
    const current = { ...currentMapping }

    // Ancora = posizione REALE del poster corrente (l'indice salvato può essere
    // sfasato da esclusioni/lingua/scelta manuale); fallback all'indice salvato.
    const posterIdx = current.posterPath ? currentAvailable.indexOf(current.posterPath) : -1
    const currentIdx = posterIdx >= 0 ? posterIdx : (current.cleanPosterIndex ?? -1)
    const newIndex = currentIdx < 0 ? 0 : (currentIdx + 1) % currentAvailable.length
    const newPosterPath = currentAvailable[newIndex]

    if (newPosterPath === current.posterPath) {
      // Pool degenerato (path duplicati): niente da ruotare, segna il giorno
      // senza toccare `updatedAt` (niente `mv`/cache invalidation a vuoto).
      current.cleanPosterUpdatedAt = new Date(now).toISOString()
      await upsert(current, userId ?? null, { keepUpdatedAt: true })
      return null
    }

    current.posterPath = newPosterPath
    current.cleanPosterIndex = newIndex
    current.cleanPosterUpdatedAt = new Date(now).toISOString()
    current.updatedAt = new Date(now).toISOString()
    await upsert(current, userId ?? null)
    return current
  }, ROTATION_LOCK_WAIT_MS, async () => null)
}

/**
 * Rotazione 24h dello sfondo landscape (mirror di tryRotatePoster): avanza
 * `backdropPath` tra i backdrop disponibili. Stessa riga mapping dei poster,
 * quindi stesso lock per-id (niente race tra le due rotazioni).
 * `userId` come sopra: namespace di re-read/write e parte della chiave lock.
 * Ritorna il mapping aggiornato o null se non serve ruotare.
 */
export async function tryRotateBackdrop(
  mapping: Mapping,
  rotationState: EffectiveBackdropRotationState,
  userId?: string | null,
): Promise<Mapping | null> {
  if (!rotationState.isRotating || rotationState.availableBackdrops.length < 2) {
    return null
  }
  // Pre-check (vedi tryRotatePoster): evita lock e rilettura quando non è dovuta.
  if (!isRotationDue(mapping.cleanBackdropUpdatedAt, Date.now())) return null

  const key = rotationLockKey(mapping.mediaType, mapping.tmdbId, userId)
  return withRotationLock<Mapping | null>(key, async () => {
    const { getById } = await import("@/lib/store")
    const currentMapping = await getById(mapping.mediaType, mapping.tmdbId, userId ?? null, { fresh: true })
    if (!currentMapping) return null

    const now = Date.now()
    if (!isRotationDue(currentMapping.cleanBackdropUpdatedAt, now)) return null

    // Copia: vedi tryRotatePoster (mai mutare la cache dello store).
    const current = { ...currentMapping }

    const excludedSet = new Set(current.excludedBackdrops || [])
    const currentAvailable = (current.cleanBackdrops || [])
      .filter((path) => !excludedSet.has(path))
    if (currentAvailable.length < 2) return null

    const backdropIdx = current.backdropPath ? currentAvailable.indexOf(current.backdropPath) : -1
    const currentIdx = backdropIdx >= 0 ? backdropIdx : (current.cleanBackdropIndex ?? -1)
    const newIndex = currentIdx < 0 ? 0 : (currentIdx + 1) % currentAvailable.length
    const newBackdropPath = currentAvailable[newIndex]

    if (newBackdropPath === current.backdropPath) {
      current.cleanBackdropUpdatedAt = new Date(now).toISOString()
      await upsert(current, userId ?? null, { keepUpdatedAt: true })
      return null
    }

    current.backdropPath = newBackdropPath
    current.cleanBackdropIndex = newIndex
    current.cleanBackdropUpdatedAt = new Date(now).toISOString()
    current.updatedAt = new Date(now).toISOString()
    await upsert(current, userId ?? null)
    return current
  }, ROTATION_LOCK_WAIT_MS, async () => null)
}

// ---------------------------------------------------------------------------
// Rotazione giornaliera dei poster dinamici (titoli NON salvati, solo clean).
// Senza store: l'indice deriva dal bucket giorno con cut alle 02:00 UTC —
// stesso input → stesso poster su tutte le istanze e su preview/finale
// (niente Math.random, che divergerebbe tra processi). La cache key del
// poster include il bucket (`:dd<bucket>`), quindi il cambio giorno invalida
// CDN e server senza alcuna write. Solo clean (`iso_639_1 === null`):
// pool con <2 candidati = niente rotazione (fallback storico invariato).
// ---------------------------------------------------------------------------

/** Cut giornaliero della rotazione dinamica (ora UTC, 0-23). */
export const DYNAMIC_ROTATION_CUT_HOUR_UTC = 2

const DYNAMIC_ROTATION_DAY_MS = 24 * 60 * 60 * 1000

/**
 * Bucket giorno con cut alle 02:00 UTC: giorni interi dal cut più recente.
 * Due timestamp nello stesso intervallo 02:00→02:00 danno lo stesso bucket.
 */
export function dynamicRotationBucket(nowMs: number = Date.now()): number {
  return Math.floor((nowMs - DYNAMIC_ROTATION_CUT_HOUR_UTC * 3_600_000) / DYNAMIC_ROTATION_DAY_MS)
}

/** Secondi al prossimo cut delle 02:00 UTC (TTL allineato, minimo 60s). */
export function secondsUntilDynamicRotationCut(nowMs: number = Date.now()): number {
  const cutMs = DYNAMIC_ROTATION_CUT_HOUR_UTC * 3_600_000
  const dayOffset = (((nowMs - cutMs) % DYNAMIC_ROTATION_DAY_MS) + DYNAMIC_ROTATION_DAY_MS) % DYNAMIC_ROTATION_DAY_MS
  return Math.max(60, Math.round((DYNAMIC_ROTATION_DAY_MS - dayOffset) / 1000))
}

/** Indice rotazionale nel pool: avanza di 1 a ogni bucket, senza store. */
export function rotationIndexFor(bucket: number, count: number): number {
  if (count <= 0) return 0
  return ((bucket % count) + count) % count
}

export interface DynamicRotationInput {
  readonly hasMapping: boolean
  readonly hasQueryPoster: boolean
  readonly isLandscape: boolean
  readonly portraitEnabled: boolean
  readonly backdropEnabled: boolean
  readonly nowMs?: number
}

/**
 * Bucket attivo per i poster dinamici, o null quando la rotazione non vale:
 * con mapping o scelta esplicita (`poster=`) comanda lo stato salvato.
 * Portrait → flag `autoRotateClean`, landscape → `defaultAutoRotateBackdrop`.
 */
export function getDynamicRotationBucket(input: DynamicRotationInput): number | null {
  if (input.hasMapping || input.hasQueryPoster) return null
  const enabled = input.isLandscape ? input.backdropEnabled : input.portraitEnabled
  if (!enabled) return null
  return dynamicRotationBucket(input.nowMs ?? Date.now())
}
