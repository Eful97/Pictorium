"use client"

import { useEffect, useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { fetchServerStatus } from "@/lib/guest-guard"
import { Choices, Row } from "@/components/settings/SettingsRows"
import { IMAGE_QUALITIES, THUMBNAIL_QUALITIES, type ImageQuality, type ThumbnailQuality } from "@/lib/image-quality"

export type ImageQualityTarget = "portrait" | "landscape" | "thumbnail"

const LABEL: Record<ThumbnailQuality, string> = {
  low: "ui.imageQualityLow",
  reduced: "ui.imageQualityReduced",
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
 * (istanza senza multi-user).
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

  const value: ThumbnailQuality = target === "thumbnail"
    ? ed.defaultImageQualityThumbnail
    : target === "landscape" ? ed.defaultImageQualityLandscape : ed.defaultImageQualityPortrait
  const options: readonly ThumbnailQuality[] = target === "thumbnail" ? THUMBNAIL_QUALITIES : IMAGE_QUALITIES
  const set = (q: ThumbnailQuality) => {
    if (target === "thumbnail") return ed.setDefaultImageQualityThumbnail(q)
    // I poster offrono solo IMAGE_QUALITIES.
    const poster = q as ImageQuality
    if (target === "landscape") ed.setDefaultImageQualityLandscape(poster)
    else ed.setDefaultImageQualityPortrait(poster)
  }
  const label = `${t("ui.imageQuality")} · ${t(TARGET_LABEL[target])}`

  return (
    <Row label={t("ui.imageQuality")}>
      <Choices label={label} options={options.map((q) => ({ id: q, name: t(LABEL[q]), active: value === q, onPick: () => set(q) }))} />
    </Row>
  )
}

/** Aggiunge `iq=` all'URL di anteprima (solo valori non di default). */
export function withPreviewImageQuality(url: string, quality: ImageQuality): string {
  if (!url || quality === "medium") return url
  return `${url}${url.includes("?") ? "&" : "?"}iq=${quality}`
}
