"use client"

import { useEffect, useState } from "react"
import { ChevronsDownUp, ChevronsUpDown } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

const STORAGE_KEY = "pictorium.previewCompact"

/** Phone only: small or large preview, one choice for settings and editor, kept in this browser. */
export function usePreviewCompact() {
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    try {
      setCompact(localStorage.getItem(STORAGE_KEY) === "1")
    } catch {
      // Storage blocked: large preview.
    }
  }, [])
  const toggle = () => {
    const next = !compact
    setCompact(next)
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
