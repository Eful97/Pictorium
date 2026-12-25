import { DEMO_SAMPLE_GENRE, DEMO_SAMPLE_MOVIE_DATE, DEMO_SAMPLE_NETWORK, DEMO_SAMPLE_TV_DATE } from "@/lib/demo-samples"
import { normalizeGenreName } from "@/lib/genre-normalize"
import type { SourceResolutionContext } from "./resolve-sources"
import type { PosterTitleMeta } from "./sources"

const MAX_GENRE_LABEL = 120

export function applyGenreAndDemoDates(titleMeta: PosterTitleMeta, locale: string, demoSamples: boolean, mediaType: SourceResolutionContext["mediaType"]): void {
  // Normalizza i generi composti TV grezzi ("Sci-Fi & Fantasy" mai localizzato
  // in it-IT) in etichette brevi da badge — stesso helper del client, così
  // preview e poster Stremio non divergono e i mapping storici grezzi si
  // sanano senza migrazione. Idempotente.
  // Tetto anche qui: i mapping salvati prima del limite di validazione restano su disco.
  titleMeta.genreName = normalizeGenreName(titleMeta.genreName, locale).slice(0, MAX_GENRE_LABEL) || null
  // Secondo genere: stessa normalizzazione del client (poster-url), o i composti TV restano grezzi.
  titleMeta.genreName2 = normalizeGenreName(titleMeta.genreName2, locale).slice(0, MAX_GENRE_LABEL) || null
  // Demo samples: genere/anno reali quando disponibili, fallback fissi
  // (passato deterministico: nessun badge upcoming/new) quando assenti.
  if (demoSamples) {
    if (!titleMeta.genreName) titleMeta.genreName = normalizeGenreName(DEMO_SAMPLE_GENRE, locale) || DEMO_SAMPLE_GENRE
    if (!titleMeta.releaseDate && !titleMeta.firstAirDate) {
      if (mediaType === "tv") titleMeta.firstAirDate = DEMO_SAMPLE_TV_DATE
      else titleMeta.releaseDate = DEMO_SAMPLE_MOVIE_DATE
    }
  }
}

/** Da applicare DOPO il debug JSON, che deve vedere i network originali. */
export function applyNetworkOverrides(titleMeta: PosterTitleMeta, neutralSample: boolean, mapping: SourceResolutionContext["mapping"]): void {
  // Neutral sample: Netflix is the network logo (never the demo title's own
  // networks/companies). First candidate wins in the renderer.
  if (neutralSample) {
    titleMeta.tmdbNetworks = [DEMO_SAMPLE_NETWORK.name]
    titleMeta.tmdbNetworksDetailed = [{ name: DEMO_SAMPLE_NETWORK.name, logoPath: DEMO_SAMPLE_NETWORK.logoPath }]
    titleMeta.productionCompanies = []
    titleMeta.productionCompaniesDetailed = []
    titleMeta.tmdbStudios = []
  }

  // Fallback mapping network logo per poster salvati (quando non c'è fetch live)
  if (mapping && titleMeta.tmdbNetworksDetailed.length === 0 && titleMeta.productionCompaniesDetailed.length === 0 && (mapping.networkLogoPath || mapping.networkLogoName)) {
    const fallbackName = mapping.networkLogoName || "network"
    const fallbackPath = mapping.networkLogoPath || null
    // Non sappiamo se è network o production: mettiamo in networks per priorità
    titleMeta.tmdbNetworks = [fallbackName]
    titleMeta.tmdbNetworksDetailed = [{ name: fallbackName, logoPath: fallbackPath }]
  }
}
