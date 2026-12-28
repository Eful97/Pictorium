"use client"

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { groupOf, groupStyleOptions, type StyleGroup } from "@/lib/badge-style-groups"
import { styleLabel } from "@/components/ui/BadgeStyleSelector"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { ChevronDown } from "lucide-react"
import { LINK_BUTTON } from "@/components/settings/SettingsRows"
import { familyMember } from "@/components/ui/style-family"

/** Width of the poster strip a variant tile stands for. */
export const STRIP = 380
/** Color that stands for the one taken from each poster. */
export const SAMPLE_ACCENT = "#c2532d"
/** No drawing but the full-width ones reaches the edges of the strip: the tile leaves them out. */
const TILE_CROP = 0.9

export const TILE = `group min-w-0 self-start cursor-pointer text-start text-[13px] focus-visible:outline-none`
export const tileText = (active: boolean) => (active ? "font-semibold text-foreground" : "text-muted hover:text-foreground")
export const TILE_FACE = "mb-1.5 flex justify-center overflow-hidden rounded-[10px] ring-offset-2 ring-offset-surface group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-accent-orange"
export const tileRing = (active: boolean) => (active ? "ring-2 ring-accent-orange" : "")

/** Edge of the poster a style is attached to. */
export type Dock = "top" | "bottom" | "end" | null

export interface StyleDrawing {
  readonly svg: string
  readonly w: number
}

/**
 * Badge drawn by the same builder the poster uses, inline so that it takes the
 * poster fonts. Ids are made unique: many drawings live on the same page.
 */
function inlineSvg(svg: string, scope: string): string {
  return svg
    .replace(/\bid="([^"]+)"/g, `id="${scope}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${scope}$1)`)
    .replace(/href="#([^"]+)"/g, `href="#${scope}$1"`)
    .replace(/font-family="(Inter|Barlow Condensed|Oswald)"/g, `font-family="'Poster $1', sans-serif"`)
}

/** Where the mark of a family sits, by the edge its style hangs from. */
const MARK_BOX: Record<Exclude<Dock, null> | "center", { tile: string; box: string; fit: string }> = {
  center: { tile: "items-center", box: "h-[30px] w-[60px]", fit: "xMidYMid meet" },
  top: { tile: "items-start", box: "h-[34px] w-[72px] max-w-full", fit: "xMidYMin meet" },
  bottom: { tile: "items-end", box: "h-[34px] w-[72px] max-w-full", fit: "xMidYMax meet" },
  end: { tile: "items-center !justify-end", box: "h-[48px] w-[60px]", fit: "xMaxYMid meet" },
}

/**
 * The drawing of a style cut to what it shows, so that every family fills the
 * same box whatever room its builder leaves around the badge.
 */
function FamilyMark({ drawing, dock }: { drawing: StyleDrawing; dock: Dock }) {
  const scope = useId().replace(/[^a-zA-Z0-9]/g, "")
  const ref = useRef<HTMLSpanElement>(null)
  const { box, fit } = MARK_BOX[dock ?? "center"]
  useLayoutEffect(() => {
    const crop = () => {
      const svg = ref.current?.querySelector("svg")
      const shown = svg?.getBBox?.()
      if (!svg || !shown?.width || !shown.height) return
      // A badge as wide as the poster would shrink to a line: show its middle.
      const width = shown.width > shown.height * 5 ? shown.height * 2.6 : shown.width
      svg.setAttribute("viewBox", `${shown.x + (shown.width - width) / 2} ${shown.y} ${width} ${shown.height}`)
      svg.setAttribute("preserveAspectRatio", fit)
    }
    crop()
    // The poster fonts change the width of the text once loaded.
    void document.fonts?.ready.then(crop)
  })
  return (
    <span
      ref={ref}
      className={`block shrink-0 [&>svg]:block [&>svg]:h-full [&>svg]:w-full ${box}`}
      // Built here from our own templates: no outside text.
      dangerouslySetInnerHTML={{ __html: inlineSvg(drawing.svg, scope) }}
    />
  )
}

/** One family, with the mark of its chosen style. */
function FamilyTile({ id, label, active, variants, drawing, dock, onPick }: {
  id: string
  label: string
  active: boolean
  /** Has variants: they open below when it is chosen. */
  variants: boolean
  drawing: StyleDrawing
  dock: Dock
  onPick: () => void
}) {
  return (
    <button type="button" data-testid={`style-family-${id}`} aria-pressed={active} aria-expanded={variants ? active : undefined} onClick={onPick} className={`${TILE} ${tileText(active)}`}>
      <span aria-hidden="true" dir="ltr" className={`${TILE_FACE} relative h-[54px] ${MARK_BOX[dock ?? "center"].tile} bg-[#2a2622] ${tileRing(active)}`}>
        <FamilyMark drawing={drawing} dock={dock} />
        {variants && <ChevronDown strokeWidth={2.5} className={`absolute ${dock === "bottom" ? "top-1 end-1" : dock === "end" ? "bottom-1 start-1" : "bottom-1 end-1"} h-4 w-4 rounded-full p-px transition-transform ${active ? "rotate-180 bg-accent-orange-strong text-white" : "bg-white/15 text-white"}`} />}
      </span>
      <span className="line-clamp-2 leading-snug wrap-anywhere">{label}</span>
    </button>
  )
}

/** One variant, drawn as it comes out on the poster. */
function VariantTile({ style, label, active, drawing, dock, onPick }: {
  style: string
  label: string
  active: boolean
  drawing: StyleDrawing
  dock: Dock
  onPick: () => void
}) {
  const scope = useId().replace(/[^a-zA-Z0-9]/g, "")
  return (
    <button type="button" data-testid={`style-variant-${style}`} aria-pressed={active} onClick={onPick} className={`${TILE} ${tileText(active)}`}>
      <span aria-hidden="true" dir="ltr" className={`${TILE_FACE} ${dock === "end" ? "!justify-end" : ""} h-[62px] bg-linear-to-b from-[#4a3a2c] to-[#231c17] ${dock === "bottom" ? "items-end" : dock === "top" ? "items-start" : "items-center"} ${tileRing(active)}`}>
        <span
          className={`block shrink-0 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full ${dock ? "[&>svg]:max-h-[62px]" : "[&>svg]:max-h-[52px]"}`}
          style={{ width: `${Math.min(100, (drawing.w / (STRIP * TILE_CROP)) * 100)}%` }}
          // Built here from our own templates and translations: no outside text.
          dangerouslySetInnerHTML={{ __html: inlineSvg(drawing.svg, scope) }}
        />
      </span>
      <span className="line-clamp-2 leading-snug wrap-anywhere">{label}</span>
    </button>
  )
}

/** Style picker of one badge: first the family, below it the variants of the chosen one. */
export function StyleGallery({ title, value, options, groups, label = styleLabel, draw, mark = draw, dock, onChange, note }: {
  title: string
  value: string
  options: readonly string[]
  groups: readonly StyleGroup[]
  label?: (style: string, t: (key: string) => string) => string
  draw: (style: string) => StyleDrawing
  /** Shorter drawing for the family tile, when the one of the variants is too wide. */
  mark?: (style: string) => StyleDrawing
  dock?: (style: string) => Dock
  onChange: (style: string) => void
  note?: ReactNode
}) {
  const { t } = useT()
  // Coming back to a family gives the variant left there.
  const [memory, setMemory] = useState<Record<string, string>>({})
  const pick = (style: string) => {
    const from = groupOf(value, groups)
    if (from) setMemory((m) => ({ ...m, [from.id]: value }))
    if (style !== value) onChange(style)
  }
  const entries = groupStyleOptions(options, groups)
  const open = entries.find((e) => e.kind === "group" && e.members.includes(value))
  return (
    <section className="mt-7 max-w-[660px]" aria-label={title}>
      <h4 className="text-[15px] font-semibold text-foreground">{title}</h4>
      {note && <p className="mt-0.5 text-[13px] leading-snug text-muted">{note}</p>}
      <div role="group" aria-label={title} className={`style-families mt-3 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-3 ${entries.length === 6 ? "md:grid-cols-6" : entries.length > 6 ? "md:grid-cols-4" : "md:grid-cols-5"}`}>
        {entries.map((entry) => {
          const style = entry.kind === "single" ? entry.value : familyMember(entry.group, value, memory)
          return (
            <FamilyTile
              key={entry.kind === "single" ? entry.value : entry.group.id}
              id={entry.kind === "single" ? entry.value : entry.group.id}
              label={entry.kind === "single" ? label(entry.value, t) : t(entry.group.labelKey)}
              active={style === value}
              variants={entry.kind === "group"}
              drawing={mark(style)}
              dock={dock?.(style) ?? null}
              onPick={() => pick(style)}
            />
          )
        })}
      </div>
      {open?.kind === "group" && (
        <>
          <h5 className="mb-2 mt-5 text-[13px] font-semibold text-foreground">{t("ui.settingsVariantsOf", { name: t(open.group.labelKey) })}</h5>
          <div role="group" aria-label={t("ui.styleVariants")} className="style-variants grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-3">
            {open.members.map((style) => (
              <VariantTile
                key={style}
                style={style}
                label={label(style, t)}
                active={style === value}
                drawing={draw(style)}
                dock={dock?.(style) ?? null}
                onPick={() => pick(style)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/** "Family, variant" as shown under the name of the part. */
export function styleSummary(
  value: string,
  groups: readonly StyleGroup[],
  t: (key: string) => string,
  label: (style: string, t: (key: string) => string) => string = styleLabel,
): string {
  const group = groupOf(value, groups)
  return group ? `${t(group.labelKey)}, ${label(value, t).toLocaleLowerCase()}` : label(value, t)
}

/** In place of the styles when the layout draws the badges by itself. */
export function FixedStyleNote({ onOpenLayout, text = "ui.settingsStyleFixed" }: { onOpenLayout: () => void; text?: string }) {
  const { t } = useT()
  return (
    <div className="mt-3 flex max-w-[660px] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-surface2 px-4 py-2" role="note" data-testid="style-fixed">
      <p className="min-w-0 flex-1 basis-52 text-[13px] leading-relaxed text-foreground">{t(text)}</p>
      <button type="button" className={LINK_BUTTON} onClick={onOpenLayout}>{t("ui.settingsChangeLayout")}</button>
    </div>
  )
}

/** Touching these controls shows a title that has the badge they are about. */
export function previewAttrs(family: DefaultsPreviewFamily, onChange?: (family: DefaultsPreviewFamily) => void) {
  const show = () => onChange?.(family)
  return { "data-preview-family": family, onFocusCapture: show, onPointerDownCapture: show }
}
