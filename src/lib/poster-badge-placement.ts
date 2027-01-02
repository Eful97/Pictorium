import type { AwardBadgeMode, RankingBadgeStyle, QualityBadgeStyle, AgeBadgeStyle, BadgeStyle, BadgeFont } from "./badge-styles"
import type { BadgeItemTransform } from "./badge-item-transforms"
import type { GenerationInput } from "./poster-generation-input"
import { isActiveQualityAnchor, isLogoRelativePosition, type LogoRelativePosition, isActiveTopBadgeAnchor, isActiveBottomAnchor, anchorCol, anchorRow, type AnchorChoice } from "./badge-anchor"
import { isBarGenreStyle, isRibbonRankingStyle, notchMaterialOf, qualityGroupNotchMaterial, resolveQualityGroupLayout } from "./badge-styles"
import { qualityBadgeIconPath } from "./quality-badge-styles"
import { effectiveBadgeItemTransforms, isQualityItemId, isRatingItemId, serializeBadgeItemTransforms } from "./badge-item-transforms"
import { genreFrameApplies, isCornerAnchoredStyle, resolveTopBadgeStyle, isTopBadgeNumberRightCorner, topFrameApplies } from "./badge-layout"
import { badgeCacheKey } from "./poster-cache-infra"
import { type BadgeFrame, frameShapeApplies } from "./badge-frame"
import type { QualityGroupSide } from "./quality-badges"

export interface BadgePlacementArgs {
  readonly topBadge: { type: "extra"; label: string } | { type: "rank"; rank: number; label: string; ribbonLabel?: string } | null
  readonly animeRankResult: number | null
  readonly rankingBadgeStyle: RankingBadgeStyle
  readonly extraBadgeStyle: GenerationInput["extraBadgeStyle"]
  readonly extraBadgeScale: number | null | undefined
  readonly topBadgeScale: number
  readonly extraBadgeOffsetX: number | null | undefined
  readonly topBadgeOffsetX: number
  readonly extraBadgeOffsetY: number | null | undefined
  readonly topBadgeOffsetY: number
  readonly badgeQuality: boolean | undefined
  readonly quality: string | null | undefined
  readonly videoFormats: readonly string[] | null | undefined
  readonly ageLabel: string | null
  readonly badgesEnabled: boolean
  readonly qualityBadgeStyle: QualityBadgeStyle | null | undefined
  readonly ageBadgeStyle: AgeBadgeStyle
  readonly rawQualityGroupLayout: string | null
  readonly topLight: boolean
  readonly qualityBadgeScale: number
  readonly ribbonSide: "left" | "right"
  readonly comingSoonLabel: string
  readonly isFresh: boolean
  readonly isCard: boolean
  readonly bottomAnchor: string
  readonly qualityAnchor: string
  readonly logoResult: { readonly input: Buffer<ArrayBufferLike>; readonly top: number; readonly left: number; readonly w: number; readonly h: number } | null
  readonly networkLogoPosition: string
  readonly extraBadgeAnchor: string
  readonly topBadgeAnchor: string
  readonly showComingSoon: boolean
  readonly networkLogo: boolean | undefined
  readonly input: GenerationInput
  readonly shape: string | undefined
  readonly badgeStyle: BadgeStyle
  readonly topBadgeLight: boolean
  readonly genreBadgeLight: boolean
  readonly typeIcon: boolean | undefined
  readonly mediaType: "movie" | "tv"
  readonly hasGenreBadge: boolean
  readonly genreName: string | null
  /** Secondo genere mostrato (label già risolta): solo chiave cache qui. */
  readonly genreName2?: string | null
  readonly voteAverage: number | null
  readonly voteCount: number | null
  readonly CW: number
  readonly year: string | undefined
  readonly badgeFont: BadgeFont
  readonly genreStdAccent: string
  readonly badgeGenre: boolean
  readonly badgeYear: boolean
  readonly badgeRating: boolean
  readonly genreBadgeScale: number
  readonly rankStdAccent: string
  readonly rankingBadgeAccent: boolean
  readonly awardLogoTopKey: string | null
  readonly awardLogoTopCaption: string | null
  /** How the award is drawn when `awardLogoTopKey` is set. */
  readonly awardBadgeStyle: AwardBadgeMode
  readonly badgeItemTransforms: Readonly<Record<string, BadgeItemTransform>> | null | undefined
  readonly genreBadgeOffsetX: number
  readonly genreBadgeOffsetY: number
  /** Solo `costola` portrait: altezza della colonna genere (entra nella chiave). */
  readonly genreColumnH?: number
}

export function resolveBadgePlacement({
  topBadge, animeRankResult, rankingBadgeStyle, extraBadgeStyle, extraBadgeScale, topBadgeScale, extraBadgeOffsetX, topBadgeOffsetX, extraBadgeOffsetY, topBadgeOffsetY, badgeQuality, quality, videoFormats, ageLabel, badgesEnabled, qualityBadgeStyle, ageBadgeStyle, rawQualityGroupLayout, topLight, qualityBadgeScale, ribbonSide, comingSoonLabel, isFresh, isCard, bottomAnchor, qualityAnchor, logoResult, networkLogoPosition, extraBadgeAnchor, topBadgeAnchor, showComingSoon, networkLogo, input, shape, badgeStyle, topBadgeLight, genreBadgeLight, typeIcon, mediaType, hasGenreBadge, genreName, genreName2, voteAverage, voteCount, CW, year, badgeFont, genreStdAccent, badgeGenre, badgeYear, badgeRating, genreBadgeScale, rankStdAccent, rankingBadgeAccent, awardLogoTopKey, awardLogoTopCaption, awardBadgeStyle, badgeItemTransforms, genreBadgeOffsetX, genreBadgeOffsetY, genreColumnH,
}: BadgePlacementArgs) {
  const isAnimeRank = topBadge?.type === "rank" && animeRankResult !== null && topBadge.rank === animeRankResult
  // Effective top-badge style (rank = `rs`, extra = `xbs ?? rs` legacy).
  // Number mirroring and corner anchoring follow this, never `rs` alone: an
  // explicit extra style detaches the extra badge from the ranking style.
  // The laurel ignores the extra style: it is bare ink, placed like `editoriale`
  // (centred, no notch, no corner, no glass underlay).
  // Both logo variants carry the pill's shadow pad and are placed like it; only
  // a corner style still moves them, the other materials do not apply.
  const styleFromSettings = resolveTopBadgeStyle({ topBadgeType: topBadge?.type, rankingBadgeStyle, extraBadgeStyle })
  const topBadgeStyle = !awardLogoTopKey ? styleFromSettings
    : awardBadgeStyle === "laurel" ? "editoriale"
    : isCornerAnchoredStyle(styleFromSettings) && styleFromSettings !== "costola" ? styleFromSettings : "pill"

  // Independent CLASSIFICA vs EXTRA tuning: the effective top-badge tuning
  // follows the KIND of the final topBadge (selected above, after network
  // suppression), never the other group's values. Rank (ribbon included)
  // always uses the legacy classifica tuning; extra uses its own once
  // migrated, else the legacy fallback — editing one never moves or resizes
  // the other.
  const isExtraTopBadge = topBadge?.type === "extra"
  // Cornici del badge superiore (una per tipo: rank = `rfr`, extra = `xfr`) e del
  // genere (`gfr`): solo Standard portrait, gate condivisi con l'editor. Il
  // badge incorniciato è una posizione manuale: scala 100, offset 0, ancora
  // auto, nessuna posizione relativa al logo (la cornice vince su tutto).
  // Fresh/Card sono sezioni fisse: nessuna cornice.
  const topFrame: BadgeFrame | null = !isFresh && !isCard && frameShapeApplies(isExtraTopBadge ? "extra" : "rank", shape) && topFrameApplies({
    topBadgeType: topBadge?.type, rankingBadgeStyle, extraBadgeStyle, showComingSoon, hasTopBadge: !!topBadge,
  })
    ? ((isExtraTopBadge ? input.frames?.extra : input.frames?.rank) ?? null)
    : null
  const genreFrame: BadgeFrame | null = !isFresh && !isCard && frameShapeApplies("genre", shape) && genreFrameApplies({
    badgeStyle, posterLayout: "standard",
  }) ? (input.frames?.genre ?? null) : null
  const effTopBadgeScale = topFrame ? 100 : isExtraTopBadge ? (extraBadgeScale ?? topBadgeScale) : topBadgeScale
  const effTopBadgeOffsetX = topFrame ? 0 : isExtraTopBadge ? (extraBadgeOffsetX ?? topBadgeOffsetX) : topBadgeOffsetX
  const effTopBadgeOffsetY = topFrame ? 0 : isExtraTopBadge ? (extraBadgeOffsetY ?? topBadgeOffsetY) : topBadgeOffsetY

  const hasQualityBadge = badgeQuality !== false && !!quality
  // Badge età: master badge globale ON + etichetta risolta presente. NON
  // richiede il badge qualità né il tier 4K (contratto esplicito: l'età
  // rende anche senza qualità; solo il master globale spegne tutto).
  // Il legacy toggle `bq` (badgeQuality=false) spegne TUTTO il tech stack:
  // qualità E formati A/V. Senza gating, il gruppo sotto riaccenderebbe la
  // qualità nascosta (quality ?? null passato raw) solo perché l'età apre il
  // gruppo — l'age-only non deve mai resuscitare 4K/DV/Atmos disabilitati.
  const effectiveQuality = badgeQuality === false ? null : quality
  const effectiveFormats = badgeQuality === false ? null : videoFormats
  const ageText = typeof ageLabel === "string" ? ageLabel.trim() : ""
  const hasAgeBadge = badgesEnabled !== false && ageText !== ""
  const hasQualityGroup = hasQualityBadge || hasAgeBadge
  // Built-in icon per style+tier (null = standard pill / mono frame / knockout
  // tag). The style enters the cache key in any case: style change = new
  // bitmaps, never a collision (knockout, standard and mono share "std").
  // `quality` può essere null quando il gruppo rende la sola età: l'icona
  // resta null e la pill standard età compone il gruppo da sola. Quando il
  // legacy toggle è OFF (badgeQuality=false) l'effettiva è null: niente
  // icona, niente chiave che includa il tier nascosto.
  const effQualityBadgeStyle = qualityBadgeStyle
  const effAgeBadgeStyle: AgeBadgeStyle = ageBadgeStyle
  // Gruppo notch: UNA linguetta; `qgl` ne sceglie la composizione
  // (`stacked` = due piani, `row` = cella tier).
  const groupNotch = qualityGroupNotchMaterial(effQualityBadgeStyle, effAgeBadgeStyle)
  // Layout del gruppo qualità, risolto dalla route (query `qgl` > mapping >
  // config token > defaults > `stacked`). Fail-closed: assente/invalido =
  // colonna storica. Entra nella chiave solo quando è `row`, così le chiavi
  // storiche (stacked) restano byte-identiche.
  const effQualityGroupLayout = resolveQualityGroupLayout(rawQualityGroupLayout)
  const effQualityTopLight = topLight
  const effQualityGroupScale = qualityBadgeScale
  // `mono` renders the shared dynamic frame (same as the age mono): no asset
  // path, so the cache key must not claim one.
  const qualityIconPath = effQualityBadgeStyle === "knockout" || effQualityBadgeStyle === "mono" || !effectiveQuality ? null : qualityBadgeIconPath(effQualityBadgeStyle, effectiveQuality)
  const effComingSoonSide: "left" | "right" = ribbonSide === "right" ? "right" : "left"
  const effComingSoonLabel = comingSoonLabel
  // Il notch laterale segue il lato del nastro/angolo occupato: quando il
  // gruppo qualità si specchia a sinistra, la linguetta aggancia il bordo
  // sinistro. Regola pura (tutte le dipendenze sono risolte prima della cache
  // key), così il bitmap e la sua chiave restano coerenti.
  // Ancora qualità: SOLO Standard (Fresh/Card ignorano il parametro, byte-identici).
  // Con ancora attiva il lato è quello scelto e non dipende più dagli occupanti
  // dell'angolo destro; il bordo della linguetta lo segue (stessa chiave cache).
  // Ancora fascia inferiore: stessa regola (solo Standard).
  // Costola è una colonna (o la riga sotto il titolo): posizione propria, `banc` ignorato.
  const isCostolaGenre = badgeStyle === "costola"
  const bottomAnchorEff: AnchorChoice = !isCostolaGenre && !isFresh && !isCard && isActiveBottomAnchor(bottomAnchor) ? bottomAnchor : "auto"
  let qualityAnchorEff: AnchorChoice = !isFresh && !isCard && isActiveQualityAnchor(qualityAnchor) ? qualityAnchor : "auto"
  // Ancora MANUALE = posizione fissa (angolo + offset X/Y): nessuno scalino,
  // shrink o cambio lato per evitare altri elementi. I badge in auto continuano
  // a evitarla; le sovrapposizioni tra manuali sono accettate. netPos "top" è
  // legacy e NON manuale (vedi networkManual, nel blocco network).
  // Posizioni relative al logo (above/below; netPos/qanc/banc/tanc/xanc): sono
  // MANUALI (fisse, mai spostate per collisioni) ma senza anchorRect. La base e
  // il percorso auto del family; il blocco "sopra/sotto il logo" (prima del
  // pass) le porta rispetto al logo finale. Senza logo reso, o in Fresh/Card,
  // valgono come auto (nessun effetto, byte-identico).
  const logoRelOk = !isFresh && !isCard && !!logoResult
  // Cornice `qfr`: solo portrait Standard (Fresh/Card/landscape ignorano il
  // parametro), ignorata con la linguetta (notch). La cornice vince su
  // ancora/rel/offset della famiglia. Senza cornice ogni percorso resta
  // byte-identico. Il resize avviene dopo il lookup cache (placeQualityStack).
  // Cornice `nfr`: vince su ancora/rel/offset/coordinate fisse del network.
  const netFrame: BadgeFrame | null = !isFresh && !isCard && frameShapeApplies("network", shape) ? (input.frames?.network ?? null) : null
  // Qualità: cornice anche in Fresh/Card (`input.frames` = set del layout renderizzato).
  // Linguetta (notch) + cornice: la cornice sceglie il LATO (centro < metà = sinistra)
  // e la Y; il gruppo resta incollato al bordo e scala per stare nella cornice.
  const qualFrame: BadgeFrame | null = frameShapeApplies("quality", shape) && (!groupNotch || (!isFresh && !isCard)) ? (input.frames?.quality ?? null) : null
  // Rating separati (`sfr`): solo colonna Standard (non Fresh/Card). I gate
  // bottom e linguetta sono applicati in placeSeparateRatings.
  // La cornice vince su ancora/offset/posizione automatica.
  const sepFrame: BadgeFrame | null = !isFresh && !isCard && frameShapeApplies("separate", shape)
    ? (input.frames?.separate ?? null)
    : null
  if (qualFrame) qualityAnchorEff = "auto"
  const netRel: LogoRelativePosition | null = netFrame ? null : logoRelOk && isLogoRelativePosition(networkLogoPosition) ? networkLogoPosition : null
  const qualityRel: LogoRelativePosition | null = qualFrame ? null : logoRelOk && isLogoRelativePosition(qualityAnchor) ? qualityAnchor : null
  const bottomRel: LogoRelativePosition | null = logoRelOk && !isCostolaGenre && isLogoRelativePosition(bottomAnchor) ? bottomAnchor : null
  const bottomManual = bottomAnchorEff !== "auto" || bottomRel !== null
  const qualityManual = qualityAnchorEff !== "auto" || qualityRel !== null || qualFrame !== null
  // Ancora del badge superiore centrato (rank/extra). Attiva solo se il corpo
  // è davvero centrato: niente nastro Netflix (rank), niente corner/numerale
  // (già nell'angolo). Fresh/Card: mai attiva. Auto = nessun effetto.
  // Lo slot dipende dal tipo del badge superiore: extra → xanc, rank → tanc.
  const slotAnchor = topBadge?.type === "extra" ? extraBadgeAnchor : topBadgeAnchor
  const topBadgeAnchorEff: AnchorChoice = !topFrame && !isFresh && !isCard && isActiveTopBadgeAnchor(slotAnchor) ? slotAnchor : "auto"
  // Coming Soon occupa lo slot alto e il corpo rank non viene disegnato
  // (`rankBadgeKey` nullo): con il nastro attivo l'ancora non ha nulla da
  // spostare e non deve trasferire quality/network sull'angolo destro.
  // `topAnchorActive` = percorso storico tl/tr (corpo centrato spostato
  // all'angolo, niente corner). `topFixedActive` = posizione fissa estesa
  // (7 nuove + tl/tr su stili corner): corpo via `anchorRect` nel blocco rank.
  const topAnchorActive = (topBadgeAnchorEff === "tl" || topBadgeAnchorEff === "tr") && !!topBadge && !showComingSoon
    && !(isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank")
    && !isCornerAnchoredStyle(topBadgeStyle)
  const topFixedActive = isActiveTopBadgeAnchor(topBadgeAnchorEff) && !!topBadge && !showComingSoon
    && !(isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank")
    && !topAnchorActive
  const topRel: LogoRelativePosition | null = !topFrame && logoRelOk && !!topBadge && !showComingSoon
    && !(isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank")
    && isLogoRelativePosition(slotAnchor) ? slotAnchor : null
  const topRightAnchored = topAnchorActive && topBadgeAnchorEff === "tr"
  const notchEdgeAuto: "right" | "left" = isActiveQualityAnchor(qualityAnchorEff) ? (anchorCol(qualityAnchorEff) === "l" ? "left" : "right") : (
    (isRibbonRankingStyle(rankingBadgeStyle) && ribbonSide === "right" && topBadge?.type === "rank"
      && !(isActiveTopBadgeAnchor(topBadgeAnchorEff) && anchorRow(topBadgeAnchorEff) === "b"))
    || (showComingSoon && effComingSoonSide === "right")
    || isTopBadgeNumberRightCorner({ topBadgeType: topBadge?.type, rankingBadgeStyle, extraBadgeStyle, ribbonSide, hasTopBadge: !!topBadge })
    || topRightAnchored
    || (!!networkLogo && networkLogoPosition === "top")
  ) ? "left" : "right"
  // Lato effettivo della linguetta qualità: con cornice vince la cornice. I
  // rating separati seguono invece `notchEdgeAuto` (mai la cornice qualità),
  // quindi spostare la linguetta non trascina la colonna separati.
  const notchEdge: "right" | "left" = qualFrame && groupNotch
    ? (qualFrame.x + qualFrame.w / 2 < 500 ? "left" : "right")
    : notchEdgeAuto
  // Lato del gruppo (`knockout`/`color`/`premium`): decide l'allineamento della
  // colonna e l'ordine della riga knockout, quindi entra nella chiave cache. Cornice centrale o ancora
  // centrale = colonna centrata.
  const qualFrameMid = qualFrame ? qualFrame.x + qualFrame.w / 2 : null
  const qualityGroupSide: QualityGroupSide = qualFrameMid != null
    ? (qualFrameMid < 400 ? "left" : qualFrameMid > 600 ? "right" : "center")
    : isActiveQualityAnchor(qualityAnchorEff) && anchorCol(qualityAnchorEff) === "c" ? "center" : notchEdgeAuto

  // Placca staccata: solo gli stili centrati (il nastro resta ancorato)
  // con offset Y esplicito arrotondano tutti e 4 gli angoli. Calcolato qui
  // (non nel layout sotto) perché entra nella chiave cache: il bitmap cambia.
  // Task P: la Y combinata (tuning + preset position) decide il detached del
  // preset; il nativo resta sulla sola tuning (preset assente = 0, identico).
  const isRankNetflixRibbonStyle = isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank"
  const isRankDetached = !!topBadge && !isRankNetflixRibbonStyle && topBadgeStyle !== "number" && effTopBadgeOffsetY !== 0

  // Genere in alto quando lo slot superiore è libero (opt-in, solo portrait
  // Standard, mai la barra full-width): stessa decisione del ramo rank
  // (`rankBadgeKey` nullo) + nessun nastro Coming Soon. Sopra il badge legge
  // la polarità della banda alta (`topLight`), come i badge superiori.
  // Ancora manuale in fascia bassa: il genere resta nella fascia nell'angolo
  // scelto, mai spostato in alto (genreTopWhenFree ignorato).
  // Barra con posizione in alto: sale anche se lo slot è occupato, come notch,
  // ombra e pill (il badge superiore le si sovrappone).
  const barAnchoredTop = isBarGenreStyle(badgeStyle) && isActiveBottomAnchor(bottomAnchorEff) && anchorRow(bottomAnchorEff) === "t"
  const genreAtTop = shape !== "landscape" && !isFresh && !isCard && !genreFrame
    && (barAnchoredTop || (input.genreTopWhenFree === true && !isCostolaGenre && badgeStyle !== "corners"
      && !notchMaterialOf(badgeStyle) && !topBadge && !showComingSoon && !bottomManual))
  // Badge attaccato a un bordo e spostato sull'opposto con un'ancora manuale:
  // si capovolge e si attacca a quel bordo.
  const genreNotchTop = !!notchMaterialOf(badgeStyle) && isActiveBottomAnchor(bottomAnchorEff) && anchorRow(bottomAnchorEff) === "t" && !genreFrame
  // Vale per le sagome attaccate a un lato: notch, placca default (colored solo
  // da extra: da classifica è un nastro), chip split e nastro della classifica.
  const isRankRibbon = isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank"
  const edgeShape = isRankRibbon || !!notchMaterialOf(topBadgeStyle) || topBadgeStyle === "default" || topBadgeStyle === "plate-vetro"
    || (topBadge?.type === "extra" ? topBadgeStyle === "colored" || topBadgeStyle === "split" : topBadgeStyle === "split")
  // Il nastro non segue le ancore (`topBadgeAnchorEff` lo sposterebbe): conta
  // solo la riga bassa, e la colonna ne sceglie l'angolo (centro = `ribbonSide`).
  const rankFlipped = edgeShape && !topFrame && !showComingSoon && !!topBadge
    && isActiveTopBadgeAnchor(topBadgeAnchorEff) && anchorRow(topBadgeAnchorEff) === "b"
  const rankRibbonSide: "left" | "right" = rankFlipped && isRankRibbon && isActiveTopBadgeAnchor(topBadgeAnchorEff) && anchorCol(topBadgeAnchorEff) !== "c"
    ? (anchorCol(topBadgeAnchorEff) === "l" ? "left" : "right")
    : ribbonSide === "right" ? "right" : "left"
  // Con cornice il genere segue la banda della cornice (centro sopra 500‰ = alto).
  const genreLight = genreFrame
    ? (genreFrame.y + genreFrame.h / 2 < 500 ? topBadgeLight : genreBadgeLight)
    : genreAtTop || genreNotchTop ? topBadgeLight : genreBadgeLight
  // Polarità della banda su cui il badge superiore sta davvero.
  const rankLight = rankFlipped ? genreBadgeLight : topBadgeLight
  // Icona tipo: glifo inline nella riga del badge genere standard (Fresh/Card
  // non usano questo percorso: lì resta il fallback standalone).
  const genreTypeIcon: "movie" | "tv" | null = typeIcon && !isFresh && !isCard ? mediaType : null
  const genreBadgeKey = hasGenreBadge
    ? badgeCacheKey("genre", genreName, voteAverage, CW, year, badgeStyle, badgeFont, genreStdAccent, genreLight, badgeGenre, badgeYear, badgeRating, genreFrame ? 100 : genreBadgeScale, genreTypeIcon, input.genreSeparator ?? "auto", input.genreStarTone ?? "auto", genreName2 ?? "", genreColumnH !== undefined ? `col${genreColumnH}` : undefined, voteCount ?? undefined, genreNotchTop ? "flip" : undefined)
    : null
  // The award logo mode is part of the cache identity: the logo bitmap can
  // never be served for a textual request (or vice versa). Non-award extras
  // keep the historic key (identical text render in both modes).
  const rankBadgeKey = !showComingSoon && topBadge
    ? badgeCacheKey("rank", topBadge.type === "extra" ? topBadge.label : `${(topBadge as { rank: number }).rank}:${topBadge!.label}:${(topBadge as { ribbonLabel?: string }).ribbonLabel ?? ""}`, CW, rankLight, topBadgeStyle, badgeFont, rankStdAccent, rankRibbonSide, isAnimeRank, effTopBadgeScale, isRankDetached ? "detached" : undefined, rankingBadgeAccent ? "accent" : undefined, awardLogoTopKey ? `award-${awardBadgeStyle}:${awardLogoTopKey}:${awardLogoTopCaption ?? ""}` : undefined, rankFlipped ? "flip" : undefined)
    : null
  const formatsKey = (effectiveFormats && effectiveFormats.length > 0) ? effectiveFormats.join(",") : "none"
  // Per-item corrections, split by family so each group's cache key carries
  // only the corrections that can change its own bitmap. Empty = automatic
  // layout (the key segment stays the historic sentinel).
  const effectiveItemTransforms = effectiveBadgeItemTransforms(badgeItemTransforms)
  const separateItemKey = serializeBadgeItemTransforms(
    Object.fromEntries(Object.entries(effectiveItemTransforms).filter(([id]) => isRatingItemId(id)))
  ) ?? "items0"
  // Only the corrections of a family are handed to its renderer: an A/V mark
  // correction can never detach a rating pill and vice versa.
  // Cornice qualità esplicita: le correzioni per-item sono neutre (la cornice vince).
  const itemTransformsForQuality = Object.freeze(
    qualFrame ? {} : Object.fromEntries(Object.entries(effectiveItemTransforms).filter(([id]) => isQualityItemId(id)))
  )
  // Chiave = correzioni EFFETTIVAMENTE rese (dopo la neutralizzazione da cornice):
  // un bitmap incorniciato e uno non incorniciato non condividono mai la chiave.
  const qualityItemKey = serializeBadgeItemTransforms(itemTransformsForQuality) ?? "items0"
  const itemTransformsForSeparate = Object.freeze(
    Object.fromEntries(Object.entries(effectiveItemTransforms).filter(([id]) => isRatingItemId(id)))
  )
  // L'età entra nella chiave (etichetta distinta = bitmap distinto) insieme
  // allo stile (stessa etichetta in standard/knockout = bitmap diversi);
  // assente = sentinel stabile così le chiavi senza età restano byte-identiche
  // allo storico (lo stile da solo non invalida la cache: senza età non rende
  // niente). La chiave usa l'EFFETTIVA (gated dal legacy toggle): con bq=0 il
  // tier nascosto non entra nella chiave (stesso bitmap dell'age-only senza tier).
  const qualityBadgeKey = hasQualityGroup
    ? badgeCacheKey("quality", effectiveQuality ?? "noquality", CW, effQualityTopLight, badgeFont, qualityBadgeScale, effQualityBadgeStyle ?? "standard", qualityIconPath ?? "std", formatsKey, ageText !== "" ? `${ageText}:${effAgeBadgeStyle}` : "noage", qualityItemKey, effQualityGroupLayout === "row" ? "row" : undefined, groupNotch ? notchEdge : undefined, qualFrame && !groupNotch ? `fr${qualFrame.w}x${qualFrame.h}` : undefined, effQualityBadgeStyle === "knockout" || effQualityBadgeStyle === "color" || effQualityBadgeStyle === "premium" || effQualityBadgeStyle === "gerarchia" || effQualityBadgeStyle === "filetto" ? `side-${qualityGroupSide}` : undefined)
    : null
  const preStyle = input.preEffects?.style ?? "nastro"
  const comingSoonKey = showComingSoon
    ? badgeCacheKey("comingsoon", effComingSoonLabel, CW, badgeFont, topLight, effComingSoonSide, preStyle === "nastro" ? undefined : preStyle)
    : null

  const combinedTopOX = effTopBadgeOffsetX
  const combinedTopOY = effTopBadgeOffsetY
  const combinedGenreOX = genreFrame ? 0 : genreBadgeOffsetX
  const combinedGenreOY = genreFrame ? 0 : genreBadgeOffsetY
  return { genreNotchTop, rankRibbonSide, rankFlipped, rankLight, netFrame, qualFrame, topFrame, genreFrame, sepFrame, genreBadgeKey, genreLight, genreTypeIcon, rankBadgeKey, isRankDetached, isAnimeRank, qualityBadgeKey, effectiveQuality, effQualityBadgeStyle, effectiveFormats, effQualityTopLight, hasAgeBadge, ageText, effAgeBadgeStyle, itemTransformsForQuality, effQualityGroupLayout, notchEdge, qualityGroupSide, comingSoonKey, effComingSoonLabel, effComingSoonSide, effTopBadgeScale, effQualityGroupScale, netRel, qualityRel, bottomRel, topRel, bottomAnchorEff, combinedGenreOX, genreAtTop, combinedGenreOY, bottomManual, topBadgeStyle, combinedTopOX, topAnchorActive, topBadgeAnchorEff, combinedTopOY, topFixedActive, topRightAnchored, qualityAnchorEff, groupNotch, notchEdgeAuto, qualityManual, effectiveItemTransforms, separateItemKey, itemTransformsForSeparate, isExtraTopBadge, isRankNetflixRibbonStyle }
}
