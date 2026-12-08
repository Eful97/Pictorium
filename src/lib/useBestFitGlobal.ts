"use client"

import { useEffect, useState } from "react"
import { userFetch } from "./http"
import type { BestFitGlobal } from "./best-fit-policy"

/**
 * Stato d'istanza del best-fit (`PICTORIUM_BEST_FIT_ENABLED`) visto dal client.
 *
 * Serve per la parità WYSIWYG: con l'env a `on`/`off` il SERVER decide, e
 * l'editor che seguisse solo il toggle utente mostrerebbe una preview diversa
 * dal poster servito. Il flag arriva da `GET /api/defaults` (pubblico, solo
 * `"on" | "off" | "auto"`), una volta per caricamento pagina e condiviso da
 * tutti i consumer (module-level cache).
 */
let cached: BestFitGlobal | null = null
let inflight: Promise<BestFitGlobal | null> | null = null

function loadBestFitGlobal(): Promise<BestFitGlobal | null> {
  if (cached !== null) return Promise.resolve(cached)
  if (inflight) return inflight
  inflight = userFetch("/api/defaults")
    .then((r) => (r.ok ? r.json() : null))
    .then((data: unknown): BestFitGlobal | null => {
      const raw = (data as { bestFitGlobal?: unknown } | null)?.bestFitGlobal
      const value = raw === "on" || raw === "off" || raw === "auto" ? raw : null
      if (value !== null) cached = value
      return value
    })
    .catch(() => null)
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** `null` finché il flag non è noto (il chiamante tratta `null` come "auto"). */
export function useBestFitGlobal(): BestFitGlobal | null {
  const [value, setValue] = useState<BestFitGlobal | null>(cached)
  useEffect(() => {
    if (cached !== null) return
    let alive = true
    loadBestFitGlobal().then((v) => {
      if (alive && v !== null) setValue(v)
    })
    return () => {
      alive = false
    }
  }, [])
  return value
}

/** Reset della cache module-level (solo test). */
export function __resetBestFitGlobalForTest(): void {
  cached = null
  inflight = null
}
