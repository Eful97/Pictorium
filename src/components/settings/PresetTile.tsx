"use client"

import { useEffect, useState, type ReactNode } from "react"
import { TILE, TILE_FACE, tileRing, tileText } from "@/components/settings/StyleGallery"
import { useAuthenticatedPreviewUrl } from "@/lib/useAuthenticatedPreview"
import type { VisualPresetShape } from "@/lib/visual-presets"

/**
 * Real preset thumbnail, loaded with the preview credentials when the URL
 * needs them (a plain `<img>` cannot send headers, so shared instances
 * downgraded the request and the demo badges disappeared). One hook per
 * rendered card: it cannot run inside the presets map.
 *
 * Il fetch autenticato parte solo quando la card si avvicina alla finestra:
 * `loading="lazy"` non basta, perché il poster viene chiesto prima che l'<img>
 * esista.
 */
export function PresetThumbnail({ url, className = "h-full w-full object-contain", glowClassName }: {
  url: string
  className?: string
  /** When set, a second copy of the same image is drawn behind it (ambient glow). */
  glowClassName?: string
}) {
  const [frame, setFrame] = useState<HTMLSpanElement | null>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined")
  useEffect(() => {
    if (seen || !frame) return
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      setSeen(true)
      io.disconnect()
    }, { rootMargin: "200px" })
    io.observe(frame)
    return () => io.disconnect()
  }, [seen, frame])
  const src = useAuthenticatedPreviewUrl(seen ? url : null)
  if (!src) return <span ref={setFrame} className="block h-full w-full" />
  const image = (classes: string) => (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={src} alt="" aria-hidden="true" loading="lazy" onError={(e) => e.currentTarget.classList.add("opacity-0")} className={classes} />
  )
  return <>{glowClassName && image(glowClassName)}{image(className)}</>
}

/** Grid of preset tiles for one format. */
export const presetGrid = (shape: VisualPresetShape) =>
  shape === "landscape"
    ? "grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-3"
    : "grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-3 md:grid-cols-6"

/** One preset of the preset page: its poster, name below. */
export function PresetTile({ testId, name, sub, url, shape, active = false, disabled, onPick }: {
  testId: string
  name: string
  sub?: ReactNode
  url: string | null
  shape: VisualPresetShape
  active?: boolean
  disabled?: boolean
  onPick: () => void
}) {
  return (
    <button type="button" data-testid={testId} title={name} aria-pressed={active} disabled={disabled} onClick={onPick} className={`${TILE} ${tileText(active)} w-full disabled:opacity-50`}>
      <span aria-hidden="true" className={`${TILE_FACE} bg-surface2 ${shape === "landscape" ? "aspect-video" : "aspect-[2/3]"} ${tileRing(active)}`}>
        {url && <PresetThumbnail url={url} />}
      </span>
      <span className="line-clamp-2 leading-snug wrap-anywhere">{name}</span>
      {sub}
    </button>
  )
}
