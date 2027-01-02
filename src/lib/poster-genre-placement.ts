import { SOFT_ROW_LIFT_PX } from "./logo-layout"
import type { GenerationInput } from "./poster-generation-input"
import { type AnchorPosition, anchorRect, anchorRow, bottomAnchoredBodyLeft, isActiveBottomAnchor } from "./badge-anchor"
import { landscapeRightAnchorLeft } from "./badge-layout"
import { COSTOLA_MARGIN } from "./badge-svg/costola"
import { isFullWidthGenreStyle, notchMaterialOf } from "./badge-styles"
import { cacheGet, cacheSet } from "./cache"
import { logoAlignPadX } from "./logo-layout"
import { badgeCacheKey, coalesceBadgeRender } from "./poster-cache-infra"
import { BADGE_CACHE_TTL, inkBounds, inkRatios, shrinkAwayFromRect } from "./poster-layout-helpers"
import { type BadgeRender, type PosterComposite, badgeBody, badgeCanvasForBody } from "./poster-render-helpers"
import { renderGenreBadge } from "./svg-badge"

/**
 * Genre / rating / year badge: positions it (bottom, top when free, or\nlogo-relative) and records its rectangle for the other families.
 *
 * Extracted verbatim from generatePosterBuffer (step 6); the render state it
 * reads is passed in, and the locals it reassigns come back in the result.
 */
export type PlaceGenreBadgeEditor = Pick<GenerationInput,
  | "badgeGenre"
  | "badgeStyle"
  | "badgeYear"
  | "genreBadgeScale"
  | "targetCenter"
  | "voteAverage"
  | "voteCount"
>

export interface PlaceGenreBadgeInputs {
  CH: 432 | 750
  CW: 500 | 768
  badgeFont: "inter" | "barlow-condensed" | "oswald"
  badgePw: 500 | 768
  bottomAnchorEff: "auto" | "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br"
  bottomManual: boolean
  combinedGenreOX: number
  combinedGenreOY: number
  displaced: Set<"genre" | "quality" | "network" | "separate" | "rating">
  genreAtTop: boolean
  /** Notch ancorato in alto: la placca pende dal bordo superiore. */
  genreNotchTop: boolean
  /** Box cornice `gfr` in px canvas (null senza cornice): corpo centrato, mai spostato/nascosto. */
  genreFrameBox: { left: number; top: number; w: number; h: number } | null
  genreBadgeLight: boolean
  genreBadgeRect: { top: number; left: number; w: number; h: number; } | null
  genreBadgeResult: BadgeRender | null
  genreLabel: string | null
  genreLabel2?: string | null
  genreStdAccent: string
  genreTypeIcon: "movie" | "tv" | null
  glassLayers: Set<PosterComposite>
  input: GenerationInput
  isCard: boolean
  isFresh: boolean
  isLandscapeLeft: boolean
  logoResult: { readonly input: Buffer<ArrayBufferLike>; readonly top: number; readonly left: number; readonly w: number; readonly h: number; } | null
  pushFam: (fam: "genre" | "quality" | "network" | "separate" | "rating", layer: PosterComposite) => void
  safeGenreBadgeResult: BadgeRender | null
  shape: "landscape" | "poster" | undefined
  year: string | undefined
}

export async function placeGenreBadge(ed: PlaceGenreBadgeEditor, p: PlaceGenreBadgeInputs): Promise<Pick<PlaceGenreBadgeInputs, "genreBadgeRect">> {
  const {
    badgeGenre,
    badgeStyle,
    badgeYear,
    genreBadgeScale,
    targetCenter,
    voteAverage,
    voteCount,
  } = ed
  const { CH, CW, badgeFont, badgePw, bottomAnchorEff, bottomManual, combinedGenreOX, combinedGenreOY, displaced, genreAtTop, genreBadgeLight, genreBadgeResult, genreNotchTop, genreLabel, genreLabel2, genreStdAccent, genreTypeIcon, glassLayers, input, isCard, isFresh, isLandscapeLeft, logoResult, pushFam, safeGenreBadgeResult, shape, year } = p
  let { genreBadgeRect } = p
  if (safeGenreBadgeResult && !isFresh && !isCard) {
    const landscapeShiftX = shape === "landscape" ? -55 : 0
    // Landscape: badge in basso a DESTRA invece che centrato (vale per
    // preview, poster e banner — unica verità visiva). Il portrait resta storico.
    // Micro-calibrazione ottica dell'ancoraggio destro: +40px verso il bordo
    // (clamp anti-overflow: mai fuori canvas).
    const anchorRight = shape === "landscape"
    const anchorShiftX = anchorRight ? 40 : 0
    const rightPadX = Math.round(18 * CW / 380)
    const notchMaterial = notchMaterialOf(badgeStyle)
    const genreFrameBox = p.genreFrameBox
    if (genreFrameBox) {
      // Cornice genere: corpo centrato nel box. Niente anti-collisione col logo,
      // niente displaced (posizione manuale), offset combinati a 0.
      const frameBody = badgeBody(safeGenreBadgeResult)
      const frameLeft = genreFrameBox.left + Math.round((genreFrameBox.w - frameBody.w) / 2)
      const frameTop = genreFrameBox.top + Math.round((genreFrameBox.h - frameBody.h) / 2)
      genreBadgeRect = { top: frameTop, left: frameLeft, w: frameBody.w, h: frameBody.h }
      const frameCanvas = badgeCanvasForBody(frameLeft, frameTop, safeGenreBadgeResult)
      pushFam("genre", { input: safeGenreBadgeResult.png, top: frameCanvas.top, left: frameCanvas.left })
    } else if (badgeStyle === "costola") {
      // Costola: colonna (portrait) o riga sotto il titolo (landscape), sempre
      // dall'angolo in basso a sinistra. Il titolo le lascia già spazio.
      const body = badgeBody(safeGenreBadgeResult)
      const left = COSTOLA_MARGIN + combinedGenreOX
      const top = CH - COSTOLA_MARGIN - body.h + combinedGenreOY
      genreBadgeRect = { top, left, w: body.w, h: body.h }
      const canvas = badgeCanvasForBody(left, top, safeGenreBadgeResult)
      pushFam("genre", { input: safeGenreBadgeResult.png, top: canvas.top, left: canvas.left })
    } else if (notchMaterial) {
      // Notch: pillola a filo del bordo basso (come `bar`, Y tuning e shrink
      // anti-logo non si applicano). Portrait centrata, landscape a destra.
      const notchBody = badgeBody(safeGenreBadgeResult)
      const notchLeft = bottomAnchorEff !== "auto"
        ? bottomAnchoredBodyLeft(bottomAnchorEff, notchBody.w, await inkRatios(safeGenreBadgeResult), CW) + combinedGenreOX
        : anchorRight
        ? landscapeRightAnchorLeft(notchBody.w, CW, combinedGenreOX)
        : Math.round((CW - notchBody.w) / 2) + combinedGenreOX
      const notchTop = genreNotchTop ? 0 : CH - notchBody.h
      genreBadgeRect = { top: notchTop, left: notchLeft, w: notchBody.w, h: notchBody.h }
      const notchCanvas = badgeCanvasForBody(notchLeft, notchTop, safeGenreBadgeResult)
      const notchLayer = { input: safeGenreBadgeResult.png, top: notchCanvas.top, left: notchCanvas.left }
      if (notchMaterial === "vetro") glassLayers.add(notchLayer)
      pushFam("genre", notchLayer)
    } else if (isFullWidthGenreStyle(badgeStyle)) {
      // In landscape la barra è resa a badgePw (non full-width): col banner
      // va a destra come gli altri stili; altrimenti (portrait) resta
      // full-width ancorata a sinistra. (Nel ramo false shape è di certo
      // portrait per costruzione di anchorRight: niente ternario shape.)
      // L'ancora posiziona il corpo visibile; la tela (con eventuale bleed)
      // segue per differenza — senza bleed è l'identico percorso storico.
      const genreBody = badgeBody(safeGenreBadgeResult)
      const barBodyLeft = anchorRight && bottomAnchorEff !== "auto"
        ? bottomAnchoredBodyLeft(bottomAnchorEff, genreBody.w, await inkRatios(safeGenreBadgeResult), CW)
        : anchorRight
        ? Math.min(CW - genreBody.w, Math.max(0, CW - genreBody.w - rightPadX + anchorShiftX))
        : (isLandscapeLeft
          ? logoAlignPadX(CW) + combinedGenreOX
          : 0) + landscapeShiftX
      // `corners` è testo nudo: stessa quota verticale di `shadow` (non a filo
      // bordo come la barra, che ha una placca da appoggiare al bordo).
      const barBodyTop = badgeStyle === "corners"
        ? CH - genreBody.h - Math.max(0, Math.round(targetCenter - genreBody.h / 2)) + combinedGenreOY
        : genreAtTop ? 0 : CH - genreBody.h
      genreBadgeRect = { top: barBodyTop, left: barBodyLeft, w: genreBody.w, h: genreBody.h }
      const barCanvas = badgeCanvasForBody(barBodyLeft, barBodyTop, safeGenreBadgeResult)
      pushFam("genre", { input: safeGenreBadgeResult.png, top: barCanvas.top, left: barCanvas.left })
    } else {
      // Offset solo stili centrati: la barra resta ancorata full-width.
      // In Cinematic Left la riga metadati sta sotto il logo a sinistra.
      // Posizione unificata: altezza standardizzata per tutti gli stili, la baseline del testo non salta.
      // Bordo/vetro in landscape: troppo incollati all'angolo → -30px X,
      // -15px Y (con e senza separati: si somma allo shift sep).
      const styleCornerShiftX = anchorRight && (badgeStyle === "bordo" || badgeStyle === "vetro" || badgeStyle === "tinta" || badgeStyle === "sfumato" || badgeStyle === "split") ? 30 : 0
      const styleCornerShiftY = anchorRight && (badgeStyle === "bordo" || badgeStyle === "vetro" || badgeStyle === "tinta" || badgeStyle === "sfumato" || badgeStyle === "split") ? 15 : 0
      // Ombra/minimale in landscape: testo nudo, +10px verso l'alto per
      // staccarlo dal bordo (con e senza separati).
      const styleLiftY = anchorRight && (badgeStyle === "shadow" || badgeStyle === "minimal") ? 10
        : badgeStyle === "soft" && CW < CH ? Math.round(SOFT_ROW_LIFT_PX * CH / 750) : 0
      // In alto (slot libero): corpo sulla griglia superiore di network/qualità
      // (netBaseTop), offset utente applicati come in basso.
      // Fascia inferiore in riga t/m (`banc` tl/tc/tr/ml/mc/mr): il corpo va
      // alla posizione `anchorRect` (t = griglia superiore netBaseTop, m = centrato)
      // + offset Y utente. La riga b resta la quota storica.
      const genreRowTopMargin = Math.round(18 * CH / 570)
      const genreBandRowPos: AnchorPosition | null = isActiveBottomAnchor(bottomAnchorEff) && anchorRow(bottomAnchorEff) !== "b" ? bottomAnchorEff : null
      const genreTopFor = genreAtTop
        ? (h: number) => Math.round(Math.max(0, Math.min(CH - h, Math.round(18 * CH / 570) + combinedGenreOY)))
        : genreBandRowPos
          ? (h: number) => anchorRect(genreBandRowPos, { canvasW: CW, canvasH: CH, w: 0, h, marginX: 0, marginTop: genreRowTopMargin, marginBottom: genreRowTopMargin }).top + combinedGenreOY
          : (h: number) => Math.round(Math.min(CH - h, CH - h - Math.max(0, Math.round(targetCenter - h / 2)) + combinedGenreOY - styleCornerShiftY - styleLiftY))
      // Separati attivi: il segmento ★ sparisce e la pill si restringe —
      // ancorata a destra, la massa visiva andrebbe a destra. Si compensa di
      // metà larghezza rimossa così il centro resta dov'era con ★ (solo
      // landscape: in portrait è già centrato). Misura dal render reale con
      // ★ (stesso builder, chiave cache dedicata: niente stime che
      // divergono con shrink overflow e metriche dei font).
      let sepCenterShift = 0
      if (anchorRight && genreBadgeResult && (input.separateRatings?.length ?? 0) > 0) {
        const fullKey = badgeCacheKey("genre", genreLabel, voteAverage, CW, year, badgeStyle, badgeFont, genreStdAccent, genreBadgeLight, badgeGenre, badgeYear, true, genreBadgeScale, genreTypeIcon, input.genreSeparator ?? "auto", input.genreStarTone ?? "auto", genreLabel2 ?? "", voteCount ?? undefined)
        const fullHit = cacheGet<{ png: Buffer; w: number; h: number }>(fullKey)
        const fullW = fullHit
          ? fullHit.w
          : await coalesceBadgeRender(fullKey, () =>
              renderGenreBadge(genreLabel ?? "", voteAverage ?? 0, badgePw, year, badgeStyle, genreStdAccent, genreBadgeLight, { showGenre: badgeGenre, showGenre2: genreLabel2 != null, showYear: badgeYear, showRating: true, typeIcon: genreTypeIcon, separator: input.genreSeparator, starTone: input.genreStarTone, voteCount }, 100, badgeFont, undefined, genreLabel2)
                .then((r) => { if (r) cacheSet(fullKey, r, ["badge"], BADGE_CACHE_TTL); return r }),
            ).then((r) => (r ? r.w : null), () => null)
        if (fullW != null && fullW > genreBadgeResult.w) {
          sepCenterShift = Math.round(((fullW - genreBadgeResult.w) / 2) * (genreBadgeScale / 100))
        }
      }
      const genreInkRatios = bottomAnchorEff !== "auto" && !genreAtTop ? await inkRatios(safeGenreBadgeResult) : null
      const genreLeftFor = (w: number) => bottomAnchorEff !== "auto" && !genreAtTop
        ? bottomAnchoredBodyLeft(bottomAnchorEff, w, genreInkRatios, CW) + combinedGenreOX
        : anchorRight
        ? landscapeRightAnchorLeft(w, CW, combinedGenreOX - sepCenterShift - styleCornerShiftX)
        : (isLandscapeLeft
          ? logoAlignPadX(CW) + combinedGenreOX
          : Math.round((CW - w) / 2) + combinedGenreOX) + landscapeShiftX
      // L'ancora posiziona il corpo visibile (senza bleed è il percorso
      // storico byte-identico); la tela segue per differenza.
      // Anti-collisione col logo titolo (richiesta utente, sostituisce il
      // vecchio "il logo non rimpicciolisce mai il genere"): se l'INCHIOSTRO
      // del badge (alpha reale, non la riserva d'ombra trasparente) arriva a
      // meno di 6px dal logo, il badge si riduce (shrink-only, floor 0.7, come
      // le righe separate). Il logo non si muove mai.
      // Ancora manuale in basso: nessun riduzione/abbassamento vs logo (il genere
      // resta dov'è; le sovrapposizioni con il logo sono accettate).
      const logoInk = logoResult && !bottomManual ? await inkBounds(logoResult.input) : null
      const logoInkRect = logoResult && logoInk
        ? { left: logoResult.left + logoInk.x, top: logoResult.top + logoInk.y, w: logoInk.w, h: logoInk.h }
        : null
      const logoFit = logoInkRect
        ? await shrinkAwayFromRect(safeGenreBadgeResult, logoInkRect, (body) => ({ top: genreTopFor(body.h), left: genreLeftFor(body.w) }))
        : { badge: safeGenreBadgeResult, dy: 0 }
      if (logoFit.dy !== 0 || logoFit.badge !== safeGenreBadgeResult) displaced.add("genre")
      const genreBox = logoFit.badge
      const genreBody = badgeBody(genreBox)
      const genreTop = Math.max(0, genreTopFor(genreBody.h) + logoFit.dy)
      const genreLeft = genreLeftFor(genreBody.w)
      genreBadgeRect = { top: genreTop, left: genreLeft, w: genreBody.w, h: genreBody.h }
      const genreCanvas = badgeCanvasForBody(genreLeft, genreTop, genreBox)
      const genreLayer = { input: genreBox.png, top: genreCanvas.top, left: genreCanvas.left }
      if (badgeStyle === "vetro") glassLayers.add(genreLayer)
      pushFam("genre", genreLayer)
    }
  }
  return { genreBadgeRect }
}
