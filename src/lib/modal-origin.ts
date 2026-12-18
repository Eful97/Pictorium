import type { CSSProperties } from "react"

/**
 * Origine dell'animazione dei dialog: i pulsanti con `data-modal-origin`
 * registrano il proprio centro; SOLO il dialog che si apre subito dopo (stesso
 * gesto) nasce e rientra da lì, via variabili CSS sul suo pannello (--modal-dx/
 * dy/s, vedi globals.css). Il dialog consuma l'origine al mount: i dialog
 * annidati aperti dopo (es. zoom anteprima dentro le Impostazioni) restano
 * centrati con la dissolvenza standard.
 */
interface Origin { dx: number; dy: number; at: number }

// Margine per il caricamento del chunk dinamico (Impostazioni) dopo il clic.
const FRESH_MS = 3000
let origin: Origin | null = null

export function initModalOrigin(): () => void {
  const onClick = (e: MouseEvent) => {
    const target = e.target
    if (!(target instanceof Element)) return
    const trigger = target.closest<HTMLElement>("[data-modal-origin]")
    if (!trigger) return
    const r = trigger.getBoundingClientRect()
    origin = {
      dx: Math.round(r.left + r.width / 2 - window.innerWidth / 2),
      dy: Math.round(r.top + r.height / 2 - window.innerHeight / 2),
      at: Date.now(),
    }
  }
  document.addEventListener("click", onClick, true)
  return () => { document.removeEventListener("click", onClick, true) }
}

/** Lettura pura (sicura in render/StrictMode): stile del pannello o undefined. */
export function readModalOrigin(): CSSProperties | undefined {
  if (!origin || Date.now() - origin.at > FRESH_MS) return undefined
  return { "--modal-dx": `${origin.dx}px`, "--modal-dy": `${origin.dy}px`, "--modal-s": "0.3" } as CSSProperties
}

/** Da chiamare in un effect al mount del dialog: l'origine vale una volta sola. */
export function consumeModalOrigin(): void {
  origin = null
}
