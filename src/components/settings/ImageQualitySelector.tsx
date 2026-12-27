"use client"

import { useEffect, useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { fetchServerStatus } from "@/lib/guest-guard"
import { Choices, Row } from "@/components/settings/SettingsRows"
import { IMAGE_QUALITIES, type ImageQuality } from "@/lib/image-quality"

export type ImageQualityTarget = "portrait" | "landscape" | "thumbnail"

const LABEL: Record<ImageQuality, string> = {
  low: "ui.imageQualityLow",
  medium: "ui.imageQualityMedium",
  high: "ui.imageQualityHigh",
}

const TARGET_LABEL: Record<ImageQualityTarget, string> = {
  portrait: "ui.imageQualityPortrait",
  landscape: "ui.imageQualityLandscape",
  thumbnail: "ui.imageQualityThumbnail",
}

/**
 * Qualità di compressione della forma mostrata in anteprima (verticale,
 * orizzontale o miniatura). Visibile solo se `/api/status` abilita l'opzione
 * (istanza privata + PICTORIUM_IMAGE_QUALITY_OPTION=1).
 */
export function ImageQualitySelector({ target }: { target: ImageQualityTarget }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let live = true
    fetchServerStatus().then((s) => { if (live) setEnabled(s.imageQualityOption) }, () => {})
    return () => { live = false }
  }, [])
  if (!enabled) return null

  const value = target === "thumbnail"
    ? ed.defaultImageQualityThumbnail
    : target === "landscape" ? ed.defaultImageQualityLandscape : ed.defaultImageQualityPortrait
  const set = target === "thumbnail"
    ? ed.setDefaultImageQualityThumbnail
    : target === "landscape" ? ed.setDefaultImageQualityLandscape : ed.setDefaultImageQualityPortrait
  const label = `${t("ui.imageQuality")} · ${t(TARGET_LABEL[target])}`

  return (
    <Row label={t("ui.imageQuality")}>
      <Choices label={label} options={IMAGE_QUALITIES.map((q) => ({ id: q, name: t(LABEL[q]), active: value === q, onPick: () => set(q) }))} />
    </Row>
  )
}

/** Aggiunge `iq=` all'URL di anteprima (solo valori non di default). */
export function withPreviewImageQuality(url: string, quality: ImageQuality): string {
  if (!url || quality === "medium") return url
  return `${url}${url.includes("?") ? "&" : "?"}iq=${quality}`
}
