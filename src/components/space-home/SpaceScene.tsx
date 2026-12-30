"use client"

import { useEffect, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { PosterCarousel, shuffle } from "@/components/PosterCarousel"
import { MotionPauseButton, useMotionPaused } from "@/components/MotionPauseButton"
import wall from "@/data/poster-wall.json"

/**
 * Scena comune dell'ingresso e del link diretto (piano space-home, tappa 1):
 * pannello comandi + palco con poster grande, parete di poster dietro.
 * Copre tutta la finestra (portal su body) e rende `inert` l'app dietro.
 * La parete si muove solo nella variante `home`; nelle schermate con i
 * campi è ferma. Il poster grande alterna quelli già salvati della parete:
 * nessuna chiamata TMDB.
 */

const ROTATE_MS = 4000
/** Solo i verticali: gli orizzontali ingranditi si vedono male. */
const POSTERS = wall.filter((p) => !p.landscape)

/** Poster grande: a turno tutti i verticali della parete, in ordine casuale a
 *  ogni apertura (la scena si monta solo sul client: niente mismatch SSR). */
function RotatingPoster({ paused }: { paused: boolean }) {
  const [posters] = useState(() => shuffle(POSTERS))
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (paused) return
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)")
    const id = window.setInterval(() => {
      if (!document.hidden && !motion?.matches) setIndex((i) => (i + 1) % posters.length)
    }, ROTATE_MS)
    return () => window.clearInterval(id)
  }, [paused, posters.length])

  // Il prossimo è già in cache quando tocca a lui: niente lampo nel cambio.
  useEffect(() => {
    new Image().src = posters[(index + 1) % posters.length].src
  }, [index, posters])

  const { src } = posters[index]
  return (
    <div className="space-home-poster" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- poster statico decorativo */}
      <img key={src} src={src} alt="" decoding="async" />
    </div>
  )
}

export function SpaceScene({
  home = false,
  dialogLabel,
  children,
  footer,
}: {
  /** Ingresso: parete in movimento, a tutta pagina dietro al testo. */
  home?: boolean
  /** Nome del dialogo, per la pagina di sblocco che blocca l'app. */
  dialogLabel?: string
  children: ReactNode
  footer?: ReactNode
}) {
  const paused = useMotionPaused()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  // App dietro inerte e pagina ferma finché la scena è aperta.
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".app-shell")
    const wasInert = shell?.hasAttribute("inert")
    const overflow = document.body.style.overflow
    shell?.setAttribute("inert", "")
    document.body.style.overflow = "hidden"
    return () => {
      if (!wasInert) shell?.removeAttribute("inert")
      document.body.style.overflow = overflow
    }
  }, [])

  if (!mounted) return null
  return createPortal(
    <div
      className={`space-home${home ? " is-home" : ""}`}
      data-testid="space-home"
      role={dialogLabel ? "dialog" : undefined}
      aria-modal={dialogLabel ? true : undefined}
      aria-label={dialogLabel}
    >
      <section className="space-home-side">
        {!home && (
          <div className="space-home-top">
            <SpaceLogo />
          </div>
        )}
        <div className="space-home-body">
          <div className="space-home-in">{children}</div>
        </div>
        {footer}
      </section>
      <div className="space-home-stage">
        <div className="space-home-wall" aria-hidden="true">
          <PosterCarousel still={!home || paused} />
        </div>
        <RotatingPoster paused={paused} />
        <MotionPauseButton paused={paused} />
      </div>
    </div>,
    document.body,
  )
}

export function SpaceLogo() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- logo locale */}
      <img src="/pictorium.svg" alt="Pictorium" className="space-home-logo space-home-logo-dark" />
      {/* eslint-disable-next-line @next/next/no-img-element -- logo locale */}
      <img src="/pictorium-light.svg" alt="" className="space-home-logo space-home-logo-light" />
    </>
  )
}
