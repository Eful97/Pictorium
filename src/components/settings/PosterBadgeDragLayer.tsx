"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults } from "@/components/settings/useShapeDefaults"
import type { BadgeDragGeometryAdapter } from "@/lib/badge-drag-adapter"
import type { BadgeFamilyMove, BadgeGeometryFamily, BadgeItemMove } from "@/components/settings/useShapeDefaults"
import { useBadgeDragGeometry } from "@/lib/useBadgeDragGeometry"
import { usePosterEditorOptional } from "@/lib/contexts/PosterEditorContext"
import { qualityGroupNotchMaterial, columnNotchMaterialOf } from "@/lib/badge-styles"
import { genreFrameApplies, topFrameApplies } from "@/lib/badge-layout"
import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, defaultFrameKeyFor, frameAppliesFor, frameFromReportedBox, frameLayoutOfPosterLayout, moveFrame, notchFrameToEdge, parseBadgeFrame, resizeFrame, serializeBadgeFrame, type BadgeFrame, type BadgeFrameFamily, type FrameCorner, type FrameLayout } from "@/lib/badge-frame"
import { effectiveSnapThreshold } from "@/lib/drag-snap"
import { DragGridOverlay } from "@/components/settings/DragGridControls"
import { FRESH_TITLE_LOGO_MAX_SCALE, STANDARD_TITLE_LOGO_MAX_SCALE } from "@/lib/logo-selection"
import { VIDEO_FORMAT_OPTIONS } from "@/lib/av-specs"
import {
  badgeResetApplies,
  badgeScaleAnchor,
  badgeScaleLimits,
  canvasToScreenDelta,
  deriveEffectiveLogoScale,
  resolveBadgeDragDelta,
  resolveBadgeSelectionDragDelta,
  resolveBadgeDragWrite,
  resolveBadgeResizeScale,
  screenToCanvasDelta,
  snapThresholdCanvas,
  stepBadgeResizeScale,
  topBadgeLayout,
  type BadgeDragFamily,
  type BadgeDragGeometry,
  type BadgeDragItem,
  type BadgeDragBox,
  type BadgeDragSelectionMember,
  type BadgeScaleAnchor,
  type BadgeScaleLayout,
  type BadgeSnapGuide,
  computeFrameSnapPx,
  resolveFramedFlags,
  type BadgeProfileEffective,
  type BadgeProfileExplicit,
} from "@/lib/badge-drag-geometry"
import { cardLayoutGeometry } from "@/lib/card-layout-geometry"
import {
  BADGE_ITEM_QUALITY_COMBO,
  badgeItemLabelKind,
  badgeItemTransform,
  isNeutralBadgeItemTransform,
  homeIdForPainted,
  isRatingSlotItemId,
  moveBadgeItemTransform,
  qualityHomeBaseLabel,
  ratingSlotItemId,
  ratingSlotLabel,
  resizeBadgeItemTransform,
  type BadgeItemTransformMap,
} from "@/lib/badge-item-transforms"

/**
 * Direct element editing over the server-rendered defaults preview.
 *
 * Mounted ONLY in the enlarged editor (never in the small preview). The
 * handles are the boxes the renderer reported for the exact preview URL
 * (`debug=1&netgeo=1`): no client layout, no guessed anchors.
 *
 * Two levels of control, sharing the same reported geometry, and only ONE of
 * them is hit-testable at a time (the editor toolbar picks the level):
 *  - GROUP (family) handles: the existing per-family transforms (move the whole
 *    quality stack, the whole separate-rating column, the logo, …);
 *  - ITEM handles: one handle per separately composited badge (a single rating
 *    pill, a single quality/AV mark), keyed by STABLE identity
 *    (`badge-item-transforms`), never by array index. Moving/resizing an item
 *    writes ONLY that item's correction: the group transforms and the automatic
 *    layout stay untouched, and an item that disappears (no data, merged
 *    Dolby combo, suppressed HDR) simply loses its correction instead of
 *    handing it to its neighbour.
 *
 * Because the two levels never paint their hitboxes together, a family handle
 * is always reachable even when its items cover most of the reported box — the
 * overlap that made the group impossible to grab is a mode problem, not a
 * z-order problem.
 *
 * SELECTION (Windows-like):
 *  - plain click selects one target (and starts a move);
 *  - Ctrl/Cmd-click adds or removes a target from the selection;
 *  - dragging on the empty poster background (the backdrop) draws a marquee and
 *    selects every target of the ACTIVE level it touches (Ctrl/Cmd adds the
 *    hits to the current selection);
 *  - a drag of any selected target moves the WHOLE selection by one shared
 *    delta, clamped to every selected box (no member leaves the frame) and
 *    snapped from the union box; the group tree is not mixed into itself:
 *    normalisation drops an item whose own family is also selected, so a
 *    parent and its children can never translate twice.
 *
 * Multi writes are ATOMIC: one state write per gesture (`applyFamilyMoves` /
 * `applyItemMoves`), so React batching cannot keep only the last member.
 *
 * Moving writes the same Transform X/Y values the sliders write (group) or the
 * item correction (item) and resizing writes the same scale, so the preview and
 * the numeric controls stay in sync in both directions.
 *
 * ITEM WRITES ARE SURFACE-SPECIFIC (same overlay, one implementation):
 *  - DEFAULTS surface (no injected adapter — the global Settings editor): a
 *    painted single badge writes the GLOBAL, content-bound/positional place of
 *    its family, never the per-title identity:
 *      • quality → the HOME correction of its content group
 *        (`homeIdForPainted`), so the nudge follows that group on every title
 *        and format set instead of only on the title being previewed;
 *      • separate → the SLOT correction of its PAINTED POSITION
 *        (`rating:slot:<n>`, 1-based, paint order): the provider set of this
 *        family depends on the resolved config (no closed catalog, order can
 *        change between titles), so the positional slot is its tunable place.
 *    An ADDITIVE `&ghosts=1` on the geometry request also publishes the empty
 *    places as box-only items (`ghost: true`): the empty quality HOMES and the
 *    unpainted rating SLOTS. They are hit-testable and dashed, and dragging one
 *    writes its home/slot correction too (a ghost separate id already IS its
 *    slot id).
 *  - PER-TITLE surface (injected adapter): UNCHANGED — a drag writes the
 *    per-title IDENTITY correction (`quality:format:<fmt>`, `rating:<source>`,
 *    …), the per-title nudge that composes on top of the home/slot, and ghosts
 *    are not offered.
 *
 * Drag mode is a pointer-only switch that lives in the enlarged editor toolbar
 * and is ON unless the user turned it off (an inert first-run pointer is
 * indistinguishable from a broken feature). OFF still allows selecting an
 * element and resizing it from its corners (explicit affordances); keyboard
 * nudging stays available in both modes.
 *
 * While dragging, the box snaps to the poster centre and to the other rendered
 * badges/items (edge/centre alignment, Photoshop-like); a multi-selection snaps
 * from its union box. The guides are drawn in this overlay only: they never
 * enter the poster render. A drag can never move the reported box outside the
 * poster frame: the delta is contained against the reported box and the canvas
 * (after snapping) before it is drawn AND before it is written, so the overlay
 * and the stored values are the same movement at any zoom
 * (`resolveBadgeDragDelta`, `resolveBadgeSelectionDragDelta`).
 *
 * Double-click resets the SELECTED targets only: a group handle restores that
 * family's canonical position+scale (active ranked/fallback layout) AND drops
 * that family's per-item corrections (they are deltas on top of the family
 * layout, so they would otherwise stay off-layout), an item handle removes that
 * item's correction. No other family, item or layout is touched.
 *
 * REJOIN is the recovery control of the same selection, deliberately separate
 * from any reset: it deletes the selected badges' own corrections and NOTHING
 * else (never restores the applied-preset snapshot, never touches the group's
 * position/scale or another family), so a stale nudge captured in a preset
 * reference can never come back through it.
 *
 * KNOWN LIMIT (disclosed, not claimed working): in the Fresh and Card layouts
 * the separate-ratings values are BAKED as text rows inside a single composed
 * block (meta block / metadata band), so the renderer reports no individual
 * rating items there and this overlay paints no per-rating handle. On those
 * layouts the rating family can only be moved/resized/reset as a GROUP; the
 * quality/age/A/V stack is composited separately everywhere, so its item
 * handles work in Standard, Fresh and Card.
 */

const FAMILY_LABEL_KEY: Record<BadgeDragFamily, string> = {
  rank: "ui.rankFamily",
  extra: "ui.sash_extra",
  genre: "ui.genreRatingBadge",
  quality: "ui.badgeQuality",
  separate: "ui.separateRatings",
  network: "ui.networkLogo",
  logo: "ui.logoSection",
}

/** Paint order: wide families first, the top slot last. */
const FAMILY_ORDER: readonly BadgeDragFamily[] = ["logo", "separate", "genre", "quality", "network", "rank", "extra"]

const PENDING_TTL_MS = 4000

/** Corner resize handles, in the order they are painted. */
type ResizeCorner = "nw" | "ne" | "sw" | "se"
const RESIZE_CORNERS: readonly ResizeCorner[] = ["nw", "ne", "sw", "se"]
const RESIZE_HANDLE_PX = 18

/**
 * One editable target: a whole GROUP (family) or a single ITEM (stable id).
 * Both expose their owning family so snapping/limits reuse the group contract.
 */
type DragTarget =
  | { readonly kind: "family"; readonly family: BadgeDragFamily }
  | { readonly kind: "item"; readonly id: string; readonly family: "quality" | "separate" }

/** Which kind of target the overlay hit-tests (toolbar switch). */
export type BadgeDragTargetLevel = "group" | "item"

function targetKey(target: DragTarget): string {
  return target.kind === "family" ? `f:${target.family}` : `i:${target.id}`
}

function sameTarget(a: DragTarget | null | undefined, b: DragTarget): boolean {
  if (!a) return false
  return targetKey(a) === targetKey(b)
}

/**
 * Normalise a selection: no duplicates, and never a family together with one of
 * its own items (the item is already covered by the family delta, so keeping
 * both would translate that badge twice).
 */
function normalizeTargets(targets: readonly DragTarget[]): readonly DragTarget[] {
  const seen = new Set<string>()
  const families = new Set<BadgeDragFamily>()
  for (const target of targets) {
    if (target.kind === "family") families.add(target.family)
  }
  const out: DragTarget[] = []
  for (const target of targets) {
    const key = targetKey(target)
    if (seen.has(key)) continue
    if (target.kind === "item" && families.has(target.family)) continue
    seen.add(key)
    out.push(target)
  }
  return out
}

interface DragState {
  /** Handle that received the press (double-click identity). */
  readonly target: DragTarget
  /** Normalised selection that this gesture moves (may be several targets). */
  readonly targets: readonly DragTarget[]
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  /** Displayed poster width at gesture start (screen px), for the snap radius. */
  readonly displayWidth: number
  /** Second press of a double-click: never commit the competing drag. */
  readonly maybeDouble: boolean
  /** Ctrl/Cmd was held: this press only toggles the selection. */
  readonly additive: boolean
  dx: number
  dy: number
  /** Alt held: snapping (magnet + grid) is off for this move. */
  alt: boolean
}

/** Marquee (rubber band) over the empty poster background, screen px. */
interface MarqueeState {
  readonly pointerId: number
  readonly additive: boolean
  /** Selection before the marquee started (additive marquee extends it). */
  readonly base: readonly DragTarget[]
  readonly x0: number
  readonly y0: number
  x1: number
  y1: number
}

interface ResizeState {
  readonly target: DragTarget
  readonly pointerId: number
  /** Pointer start vector from the box centre (canvas px): the ratio baseline. */
  readonly start: { readonly x: number; readonly y: number }
  /** Box centre at gesture start (screen px): the overlay scales about it. */
  readonly center: { readonly x: number; readonly y: number }
  /** Displayed box size at gesture start, to project screen px -> canvas px. */
  readonly screenW: number
  readonly screenH: number
  readonly canvasW: number
  readonly canvasH: number
  /** Box the renderer reported for the displayed poster (canvas px). */
  readonly box: BadgeDragBox
  /** Scale the renderer is using for that box (effective value / derived). */
  readonly startScale: number
  /** Point the renderer scales that element around (active layout/shape). */
  readonly anchor: BadgeScaleAnchor
  /** Title-logo UI cap of the active layout (badge families ignore it). */
  readonly titleMax: number | null
  /** Clamped proposal, drawn live and written on release. */
  scale: number
}

interface PendingState {
  /** `targetKey` of every target the committed gesture moved. */
  readonly keys: readonly string[]
  /** Committed delta in CANVAS px. */
  readonly dx: number
  readonly dy: number
  /** Committed resize ratio (1 for a pure move). */
  readonly ratio: number
  /** Displayed poster width when committed, to re-project into screen px. */
  readonly displayWidth: number
  readonly baseUrl: string
  readonly expiresAt: number
}

/** Cornici: oggi solo la famiglia qualità (`qfr`). */
type FrameFamily = BadgeFrameFamily
/** Gesto di una cornice: sposta il corpo o ridimensiona da un angolo. */
interface FrameGesture {
  readonly family: FrameFamily
  readonly mode: "move" | "resize"
  readonly corner: FrameCorner | null
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  /** Cornice persistita all'inizio del gesto (permille). */
  readonly base: BadgeFrame
  /** Cornice proposta, disegnata live e scritta al rilascio. */
  readonly live: BadgeFrame
  /** Guide di snap mostrate durante il gesto (canvas px). */
  readonly guides: readonly BadgeSnapGuide[]
}

function sameBadgeFrame(a: BadgeFrame, b: BadgeFrame): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}
/** Passo tastiera della cornice in permille (Shift = passo grande). */
const FRAME_NUDGE = 5
const FRAME_NUDGE_LARGE = 50
const FRAME_KEY_VECTORS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

/** Cornice in canvas px (float, per il magnete). */
function frameBoxPx(f: BadgeFrame, canvasW: number, canvasH: number): BadgeDragBox {
  return { left: (f.x * canvasW) / 1000, top: (f.y * canvasH) / 1000, w: (f.w * canvasW) / 1000, h: (f.h * canvasH) / 1000 }
}

/** Bordi che si muovono nel resize d'angolo. */
function frameCornerEdges(corner: FrameCorner): { readonly x: "left" | "right"; readonly y: "top" | "bottom" } {
  return {
    x: corner === "nw" || corner === "sw" ? "left" : "right",
    y: corner === "nw" || corner === "ne" ? "top" : "bottom",
  }
}

const NEUTRAL_EXPLICIT: BadgeProfileExplicit = { scale: null, offsetX: null, offsetY: null }

export function PosterBadgeDragLayer({
  previewUrl,
  shape,
  enabled,
  dragMode = true,
  gridOn = false,
  targetLevel = "group",
  adapter,
  "data-testid": testId,
}: {
  /** Exact URL of the poster currently displayed (already debounced). */
  previewUrl: string
  /** Effective shape of the displayed poster. */
  shape: "poster" | "landscape"
  /** Editor mounted (enlarged editor): handles, selection and resize. */
  enabled: boolean
  /** Pointer move enabled (the editor's drag-mode toggle). Resize ignores it. */
  dragMode?: boolean
  /** Editor alignment grid: overlay drawn and snapping to its lines. */
  gridOn?: boolean
  /**
   * Which target kind the overlay paints/hit-tests: whole groups (families) or
   * single badges (items). Only ONE is hit-testable at a time, so overlapping
   * boxes can never make a family unreachable.
   */
  targetLevel?: BadgeDragTargetLevel
  /**
   * WHO the gestures write to. Absent = the global settings editor
   * (`useShapeBadgeGeometryDefaults`, the historical behaviour); the per-title
   * editor injects `usePerTitleBadgeGeometry` so the same interaction writes
   * only the open poster's draft and never a global default.
   */
  adapter?: BadgeDragGeometryAdapter
  "data-testid"?: string
}) {
  const { t } = useT()
  // Always called (rules of hooks): the injected adapter wins, so a per-title
  // surface still pays only one cheap context read and never a second drag
  // implementation.
  const { geometry, geometryUrl } = useBadgeDragGeometry(previewUrl, enabled)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const lastGeometryRef = useRef<BadgeDragGeometry | null>(null)
  // The whole-poster layout the renderer actually painted: drags, resizes and
  // resets of the shared families write THAT layout's profile only (ranked
  // flat / fallback `fbg`), never the other one.
  const paintedGeometry = geometry ?? lastGeometryRef.current
  const paintedLayout = topBadgeLayout(paintedGeometry?.layout ?? null, paintedGeometry?.kind ?? null)
  const settingsDefaults = useShapeBadgeGeometryDefaults(shape, paintedLayout)
  const defaults = adapter ?? settingsDefaults
  // Last completed gesture: a second press inside the double-click window
  // starts a reset gesture, never a competing commit.
  const lastGestureRef = useRef<{ key: string; at: number } | null>(null)
  // True while a pointer press owns the gesture: focus events fired by that
  // press must not replace a multi-selection being built with Ctrl/Cmd.
  const pressRef = useRef(false)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [resize, setResize] = useState<ResizeState | null>(null)
  const [selected, setSelected] = useState<readonly DragTarget[]>([])
  // Cornice selezionata (una sola): a riposo quasi trasparente; hover la colora;
  // clic/tocco la seleziona e solo allora compaiono angoli e reset.
  const [frameSel, setFrameSel] = useState<FrameFamily | null>(null)
  const [frameHover, setFrameHover] = useState<FrameFamily | null>(null)
  useEffect(() => {
    if (frameSel === null) return
    // Clic fuori dalla cornice selezionata deseleziona.
    const onDown = (e: PointerEvent) => {
      const hit = (e.target as Element | null)?.closest?.("[data-frame-family]")
      if (hit?.getAttribute("data-frame-family") !== frameSel) setFrameSel(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      setFrameSel(null)
      e.stopPropagation()
    }
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [frameSel])
  const [frameGesture, setFrameGesture] = useState<FrameGesture | null>(null)
  const [marquee, setMarquee] = useState<MarqueeState | null>(null)
  const [pending, setPending] = useState<PendingState | null>(null)

  if (geometry) lastGeometryRef.current = geometry
  // While the next render lands, the previous boxes are still the last
  // authority we have: they only draw handles, they never drive values.
  const shown = geometry ?? lastGeometryRef.current
  /**
   * FROZEN network (follow OFF + absolute coords): the renderer composes the
   * absolute box verbatim in Standard and Fresh and applies NO relative offset
   * on top of it. Reporting `fixedX` is the server's explicit lock signal for
   * that state (never set for Card, which applies its provider offsets). A
   * single X lock is not enough here: a Y handle would still store `noy` that
   * is reinterpreted as a relative offset later, so the family is offered NO
   * handle at all and can never be written by a gesture.
   */
  const networkHandleLocked = shown?.fixedX.network === true

  // Title-logo UI cap and scale basis of the ACTIVE layout: Standard keeps the
  // historic 100 (canvas basis), Fresh and Card open 200 (their renderer
  // accepts 10..200 and their scale is a SLOT %, neutral 100 = base slot). The
  // layout comes from the adapter, so a per-title editor caps on the TITLE's
  // layout. A configured Card layout that fell back to Standard (no displayed
  // rank 1..20) reports `layout: "fallback"`: it must NOT be treated as Card,
  // or an auto title would be derived from a card slot the render never used.
  const configuredCard =
    defaults.posterLayout === "provider-glass" ||
    defaults.posterLayout === "nuvio" ||
    defaults.posterLayout === "stremio"
  const cardLayoutActive = configuredCard && shown?.layout === "ranked"
  const frameCtx = usePosterEditorOptional()
  /**
   * Cornice qualità (superficie defaults, solo portrait Standard). Il server
   * ignora la cornice in Fresh/Card (renderizzati: scope `all` o rank mostrato)
   * e con la linguetta notch: la UI segue lo stesso criterio, così non blocca
   * mai handle che non muovono nulla. Fuori da questo perimetro il rect non esiste.
   */
  // Miniature: niente layout poster (Fresh/Card non esistono sul thumbnail).
  const thumbSurface = adapter?.thumbnailSurface === true
  const fixedRendered = !thumbSurface && (defaults.posterLayout === "fresh" || configuredCard)
    && (frameCtx?.posterFreshScope === "all" || shown?.layout === "ranked")
  // Fresh/Card renderizzati: cornice PROPRIA del layout (`default*FrameFresh`/`Card`,
  // solo portrait) per network e qualità; Standard (anche ricaduto) = cornice Standard.
  const frameLayout: FrameLayout = fixedRendered ? frameLayoutOfPosterLayout(defaults.posterLayout) : "standard"
  // Superficie cornice: i defaults scrivono la chiave del layout reso; il
  // per-titolo scrive la bozza della forma corrente (`*Frame`), che il renderer
  // usa solo in Standard — in Fresh/Card vincono le chiavi varianti, non editabili
  // da questa superficie. Il thumbnail adapter non espone `titleFrames`: niente cornice.
  const titleFrameSurface = adapter?.titleFrames !== undefined
  const frameSurface = enabled && frameCtx !== null
    && (adapter ? titleFrameSurface && frameLayout === "standard" : true)
  // Per shape + layout: il default letto/scritto e' quello del layout renderizzato.
  // Miniature: solo pila (`genre`) e chip filler (`extra`); nessun gate di stile/layout poster.
  const frameFamOn = (family: FrameFamily): boolean => frameSurface
    && (thumbSurface ? family === "genre" || family === "extra" : frameAppliesFor(family, shape, frameLayout))
  // Sorgente: superficie defaults = default globale del layout; per-titolo = bozza
  // del titolo per la forma corrente (null = eredita, gestito come cornice virtuale).
  const frameDefaultOf = (family: FrameFamily): string | null => titleFrameSurface
    ? (adapter?.titleFrames?.[family] ?? null)
    : (frameCtx?.[defaultFrameKeyFor(family, shape, frameLayout)] as string | null | undefined) ?? null
  // Notch: gli stili EFFETTIVAMENTE resi. Defaults = stili default; per-titolo =
  // gli stili live del titolo (la preview URL usa quelli, non i default globali).
  // Landscape owns its styles (`land.qualityBadgeStyle ?? flat`, same rule as
  // the preview URL): reading the portrait flat here would show a frame the
  // renderer ignores (notch tab) or hide one it applies.
  const shapeBadgeDefaults = useShapeBadgeDefaults(shape === "landscape" ? "landscape" : "portrait")
  const [defaultQualityStyleScoped] = shapeBadgeDefaults.scoped(
    "qualityBadgeStyle",
    frameCtx?.defaultQualityBadgeStyle,
    () => undefined,
  )
  const [defaultAgeStyleScoped] = shapeBadgeDefaults.scoped(
    "ageBadgeStyle",
    frameCtx?.defaultAgeBadgeStyle,
    () => undefined,
  )
  const qualityStyleForFrame = titleFrameSurface ? frameCtx?.qualityBadgeStyle : defaultQualityStyleScoped
  const ageStyleForFrame = titleFrameSurface ? frameCtx?.ageBadgeStyle : defaultAgeStyleScoped
  // Quality NOTCH tab (Standard): framable too. The frame only chooses the edge
  // (X picks left/right, like the separate notch), the vertical position and
  // the size; the tab stays glued to the poster edge.
  const qualityNotch = frameLayout === "standard"
    && qualityGroupNotchMaterial(qualityStyleForFrame, ageStyleForFrame) !== null
  const qualityFramable = frameFamOn("quality") && frameCtx !== null
    && (qualityNotch || qualityGroupNotchMaterial(qualityStyleForFrame, ageStyleForFrame) === null)
  // Superficie defaults: la cornice globale (`default*`, mai la bozza per-title)
  // vince; assente = cornice VIRTUALE = box automatico riportato (pad 0), così il
  // box tratteggiato esistente diventa la cornice senza cambiare il poster.
  const frameNetworkExplicit = frameFamOn("network") && frameCtx ? parseBadgeFrame(frameDefaultOf("network")) : null
  const frameQualityExplicit = qualityFramable && frameCtx ? parseBadgeFrame(frameDefaultOf("quality")) : null
  // Linguetta notch: la cornice dei separati sceglie solo il bordo verticale
  // (destra/sinistra); niente move libero né resize.
  const separateNotch = frameLayout === "standard" && columnNotchMaterialOf(frameCtx?.separateRatingsStyle) !== null
  const frameVirtualOf = (family: FrameFamily): BadgeFrame | null => {
    if (!shown) return null
    const box = shown.frameBoxes?.[family] ?? shown.boxes[family]
    if (!box) return null
    return frameFromReportedBox(box, shown.canvasW, shown.canvasH, 0)
  }
  const frameNetwork = frameFamOn("network") ? (frameNetworkExplicit ?? frameVirtualOf("network")) : null
  const frameQuality = qualityFramable
    ? (() => {
        const base = frameQualityExplicit ?? frameVirtualOf("quality")
        if (!base || !qualityNotch) return base
        // Notch tab: glued to the edge its frame sits closest to.
        return notchFrameToEdge(base, base.x + base.w / 2 >= 500 ? "right" : "left")
      })()
    : null
  // Cornice rating separati: solo colonna Standard (non Fresh/Card, non un
  // layout dove la colonna non esiste). Il box riportato fa da cornice virtuale.
  const separateFramable = frameFamOn("separate") && frameCtx !== null && !!shown?.boxes.separate
  const frameSeparateExplicit = separateFramable && frameCtx ? parseBadgeFrame(frameDefaultOf("separate")) : null
  // Cornice classica e scalabile: il rect è la cornice stessa (move + resize),
  // tranne sul notch dove la X è agganciata al bordo scelto (destra/sinistra) e
  // la Y scorre lungo il bordo. Il notch parte dalla cornice virtuale (box
  // reale) finché non è esplicito, così il contorno coincide col badge.
  // Cornice logo del titolo (solo Standard): il box riportato del logo fa da
  // cornice virtuale; il primo gesto scrive `lfr` esplicito.
  const logoFramable = frameFamOn("logo") && frameCtx !== null && !!shown?.boxes.logo
  const frameLogoExplicit = logoFramable && frameCtx ? parseBadgeFrame(frameDefaultOf("logo")) : null
  const frameLogo = logoFramable ? (frameLogoExplicit ?? frameVirtualOf("logo")) : null
  // Badge superiore (rank o extra: quello mostrato) e genere: stessi gate del
  // server (topFrameApplies/genreFrameApplies). Il corpo riportato è la cornice virtuale.
  // Defaults: stili PER SHAPE (landscape può avere stili propri, come per la qualità).
  const [defaultBadgeStyleScoped] = shapeBadgeDefaults.scoped("badgeStyle", frameCtx?.defaultBadgeStyle, () => undefined)
  const [defaultRankStyleScoped] = shapeBadgeDefaults.scoped("rankingBadgeStyle", frameCtx?.defaultRankingBadgeStyle, () => undefined)
  const [defaultExtraStyleScoped] = shapeBadgeDefaults.scoped("extraBadgeStyle", frameCtx?.defaultExtraBadgeStyle, () => undefined)
  const frameBadgeStyle = titleFrameSurface ? frameCtx?.badgeStyle : defaultBadgeStyleScoped
  const frameRankStyle = titleFrameSurface ? frameCtx?.rankingBadgeStyle : defaultRankStyleScoped
  const frameExtraStyle = titleFrameSurface ? frameCtx?.extraBadgeStyle : defaultExtraStyleScoped
  const shownTopFamily: "rank" | "extra" | null = shown?.kind === "extra" ? "extra" : shown?.kind === "rank" ? "rank" : null
  const topFrameOn = (family: "rank" | "extra"): boolean => shownTopFamily === family && frameLayout === "standard" && frameFamOn(family)
    && !!shown?.boxes[family] && frameCtx !== null
    && (thumbSurface || topFrameApplies({ topBadgeType: family, rankingBadgeStyle: frameRankStyle ?? "default", extraBadgeStyle: frameExtraStyle, showComingSoon: false, hasTopBadge: true }))
  const genreFramable = frameLayout === "standard" && frameFamOn("genre") && !!shown?.boxes.genre && frameCtx !== null
    && (thumbSurface || genreFrameApplies({ badgeStyle: frameBadgeStyle, posterLayout: "standard" }))
  const frameRankExplicit = topFrameOn("rank") && frameCtx ? parseBadgeFrame(frameDefaultOf("rank")) : null
  const frameExtraExplicit = topFrameOn("extra") && frameCtx ? parseBadgeFrame(frameDefaultOf("extra")) : null
  const frameGenreExplicit = genreFramable && frameCtx ? parseBadgeFrame(frameDefaultOf("genre")) : null
  const frameRank = topFrameOn("rank") ? (frameRankExplicit ?? frameVirtualOf("rank")) : null
  const frameExtra = topFrameOn("extra") ? (frameExtraExplicit ?? frameVirtualOf("extra")) : null
  const frameGenre = genreFramable ? (frameGenreExplicit ?? frameVirtualOf("genre")) : null
  const frameSeparate = separateFramable
    ? (() => {
        const virtual = frameVirtualOf("separate")
        const base = frameSeparateExplicit ?? virtual
        if (!base) return null
        if (!separateNotch) return base
        const edge: "right" | "left" = base.x + base.w / 2 >= 500 ? "right" : "left"
        return notchFrameToEdge(base, edge)
      })()
    : null
  // Il gruppo resta selezionabile/spostabile come prima finché la cornice è
  // VIRTUALE; la cornice prende il posto dell'handle solo quando è esplicita.
  // Sorgente: `framed` del report server; la cornice esplicita locale resta
  // solo come fallback per payload legacy.
  const framedFlags = resolveFramedFlags(shown, {
    network: frameNetworkExplicit !== null,
    quality: frameQualityExplicit !== null,
    separate: frameSeparateExplicit !== null,
    logo: frameLogoExplicit !== null,
    rank: frameRankExplicit !== null,
    extra: frameExtraExplicit !== null,
    genre: frameGenreExplicit !== null,
  })
  const framedNetwork = framedFlags.network
  const framedQuality = framedFlags.quality
  const framedSeparate = framedFlags.separate
  const framedLogo = framedFlags.logo
  const isFramedFamily = useCallback(
    (family: BadgeDragFamily): boolean => (framedFlags as unknown as Record<string, boolean>)[family] === true,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- framedFlags è ricreato a ogni render: dipende dai suoi valori
    [framedNetwork, framedQuality, framedSeparate, framedLogo, framedFlags.rank, framedFlags.extra, framedFlags.genre],
  )
  const scaleLayout: BadgeScaleLayout =
    defaults.posterLayout === "fresh" ? "fresh" : cardLayoutActive ? "card" : "standard"
  const titleMax =
    scaleLayout === "standard" ? STANDARD_TITLE_LOGO_MAX_SCALE : FRESH_TITLE_LOGO_MAX_SCALE
  /**
   * Width of the ACTIVE layout's base title slot (canvas px), derived from the
   * SAME geometry the Card compositor uses (`cardLayoutGeometry`). A Card auto
   * title is neutral 100 at this slot, so deriving its scale from the canvas
   * width would report ~55 and the first outward drag would shrink it.
   */
  const cardTitleSlotWidth = useMemo(() => {
    if (scaleLayout !== "card" || !shown) return null
    return cardLayoutGeometry(shape, shown.canvasW, shown.canvasH)?.titleLogo.maxWidth ?? null
  }, [scaleLayout, shape, shown])
  /**
   * Point the renderer scales a family around, for the ACTIVE layout/shape.
   * Same value drives the live preview and the frame clamp, so the drawn box
   * and the committed render cannot disagree.
   */
  const scaleAnchorOf = useCallback(
    (family: BadgeDragFamily): BadgeScaleAnchor =>
      badgeScaleAnchor({ family, layout: scaleLayout, shape }),
    [scaleLayout, shape],
  )

  // Per-item corrections of the ACTIVE shape (same value the preview URL and
  // the mapping carry). Empty = every item on its automatic box.
  const itemTransforms: BadgeItemTransformMap = defaults.itemTransforms
  /**
   * PAINTED ORDER of the separate family → slot identity. The renderer reports
   * the pills in paint order, so the n-th reported pill IS `rating:slot:<n>`
   * (the same 1-based ordering the renderer applies). Built from the report, so
   * it can never disagree with the render the handles are drawn on.
   */
  const separateSlotByItemId = useMemo(() => {
    const out = new Map<string, string>()
    const painted = (shown?.items ?? []).filter((item) => item.family === "separate" && item.ghost !== true)
    painted.forEach((item, index) => {
      const slotId = ratingSlotItemId(index + 1)
      if (slotId) out.set(item.id, slotId)
    })
    return out
  }, [shown])
  /**
   * WHO owns an item gesture on THIS surface, per family. The global Settings
   * editor (no injected adapter) writes the place of the family:
   *  - quality → the content-bound HOME correction (`quality:home:<kind>`), so
   *    the nudge follows its group across titles;
   *  - separate → the POSITIONAL slot (`rating:slot:<n>` by painted index),
   *    because that family has no closed catalog of providers.
   * The per-title editor (injected adapter) keeps writing the per-title
   * IDENTITY correction, which composes on top of the home/slot. A ghost target
   * already IS its home/slot id (`homeIdForPainted` accepts it unchanged,
   * `rating:slot:<n>` is its own id).
   */
  const isDefaultsSurface = !adapter
  const itemWriteId = useCallback(
    (target: { readonly id: string; readonly family: "quality" | "separate" }): string => {
      if (!isDefaultsSurface) return target.id
      if (target.family === "quality") return homeIdForPainted(target.id) ?? target.id
      if (isRatingSlotItemId(target.id)) return target.id
      return separateSlotByItemId.get(target.id) ?? target.id
    },
    [isDefaultsSurface, separateSlotByItemId],
  )

  /**
   * Items this surface can hit-test: a per-title editor never offers the empty
   * ghosts (they are a defaults-surface arrangement aid, and a per-title
   * gesture writes identity corrections).
   */
  const itemHandles = useMemo(
    () => shown?.items.filter((item) => isDefaultsSurface || !item.ghost) ?? [],
    [shown, isDefaultsSurface],
  )

  /**
   * Stored correction of an item BEFORE a gesture, as the write must see it. A
   * quality HOME that is not stored yet would REPLACE the automatic stack box
   * with its isolated reference, so the first gesture seeds the offset with the
   * shift auto box -> reference: the badge stays where it is and only then moves.
   */
  const itemBase = useCallback(
    (target: { readonly id: string; readonly family: "quality" | "separate" }, id: string) => {
      const current = badgeItemTransform(itemTransforms, id)
      if (current && !isNeutralBadgeItemTransform(current)) return current
      if (!isDefaultsSurface || target.family !== "quality") return current
      const shift = shown?.items.find((i) => i.id === target.id && !i.ghost)?.homeShift
      return shift ? { scale: current?.scale ?? 100, offsetX: -shift.x, offsetY: -shift.y } : current
    },
    [isDefaultsSurface, itemTransforms, shown],
  )

  /**
   * An UNTUNED empty-home ghost sits at the group anchor, i.e. exactly over the
   * first painted badge, where its larger frame reads as that badge's own (too
   * big) frame. It is not drawn while a painted badge covers its centre; a
   * ghost the user already moved (custom) is always drawn.
   */
  const isShadowedGhost = useCallback(
    (item: BadgeDragItem): boolean => {
      if (!item.ghost || item.custom) return false
      const cx = item.box.left + item.box.w / 2
      const cy = item.box.top + item.box.h / 2
      return itemHandles.some((o) => {
        if (o.ghost || o.family !== item.family) return false
        const b = o.box
        return cx >= b.left && cx <= b.left + b.w && cy >= b.top && cy <= b.top + b.h
      })
    },
    [itemHandles],
  )

  const itemOf = useCallback(
    (target: DragTarget): BadgeDragItem | null =>
      target.kind === "item" ? (itemHandles.find((i) => i.id === target.id) ?? null) : null,
    [itemHandles],
  )

  /** Reported box of a target (null = not composed in this render). */
  const boxOf = useCallback(
    (target: DragTarget): BadgeDragBox | null =>
      target.kind === "family" ? (shown?.boxes[target.family] ?? null) : (itemOf(target)?.box ?? null),
    [itemOf, shown],
  )

  /** Scale the renderer is effectively using for the reported box. */
  const effectiveScale = useCallback(
    (target: DragTarget, geometryForScale: BadgeDragGeometry | null): number => {
      if (target.kind === "item") {
        const stored = badgeItemTransform(itemTransforms, itemWriteId(target))
        return stored ? stored.scale : 100
      }
      const family = target.family
      switch (family) {
        case "rank":
          return defaults.topBadgeScale
        case "extra":
          return defaults.extraBadgeScale
        case "genre":
          return defaults.genreBadgeScale
        case "quality":
          return defaults.qualityBadgeScale
        case "separate":
          return defaults.separateBadgeScale
        case "network":
          return defaults.networkLogoScale
        case "logo": {
          // Explicit value first (exactly the slider). Auto-fit has no numeric
          // slider value: the renderer's reported box is the only authority, so
          // the first ratio starts from the scale that box represents relative
          // to the ACTIVE layout's base slot (canvas / Fresh slot / Card slot).
          if (defaults.logoScale != null) return defaults.logoScale
          const box = geometryForScale?.boxes.logo
          if (!box || !geometryForScale) return badgeScaleLimits("logo", { titleMax }).max
          return deriveEffectiveLogoScale({
            box,
            canvasW: geometryForScale.canvasW,
            slotWidth: cardTitleSlotWidth,
            titleMax,
          })
        }
      }
    },
    [cardTitleSlotWidth, defaults, itemTransforms, itemWriteId, titleMax],
  )

  /**
   * The family profile the renderer is using for `family` (effective values) and
   * the explicit stored values that a write must materialize. Shared by the
   * single and multi moves: a selection move is N of these written at once.
   */
  const familyProfiles = useCallback(
    (family: BadgeDragFamily): { effective: BadgeProfileEffective; explicit: BadgeProfileExplicit } => {
      const effective: BadgeProfileEffective =
        family === "rank"
          ? {
              scale: defaults.topBadgeScale,
              offsetX: defaults.topBadgeOffsetX,
              offsetY: defaults.topBadgeOffsetY,
            }
          : family === "extra"
            ? {
                scale: defaults.extraBadgeScale,
                offsetX: defaults.extraBadgeOffsetX,
                offsetY: defaults.extraBadgeOffsetY,
              }
            : family === "genre"
              ? {
                  scale: defaults.genreBadgeScale,
                  offsetX: defaults.genreBadgeOffsetX,
                  offsetY: defaults.genreBadgeOffsetY,
                }
              : family === "quality"
                ? {
                    scale: defaults.qualityBadgeScale,
                    offsetX: defaults.qualityBadgeOffsetX,
                    offsetY: defaults.qualityBadgeOffsetY,
                  }
                : family === "separate"
                  ? {
                      scale: defaults.separateBadgeScale,
                      offsetX: defaults.separateBadgeOffsetX,
                      offsetY: defaults.separateBadgeOffsetY,
                    }
                  : family === "logo"
                    ? {
                        // Position only: the title-logo scale stays on its own
                        // control (null = auto-fit, the reported box is the
                        // authority), never written by a drag.
                        scale: defaults.logoScale ?? 0,
                        offsetX: defaults.logoOffsetX,
                        offsetY: defaults.logoOffsetY,
                      }
                    : {
                        scale: defaults.networkLogoScale,
                        offsetX: defaults.networkLogoOffsetX,
                        offsetY: defaults.networkLogoOffsetY,
                      }
      const explicit: BadgeProfileExplicit =
        family === "extra"
          ? {
              scale: defaults.extraBadgeScaleExplicit,
              offsetX: defaults.extraBadgeOffsetXExplicit,
              offsetY: defaults.extraBadgeOffsetYExplicit,
            }
          : NEUTRAL_EXPLICIT
      return { effective, explicit }
    },
    [defaults],
  )

  /**
   * ONE writer for a whole gesture: every moved target is applied in a single
   * state update (one landscape patch / one item map). Writing them one by one
   * would let React batching keep only the last member of the selection.
   */
  const write = useCallback(
    (targets: readonly DragTarget[], delta: { x: number; y: number }) => {
      const kind = shown?.kind ?? null
      const familyMoves: BadgeFamilyMove[] = []
      const itemMoves: BadgeItemMove[] = []
      for (const target of targets) {
        // A frozen network (Standard/Fresh) exposes no handle; keep the writer
        // defensive as well so no gesture (or stale selection) can persist an
        // offset the renderer does not apply on top of the absolute box.
        if (target.kind === "family" && target.family === "network" && networkHandleLocked) continue
        // A framed family is moved by its frame only (the frame wins on the server).
        if (target.kind === "family" && isFramedFamily(target.family)) continue
        if (target.kind === "item" && target.family === "quality" && framedQuality) continue
        if (target.kind === "item") {
          const id = itemWriteId(target)
          const current = itemBase(target, id)
          // A move back onto the automatic box REMOVES the correction (the
          // stored map is the single source: no stale offset survives).
          itemMoves.push({ id, transform: moveBadgeItemTransform(current, delta) })
          continue
        }
        const { effective, explicit } = familyProfiles(target.family)
        const next = resolveBadgeDragWrite({ family: target.family, kind, explicit, effective, delta })
        familyMoves.push({
          family: target.family as BadgeGeometryFamily,
          offsetX: next.offsetX,
          offsetY: next.offsetY,
          scale: next.scale,
        })
      }
      if (familyMoves.length > 0) defaults.applyFamilyMoves(familyMoves)
      if (itemMoves.length > 0) defaults.applyItemMoves(itemMoves)
    },
    [defaults, familyProfiles, framedQuality, isFramedFamily, itemBase, itemWriteId, networkHandleLocked, shown],
  )

  /** Resize write: the same scale the target's own control writes. */
  const writeScale = useCallback(
    (target: DragTarget, scale: number) => {
      if (target.kind === "item") {
        const id = itemWriteId(target)
        const current = itemBase(target, id)
        // Neutral = removed, so shrinking a corrected item back to its
        // automatic size restores the automatic layout.
        defaults.applyItemMoves([{ id, transform: resizeBadgeItemTransform(current, scale) }])
        return
      }
      defaults.setFamilyScale(target.family, scale)
    },
    [defaults, itemBase, itemWriteId],
  )

  /**
   * Single shared delta of a gesture over a target LIST: one target keeps the
   * historic family contract, several are clamped and snapped as a set.
   */
  const resolveMove = useCallback(
    (input: {
      targets: readonly DragTarget[]
      box: BadgeDragBox | null
      rawDelta: { x: number; y: number }
      displayWidth: number
      alt: boolean
    }): { delta: { x: number; y: number }; guides: readonly BadgeSnapGuide[] } | null => {
      const { targets, box, rawDelta, displayWidth, alt } = input
      if (!shown || targets.length === 0) return null
      // A press without a movement is a CLICK: it selects (and may collapse a
      // multi-selection) but never snaps the element onto a neighbour. Magnet
      // snapping applies only once the pointer really moved, otherwise a click
      // would silently nudge the stored offset by up to the snap radius.
      if (Math.round(rawDelta.x) === 0 && Math.round(rawDelta.y) === 0) {
        return { delta: { x: 0, y: 0 }, guides: [] }
      }
      const threshold = effectiveSnapThreshold(snapThresholdCanvas(displayWidth, shown.canvasW), alt)
      if (targets.length === 1) {
        const only = targets[0]
        if (!box) return null
        const move = resolveBadgeDragDelta({
          geometry: shown,
          family: only.family,
          box,
          delta: rawDelta,
          threshold,
          allowX: shown.fixedX[only.family] !== true,
          excludeItemId: only.kind === "item" ? only.id : undefined,
          grid: gridOn,
        })
        return { delta: move.delta, guides: move.guides }
      }
      const members: BadgeDragSelectionMember[] = []
      for (const target of targets) {
        const memberBox = boxOf(target)
        if (!memberBox) continue
        members.push({ box: memberBox, family: target.family, fixedX: shown.fixedX[target.family] === true })
      }
      if (members.length === 0) return null
      const move = resolveBadgeSelectionDragDelta({
        geometry: shown,
        members,
        delta: rawDelta,
        threshold,
        excludeItemIds: targets.flatMap((target) => (target.kind === "item" ? [target.id] : [])),
        grid: gridOn,
      })
      return { delta: move.delta, guides: move.guides }
    },
    [boxOf, shown, gridOn],
  )

  const commit = useCallback(
    (state: DragState) => {
      const box = rootRef.current?.getBoundingClientRect()
      if (!box || !shown) return
      const raw = screenToCanvasDelta({
        dx: state.dx,
        dy: state.dy,
        displayWidth: box.width,
        canvasW: shown.canvasW,
      })
      const targets = state.targets
      const move = resolveMove({
        targets,
        box: boxOf(state.target),
        rawDelta: raw,
        displayWidth: box.width,
        alt: state.alt,
      })
      if (!move) return
      const delta = move.delta
      if (Math.round(delta.x) === 0 && Math.round(delta.y) === 0) return
      write(targets, delta)
      setPending({
        keys: targets.map(targetKey),
        dx: delta.x,
        dy: delta.y,
        ratio: 1,
        displayWidth: box.width,
        baseUrl: geometryUrl,
        expiresAt: Date.now() + PENDING_TTL_MS,
      })
    },
    [boxOf, geometryUrl, resolveMove, shown, write],
  )

  useEffect(() => {
    if (!pending) return
    if (geometryUrl !== pending.baseUrl) {
      setPending(null)
      return
    }
    if (Date.now() >= pending.expiresAt) {
      setPending(null)
      return
    }
    const timer = setTimeout(() => setPending(null), pending.expiresAt - Date.now())
    return () => clearTimeout(timer)
  }, [pending, geometryUrl])

  const frameCanvasW = shown?.canvasW ?? 500
  const frameCanvasH = shown?.canvasH ?? 750
  /** Frames of a notch tab (separate column / quality group): X picks the edge, Y slides. */
  const isNotchFrameFamily = (family: FrameFamily): boolean =>
    (family === "separate" && separateNotch) || (family === "quality" && qualityNotch)
  const frameDisplayOf = (family: FrameFamily): BadgeFrame | null => (family === "network" ? frameNetwork : family === "quality" ? frameQuality : family === "separate" ? frameSeparate : family === "logo" ? frameLogo : family === "rank" ? frameRank : family === "extra" ? frameExtra : family === "genre" ? frameGenre : null)
  // Cornice (virtuale o esplicita) disegnata sopra l'handle: l'handle non riceve puntatore.
  const frameOverlays = (family: BadgeDragFamily): boolean =>
    frameSurface && (BADGE_FRAME_FAMILIES as readonly string[]).includes(family) && frameDisplayOf(family as FrameFamily) !== null

  /** Scrive una cornice in una sola update (valore canonico `x,y,w,h`). */
  const writeFrame = (family: FrameFamily, frame: BadgeFrame) => {
    if (titleFrameSurface && adapter?.setTitleFrame) {
      adapter.setTitleFrame(family, serializeBadgeFrame(frame))
      return
    }
    if (!frameCtx) return
    frameCtx.setDefaultFrame(family, serializeBadgeFrame(frame), shape, frameLayout)
  }
  /** Reset: torna alla cornice virtuale (automatica) della famiglia. */
  const clearFrame = (family: FrameFamily) => {
    if (titleFrameSurface && adapter?.setTitleFrame) {
      adapter.setTitleFrame(family, null)
      return
    }
    if (!frameCtx) return
    frameCtx.setDefaultFrame(family, null, shape, frameLayout)
  }

  /** Cornice proposta dal puntatore: px schermo -> canvas -> permille (stesso helper del drag). */
  const frameProposal = (
    e: { readonly clientX: number; readonly clientY: number; readonly altKey?: boolean },
    prev: FrameGesture,
  ): FrameGesture => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return prev
    const raw = screenToCanvasDelta({
      dx: e.clientX - prev.startX,
      dy: e.clientY - prev.startY,
      displayWidth: rect.width,
      canvasW: frameCanvasW,
    })
    // Magnete (stessi bersagli dei badge + bordi poster + griglia). Alt
    // disattiva (convenzione del drag). Il delta snappato entra in
    // moveFrame/resizeFrame PRIMA del clamp canonico.
    const moved = Math.round(raw.x) !== 0 || Math.round(raw.y) !== 0
    const snapped = moved && shown
      ? computeFrameSnapPx({
          geometry: shown,
          family: prev.family,
          box: frameBoxPx(prev.base, frameCanvasW, frameCanvasH),
          delta: raw,
          threshold: effectiveSnapThreshold(snapThresholdCanvas(rect.width, frameCanvasW), e.altKey === true),
          grid: gridOn,
          edges: prev.mode === "resize" ? frameCornerEdges(prev.corner ?? "se") : undefined,
        })
      : { delta: raw, guides: [] as readonly BadgeSnapGuide[] }
    const dx = Math.round((snapped.delta.x * 1000) / frameCanvasW)
    const dy = Math.round((snapped.delta.y * 1000) / frameCanvasH)
    let live =
      prev.mode === "move" ? moveFrame(prev.base, dx, dy) : resizeFrame(prev.base, prev.corner ?? "se", dx, dy)
    // Notch: la X sceglie il bordo (destra/sinistra), la Y scorre lungo tutto il
    // bordo. Il resize (w/h) resta libero: la linguetta è scalabile.
    if (isNotchFrameFamily(prev.family) && prev.mode === "move") {
      const edge = live.x + live.w / 2 >= 500 ? "right" : "left"
      const edgeFrame = notchFrameToEdge(live, edge)
      live = edgeFrame
    }
    if (sameBadgeFrame(live, prev.live) && snapped.guides.length === prev.guides.length) return prev
    return { ...prev, live, guides: snapped.guides }
  }

  const onFramePointerDown = (family: FrameFamily, mode: "move" | "resize", corner: FrameCorner | null) =>
    (e: React.PointerEvent<HTMLDivElement>) => {
      const base = frameDisplayOf(family)
      if (!base || !frameSurface) return
      setFrameSel(family)
      // Resize ignores the drag-mode switch (explicit affordance), move follows it.
      if (mode === "move" && !dragMode) return
      e.stopPropagation()
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture?.(e.pointerId)
      setFrameGesture({ family, mode, corner, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, base, live: base, guides: [] })
    }
  const onFramePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    setFrameGesture((prev) => (prev && prev.pointerId === e.pointerId ? frameProposal(e, prev) : prev))
  }
  const onFramePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = frameGesture
    if (!gesture || gesture.pointerId !== e.pointerId) return
    setFrameGesture(null)
    if (!sameBadgeFrame(gesture.live, gesture.base)) writeFrame(gesture.family, gesture.live)
  }
  const onFrameCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (frameGesture?.pointerId === e.pointerId) setFrameGesture(null)
  }
  /** Tastiera: frecce = 5 permille, Shift = 50. Una scrittura per tasto. */
  const onFrameKeyDown = (family: FrameFamily) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    const base = frameDisplayOf(family)
    const vector = FRAME_KEY_VECTORS[e.key]
    if (!base || !frameSurface || !vector) return
    e.preventDefault()
    e.stopPropagation()
    // Notch: su/giù scorrono lungo il bordo; sinistra/destra scelgono il bordo.
    if (isNotchFrameFamily(family)) {
      if (vector.x !== 0) {
        const edge = vector.x > 0 ? "right" : "left"
        const next = notchFrameToEdge(base, edge)
        if (!sameBadgeFrame(next, base)) writeFrame(family, next)
        return
      }
      if (vector.y !== 0) {
        const step = e.shiftKey ? FRAME_NUDGE_LARGE : FRAME_NUDGE
        const next = moveFrame(base, 0, vector.y * step)
        if (!sameBadgeFrame(next, base)) writeFrame(family, next)
      }
      return
    }
    const step = e.shiftKey ? FRAME_NUDGE_LARGE : FRAME_NUDGE
    const next = moveFrame(base, vector.x * step, vector.y * step)
    if (!sameBadgeFrame(next, base)) writeFrame(family, next)
  }

  const handles = useMemo(() => {
    if (!shown) return []
    const out: { family: BadgeDragFamily; box: BadgeDragBox; xLocked: boolean }[] = []
    for (const family of FAMILY_ORDER) {
      const box = shown.boxes[family]
      if (!box) continue
      // A framed family is moved by its frame rect, never by its own handle.
      if (isFramedFamily(family)) continue
      // Frozen network: the server locks BOTH axes for this family; offering a
      // handle would promise a movement the renderer ignores.
      if (family === "network" && networkHandleLocked) continue
      out.push({ family, box, xLocked: shown.fixedX[family] === true })
    }
    return out
  }, [shown, networkHandleLocked, isFramedFamily])

  // Selection sanitising: a target that disappears from the render
  // (layout/style switch, missing data, merged Dolby combo) cannot stay
  // selected, and switching the target LEVEL drops a selection the new level
  // does not hit-test. Both keep the array identity when nothing changed (no
  // render loop).
  useEffect(() => {
    setSelected((prev) => {
      const next = prev.filter((target) => {
        // A family that becomes frozen (follow switched OFF) loses its handle:
        // drop it from the selection so it can never ride another drag.
        if (target.kind === "family" && target.family === "network" && networkHandleLocked) return false
        if (target.kind === "family" && isFramedFamily(target.family)) return false
        if (target.kind === "item" && target.family === "quality" && framedQuality) return false
        if (target.kind === "item" && target.family === "separate" && framedSeparate) return false
        return !!boxOf(target)
      }).slice(0, 64)
      return next.length === prev.length ? prev : next
    })
  }, [shown, boxOf, networkHandleLocked, isFramedFamily, framedQuality, framedSeparate])

  useEffect(() => {
    setSelected((prev) => (prev.length === 0 ? prev : []))
  }, [targetLevel])

  /**
   * Double-click reset: canonical position AND scale for the SELECTED groups in
   * the active whole-poster layout (plus the per-item corrections those
   * families own), or removal of the selected items' corrections. Everything is
   * written in one update per kind; nothing else is touched.
   */
  const resetTargets = useCallback(
    (targets: readonly DragTarget[]) => {
      if (!shown) return
      const list = normalizeTargets(targets)
      const families = [...new Set(
        list.flatMap((target) =>
          target.kind === "family" && badgeResetApplies(target.family, shown.layout)
            ? [target.family as BadgeGeometryFamily]
            : [],
        ),
      )]
      const items = list.flatMap((target) => (target.kind === "item" ? [itemWriteId(target)] : []))
      if (families.length > 0) defaults.resetFamilies(families)
      if (items.length > 0) defaults.resetItems(items)
      if (families.length > 0 || items.length > 0) setPending(null)
    },
    [defaults, itemWriteId, shown],
  )

  const isSelectedTarget = useCallback(
    (target: DragTarget) => selected.some((entry) => sameTarget(entry, target)),
    [selected],
  )

  /**
   * Explicit REJOIN of the SELECTED targets (recovery, never the preset-aware
   * reset): the whole quality group drops every stored quality correction
   * (hidden marks included, no dependency on the reported boxes) and a selected
   * single badge drops its own correction only. Group position/scale, the other
   * family and the applied-preset reference are untouched; the pending
   * optimistic overlay is dropped so it can never draw the removed delta on top
   * of the recomposed boxes.
   */
  const rejoinTargets = useCallback(
    (targets: readonly DragTarget[]) => {
      if (!shown) return
      const list = normalizeTargets(targets)
      const families = list.flatMap((target) =>
        target.kind === "family" && target.family === "quality" ? [target.family] : [],
      )
      const items = list.flatMap((target) => (target.kind === "item" ? [itemWriteId(target)] : []))
      if (families.length === 0 && items.length === 0) return
      defaults.rejoin({ families, items })
      setPending(null)
    },
    [defaults, itemWriteId, shown],
  )

  /** Targets of the current selection this recovery control can act on. */
  const rejoinable = normalizeTargets(selected).filter((target) =>
    target.kind === "family" ? target.family === "quality" : true,
  )

  const onPointerDown = (target: DragTarget) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || !shown) return
    // Keep the gesture off the zoom target and the surrounding card.
    e.preventDefault()
    e.stopPropagation()
    pressRef.current = true
    const additive = e.metaKey || e.ctrlKey
    // Windows-like selection: Ctrl/Cmd toggles, a plain press on a member of a
    // multi-selection keeps the whole set (so it can be dragged together), a
    // plain press elsewhere selects only that target.
    let nextSelection: readonly DragTarget[]
    if (additive) {
      nextSelection = isSelectedTarget(target)
        ? selected.filter((entry) => !sameTarget(entry, target))
        : [...selected, target]
    } else if (isSelectedTarget(target)) {
      nextSelection = selected
    } else {
      nextSelection = [target]
    }
    nextSelection = normalizeTargets(nextSelection)
    setSelected(nextSelection)
    // Drag mode OFF: click still selects (so the corner handles are reachable)
    // but the body never moves with the pointer.
    if (!dragMode) return
    // Ctrl/Cmd toggling a target OFF never starts a move.
    if (!nextSelection.some((entry) => sameTarget(entry, target))) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const displayWidth = rootRef.current?.getBoundingClientRect().width ?? 0
    const key = targetKey(target)
    const last = lastGestureRef.current
    const maybeDouble = !!last && last.key === key && Date.now() - last.at < 350
    setDrag({
      target,
      targets: nextSelection,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      displayWidth,
      maybeDouble,
      additive,
      dx: 0,
      dy: 0,
      alt: e.altKey,
    })
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    e.stopPropagation()
    setDrag({ ...drag, dx: e.clientX - drag.startX, dy: e.clientY - drag.startY, alt: e.altKey })
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pressRef.current = false
    if (!drag || e.pointerId !== drag.pointerId) return
    e.stopPropagation()
    const done = drag
    setDrag(null)
    lastGestureRef.current = { key: targetKey(done.target), at: Date.now() }
    // A double-click must not commit its own pointer drag: the second press
    // and release of the pair is a reset gesture, not a movement.
    const moved = Math.hypot(done.dx, done.dy)
    if (done.maybeDouble && moved < 4) return
    // Click without a move on a member of a multi-selection collapses the
    // selection onto that member (never on Ctrl/Cmd, which is a toggle). A
    // single-target press keeps the historic behaviour: the commit itself drops
    // a rounded zero delta, so a tiny nudge still writes what it asks for.
    if (moved < 3 && !done.additive && done.targets.length > 1) {
      setSelected([done.target])
      return
    }
    commit(done)
  }

  const onDoubleClick = (target: DragTarget) => (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    lastGestureRef.current = null
    // The gesture resets what is selected; a double-click outside the current
    // selection resets only that target.
    resetTargets(isSelectedTarget(target) ? selected : [target])
  }

  const onKeyDown = (target: DragTarget, xLocked: boolean) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!shown) return
    const step = e.shiftKey ? 10 : 1
    const delta = { x: 0, y: 0 }
    if (e.key === "ArrowLeft" && !xLocked) delta.x = -step
    else if (e.key === "ArrowRight" && !xLocked) delta.x = step
    else if (e.key === "ArrowUp") delta.y = -step
    else if (e.key === "ArrowDown") delta.y = step
    else return
    e.preventDefault()
    e.stopPropagation()
    // A selected target nudges the WHOLE selection (same shared, contained
    // delta as the pointer gesture); an unselected one nudges only itself.
    const targets = isSelectedTarget(target) ? selected : [target]
    // Same containment as a pointer drag (snapping off): one step can never
    // push a box past an edge either.
    const move = resolveMove({
      targets,
      box: boxOf(target),
      rawDelta: delta,
      displayWidth: 0,
      alt: false,
    })
    if (!move || (move.delta.x === 0 && move.delta.y === 0)) return
    write(targets, move.delta)
  }

  /* ------------------------------------------------------------------ */
  /* Corner resize (aspect-preserving, ignores the drag-mode toggle)     */
  /* ------------------------------------------------------------------ */

  const onResizeDown = (target: DragTarget) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || !shown) return
    // Never a move gesture and never a dialog close: this press is a resize.
    e.preventDefault()
    e.stopPropagation()
    pressRef.current = false
    // Resize is a single-target gesture: a multi-selection collapses onto the
    // resized element.
    if (!(selected.length === 1 && isSelectedTarget(target))) setSelected([target])
    const box = boxOf(target)
    // Centre of the DRAWN element (the overlay box), not of the root: corner
    // handles are siblings of the element handle, so the parent rect is wrong.
    const drawnEl = rootRef.current?.querySelector<HTMLElement>(
      `[data-testid="${handleTestId(target)}"]`,
    )
    const rect = drawnEl?.getBoundingClientRect()
    const plot = rootRef.current?.getBoundingClientRect()
    if (!box || !rect || rect.width <= 0 || rect.height <= 0) return
    if (!plot || plot.width <= 0 || plot.height <= 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    const startScale = effectiveScale(target, shown)
    setResize({
      target,
      pointerId: e.pointerId,
      start: {
        // Poster scale (not the element size): screen px -> canvas px.
        x: (e.clientX - center.x) * (shown.canvasW / plot.width),
        y: (e.clientY - center.y) * (shown.canvasH / plot.height),
      },
      center,
      screenW: plot.width,
      screenH: plot.height,
      canvasW: shown.canvasW,
      canvasH: shown.canvasH,
      box,
      startScale,
      anchor: scaleAnchorOf(target.family),
      titleMax,
      scale: startScale,
    })
  }

  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resize || e.pointerId !== resize.pointerId) return
    e.stopPropagation()
    const current = {
      x: (e.clientX - resize.center.x) * (resize.canvasW / resize.screenW),
      y: (e.clientY - resize.center.y) * (resize.canvasH / resize.screenH),
    }
    const next = resolveBadgeResizeScale({
      family: resize.target.family,
      startScale: resize.startScale,
      box: resize.box,
      start: resize.start,
      current,
      canvasW: resize.canvasW,
      canvasH: resize.canvasH,
      anchor: resize.anchor,
      titleMax: resize.titleMax,
    })
    if (next.scale !== resize.scale) setResize({ ...resize, scale: next.scale })
  }

  const onResizeUp = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!resize || e.pointerId !== resize.pointerId) return
    e.stopPropagation()
    const done = resize
    setResize(null)
    // Cancel (or a no-op) never writes: the stored scale is what the pointer
    // actually asked for, never a half gesture.
    if (cancelled) return
    if (done.scale === done.startScale || done.startScale <= 0) return
    writeScale(done.target, done.scale)
    setPending({
      keys: [targetKey(done.target)],
      dx: 0,
      dy: 0,
      ratio: done.scale / done.startScale,
      displayWidth: 0,
      baseUrl: geometryUrl,
      expiresAt: Date.now() + PENDING_TTL_MS,
    })
  }

  const onResizeKeyDown = (target: DragTarget) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!shown) return
    const step = e.shiftKey ? 10 : 1
    let delta = 0
    if (e.key === "ArrowUp" || e.key === "ArrowRight") delta = step
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") delta = -step
    else return
    e.preventDefault()
    e.stopPropagation()
    const box = boxOf(target)
    if (!box) return
    const startScale = effectiveScale(target, shown)
    const next = stepBadgeResizeScale({
      family: target.family,
      startScale,
      step: delta,
      box,
      canvasW: shown.canvasW,
      canvasH: shown.canvasH,
      anchor: scaleAnchorOf(target.family),
      titleMax,
    })
    if (next.scale === startScale) return
    writeScale(target, next.scale)
  }

  /** Translation label of one target (group family or single item identity). */
  const labelOf = useCallback(
    (target: DragTarget): string => {
      if (target.kind === "family") return t(FAMILY_LABEL_KEY[target.family])
      const kind = badgeItemLabelKind(target.id)
      if (!kind) return target.id
      // A SLOT (painted or ghost) is a position, not a provider: the code
      // literal `Slot Rating <n>` is deliberate (no i18n key exists for it).
      if (kind.kind === "slot") return ratingSlotLabel(kind.slot)
      if (kind.kind === "rating") {
        const key = `ui.source_${kind.id}`
        const translated = t(key)
        return translated && translated !== key ? translated : kind.id.toUpperCase()
      }
      if (kind.kind === "tier") return t("ui.badgeQuality")
      if (kind.kind === "age") return t("ui.ageBadge")
      if (kind.kind === "combo") {
        return target.id === BADGE_ITEM_QUALITY_COMBO ? "Dolby Vision + Atmos" : t("ui.badgeQuality")
      }
      // A HOME is a content group of the quality stack, never a badge: its
      // label reuses the EXISTING sources of the group (quality/age label, the
      // Dolby lockup literal, the A/V full names) behind the historical
      // "Slot N" code literal — no new i18n key, no per-locale label.
      if (kind.kind === "home") return `Slot ${qualityHomeBaseLabel(kind.home, t)}`
      const format = kind.kind === "format" ? kind.format : undefined
      const option = format ? VIDEO_FORMAT_OPTIONS.find((o) => o.id === format) : undefined
      return option?.fullName ?? (format ? format.toUpperCase() : t("ui.badgeQuality"))
    },
    [t],
  )

  /** Every target of the ACTIVE level that the overlay can hit-test. */
  const targetsOfLevel = (): DragTarget[] => {
    if (!shown) return []
    if (targetLevel === "group") {
      return FAMILY_ORDER.flatMap((family) =>
        shown.boxes[family] && !(family === "network" && networkHandleLocked) && !isFramedFamily(family)
          ? [{ kind: "family", family } as DragTarget]
          : [],
      )
    }
    return itemHandles
      .filter((item) => !(item.family === "quality" && framedQuality))
      .map((item) => ({ kind: "item", id: item.id, family: item.family }) as DragTarget)
  }

  /**
   * Focus must not replace a selection that a pointer press is building
   * (browsers focus the handle on mousedown, right before the Ctrl/Cmd toggle).
   * Keyboard focus still selects, so Tab + arrows + corners stay available.
   */
  const focusTarget = (target: DragTarget) => {
    if (pressRef.current) return
    setSelected((prev) => (prev.some((entry) => sameTarget(entry, target)) ? prev : [target]))
  }

  /* ------------------------------------------------------------------ */
  /* Marquee selection on the empty poster background                    */
  /* ------------------------------------------------------------------ */

  const onBackdropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || !shown) return
    e.preventDefault()
    e.stopPropagation()
    pressRef.current = true
    const plot = rootRef.current?.getBoundingClientRect()
    if (!plot || plot.width <= 0 || plot.height <= 0) return
    const x = e.clientX - plot.left
    const y = e.clientY - plot.top
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setMarquee({
      pointerId: e.pointerId,
      additive: e.metaKey || e.ctrlKey,
      base: selected,
      x0: x,
      y0: y,
      x1: x,
      y1: y,
    })
  }

  const onBackdropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!marquee || e.pointerId !== marquee.pointerId) return
    e.stopPropagation()
    const plot = rootRef.current?.getBoundingClientRect()
    if (!plot) return
    setMarquee({ ...marquee, x1: e.clientX - plot.left, y1: e.clientY - plot.top })
  }

  const onBackdropPointerUp = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    pressRef.current = false
    if (!marquee || e.pointerId !== marquee.pointerId) return
    e.stopPropagation()
    const done = marquee
    setMarquee(null)
    if (cancelled || !shown) return
    const plot = rootRef.current?.getBoundingClientRect()
    if (!plot || plot.width <= 0 || plot.height <= 0) return
    // A click on the empty poster clears the selection (a drag selects).
    if (Math.abs(done.x1 - done.x0) < 3 && Math.abs(done.y1 - done.y0) < 3) {
      if (!done.additive) setSelected((prev) => (prev.length === 0 ? prev : []))
      return
    }
    const ratioX = shown.canvasW / plot.width
    const ratioY = shown.canvasH / plot.height
    const rect = {
      left: Math.min(done.x0, done.x1) * ratioX,
      right: Math.max(done.x0, done.x1) * ratioX,
      top: Math.min(done.y0, done.y1) * ratioY,
      bottom: Math.max(done.y0, done.y1) * ratioY,
    }
    const hits = targetsOfLevel().filter((target) => {
      const box = boxOf(target)
      if (!box) return false
      return box.left < rect.right && box.left + box.w > rect.left && box.top < rect.bottom && box.top + box.h > rect.top
    })
    setSelected(normalizeTargets(done.additive ? [...done.base, ...hits] : hits))
  }

  if (!enabled || !shown) return null

  const layout = topBadgeLayout(shown.layout, shown.kind)
  const marqueeRect = marquee
    ? {
        left: Math.min(marquee.x0, marquee.x1),
        top: Math.min(marquee.y0, marquee.y1),
        width: Math.abs(marquee.x1 - marquee.x0),
        height: Math.abs(marquee.y1 - marquee.y0),
      }
    : null
  const pendingFor = (target: DragTarget): PendingState | null => {
    if (!pending) return null
    if (!pending.keys.includes(targetKey(target))) return null
    if (geometryUrl !== pending.baseUrl) return null
    return pending
  }

  // Live snapping + containment for the dragged SET: the delta drawn, the
  // delta written on release. Guides come from the same computation, so what
  // you see aligned is what gets stored (a guide the clamp refused is dropped).
  const dragMove =
    drag && drag.displayWidth > 0
      ? resolveMove({
          targets: drag.targets,
          box: boxOf(drag.target),
          rawDelta: screenToCanvasDelta({
            dx: drag.dx,
            dy: drag.dy,
            displayWidth: drag.displayWidth,
            canvasW: shown.canvasW,
          }),
          displayWidth: drag.displayWidth,
          alt: drag.alt,
        })
      : null
  const dragScreenDelta =
    drag && dragMove && drag.displayWidth > 0
      ? canvasToScreenDelta({
          dx: dragMove.delta.x,
          dy: dragMove.delta.y,
          displayWidth: drag.displayWidth,
          canvasW: shown.canvasW,
        })
      : null
  const guides: readonly BadgeSnapGuide[] = frameGesture ? frameGesture.guides : (dragMove?.guides ?? [])
  const dragCenterGuides = !!drag && dragMode
  /** A target currently moved by the live gesture (whole selection). */
  const isDragMember = (target: DragTarget): boolean =>
    !!drag && drag.targets.some((entry) => sameTarget(entry, target))

  /**
   * Drawn geometry of one target box: the reported box, moved by the live or
   * pending drag delta and scaled by the live/pending resize ratio about its
   * own centre. Editor-only projection of the SAME numbers that are written,
   * never a second layout.
   */
  const drawnBoxFor = (box: BadgeDragBox, target: DragTarget, dragging: boolean, resizing: boolean) => {
    const isDragging = dragging
    const optimistic = pendingFor(target)
    const pendingScreen =
      optimistic && optimistic.displayWidth > 0
        ? canvasToScreenDelta({
            dx: optimistic.dx,
            dy: optimistic.dy,
            displayWidth: optimistic.displayWidth,
            canvasW: shown.canvasW,
          })
        : { x: optimistic?.dx ?? 0, y: optimistic?.dy ?? 0 }
    const dx = isDragging && dragScreenDelta ? dragScreenDelta.x : pendingScreen.x
    const dy = isDragging && dragScreenDelta ? dragScreenDelta.y : pendingScreen.y
    const ratio =
      resizing && resize && resize.startScale > 0
        ? resize.scale / resize.startScale
        : optimistic && optimistic.ratio > 0
          ? optimistic.ratio
          : 1
    const w = box.w * ratio
    const h = box.h * ratio
    // Grow about the SAME point the renderer anchors the scale at (quality
    // right/top, network left/top, title bottom-centre, Card numeral
    // gutter/baseline, …): a centre-only preview moved the element away from
    // where the committed render puts it (visible jump on release).
    const anchor = scaleAnchorOf(target.family)
    const left = box.left - (w - box.w) * anchor.x
    const top = box.top - (h - box.h) * anchor.y
    return {
      left: `calc(${(left / shown.canvasW) * 100}% + ${dx}px)`,
      top: `calc(${(top / shown.canvasH) * 100}% + ${dy}px)`,
      width: `${(w / shown.canvasW) * 100}%`,
      height: `${(h / shown.canvasH) * 100}%`,
      leftPct: (left / shown.canvasW) * 100,
      topPct: (top / shown.canvasH) * 100,
      wPct: (w / shown.canvasW) * 100,
      hPct: (h / shown.canvasH) * 100,
      dx,
      dy,
      ratio,
    }
  }

  const drawnBox = (target: DragTarget) => {
    const box = boxOf(target)
    if (!box) return null
    return drawnBoxFor(box, target, isDragMember(target), sameTarget(resize?.target, target))
  }

  const resizeCorners = (target: DragTarget) => {
    const draw = drawnBox(target)
    if (!draw) return null
    const label = labelOf(target)
    return RESIZE_CORNERS.map((corner) => {
      const xPct = corner === "nw" || corner === "sw" ? draw.leftPct : draw.leftPct + draw.wPct
      const yPct = corner === "nw" || corner === "ne" ? draw.topPct : draw.topPct + draw.hPct
      return (
        <div
          key={`${targetKey(target)}-${corner}`}
          role="button"
          tabIndex={0}
          aria-label={t("ui.badgeResizeCorner", { family: label })}
          title={t("ui.badgeResizeCorner", { family: label })}
          data-testid={`badge-resize-handle-${targetKey(target).slice(2)}-${corner}`}
          data-corner={corner}
          onPointerDown={onResizeDown(target)}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={(e) => onResizeUp(e, true)}
          onKeyDown={onResizeKeyDown(target)}
          className={`absolute pointer-events-auto touch-none select-none rounded-sm border border-white bg-accent-orange shadow-md ${
            corner === "nw" || corner === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize"
          } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white`}
          style={{
            left: `calc(${xPct}% + ${draw.dx}px)`,
            top: `calc(${yPct}% + ${draw.dy}px)`,
            width: RESIZE_HANDLE_PX,
            height: RESIZE_HANDLE_PX,
            transform: "translate(-50%, -50%)",
          }}
        />
      )
    })
  }

  return (
    <div
      ref={rootRef}
      data-testid={testId ?? "badge-drag-layer"}
      data-badge-drag="on"
      data-drag-mode={dragMode ? "on" : "off"}
      data-kind={shown.kind ?? "none"}
      data-layout={shown.layout ?? "unknown"}
      data-item-count={itemHandles.length}
      className="absolute inset-0 z-10 pointer-events-none"
    >
      {/* Empty poster areas clear the selection (never closes the dialog). */}
      <div
        data-testid="badge-drag-backdrop"
        aria-hidden="true"
        className="absolute inset-0 pointer-events-auto"
        onPointerDown={onBackdropPointerDown}
        onPointerMove={onBackdropPointerMove}
        onPointerUp={onBackdropPointerUp}
        onPointerCancel={(e) => onBackdropPointerUp(e, true)}
      />
      {/* Editor-only recovery toolbar of the current selection: a real button
          (keyboard reachable, labelled) because the transform panel is not
          available here. It only DELETES the selected badges' own corrections. */}
      {rejoinable.length > 0 && (
        <div
          data-testid="badge-drag-rejoin-bar"
          className="absolute left-2 top-2 z-20 flex items-center gap-1 pointer-events-auto"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label={rejoinable.some((target) => target.kind === "family") ? t("ui.badgeGroupRejoin") : t("ui.badgeItemRejoin")}
            title={t("ui.badgeRejoinHint")}
            data-testid="badge-drag-rejoin"
            onClick={() => rejoinTargets(rejoinable)}
            className="min-h-[28px] rounded-md border border-sky-300/60 bg-black/70 px-2 text-[11px] font-semibold text-sky-100 backdrop-blur-sm transition-colors hover:border-sky-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/80 cursor-pointer"
          >
            {rejoinable.some((target) => target.kind === "family") ? t("ui.badgeGroupRejoin") : t("ui.badgeItemRejoin")}
          </button>
        </div>
      )}
      {/* Marquee (rubber band) of the current selection gesture: editor-only,
          drawn in screen px over the empty poster background. */}
      {marqueeRect && (
        <div
          data-testid="badge-drag-marquee"
          aria-hidden="true"
          className="absolute border border-sky-300/80 bg-sky-300/10 pointer-events-none"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
        />
      )}
      {gridOn ? <DragGridOverlay /> : null}
      {/* Editor-only alignment guides: the poster centre while dragging, plus a
          solid line on every axis the box snapped to. Never rendered into the
          poster itself. */}
      {dragCenterGuides && (
        <>
          <div
            data-testid="badge-drag-center-guide-x"
            aria-hidden="true"
            className="absolute top-0 bottom-0 w-px bg-white/25"
            style={{ left: "50%" }}
          />
          <div
            data-testid="badge-drag-center-guide-y"
            aria-hidden="true"
            className="absolute left-0 right-0 h-px bg-white/25"
            style={{ top: "50%" }}
          />
        </>
      )}
      {guides.map((guide) =>
        guide.axis === "x" ? (
          <div
            key="guide-x"
            data-testid="badge-drag-guide-x"
            data-center={guide.center ? "true" : undefined}
            aria-hidden="true"
            className={`absolute top-0 bottom-0 w-px ${guide.center ? "bg-accent-orange/90" : "bg-white/80"}`}
            style={{ left: `${(guide.pos / shown.canvasW) * 100}%` }}
          />
        ) : (
          <div
            key="guide-y"
            data-testid="badge-drag-guide-y"
            data-center={guide.center ? "true" : undefined}
            aria-hidden="true"
            className={`absolute left-0 right-0 h-px ${guide.center ? "bg-accent-orange/90" : "bg-white/80"}`}
            style={{ top: `${(guide.pos / shown.canvasH) * 100}%` }}
          />
        ),
      )}
      {frameSurface && BADGE_FRAME_FAMILIES.map((family) => {
        const base = frameDisplayOf(family)
        if (!base) return null
        const gesturing = frameGesture?.family === family ? frameGesture : null
        const live = gesturing ? gesturing.live : base
        const label = t(family === "quality" ? "ui.badgeQuality" : BADGE_FRAME_REGISTRY[family].labelKey)
        const explicit = ({ network: frameNetworkExplicit, quality: frameQualityExplicit, separate: frameSeparateExplicit, logo: frameLogoExplicit, rank: frameRankExplicit, extra: frameExtraExplicit, genre: frameGenreExplicit } as Record<FrameFamily, BadgeFrame | null>)[family]
        // Stati della cornice: rest = contorno tratteggiato leggero; hover/selected
        // riusano i toni dei riquadri badge (sky) o l'arancio per la cornice esplicita.
        // Notch (rating separati): cornice "classica" (sky/arancione) ma
        // scalabile. Le altre famiglie usano la cornice viola (fucsia).
        const notchTone = family === "separate" && separateNotch
        const frameTone = (state: "rest" | "hover" | "selected", isExplicit: boolean): string => {
          if (state === "rest") return notchTone ? "border-white/40 bg-transparent" : "border-white/30 bg-transparent"
          if (notchTone) {
            if (isExplicit) return state === "selected" ? "border-accent-orange bg-accent-orange/15" : "border-accent-orange/80 bg-accent-orange/10"
            return state === "selected" ? "border-sky-300 bg-sky-300/15" : "border-sky-300/80 bg-sky-300/10"
          }
          return state === "selected" ? "border-fuchsia-400 bg-fuchsia-400/15" : "border-fuchsia-400/80 bg-fuchsia-400/10"
        }
        return (
          <div
            key={`frame-${family}`}
            role="group"
            tabIndex={0}
            aria-label={label}
            title={`${label} — ${t("ui.badgeFrameHint")}`}
            data-explicit={explicit ? "1" : "0"}
            data-testid={`badge-frame-${family}`}
            data-frame={serializeBadgeFrame(live)}
            data-gesture={gesturing?.mode}
            data-state={frameSel === family ? "selected" : frameHover === family ? "hover" : "rest"}
            data-frame-family={family}
            onPointerEnter={() => setFrameHover(family)}
            onPointerLeave={() => setFrameHover((prev) => (prev === family ? null : prev))}
            onPointerDown={onFramePointerDown(family, "move", null)}
            onPointerMove={onFramePointerMove}
            onPointerUp={onFramePointerUp}
            onPointerCancel={onFrameCancel}
            onKeyDown={onFrameKeyDown(family)}
            onDoubleClick={(e) => {
              // Doppio click = reset alla cornice automatica (come il reset degli item).
              e.preventDefault()
              e.stopPropagation()
              clearFrame(family)
            }}
            className={`absolute pointer-events-auto touch-none select-none rounded-sm border border-dashed focus-visible:outline-none focus-visible:ring-2 ${frameTone(frameSel === family ? "selected" : frameHover === family ? "hover" : "rest", explicit !== null)} ${gesturing ? "cursor-grabbing" : "cursor-pointer"}`}
            style={{
              left: `${live.x / 10}%`,
              top: `${live.y / 10}%`,
              width: `${live.w / 10}%`,
              height: `${live.h / 10}%`,
            }}
          >
            {explicit && frameSel === family && (
              <button
                type="button"
                data-testid={`badge-frame-${family}-reset`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  clearFrame(family)
                }}
                className="absolute right-0 -top-5 rounded bg-black/70 px-1.5 text-[10px] text-fuchsia-100 hover:bg-black/90"
              >
                {t("ui.badgeFrameReset")}
              </button>
            )}
            {family === "logo" && explicit && frameSel === family && (() => {
              // Allineamento verticale del logo nella cornice: 0 basso (a assente), 1 centro, 2 alto.
              const step = live.a === 0 ? 2 : live.a === 1 ? 1 : 0
              const setStep = (s: number) => {
                const box = { x: live.x, y: live.y, w: live.w, h: live.h }
                writeFrame("logo", s === 2 ? { ...box, a: 0 } : s === 1 ? { ...box, a: 1 } : box)
              }
              const btn = "h-5 w-5 rounded bg-black/70 text-[10px] leading-none text-fuchsia-100 hover:bg-black/90 disabled:opacity-40"
              return (
                <div
                  data-testid="logo-frame-align-group"
                  // Di fianco alla cornice: a destra, a sinistra se non c'è spazio.
                  className={`absolute top-1/2 flex -translate-y-1/2 flex-col gap-1 ${live.x + live.w > 900 ? "right-full mr-1" : "left-full ml-1"}`}
                >
                  {([["up", "▲", step + 1, step >= 2, "ui.logoFrameAlignUp"], ["down", "▼", step - 1, step <= 0, "ui.logoFrameAlignDown"]] as const).map(([dir, glyph, next, off, key]) => (
                    <button
                      key={dir}
                      type="button"
                      data-testid={`logo-frame-align-${dir}`}
                      aria-label={t(key)}
                      title={t(key)}
                      disabled={off}
                      onPointerDown={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        setStep(next)
                      }}
                      className={btn}
                    >
                      {glyph}
                    </button>
                  ))}
                </div>
              )
            })()}
            {frameSel === family && RESIZE_CORNERS.map((corner) => (
              <div
                key={corner}
                aria-hidden="true"
                data-testid={`badge-frame-${family}-resize-${corner}`}
                onPointerDown={onFramePointerDown(family, "resize", corner)}
                onPointerMove={onFramePointerMove}
                onPointerUp={onFramePointerUp}
                onPointerCancel={onFrameCancel}
                className="absolute h-3 w-3 touch-none rounded-sm border border-fuchsia-100 bg-fuchsia-500"
                style={{
                  left: corner.endsWith("w") ? 0 : "100%",
                  top: corner.startsWith("n") ? 0 : "100%",
                  transform: "translate(-50%, -50%)",
                  cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
                }}
              />
            ))}
          </div>
        )
      })}
      {targetLevel === "group" && handles.map(({ family, xLocked }) => {
        const target: DragTarget = { kind: "family", family }
        const dragging = isDragMember(target)
        const resizing = sameTarget(resize?.target ?? null, target)
        const draw = drawnBox(target)
        if (!draw) return null
        const isSelected = isSelectedTarget(target)
        const isTopSlot = family === "rank" || family === "extra"
        const label =
          isTopSlot && layout
            ? `${t(FAMILY_LABEL_KEY[family])} · ${t(layout === "ranked" ? "ui.badgeDragRanked" : "ui.badgeDragFallback")}`
            : t(FAMILY_LABEL_KEY[family])
        return (
          <div
            key={`family-${family}`}
            role="button"
            tabIndex={0}
            aria-label={label}
            aria-pressed={isSelected}
            title={`${label} — ${t("ui.badgeDragHint")} — ${t("ui.badgeResizeHint")}`}
            data-testid={`badge-drag-handle-${family}`}
            data-kind={isTopSlot ? (layout ?? "") : ""}
            data-x-locked={xLocked ? "true" : undefined}
            data-selected={isSelected ? "true" : undefined}
            onPointerDown={onPointerDown(target)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={onDoubleClick(target)}
            onKeyDown={onKeyDown(target, xLocked)}
            onFocus={() => focusTarget(target)}
            className={`absolute ${frameOverlays(family) ? "pointer-events-none" : "pointer-events-auto"} touch-none select-none rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/80 ${
              dragging || resizing
                ? "border-accent-orange bg-accent-orange/20 cursor-grabbing"
                : isSelected
                  ? "border-accent-orange bg-accent-orange/10"
                  : `border-dashed border-white/35 bg-white/5 hover:border-accent-orange/70 hover:bg-accent-orange/10 ${dragMode ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`
            }`}
            style={{
              left: draw.left,
              top: draw.top,
              width: draw.width,
              height: draw.height,
              // Keep a usable hit target while staying anchored to the box.
              minWidth: 14,
              minHeight: 14,
            }}
          />
        )
      })}
      {/* ITEM handles: one per separately composited badge, on the box the
          renderer reported for it. An item with a stored correction is marked
          (accent border) so tuned items are visible at a glance. An EMPTY place
          ghost (a quality HOME with nothing painted, or a rating SLOT past the
          last painted pill) is drawn DASHED (same handle, no badge under it):
          with a stored correction the dashed frame is exactly where that place
          will paint, and dragging it writes that home/slot. */}
      {targetLevel === "item" && itemHandles.filter((item) => !isShadowedGhost(item) && !(item.family === "quality" && framedQuality)).map((item) => {
        const target: DragTarget = { kind: "item", id: item.id, family: item.family }
        const dragging = isDragMember(target)
        const resizing = sameTarget(resize?.target ?? null, target)
        const draw = drawnBoxFor(item.box, target, dragging, resizing)
        const isSelected = isSelectedTarget(target)
        const label = labelOf(target)
        return (
          <div
            key={`item-${item.id}`}
            role="button"
            tabIndex={0}
            aria-label={label}
            aria-pressed={isSelected}
            title={`${label} — ${t("ui.badgeItemHint")}`}
            data-testid={`badge-item-handle-${item.id}`}
            data-item-family={item.family}
            data-custom={item.custom ? "true" : undefined}
            data-ghost={item.ghost ? "true" : undefined}
            data-selected={isSelected ? "true" : undefined}
            onPointerDown={onPointerDown(target)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={onDoubleClick(target)}
            onKeyDown={onKeyDown(target, false)}
            onFocus={() => focusTarget(target)}
            className={`absolute pointer-events-auto touch-none select-none rounded-[4px] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/80 ${
              dragging || resizing
                ? "border-sky-300 bg-sky-300/25 cursor-grabbing"
                : isSelected
                  ? `border-sky-300 bg-sky-300/15 ${item.ghost ? "border-dashed" : ""}`
                  : `${item.ghost ? "border-dashed" : "border-dotted"} ${item.custom ? "border-sky-300/90" : "border-white/30"} bg-transparent hover:border-sky-300/80 hover:bg-sky-300/10 ${dragMode ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`
            }`}
            style={{
              left: draw.left,
              top: draw.top,
              width: draw.width,
              height: draw.height,
              minWidth: 10,
              minHeight: 10,
            }}
          />
        )
      })}
      {/* Corner resize handles of the SINGLE selected target only (a
          multi-selection is a move gesture): explicit affordances (they work
          with drag mode off too), aspect-preserving and clamped to the family
          limits + the frame. */}
      {selected.length === 1 && resizeCorners(selected[0])}
    </div>
  )
}

/** testid of the element handle of a target (used to find its drawn box). */
function handleTestId(target: DragTarget): string {
  return target.kind === "family" ? `badge-drag-handle-${target.family}` : `badge-item-handle-${target.id}`
}
