import { combineAbortSignals, raceWithAbort, signalAbortReason } from "./abort-signal"

/**
 * Inflight coalescing con controller POSSEDUTO (stesso schema di cinemeta.ts e
 * tmdb.ts). Il trasporto condiviso gira sul signal posseduto, mai su quello del
 * primo chiamante: se l'owner abortisce, i waiter ancora vivi non falliscono.
 * Ogni subscriber (owner incluso) gareggia col proprio signal + cap; il
 * posseduto è abortito solo quando resta senza subscriber (o al timeout
 * interno che `start` applica al trasporto). L'identità dell'entry impedisce a
 * un settle tardivo di cancellare una entry sostitutiva.
 */
export interface Flight<T> {
  promise: Promise<T>
  controller: AbortController
  subscribers: number
  settled: boolean
}

function release<T>(map: Map<string, Flight<T>>, key: string, entry: Flight<T>): void {
  entry.subscribers -= 1
  if (entry.subscribers <= 0 && !entry.settled) {
    try {
      entry.controller.abort(new DOMException("Aborted", "AbortError"))
    } catch { /* noop */ }
    if (map.get(key) === entry) map.delete(key)
  }
}

async function subscribe<T>(
  map: Map<string, Flight<T>>,
  key: string,
  entry: Flight<T>,
  signal: AbortSignal | undefined,
  capMs: number,
): Promise<T> {
  let released = false
  // Rilascio sincrono all'abort del chiamante: se è l'ultimo, il trasporto
  // posseduto risulta abortito subito (come la catena AbortSignal.any di prima).
  const onAbort = () => {
    if (released) return
    released = true
    release(map, key, entry)
  }
  signal?.addEventListener("abort", onAbort, { once: true })
  try {
    return await raceWithAbort(entry.promise, combineAbortSignals(signal, capMs))
  } finally {
    signal?.removeEventListener("abort", onAbort)
    onAbort()
  }
}

/**
 * Unisce (o avvia) il flight `key`. `start` riceve il signal posseduto e deve
 * usarlo (combinato col proprio timeout) come signal del trasporto.
 *
 * Invariante: il timer di `start` deve nascere in modo sincrono (nessun await
 * prima di combineAbortSignals) e il cap del subscriber non deve essere minore
 * del timeout del trasporto: un timeout vero scatta prima sul trasporto e
 * viene classificato come guasto del provider, non come cancellazione.
 */
export function joinFlight<T>(
  map: Map<string, Flight<T>>,
  key: string,
  signal: AbortSignal | undefined,
  capMs: number,
  start: (owned: AbortSignal) => Promise<T>,
): Promise<T> {
  const existing = map.get(key)
  if (existing) {
    if (!existing.controller.signal.aborted) {
      existing.subscribers += 1
      return subscribe(map, key, existing, signal, capMs)
    }
    // Entry condannata (owned già abortito): mai accodarsi, parte una fetch fresca.
    if (map.get(key) === existing) map.delete(key)
  }
  const controller = new AbortController()
  // Chiamante già cancellato: il trasporto viene comunque tentato ma parte abortito.
  if (signal?.aborted) controller.abort(signalAbortReason(signal))
  const entry: Flight<T> = { promise: undefined as unknown as Promise<T>, controller, subscribers: 1, settled: false }
  entry.promise = start(controller.signal).finally(() => {
    entry.settled = true
    if (map.get(key) === entry) map.delete(key)
  })
  // Con signal già abortito nessun subscriber aggancia la promise.
  entry.promise.catch(() => {})
  // Entry già condannata: non pubblicarla, altrimenti `map.has(key)` la
  // conterebbe come join vivo (es. salto dell'ammissione al breaker JW).
  if (!signal?.aborted) map.set(key, entry)
  return subscribe(map, key, entry, signal, capMs)
}
