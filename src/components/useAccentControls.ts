"use client"

/** Accent colours of the open title, as the editor shows and writes them. */
import { useEffect, useState } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { isManualAccent } from "@/lib/accent-color"
import { resolveAccentPickerDisplay, useEffectiveAccent } from "@/lib/useEffectiveAccent"

export interface AccentReadout {
  readonly id: "bottom" | "gradient" | "none" | "unused" | "detecting" | "unknown"
  readonly text: string
  readonly mono?: boolean
}

export function useAccentControls() {
  const accentColor = usePSelector((v) => v.accentColor)
  const accentColorTop = usePSelector((v) => v.accentColorTop)
  const setAccentColorTop = usePSelector((v) => v.setAccentColorTop)
  const autoAccentColor = usePSelector((v) => v.autoAccentColor)
  const setAccentColor = usePSelector((v) => v.setAccentColor)
  const previewUrl = usePSelector((v) => v.previewUrl)
  const { t } = useT()
  // Effective-accent display sync (display/canonical split, normative): the
  // server reports the hex ACTUALLY painted per band for the exact preview
  // URL rendered by <PosterPreview>. Transport is the `X-Pictorium-Accent`
  // response header of the image itself, parsed by the existing XHR blob load
  // (`usePosterPreview`, same bytes, zero extra requests) — this hook only
  // selects that display record (no JSON fetch in the normal flow). Display
  // state below NEVER feeds isManualAccent/ac=/mapping/globals — canonical
  // identity stays the legacy base (accentColor/autoAccentColor). The hook
  // resolves to loading while the current preview (re)loads and to unknown
  // for legacy/striped responses; the producer keeps the last successful
  // record while its preview URL is displayed, so the native picker works
  // even when this badge tab is opened minutes after the load. A late auto
  // record can never overwrite a manual selection — the picker keeps showing
  // accentColor verbatim while isManualAccent holds.
  const isCustomColorEarly = isManualAccent(accentColor, autoAccentColor)
  const manualTop = accentColorTop && accentColorTop !== "auto" ? accentColorTop : null
  const effective = useEffectiveAccent(previewUrl, !isCustomColorEarly || !manualTop)
  // Transient manual chooser (never persisted, never written to canonical
  // until the USER picks): keeps the manual path available while automatic
  // detection is loading/unknown. Resets on poster identity change.
  const [manualChooser, setManualChooser] = useState(false)
  useEffect(() => {
    setManualChooser(false)
  }, [previewUrl])

  const effectiveColor = accentColor || autoAccentColor || "#555555"
  const isCustomColor = isManualAccent(accentColor, autoAccentColor)
  const display = resolveAccentPickerDisplay(isCustomColor ? null : effective.meta)
  const autoPickerHex = display.pickerHex
  const autoReady = effective.status === "ready" && autoPickerHex != null
  const autoLoading = effective.status === "loading"
  // Bottom zone label: the picker lives in the genre card, so the bottom
  // (genre) shade is the named readout when it paints; the bottom-zone
  // gradient tint is named only when no badge paints (its own line); the top
  // shade is never shown as text — the picker simply carries its hex when it
  // is the sole painter.
  const bottomManual = effective.meta?.provGenre === "manual" && display.bottomHex != null
  // Confirmed-vs-unknown empty state (display-only): "paints nothing" holds
  // only when every side positively reports non-painting. A legacy/stripped
  // record carries an unknown gradient (fields absent, or a malformed paint
  // claim the sanitizer coerced) — usage is UNKNOWN there, never unused.
  const readyMeta = isCustomColor ? null : effective.meta
  const noPaintClaim = !display.bottomHex && !display.topHex && !display.gradientHex
  const allConfirmedOff =
    readyMeta != null &&
    readyMeta.genrePaints === false && readyMeta.provGenre === "not-painted" &&
    readyMeta.topPaints === false && readyMeta.provRank === "not-painted" &&
    readyMeta.gradientPaints === false && readyMeta.provGradient === "not-painted"
  const confirmedNone = !isCustomColor && effective.status === "ready" && noPaintClaim && allConfirmedOff
  const unknownNone = !isCustomColor && effective.status === "ready" && noPaintClaim && !allConfirmedOff
  // Native picker state: manual shows the exact manual hex; automatic shows
  // the effective painted shade (bottom, else gradient, else top);
  // loading/unknown shows an explicit
  // placeholder (never the base as actual). The chooser opens the native
  // control on the current placeholder as a clearly-labeled starting point
  // (opened only by the explicit manual action below) without writing
  // canonical until the user picks.
  const nativeEnabled = isCustomColor || manualChooser || autoReady
  const nativeValue = isCustomColor && accentColor
    ? accentColor
    : autoPickerHex ?? (manualChooser ? effectiveColor : "#555555")
  const hexFieldValue = isCustomColor
    ? (accentColor ?? "")
    : (autoPickerHex ?? (manualChooser ? (autoAccentColor ?? "") : ""))
  const hexFieldFallback = isCustomColor
    ? (accentColor ?? autoAccentColor ?? "")
    : (autoPickerHex ?? autoAccentColor ?? "")
  const pickBottom = (v: string) => { setManualChooser(false); setAccentColor(v) }
  const resetBottom = () => {
    setManualChooser(false)
    if (autoAccentColor) setAccentColor(autoAccentColor)
    else setAccentColor(null)
  }

  // Effective-accent zone readout (display-only, localized): the picker
  // shows the bottom/genre shade by locality, then the bottom-zone gradient
  // tint, then the top shade when it is the sole painter (no text for the
  // top-only case — the picker carries its hex). Only painted zones are named
  // here, each with its own actual hex: the gradient counts as a painted zone,
  // so an automatic color used by the gradient alone is never reported as
  // unused. Manual provenance is labeled honestly and never written back to
  // canonical state.
  const readouts: AccentReadout[] = []
  if (!isCustomColor && effective.status === "ready" && display.bottomHex) {
    readouts.push({
      id: "bottom",
      mono: true,
      text: bottomManual
        ? t("ui.accentManualPainted", { hex: display.bottomHex })
        : t("ui.accentAutoBottom", { hex: display.bottomHex }),
    })
  }
  // Gradient zone: named whenever it paints a hex the badge readout above does
  // not already show — gradient-only (no badge paints) or a genuinely
  // different gradient tint next to a painted badge. When the gradient shares
  // the badge hex, the single line above already names it (one concise
  // readout, never a contradictory stack).
  if (!isCustomColor && effective.status === "ready" && display.gradientHex && display.gradientHex !== display.bottomHex) {
    readouts.push({
      id: "gradient",
      mono: true,
      text: effective.meta?.provGradient === "manual"
        ? t("ui.accentManualPainted", { hex: display.gradientHex })
        : t("ui.accentAutoGradient", { hex: display.gradientHex }),
    })
  }
  // Confirmed empty state (display-only, localized): ONE concise readout.
  // Painting nothing is claimed only when every side positively reports
  // non-painting (see above). With a detected base the single
  // detected-but-unused line says it; without a base the honest none line
  // stays. Never a contradictory stack.
  if (confirmedNone) {
    readouts.push(autoAccentColor
      ? { id: "unused", mono: true, text: t("ui.accentAutoDetectedUnused", { hex: autoAccentColor }) }
      : { id: "none", text: t("ui.accentAutoNone") })
  }
  // Unknown gradient (display-only, localized): a legacy/stripped record
  // carries no gradient entry (or a malformed paint claim), so non-painting is
  // NOT established — honest unavailable text instead of "unused", never a
  // guessed color, never a write.
  if (unknownNone) readouts.push({ id: "unknown", text: t("ui.accentAutoUnavailable") })
  if (!isCustomColor && autoLoading) readouts.push({ id: "detecting", text: t("ui.accentAutoDetecting") })
  if (!isCustomColor && effective.status === "unknown") {
    readouts.push({ id: "unknown", text: autoAccentColor ? t("ui.accentAutoUnavailable") : t("ui.noDominantColor") })
  }

  return {
    accentColor, autoAccentColor, manualTop, isCustomColor, effective, display, bottomManual,
    nativeEnabled, nativeValue, hexFieldValue, hexFieldFallback, autoReady, readouts,
    pickTop: (v: string) => setAccentColorTop(v),
    resetTop: () => setAccentColorTop("auto"),
    pickBottom,
    resetBottom,
    chooseManual: () => setManualChooser(true),
  }
}
