"use client"

import { useState, useEffect } from "react"
import { usePSelector } from "@/lib/context"
import { userFetch } from "@/lib/http"

export function useTvdbId() {
  const selected = usePSelector((v) => v.selected)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const tvdbApiKey = usePSelector((v) => v.tvdbApiKey)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  // Chiave TVDB effettiva = device oppure namespace (risolta dal server via ?u=).
  const hasTvdbKey = !!tvdbApiKey || !!serverKeyStatus?.tvdb
  const [tvdbId, setTvdbId] = useState<number | null>(null)

  // TVDB id per i dettagli titolo (usa TMDB external_ids via seasonTypes route con tmdbKey)
  // Campi primitivi estratti per il deps array: l'oggetto `selected` cambia
  // identità a ogni update del parent anche quando i campi rilevanti non
  // cambiano — dipendere dall'oggetto rifarebbe il fetch TVDB a ogni render.
  const selectedId = selected?.id
  const selectedImdbId = selected?.imdb_id
  const selectedMediaType = selected?.media_type
  useEffect(() => {
    if (selectedMediaType !== "tv" || !hasTvdbKey) {
      setTvdbId(null)
      return
    }
    let active = true
    const candidates = [selectedImdbId, String(selectedId)].filter(Boolean) as string[]
    const fetchTvdbId = async (cid: string) => {
      try {
        const sp = new URLSearchParams()
        if (tvdbApiKey) sp.set("tvdb_key", tvdbApiKey)
        if (tmdbKey) sp.set("tmdb_key", tmdbKey)
        const query = sp.toString() ? `?${sp.toString()}` : ""
        const headers: Record<string, string> = {}
        if (tvdbApiKey) headers["x-tvdb-key"] = tvdbApiKey
        if (tmdbKey) headers["x-tmdb-key"] = tmdbKey
        const res = await userFetch(`/api/tvdb/${encodeURIComponent(cid)}/seasonTypes${query}`, {
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        })
        const d = await res.json().catch(() => ({}))
        if (d?.tvdbId && Number.isFinite(d.tvdbId)) return d.tvdbId as number
        // fallback: se non c'è tvdbId ma ci sono results, prova a inferire da cache? altrimenti null
        return null
      } catch { return null }
    }
    ;(async () => {
      for (const cid of candidates) {
        const id = await fetchTvdbId(cid)
        if (active && id) { setTvdbId(id); return }
      }
      if (active) setTvdbId(null)
    })()
    return () => { active = false }
  }, [selectedId, selectedImdbId, selectedMediaType, hasTvdbKey, tvdbApiKey, tmdbKey])

  return tvdbId
}
