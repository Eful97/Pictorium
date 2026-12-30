"use client"

import { useSyncExternalStore } from "react"
import { Pause, Play } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

const STORAGE_KEY = "pictorium_home_motion_off"
const CHANGE_EVENT = "pictorium-motion-pause-change"
let sessionPaused = false

function getPaused() {
  try { return window.localStorage.getItem(STORAGE_KEY) === "1" } catch { return sessionPaused }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener("storage", onChange)
  }
}

export function useMotionPaused() {
  return useSyncExternalStore(subscribe, getPaused, () => false)
}

export function MotionPauseButton({ paused }: { paused: boolean }) {
  const { t } = useT()
  const label = t("ui.pauseAnimations")
  const toggle = () => {
    sessionPaused = !getPaused()
    try { window.localStorage.setItem(STORAGE_KEY, sessionPaused ? "1" : "0") } catch { /* Use the session value. */ }
    window.dispatchEvent(new Event(CHANGE_EVENT))
  }

  return (
    <button type="button" className="home-motion-toggle" aria-pressed={paused}
      aria-label={label} title={label} onClick={toggle}>
      {paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
    </button>
  )
}
