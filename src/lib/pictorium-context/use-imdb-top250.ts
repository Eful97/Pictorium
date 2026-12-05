"use client"

import { useEffect, useRef, useState } from "react"

/**
 * IMDb Top 100 membership of the open title (the flag keeps the historical
 * `imdbTop250` name). Stale responses for a previous id are dropped.
 */
export function useImdbTop250(imdbIdInput: string | null | undefined): boolean {
  const [imdbTop250, setImdbTop250] = useState(false)
  // Auto-resolve IMDb Top 250 membership.
  // Guard di race: se imdbIdInput cambia mentre una fetch è in flight,
  // la risposta stale per l'id precedente NON deve sovrascrivere lo stato
  // corrente. fetchIdRef traccia quale id è quello "attivo"; l'AbortController
  // cancella fisicamente la richiesta precedente.
  const fetchIdRef = useRef<string | null>(null)
  // Absolute Cinema = rank 1..100 only (limit=100); the flag stays named
  // imdbTop250 for minimal diff (see imdb-top250.ts: Top100 eligibility).
  // Fail-closed positive evidence: only an explicit `inTop100: true` from
  // this limit=100 caller sets the badge — a missing field (unknown/error)
  // or a bare `inTop250` must never resurrect the Top250 badge here.
  useEffect(() => {
    const imdbId = imdbIdInput
    if (!imdbId) { fetchIdRef.current = null; setImdbTop250(false); return }
    fetchIdRef.current = imdbId
    const ac = new AbortController()
    fetch(`/api/imdb-top250?imdbId=${encodeURIComponent(imdbId)}&limit=100`, { signal: ac.signal })
      .then((r) => r.json())
      .then((d) => {
        if (fetchIdRef.current === imdbId) setImdbTop250(d.inTop100 === true)
      })
      .catch(() => {
        if (ac.signal.aborted || fetchIdRef.current !== imdbId) return
        setImdbTop250(false)
      })
    return () => { ac.abort(); if (fetchIdRef.current === imdbId) fetchIdRef.current = null }
  }, [imdbIdInput])
  return imdbTop250
}
