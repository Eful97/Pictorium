"use client"

import { useEffect, useState } from "react"
import { ChevronsDownUp, ChevronsUpDown } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

const STORAGE_KEY = "pictorium.previewCompact"

/** Phone only: small or large preview, one choice for settings and editor, kept in this browser. */
export function usePreviewCompact(compactByDefaultAt?: string) {
  const [preference, setPreference] = useState<boolean | null>(null)
  const [compactByDefault, setCompactByDefault] = useState(false)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      setPreference(saved === null ? null : saved === "1")
    } catch {
      // Storage blocked: use the default for this screen.
    }
  }, [])
  useEffect(() => {
    if (!compactByDefaultAt || typeof window.matchMedia !== "function") return
    const media = window.matchMedia(compactByDefaultAt)
    const sync = () => setCompactByDefault(media.matches)
    sync()
    media.addEventListener("change", sync)
    return () => media.removeEventListener("change", sync)
  }, [compactByDefaultAt])

  const compact = preference ?? compactByDefault
  const toggle = () => {
    const next = !compact
    setPreference(next)
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0")
    } catch {
      // Storage blocked: the choice lasts until the window closes.
    }
  }
  return [compact, toggle] as const
}

export function PreviewSizeButton({ compact, onToggle, className }: { compact: boolean; onToggle: () => void; className: string }) {
  const { t } = useT()
  const label = t(compact ? "ui.previewEnlarge" : "ui.previewShrink")
  const Icon = compact ? ChevronsUpDown : ChevronsDownUp
  return (
    <button type="button" data-testid="preview-size" aria-label={label} title={label} onClick={onToggle} className={className}>
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}
