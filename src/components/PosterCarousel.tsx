"use client"

import { useEffect, useMemo, useRef } from "react"
import wall from "@/data/poster-wall.json"

/** Colonne della poster wall full-bleed (su schermi stretti le esterne escono
 *  dal bordo sfumato). */
const WALL_COLS = 10
/** Poster per colonna (la lista è poi duplicata per il loop CSS). */
const PER_COL = 7
/** Passo tra le righe sul pool: coprimo con la lunghezza del pool (30) e ≥ 7,
 *  così nessuna colonna ripete un poster. */
const ROW_STEP = 11

/** Fisher–Yates: copia mescolata deterministica solo per test (Math.random stub). */
export function shuffle<T>(arr: readonly T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Poster wall decorativa della home (fondale dell'hero, dietro la copy): colonne inclinate che scorrono in CSS,
 *  nessuna interazione. Le immagini sono poster Pictorium PREGENERATI
 *  (`scripts/generate-poster-wall.mjs` → public/poster-wall + manifest): zero
 *  render live, che a cache fredda rallentavano i poster Stremio. */
export function PosterCarousel({
  still = false,
  className,
}: {
  /** Parete ferma: niente moto (schermate con campi, animazioni ridotte). */
  still?: boolean
  className?: string
} = {}) {
  const rootRef = useRef<HTMLDivElement>(null)

  // Le 10 colonne animano ~140 immagini all'infinito: in pausa quando il
  // fondale esce dal viewport o la tab è nascosta (nessun lavoro di compositing
  // inutile). Il CSS legge data-paused; senza IntersectionObserver resta in moto.
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    let visible = true
    const apply = () => {
      el.dataset.paused = still || !visible || document.hidden ? "true" : "false"
    }
    const io =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => {
            visible = entries[entries.length - 1]?.isIntersecting ?? true
            apply()
          })
        : null
    io?.observe(el)
    document.addEventListener("visibilitychange", apply)
    // Riflettore: il CSS illumina il muro attorno a --mx/--my (solo mouse).
    const spot = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || el.dataset.paused === "true") return
      const r = el.getBoundingClientRect()
      el.style.setProperty("--mx", `${Math.round(e.clientX - r.left)}px`)
      el.style.setProperty("--my", `${Math.round(e.clientY - r.top)}px`)
    }
    window.addEventListener("pointermove", spot, { passive: true })
    return () => {
      window.removeEventListener("pointermove", spot)
      io?.disconnect()
      document.removeEventListener("visibilitychange", apply)
    }
  }, [still])

  // Mescolati a ogni mount e distribuiti sulle colonne.
  const columns = useMemo(() => {
    const pool = shuffle(wall)
    return Array.from({ length: WALL_COLS }, (_, c) =>
      Array.from({ length: PER_COL }, (_, k) => pool[(c * PER_COL + k * ROW_STEP) % pool.length]),
    )
  }, [])

  return (
    <div ref={rootRef} className={`home-stage-wall${className ? ` ${className}` : ""}`} data-still={still || undefined} aria-hidden="true">
      <div className="poster-wall" aria-hidden="true">
        <div className="poster-wall-tilt">
          {columns.map((tiles, c) => (
            <div key={c} className="poster-wall-col">
              {/* Lista duplicata: il loop CSS trasla di -50% senza salti. */}
              {[...tiles, ...tiles].map((tile, i) => (
                <div key={i} className={`poster-wall-card${tile.landscape ? " is-landscape" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- poster statico decorativo */}
                  <img src={tile.src} alt="" loading="lazy" decoding="async" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
