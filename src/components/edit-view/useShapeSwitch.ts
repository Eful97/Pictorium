"use client"

import { useState, useRef, useEffect, useCallback, type Dispatch, type SetStateAction } from "react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping, TMDBImage } from "@/lib/types"
import { effectiveMappingForShape, isPosterLayout, isPosterFreshScope, isPosterOtherLayout, DEFAULT_POSTER_FRESH_SCOPE, type LandscapeSettings, type ShapeDraft } from "@/lib/types"
import { perTitleDraftKey } from "@/lib/shape-draft"
import { MAPPING_SHAPE_FACTORY, mappingShapeChainEffective, type MappingShapeLandKey } from "@/lib/visual-presets"
import { isSeparateRatingsStyle, resolveSeparateBadgeScaleFallback, type BadgeFont, type SeparateRatingsStyle } from "@/lib/badge-styles"
import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, frameShapeApplies, type BadgeFrameFamily } from "@/lib/badge-frame"
import { isManualAccent } from "@/lib/accent-color"
import { TEXT_LOGO_DEFAULT_FONT } from "@/lib/text-logo"
import { resolveShapeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { resolveNetworkEffectiveView } from "@/lib/network-follow"

/**
 * Cambio formato verticale/orizzontale con gli stash per titolo delle modifiche
 * non salvate. Possiede i ref che muta: fuori si legge solo via getShapeStash.
 */
export function useShapeSwitch({ selectedMapping, setPendingRemove }: {
  selectedMapping: Mapping | undefined
  setPendingRemove: Dispatch<SetStateAction<Mapping | null>>
}) {
  const accentColor = usePSelector((v) => v.accentColor)
  const autoAccentColor = usePSelector((v) => v.autoAccentColor)
  const accentColorTop = usePSelector((v) => v.accentColorTop)
  const setAccentColorTop = usePSelector((v) => v.setAccentColorTop)
  const setAccentColor = usePSelector((v) => v.setAccentColor)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const selected = usePSelector((v) => v.selected)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const setSelectedLogo = usePSelector((v) => v.setSelectedLogo)
  const logos = usePSelector((v) => v.logos)
  const removeBackdrop = usePSelector((v) => v.removeBackdrop)
  const ed = usePosterEditor()
  // Dual-format: stash degli slider non salvati per formato. Senza, passare
  // da A a B e ritorno perderebbe in silenzio le modifiche non salvate di A
  // (lo switch caricherebbe i valori salvati di B sopra quelle di A). Lo
  // stash è per-titolo: cambiando titolo si azzera (identità reale tipo:id).
  // Map (non plain object): le mutation via metodi non violano la regola
  // react-hooks/immutability che flaggava l'assegnazione diretta di `.current`.
  const shapeStashRef = useRef(new Map<"poster" | "landscape", ShapeDraft>())
  // Provenance scala titolo per formato (correzione c1): lo stash sopra salva
  // il valore mostrato ma non se è auto o esplicito — senza, il ritorno al
  // formato promuoverebbe un auto a esplicito (setLogoScale di default marca
  // explicit) e un 100 automatico Fresh diventerebbe un 100 Standard baked.
  const shapeLogoExplicitRef = useRef(new Map<"poster" | "landscape", boolean>())
  // Logo identity per shape (same boundary as the stashes above): the editor
  // keeps ONE live logo identity, so a shape switch stashes the leaving
  // shape's identity and restores the arriving one. Without this a landscape
  // logo stayed live when returning to a portrait clean (and the next save
  // wrote it back onto the portrait flat, resurrecting the leak).
  const shapeLogoIdentityRef = useRef(new Map<"poster" | "landscape", {
    logo: TMDBImage | null
    logoDisabled: boolean
    logoText: string
    logoFont: BadgeFont
    logoAutoSelected: boolean
  }>())
  // Landscape backdrop-selection stash, per title (landscape → portrait →
  // landscape): entering portrait always clears selectedBackdrop (the
  // vertical preview must not carry `backdrop=`), but the unsaved landscape
  // selection must survive the round-trip — custom tiles included. Only
  // non-null selections (an intentional clear stays clear and follows the
  // init effect's mapping/auto logic). Identity-gated like the stashes above.
  const backdropStashRef = useRef<{ key: string | null, backdrop: TMDBImage | null }>({ key: null, backdrop: null })
  // Stash per-titolo con reset affidabile al cambio selezione (correzione
  // ciclo 3): l'azzeramento vive in un effetto guidato dall'identità reale
  // del titolo (tipo:id), non nel solo controllo stale dentro
  // handleShapeChange — un callback con closure vecchia non può essere
  // l'unico reset. Il reset avviene all'apertura del titolo, PRIMA di
  // qualsiasi edit dell'utente sul nuovo titolo: gli edit correnti dopo
  // l'apertura appartengono al nuovo titolo e vanno stashati normalmente
  // al primo switch di formato (mai scartati). La chiave è uno state (non
  // un ref assegnato dentro gli hook: react-hooks/immutability vieta
  // `ref.current =` sui valori catturati dagli hook); le Map restano ref
  // perché le mutation via metodi sono consentite. Dichiarato prima di
  // handleSave perché la chiave entra nelle sue dipendenze.
  const [shapeStashKey, setShapeStashKey] = useState<string | null>(null)
  // Per-title identity for the shape stash (local + shared): the user
  // namespace qualifies the title so two spaces editing the same title in
  // one session never share unsaved drafts. New (unsaved) titles still carry
  // a real media_type:id, so they own a distinct key too — only the
  // nothing-selected state shares the inert "new" bucket (no save possible).
  const selectedStashKey = selected ? perTitleDraftKey(currentUserId, selected.media_type, selected.id) : "new"
  // Stable access to the shared draft store (PosterEditorContext callbacks
  // are stable; the ref keeps the title-change effect and the shape-switch
  // handler off the `ed` identity so neither resets nor re-creates on every
  // editor tick).
  const sharedDraftsRef = useRef({ stash: ed.stashShapeDraft, reset: ed.resetShapeDraftsForTitle })
  sharedDraftsRef.current = { stash: ed.stashShapeDraft, reset: ed.resetShapeDraftsForTitle }
  /** Drops the unsaved edits of both shapes. */
  const resetShapeStash = useCallback(() => {
    shapeStashRef.current.clear()
    shapeLogoExplicitRef.current.clear()
    shapeLogoIdentityRef.current.clear()
    backdropStashRef.current = { key: null, backdrop: null }
    setShapeStashKey(selectedStashKey)
    // Claim shared ownership for the new title (drops the previous title's
    // entry): a new title identity can never consume the old title's draft.
    sharedDraftsRef.current.reset(selectedStashKey)
  }, [selectedStashKey])
  useEffect(() => {
    resetShapeStash()
    // A pending destructive confirm belongs to the title it was opened on:
    // a title switch never leaves a stale delete prompt behind.
    setPendingRemove(null)
  }, [resetShapeStash, setPendingRemove])

  const getShapeStash = useCallback((otherShape: "poster" | "landscape", saveKey: string) => (
    shapeStashKey === saveKey
      ? (shapeStashRef.current.get(otherShape) ?? null)
      : null
  ), [shapeStashKey])

  // Dual-format: stash degli slider non salvati per formato. Senza, passare
  // da A a B e ritorno perderebbe in silenzio le modifiche non salvate di A
  // (lo switch caricherebbe i valori salvati di B sopra quelle di A). Lo
  // stash è per-titolo: cambiando titolo si azzera (identità reale tipo:id).
  // Map (non plain object): le mutation via metodi non violano la regola
  // react-hooks/immutability che flaggava l'assegnazione diretta di `.current`.
  // (Dichiarazione spostata sopra handleSave: la chiave di identità entra
  // nelle dipendenze del save e deve precederlo.)
  // Cambio formato: portrait deseleziona sempre lo sfondo (in verticale
  // `poster=` + `backdrop=` comporrebbero la banda sopra il poster),
  // landscape lascia fare all'effetto sopra. Gli slider passano al profilo
  // del formato scelto (stash non salvato > profilo salvato), così la
  // preview WYSIWYG mostra il tuning reale di quel formato.
  const handleShapeChange = useCallback((next: "poster" | "landscape") => {
    const prev = ed.posterShape
    if (prev === next) return
    // Stash per-titolo con identità reale del titolo (namespace + tipo:id
    // selezionato via perTitleDraftKey): due titoli nuovi/non salvati non
    // condividono mai lo stash. Solo senza selezione si usa la chiave
    // generica "new". Il reset affidabile vive
    // nell'effetto su selectedStashKey sopra; qui si riallinea solo in caso
    // di closure/effetto non ancora scattato — e si stashano SEMPRE i live
    // correnti: dopo l'apertura del nuovo titolo i live appartengono al
    // nuovo titolo (open inizializza sul nuovo), quindi scartarli
    // perderebbe gli edit validi dell'utente prima del primo switch.
    const stashKey = selected ? perTitleDraftKey(currentUserId, selected.media_type, selected.id) : "new"
    if (shapeStashKey !== stashKey) {
      shapeStashRef.current.clear()
      shapeLogoExplicitRef.current.clear()
      shapeLogoIdentityRef.current.clear()
      setShapeStashKey(stashKey)
    }
    // Dopo il riallineamento qui sopra lo stash appartiene per costruzione
    // al titolo corrente (o era già suo, o è stato appena azzerato): le
    // letture sotto usano le Map direttamente, senza gate stale.
    // Singolo oggetto draft (mai due copie della lista campi): il locale e
    // lo shared store ricevono lo stesso contenuto (clonato dal ricevente).
    const draft: ShapeDraft = {
      logoScale: ed.logoScale, logoOffsetX: ed.logoOffsetX, logoOffsetY: ed.logoOffsetY,
      // Logo identity per shape: the draft carries the leaving shape's own
      // identity (the save boundary consumes it verbatim for the other shape's
      // flat/profile) — never the arriving shape's live logo.
      logoDisabled: ed.logoDisabled,
      logoPath: selectedLogo?.file_path ?? null,
      logoText: ed.logoText,
      logoFont: ed.logoFont,
      topBadgeScale: ed.topBadgeScale, topBadgeOffsetX: ed.topBadgeOffsetX, topBadgeOffsetY: ed.topBadgeOffsetY,
      extraBadgeScale: ed.extraBadgeScale, extraBadgeOffsetX: ed.extraBadgeOffsetX, extraBadgeOffsetY: ed.extraBadgeOffsetY,
      genreBadgeScale: ed.genreBadgeScale, genreBadgeOffsetX: ed.genreBadgeOffsetX, genreBadgeOffsetY: ed.genreBadgeOffsetY,
      qualityBadgeScale: ed.qualityBadgeScale, qualityBadgeOffsetX: ed.qualityBadgeOffsetX, qualityBadgeOffsetY: ed.qualityBadgeOffsetY,
      separateBadgeScale: ed.separateBadgeScale,
      separateBadgeOffsetX: ed.separateBadgeOffsetX,
      separateBadgeOffsetY: ed.separateBadgeOffsetY,
      badgeItemTransforms: ed.badgeItemTransforms,
      separateRatingsStyle: ed.separateRatingsStyle,
      posterLayout: ed.posterLayout,
      posterFreshScope: ed.posterFreshScope,
    posterLayoutOthers: ed.posterLayoutOthers,
      qualityGroupLayout: ed.qualityGroupLayout,
      networkLogoScale: ed.networkLogoScale, networkLogoOffsetX: ed.networkLogoOffsetX, networkLogoOffsetY: ed.networkLogoOffsetY,
      networkLogoFollowTitle: ed.networkLogoFollowTitle,
      // Stili/toggle per formato: stessa regola del tuning (ogni formato
      // ricorda la propria veste non salvata senza toccare l'altro).
      showBadges: ed.globalBadges, rankingBadges: ed.rankingBadges,
      badgeGenre: ed.badgeGenre, badgeYear: ed.badgeYear, badgeRating: ed.badgeRating, badgeQuality: ed.badgeQuality,
      // Badge età per-titolo per formato: ogni formato ricorda la propria
      // scelta non salvata senza toccare l'altro (come gli stili sopra).
      ageBadge: ed.ageBadge, ageCountry: ed.ageCountry, ageBadgeStyle: ed.ageBadgeStyle,
      awardBadgeStyle: ed.awardBadgeStyle,
      customRatings: ed.customRatings, separateRatings: ed.separateRatings,
      badgeStyle: ed.badgeStyle, rankingBadgeStyle: ed.rankingBadgeStyle, extraBadgeStyle: ed.extraBadgeStyle,
      badgeFont: ed.badgeFont, qualityBadgeStyle: ed.qualityBadgeStyle, videoFormats: ed.videoFormats,
      networkLogo: ed.networkLogo, networkLogoPosition: ed.networkLogoPosition, networkLogoStyle: ed.networkLogoStyle, ribbonEnabled: ed.ribbonEnabled,
      logoAnchor: ed.logoAnchor,
      qualityAnchor: ed.qualityAnchor,
      networkFrame: ed.networkFrame,
      qualityFrame: ed.qualityFrame,
      separateFrame: ed.separateFrame,
      logoFrame: ed.logoFrame,
      rankFrame: ed.rankFrame,
      extraFrame: ed.extraFrame,
      genreFrame: ed.genreFrame,
      separateAnchor: ed.separateAnchor,
      topBadgeAnchor: ed.topBadgeAnchor,
      extraBadgeAnchor: ed.extraBadgeAnchor,
      bottomAnchor: ed.bottomAnchor,
      // Visuali un tempo condivisi, per-formato come gli stili sopra: ogni
      // formato ricorda i propri non salvati. Accent: solo il manuale viaggia
      // (null = automatico esplicito); un auto effettivo non si congela mai
      // nello stash — il ripristino materializza l'effettivo (sotto), quindi
      // un null stashato non è mai un inherit intoccato. Preset a coppia.
      customBadge: ed.customBadge,
      accentColor: isManualAccent(accentColor, autoAccentColor) ? accentColor : null,
      accentColorTop: accentColorTop ?? "auto",
      // Sfumatura ESCLUSA: ha profili dedicati per formato (flat = portrait,
      // landscapeBlur = landscape) e non passa più dallo stash.
    }
    shapeLogoExplicitRef.current.set(prev, ed.logoScaleExplicit)
    shapeStashRef.current.set(prev, draft)
    // Same identity boundary for the logo (the stash above carries it for the
    // save; this keeps the live editor restore cheap and provenance-aware).
    shapeLogoIdentityRef.current.set(prev, {
      logo: selectedLogo ?? null,
      logoDisabled: ed.logoDisabled,
      logoText: ed.logoText,
      logoFont: ed.logoFont,
      logoAutoSelected: ed.logoAutoSelected,
    })
    // Mirror nello shared store (stesso contenuto, clonato dal ricevente):
    // gli autosave di esclusione risolvono da qui lo staged dell'altro
    // formato sullo stesso boundary del Save manuale. Solo con selezione
    // reale: il bucket "new" senza titolo non salva mai.
    if (selected) sharedDraftsRef.current.stash(stashKey, prev, draft)
    // Stash/restore the landscape backdrop selection (see ref above): the
    // stash happens BEFORE the portrait clear; restoring on landscape entry
    // uses setSelectedBackdrop directly (never selectBackdrop: it would reset
    // scale/offset), so the init effect sees a selection and skips the
    // mapping/auto fallback.
    if (prev === "landscape") {
      backdropStashRef.current = { key: stashKey, backdrop: ed.selectedBackdrop ?? null }
    }
    if (next === "poster") removeBackdrop()
    if (next === "landscape" && backdropStashRef.current.key === stashKey && backdropStashRef.current.backdrop) {
      ed.setSelectedBackdrop(backdropStashRef.current.backdrop)
    }
    ed.setPosterShape(next)
    ed.setLogoAlign(next === "landscape" ? (ed.defaultLogoAlign ?? "left") : "center")
    // Restore the arriving shape's logo identity: its own staged draft first
    // (both-shape edits before a save), else the saved mapping's shape-
    // effective identity (explicit override, same as a reopen), else keep the
    // live identity (shape never visited and no saved mapping). The leaving
    // shape's identity was stashed above: the same title's portrait clean and
    // landscape logo never overwrite each other.
    {
      const stashedLogoIdentity = shapeLogoIdentityRef.current.get(next)
      if (stashedLogoIdentity) {
        setSelectedLogo(stashedLogoIdentity.logo)
        ed.setLogoDisabled(stashedLogoIdentity.logoDisabled)
        ed.setLogoText(stashedLogoIdentity.logoText)
        ed.setLogoFont(stashedLogoIdentity.logoFont)
        ed.setLogoAutoSelected(stashedLogoIdentity.logoAutoSelected)
      } else if (selectedMapping) {
        const savedLogoEff = effectiveMappingForShape(selectedMapping, next)
        const savedLogoDisabled = savedLogoEff?.logoDisabled === true
        const savedLogoPath = savedLogoDisabled ? null : (savedLogoEff?.logoPath ?? null)
        const foundSavedLogo = savedLogoPath ? (logos.find((l) => l.file_path === savedLogoPath) ?? null) : null
        setSelectedLogo(savedLogoPath
          ? (foundSavedLogo ?? { file_path: savedLogoPath, iso_639_1: selectedMapping.language ?? null, vote_average: 0, width: 0, height: 0 })
          : null)
        ed.setLogoDisabled(savedLogoDisabled)
        ed.setLogoText(savedLogoEff?.logoText ?? "")
        ed.setLogoFont(savedLogoEff?.logoFont ?? TEXT_LOGO_DEFAULT_FONT)
        // Saved identity = explicit override: the auto-withdrawal rule never
        // removes it (same provenance as a reopen).
        ed.setLogoAutoSelected(false)
      }
    }
    // Stash non salvato > profilo salvato > default globali del formato
    // (Orizzontale, poi flat), come all'apertura del titolo: MAI i valori live
    // del formato che si lascia.
    // La calibrazione +10/-10 vive nel renderer (invisibile, slider a 0).
    // La sfumatura è esclusa (profili dedicati flat/landscapeBlur).
    const landFallback: Partial<LandscapeSettings> | null = next === "landscape" ? (ed.landscape ?? null) : null
    // Consumo dallo stash appena riallineato (appartiene al titolo corrente
    // per costruzione, vedi sopra): nessuna lettura cross-titolo possibile.
    const stashForRead = shapeStashRef.current
    const src = stashForRead?.get(next)
      ?? (selectedMapping ? effectiveMappingForShape(selectedMapping, next) : null)
      ?? landFallback
      ?? {}
    {
      // Provenance ripristinata dallo stash (correzione c1): un auto resta
      // auto (preview sentinel, rank-effect lo riallinea), un esplicito resta
      // esplicito. Senza stash di provenance, l'assenza nel profilo salvato
      // (null) resta auto, il valore salvato resta esplicito. La provenance
      // segue lo stesso riallineamento dello stash (stesso titolo).
      const stashedExplicit = stashForRead ? shapeLogoExplicitRef.current.get(next) : undefined
      if (stashedExplicit !== undefined) {
        // Stash di formato: valore + provenance dello stesso formato.
        // src.logoScale assente ma stash presente = il formato non aveva scala
        // propria: si tiene il live corrente marcando la provenance stashed.
        ed.setLogoScale(src.logoScale ?? ed.logoScale, stashedExplicit ? undefined : { auto: true })
      } else {
        const scale = src.logoScale ?? landFallback?.logoScale ?? ed.defaultLogoScale
        if (scale != null) ed.setLogoScale(scale)
        // Nessun valore proprio: automatico (il rank-effect riallinea il numero).
        else if (ed.logoScaleExplicit) ed.setLogoScale(ed.logoScale, { auto: true })
      }
      ed.setLogoOffsetX(src.logoOffsetX ?? landFallback?.logoOffsetX ?? ed.defaultLogoOffsetX ?? 0)
      ed.setLogoOffsetY(src.logoOffsetY ?? landFallback?.logoOffsetY ?? ed.defaultLogoOffsetY ?? 0)
      ed.setTopBadgeScale(src.topBadgeScale ?? landFallback?.topBadgeScale ?? ed.defaultTopBadgeScale, { materialize: false })
      ed.setTopBadgeOffsetX(src.topBadgeOffsetX ?? landFallback?.topBadgeOffsetX ?? ed.defaultTopBadgeOffsetX, { materialize: false })
      ed.setTopBadgeOffsetY(src.topBadgeOffsetY ?? landFallback?.topBadgeOffsetY ?? ed.defaultTopBadgeOffsetY, { materialize: false })
      // Independent extra: stash, then saved profile, then the global value (never live
      // values from the other shape nor classifica defaults; null = follow the rank slot).
      ed.setExtraBadgeScale(src.extraBadgeScale ?? landFallback?.extraBadgeScale ?? ed.defaultExtraBadgeScale)
      ed.setExtraBadgeOffsetX(src.extraBadgeOffsetX ?? landFallback?.extraBadgeOffsetX ?? ed.defaultExtraBadgeOffsetX)
      ed.setExtraBadgeOffsetY(src.extraBadgeOffsetY ?? landFallback?.extraBadgeOffsetY ?? ed.defaultExtraBadgeOffsetY)
      ed.setGenreBadgeScale(src.genreBadgeScale ?? landFallback?.genreBadgeScale ?? ed.defaultGenreBadgeScale)
      ed.setGenreBadgeOffsetX(src.genreBadgeOffsetX ?? landFallback?.genreBadgeOffsetX ?? ed.defaultGenreBadgeOffsetX)
      ed.setGenreBadgeOffsetY(src.genreBadgeOffsetY ?? landFallback?.genreBadgeOffsetY ?? ed.defaultGenreBadgeOffsetY)
      ed.setQualityBadgeScale(src.qualityBadgeScale ?? landFallback?.qualityBadgeScale ?? ed.defaultQualityBadgeScale)
      ed.setQualityBadgeOffsetX(src.qualityBadgeOffsetX ?? landFallback?.qualityBadgeOffsetX ?? ed.defaultQualityBadgeOffsetX)
      ed.setQualityBadgeOffsetY(src.qualityBadgeOffsetY ?? landFallback?.qualityBadgeOffsetY ?? ed.defaultQualityBadgeOffsetY)
      // Stile separati dal profilo del formato (stash > salvato > default di
      // forma, mai il live dell'altro formato): portrait = default flat,
      // landscape = profilo Orizzontale ?? flat.
      // Prima della scala: cambiare stile riporta la scala al default dello stile.
      let arrivingSeparateStyle: SeparateRatingsStyle
      {
        const styleSrc = src.separateRatingsStyle ?? landFallback?.separateRatingsStyle ?? (next === "landscape" ? undefined : ed.defaultSeparateRatingsStyle)
        const landRec = ed.landscape as unknown as Record<string, unknown>
        const shapeDefault: string | null | undefined = next === "landscape"
          ? ((landRec.separateRatingsStyle as string | null | undefined) ?? ed.defaultSeparateRatingsStyle)
          : ed.defaultSeparateRatingsStyle
        arrivingSeparateStyle = isSeparateRatingsStyle(styleSrc) ? styleSrc : (isSeparateRatingsStyle(shapeDefault) ? shapeDefault : "column")
        ed.setSeparateRatingsStyle(arrivingSeparateStyle)
      }
      ed.setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({
        explicit: src.separateBadgeScale,
        defaultScale: landFallback?.separateBadgeScale ?? ed.defaultSeparateBadgeScale,
        defaultStyle: ed.defaultSeparateRatingsStyle,
        style: arrivingSeparateStyle,
      }))
      ed.setSeparateBadgeOffsetX(src.separateBadgeOffsetX ?? landFallback?.separateBadgeOffsetX ?? ed.defaultSeparateBadgeOffsetX)
      ed.setSeparateBadgeOffsetY(src.separateBadgeOffsetY ?? landFallback?.separateBadgeOffsetY ?? ed.defaultSeparateBadgeOffsetY)
      // Per-item corrections: shape draft wins, then the shape's saved
      // profile, then the flat default (never the other shape's live values).
      // The stash is read verbatim (an explicit `null` draft = automatic
      // layout); otherwise the profile OWNS its key even when `null`, so the
      // flat corrections are never resurrected over it.
      {
        const stashedBit = stashForRead?.get(next)?.badgeItemTransforms
        ed.setBadgeItemTransforms(
          stashedBit !== undefined
            ? stashedBit
            : (src.badgeItemTransforms ?? resolveShapeBadgeItemTransforms(landFallback, ed.defaultBadgeItemTransforms)),
        )
      }
      // Layout grafico dal profilo del formato (stash > salvato > default
      // Orizzontale > default flat): ogni formato ricorda la propria scelta
      // senza toccare gli altri visuali.
      {
        const layoutSrc = src.posterLayout ?? landFallback?.posterLayout ?? (next === "landscape" ? undefined : ed.defaultPosterLayout)
        const landRec = ed.landscape as unknown as Record<string, unknown>
        const shapeDefault: unknown = next === "landscape"
          ? (landRec.posterLayout ?? ed.defaultPosterLayout)
          : ed.defaultPosterLayout
        const resolved = isPosterLayout(layoutSrc) ? layoutSrc : (isPosterLayout(shapeDefault) ? shapeDefault : "standard")
        ed.setPosterLayout(resolved)
      }
      // Fresh apply scope dal profilo del formato (stash > salvato > default
      // Orizzontale > default flat): ogni formato ricorda la propria scelta
      // senza toccare gli altri visuali.
      {
        const scopeSrc = src.posterFreshScope ?? landFallback?.posterFreshScope ?? (next === "landscape" ? undefined : ed.defaultPosterFreshScope)
        const landRec = ed.landscape as unknown as Record<string, unknown>
        const shapeDefault: unknown = next === "landscape"
          ? (landRec.posterFreshScope ?? ed.defaultPosterFreshScope)
          : ed.defaultPosterFreshScope
        const resolved = isPosterFreshScope(scopeSrc) ? scopeSrc : (isPosterFreshScope(shapeDefault) ? shapeDefault : DEFAULT_POSTER_FRESH_SCOPE)
        ed.setPosterFreshScope(resolved)
      }
      {
        const shapeDefault: unknown = (next === "landscape" ? (ed.landscape as unknown as Record<string, unknown>).posterLayoutOthers : undefined) ?? ed.defaultPosterLayoutOthers
        const resolved = src.posterLayoutOthers ?? landFallback?.posterLayoutOthers ?? shapeDefault
        ed.setPosterLayoutOthers(isPosterOtherLayout(resolved) ? resolved : "standard")
      }
      ed.setNetworkLogoScale(src.networkLogoScale ?? landFallback?.networkLogoScale ?? ed.defaultNetworkLogoScale)
      // Effective network view composing the saved mapping with the global
      // defaults (server semantics): with no stash/mapping network keys, a
      // portrait-fixed flat never leaks its absolutes into landscape — and a
      // landscape-modified live value never leaks back into portrait. Saved
      // per-shape overrides always win via `src` first.
      const shapeNetView = resolveNetworkEffectiveView(
        selectedMapping ?? null,
        {
          networkLogoFollowTitle: ed.defaultNetworkLogoFollowTitle,
          networkLogoOffsetX: ed.defaultNetworkLogoOffsetX,
          networkLogoOffsetY: ed.defaultNetworkLogoOffsetY,
        },
        next === "landscape" ? landFallback : null,
        next === "landscape" ? "landscape" : "poster",
      )
      const shapeNetX = shapeNetView.follow ? shapeNetView.relativeX : (shapeNetView.fixedX ?? 0)
      const shapeNetY = shapeNetView.follow ? shapeNetView.relativeY : (shapeNetView.fixedY ?? 0)
      if (next === "landscape") {
        ed.setNetworkLogoOffsetX(src.networkLogoOffsetX ?? shapeNetX)
        ed.setNetworkLogoOffsetY(src.networkLogoOffsetY ?? shapeNetY)
        // Follow per-shape (mai leak tra formati): stash/profilo salvato,
        // altrimenti l'effettivo da mapping + default (mai il flat raw).
        ed.setNetworkLogoFollowTitle(src.networkLogoFollowTitle ?? shapeNetView.follow)
      } else {
        ed.setNetworkLogoOffsetX(src.networkLogoOffsetX ?? shapeNetX)
        ed.setNetworkLogoOffsetY(src.networkLogoOffsetY ?? shapeNetY)
        ed.setNetworkLogoFollowTitle(src.networkLogoFollowTitle ?? shapeNetView.follow)
      }
      // Sfumatura esclusa dallo stash (profili dedicati per formato).
    }
    // Stili/toggle per formato, SEMPRE (anche senza stash/salvato/profilo):
    // stash > mapping effettivo salvato > default effettivi di forma >
    // factory storica — MAI il live editato dell'altro formato. Il live resta
    // solo come valore di stash per il formato che si lascia (scritto sopra),
    // mai come fallback per il formato di arrivo. `showBadges` legge il
    // profilo globale `globalBadges` (stesso valore, nome del default).
    {
      // Stash appena riallineato al titolo corrente (vedi sopra): mai
      // cross-titolo, anche in caso di effetto non ancora scattato.
      const stashedTarget = shapeStashRef.current.get(next) as Partial<Record<MappingShapeLandKey | string, unknown>> | undefined
      const savedEff = selectedMapping ? (effectiveMappingForShape(selectedMapping, next) as unknown as Record<string, unknown>) : null
      const flatDefaultsChain: Record<string, unknown> = {
        showBadges: ed.defaultGlobalBadges,
        rankingBadges: ed.defaultRankingBadges,
        badgeGenre: ed.defaultBadgeGenre,
        badgeYear: ed.defaultBadgeYear,
        badgeRating: ed.defaultBadgeRating,
        badgeQuality: ed.defaultBadgeQuality,
        ageBadge: ed.defaultAgeBadge,
        ageCountry: ed.defaultAgeCountry,
        ageBadgeStyle: ed.defaultAgeBadgeStyle,
        awardBadgeStyle: ed.defaultAwardBadgeStyle,
        customRatings: ed.defaultCustomRatings,
        separateRatings: ed.defaultSeparateRatings,
        badgeStyle: ed.defaultBadgeStyle,
        rankingBadgeStyle: ed.defaultRankingBadgeStyle,
        extraBadgeStyle: ed.defaultExtraBadgeStyle,
        badgeFont: ed.defaultBadgeFont,
        defaultUppercaseBottom: ed.defaultUppercaseBottom,
        defaultGenreSeparator: ed.defaultGenreSeparator,
        defaultGenreStarTone: ed.defaultGenreStarTone,
        defaultUppercaseTop: ed.defaultUppercaseTop,
        defaultSeparateNativeScale: ed.defaultSeparateNativeScale,
        defaultShowVoteCounts: ed.defaultShowVoteCounts,
        defaultSeparateRatingsMax: ed.defaultSeparateRatingsMax,
        defaultSepColor: ed.defaultSepColor,
        qualityBadgeStyle: ed.defaultQualityBadgeStyle,
        qualityGroupLayout: ed.defaultQualityGroupLayout,
        videoFormats: ed.defaultVideoFormats,
        networkLogo: ed.defaultNetworkLogo,
        networkLogoPosition: ed.defaultNetworkLogoPosition,
        networkLogoStyle: ed.defaultNetworkLogoStyle,
        logoAnchor: ed.defaultLogoAnchor,
        qualityAnchor: ed.defaultQualityAnchor,
        networkFrame: ed.defaultNetworkFrame,
        qualityFrame: ed.defaultQualityFrame,
        separateAnchor: ed.defaultSeparateAnchor,
        topBadgeAnchor: ed.defaultTopBadgeAnchor,
        extraBadgeAnchor: ed.defaultExtraBadgeAnchor,
        bottomAnchor: ed.defaultBottomAnchor,
        ribbonEnabled: ed.defaultRibbonEnabled,
      }
      const profileDefaults = next === "landscape" ? ((ed.landscape ?? null) as unknown as Record<string, unknown> | null) : null
      // Cornice DEL TITOLO (null = eredita): mai il valore globale della catena.
      // La bozza `ed.<family>Frame` e' sempre la cornice della shape corrente: in landscape si legge
      // `<family>FrameLandscape`; lo stash usa il nome piatto.
      const titleOwnFrame = (f: BadgeFrameFamily): string | null => {
        if (!frameShapeApplies(f, next)) return null
        const spec = BADGE_FRAME_REGISTRY[f]
        const stashedValue = stashedTarget?.[spec.key]
        if (stashedValue !== undefined) return (stashedValue as string | null) ?? null
        return (savedEff?.[next === "landscape" ? spec.landKey : spec.key] as string | null | undefined) ?? null
      }
      const resolveBadge = (key: MappingShapeLandKey): unknown => {
        const stashed = stashedTarget?.[key]
        if (stashed !== undefined) return Array.isArray(stashed) ? [...(stashed as unknown[])] : stashed
        const saved = savedEff?.[key]
        if (saved !== undefined && saved !== null) return Array.isArray(saved) ? [...(saved as unknown[])] : saved
        const chain = mappingShapeChainEffective(key, flatDefaultsChain, profileDefaults)
        if (chain.known) return Array.isArray(chain.value) ? [...(chain.value as unknown[])] : chain.value
        return MAPPING_SHAPE_FACTORY[key]
      }
      ed.setGlobalBadges(resolveBadge("showBadges") as boolean)
      ed.setRankingBadges(resolveBadge("rankingBadges") as boolean)
      ed.setBadgeGenre(resolveBadge("badgeGenre") as boolean)
      ed.setBadgeYear(resolveBadge("badgeYear") as boolean)
      ed.setBadgeRating(resolveBadge("badgeRating") as boolean)
      ed.setBadgeQuality(resolveBadge("badgeQuality") as boolean)
      ed.setAgeBadge(resolveBadge("ageBadge") as boolean)
      ed.setAgeCountry(resolveBadge("ageCountry") as string)
      ed.setAgeBadgeStyle(resolveBadge("ageBadgeStyle") as typeof ed.ageBadgeStyle)
      ed.setAwardBadgeStyle(resolveBadge("awardBadgeStyle") as typeof ed.awardBadgeStyle)
      ed.setCustomRatings(resolveBadge("customRatings") as boolean)
      ed.setSeparateRatings(resolveBadge("separateRatings") as boolean)
      ed.setBadgeStyle(resolveBadge("badgeStyle") as typeof ed.badgeStyle)
      ed.setRankingBadgeStyle(resolveBadge("rankingBadgeStyle") as typeof ed.rankingBadgeStyle)
      ed.setExtraBadgeStyle(resolveBadge("extraBadgeStyle") as typeof ed.extraBadgeStyle)
      ed.setBadgeFont(resolveBadge("badgeFont") as typeof ed.badgeFont)
      ed.setQualityBadgeStyle(resolveBadge("qualityBadgeStyle") as typeof ed.qualityBadgeStyle)
      ed.setQualityGroupLayout(resolveBadge("qualityGroupLayout") as typeof ed.qualityGroupLayout)
      ed.setVideoFormats(resolveBadge("videoFormats") as typeof ed.videoFormats)
      ed.setNetworkLogo(resolveBadge("networkLogo") as boolean)
      ed.setNetworkLogoPosition(resolveBadge("networkLogoPosition") as typeof ed.networkLogoPosition)
      ed.setNetworkLogoStyle(resolveBadge("networkLogoStyle") as typeof ed.networkLogoStyle)
      ed.setLogoAnchor(resolveBadge("logoAnchor") as typeof ed.logoAnchor)
      ed.setQualityAnchor(resolveBadge("qualityAnchor") as typeof ed.qualityAnchor)
      for (const f of BADGE_FRAME_FAMILIES) ed.setFrame(f, titleOwnFrame(f))
      ed.setSeparateAnchor(resolveBadge("separateAnchor") as typeof ed.separateAnchor)
      ed.setTopBadgeAnchor(resolveBadge("topBadgeAnchor") as typeof ed.topBadgeAnchor)
      ed.setExtraBadgeAnchor(resolveBadge("extraBadgeAnchor") as typeof ed.extraBadgeAnchor)
      ed.setBottomAnchor(resolveBadge("bottomAnchor") as typeof ed.bottomAnchor)
      ed.setRibbonEnabled(resolveBadge("ribbonEnabled") as boolean)
    }
    // Visuali un tempo condivisi, per-formato come gli stili sopra (SEMPRE,
    // anche senza stash/salvato/profilo): stash > mapping effettivo salvato >
    // neutro — MAI il live editato dell'altro formato. customBadge null/""
    // = automatico per la forma ripristinata; accent null = automatico (solo
    // manuali viaggiano, mai auto congelati); preset a coppia (mai mescolati
    // tra forme). Lo stash porta sempre entrambe le chiavi preset (draft
    // unico, mai due copie).
    {
      const stashedTarget = shapeStashRef.current.get(next) as Partial<Record<string, unknown>> | undefined
      const savedEff = selectedMapping ? (effectiveMappingForShape(selectedMapping, next) as unknown as Record<string, unknown>) : null
      const stashedCustom = stashedTarget?.customBadge
      const savedCustom = savedEff?.customBadge
      const restoredCustom = stashedCustom !== undefined ? stashedCustom : savedCustom
      // "" (clear esplicito storico) si normalizza a null: entrambi rendono
      // auto a ogni livello, mai resurrect del flat.
      ed.setCustomBadge(
        typeof restoredCustom === "string" && restoredCustom.length > 0 ? restoredCustom : null,
      )
      const stashedAccent = stashedTarget?.accentColor
      const savedAccent = savedEff?.accentColor
      const restoredAccent = stashedAccent !== undefined ? stashedAccent : savedAccent
      setAccentColor(
        typeof restoredAccent === "string" && restoredAccent.length > 0 ? restoredAccent : autoAccentColor,
      )
      const restoredTop = stashedTarget?.accentColorTop !== undefined
        ? stashedTarget.accentColorTop
        : savedEff?.accentColorTop
      setAccentColorTop(typeof restoredTop === "string" && restoredTop.length > 0 ? restoredTop : null)
    }
  }, [ed, removeBackdrop, selectedMapping, selected, currentUserId, shapeStashKey, setShapeStashKey, accentColor, autoAccentColor, setAccentColor, accentColorTop, setAccentColorTop, selectedLogo, setSelectedLogo, logos])

  return { selectedStashKey, getShapeStash, handleShapeChange, resetShapeStash }
}
