import { registerRedraw } from "./badge-redraw"
import sharp from "sharp"
import { renderWatchProviderRow } from "@/lib/watch-providers-render"
import { renderFirstMatchingNetworkLogoBadge, renderFirstMatchingNetworkRawBadge, renderFirstMatchingNetworkLogoBadgeHybrid, renderFirstMatchingNetworkRawBadgeHybrid, renderNetworkIcon, type NetworkCandidate } from "./network-svgs"
import { DEMO_SAMPLE_NETWORK } from "./demo-samples"
import { frameShapeApplies } from "./badge-frame"
import type { GenerationInput } from "./poster-generation-input"
import type { NetworkLogoStyle } from "./types"


type NetworkLogoArgs = {
  networkLogo: GenerationInput["networkLogo"]
  qNetLogo: GenerationInput["qNetLogo"]
  sd: GenerationInput["sd"]
  mapping: GenerationInput["mapping"]
  tmdbNetworks: GenerationInput["tmdbNetworks"]
  productionCompanies: GenerationInput["productionCompanies"]
  tmdbNetworksDetailed: GenerationInput["tmdbNetworksDetailed"]
  productionCompaniesDetailed: GenerationInput["productionCompaniesDetailed"]
  tmdbStudios: GenerationInput["tmdbStudios"]
  wikidataResult: GenerationInput["wikidataResult"]
  isNetStudio: boolean
  studioBadge: string | null
  watchProviders: GenerationInput["watchProviders"]
  badgePw: number
  topLight: GenerationInput["topLight"]
  disabledNetworks: Exclude<GenerationInput["disabledNetworks"], undefined>
  input: GenerationInput
  CW: number
  CH: number
  shape: GenerationInput["shape"]
  networkLogoStyle: NetworkLogoStyle
}

// Estratto da poster-service.ts (righe 809-881): logo network / riga watch providers.
// Ordine interno invariato: watchRowPromise non attesa, Promise.all(pill, raw), fallback demo, poi await watchRowPromise.
/** Il marchio nasce da un'immagine: per ingrandirlo si rifà la resa con `badgePw` più grande. */
export async function resolveNetworkLogo(args: NetworkLogoArgs) {
  const result = await resolveNetworkLogoAt(args)
  const raw = result.networkRawResult
  if (raw) {
    registerRedraw(raw.png, raw.w, async (w, h) => {
      const big = (await resolveNetworkLogoAt({ ...args, badgePw: Math.round(args.badgePw * w / raw.w) })).networkRawResult
      return sharp((big ?? raw).png).resize(w, h, { fit: "fill" }).toBuffer()
    })
  }
  return result
}

async function resolveNetworkLogoAt({
  networkLogo, qNetLogo, sd, mapping, tmdbNetworks, productionCompanies, tmdbNetworksDetailed,
  productionCompaniesDetailed, tmdbStudios, wikidataResult, isNetStudio, studioBadge, watchProviders, badgePw,
  topLight, disabledNetworks, input, CW, CH, shape, networkLogoStyle,
}: NetworkLogoArgs) {
  const netLogoEnabled = networkLogo ?? (qNetLogo !== null ? qNetLogo !== "0" : (sd.networkLogo !== false && (mapping?.networkLogo ?? true) !== false))
  // Se i candidati dettagliati sono disponibili, usali (con logo_path); altrimenti fallback a soli nomi per retrocompat.
  const hasDetailed = !!(tmdbNetworksDetailed?.length || productionCompaniesDetailed?.length)
  const detailedCandidates: NetworkCandidate[] = hasDetailed
    ? [
        ...(tmdbNetworksDetailed ?? []),
        ...(productionCompaniesDetailed ?? []),
        // Wikidata studios non hanno logo_path TMDB -> solo name
        ...wikidataResult.studios.map((s) => ({ name: s, logoPath: null as string | null })),
        ...tmdbStudios.map((s) => ({ name: s, logoPath: null })),
        ...(isNetStudio ? [] : studioBadge ? [{ name: studioBadge, logoPath: null as string | null }] : []),
        // Mapping salvato come fallback extra (se presente)
        ...(mapping?.networkLogoName ? [{ name: mapping.networkLogoName!, logoPath: mapping.networkLogoPath ?? null }] : []),
      ]
    : []
  const stringCandidates = [
    ...tmdbNetworks,
    ...productionCompanies,
    ...wikidataResult.studios,
    ...tmdbStudios,
    isNetStudio ? null : studioBadge,
  ].filter(Boolean) as string[]
  // Unifica: se abbiamo detailed, usiamo hybrid; altrimenti legacy string path
  const networkCandidatesHybrid: (NetworkCandidate | string)[] = hasDetailed ? detailedCandidates : stringCandidates

  // NOTE: no polarity override here by design — the composited mark is the
  // raw brand artwork and `topLight` does not repaint it (it only tints the
  // positioning pill and the Marvel wordmark). A per-brand inconsistent
  // override is worse than a uniform inert one: house polarity validates but
  // stays reserved for this family (see the support matrix).

  // B1: pass pill + raw in parallelo (prima sequenziali). Semantica
  // preservata: il raw resta usato solo se la pill matcha (stesso match,
  // resa diversa: pill stilizzata vs colori originali). Il doppio
  // download/scan TMDB è eliminato dalla memo in network-svgs.
  // Download dei loghi provider in parallelo al ramo network (mai throw → null).
  const watchRowPromise = watchProviders && watchProviders.length > 0
    ? renderWatchProviderRow(watchProviders, Math.round(badgePw * 0.09), undefined, undefined,
        // Cornice network attiva (Standard, portrait e landscape): la forma della
        // cornice (aspetto in px: h*CH/CW) sceglie colonne/righe della griglia.
        input.frames?.network && frameShapeApplies("network", shape) ? { w: input.frames.network.w, h: (input.frames.network.h * CH) / CW } : null)
    : Promise.resolve(null)
  let [pillLogoResult, rawLogoResult] = netLogoEnabled
    ? await Promise.all([
        hasDetailed
          ? renderFirstMatchingNetworkLogoBadgeHybrid(networkCandidatesHybrid as NetworkCandidate[], badgePw, topLight, undefined, disabledNetworks)
          : renderFirstMatchingNetworkLogoBadge(stringCandidates, badgePw, topLight, disabledNetworks),
        hasDetailed
          ? renderFirstMatchingNetworkRawBadgeHybrid(networkCandidatesHybrid as NetworkCandidate[], badgePw, topLight, undefined, disabledNetworks)
          : renderFirstMatchingNetworkRawBadge(stringCandidates, badgePw, topLight, disabledNetworks),
      ])
    : [null, null]
  // Demo samples network fallback: the ordered candidates above keep full
  // priority (real brands, wikidata studios, saved mapping); the bundled
  // brand renders solely when nothing matched. Same renderer, zero network.
  if (netLogoEnabled && !pillLogoResult && input.demoSamples) {
    const demoCandidates = [{ name: DEMO_SAMPLE_NETWORK.name, logoPath: DEMO_SAMPLE_NETWORK.logoPath }]
    pillLogoResult = await renderFirstMatchingNetworkLogoBadgeHybrid(demoCandidates, badgePw, topLight, undefined, disabledNetworks)
    rawLogoResult = pillLogoResult
      ? await renderFirstMatchingNetworkRawBadgeHybrid(demoCandidates, badgePw, topLight, undefined, disabledNetworks)
      : null
  }
  // "Dove guardare": con provider disponibili la fila sostituisce il logo
  // network (stesso slot/bitmap, quindi stesso layout). Vuota o con download
  // falliti → null e il ramo network sopra resta com'è oggi.
  const watchRow = await watchRowPromise
  if (watchRow) {
    pillLogoResult = { ...watchRow, networkKey: "__watch_providers", matchedName: "watch-providers" }
    rawLogoResult = pillLogoResult
  } else if (networkLogoStyle === "icon" && rawLogoResult) {
    // Icona: stesso marchio già scelto sopra, ridisegnato in un riquadro.
    // Fallita → resta il logo classico.
    rawLogoResult = { ...rawLogoResult, ...(await renderNetworkIcon(rawLogoResult, badgePw)) }
  }
  const networkLogoResult = pillLogoResult
  // Network: sempre visibile quando abilitato, subito sopra il logo film, quasi attaccato — SVG resta raw, TMDB fallback è A (ricolor + ombra) per non risultare scuro.
  const networkRawResult = networkLogoResult ? rawLogoResult : null

  return { networkLogoResult, rawLogoResult, networkRawResult }
}

