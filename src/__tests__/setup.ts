import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, afterEach, afterAll, vi } from "vitest"
import { cleanup } from "@testing-library/react"
import * as matchers from "@testing-library/jest-dom/matchers"

import { _resetPinCache } from "@/lib/pin-auth"
import { __resetKey401Cache } from "@/lib/tmdb"

// Snapshot teatrale remoto: spento nella suite unit (nessun fetch verso GitHub,
// verdetti deterministici). `theatrical-remote.test.ts` lo riattiva con stubEnv.
process.env.PICTORIUM_THEATRICAL_URL = "off"
process.env.PICTORIUM_AWARDS_URL = "off"

// ---------------------------------------------------------------------------
// Isolated DATA_DIR for the unit suite.
//
// src/lib/data-dir.ts resolves DATA_DIR as `PICTORIUM_DATA_DIR` >
// `POSTERIUM_DATA_DIR` > `<cwd>/data`. Without the env vars the suite read and
// wrote the developer's real `./data` working copy, so local state leaked into
// the tests (e.g. an explicit `streamingSelections` in `./data/defaults.json`
// switches catalogs to opt-in mode and hides the legacy platform catalogs,
// breaking catalog assertions on an otherwise pristine HEAD).
//
// The module is replaced with the SAME env precedence as production, but the
// unconfigured fallback is a per-run temp dir instead of the repo checkout.
// The env var is deliberately NOT set ambiently: `envWithFallback("DATA_DIR")`
// presence is a meaningful production signal (MDBList raw disk persistence
// gate in src/lib/mdblist-raw-cache.ts) and tests that assert the
// "not configured" behaviour must keep seeing it unset, while tests that DO
// configure a DATA_DIR (canonical or legacy) keep their own dir verbatim.
//
// Per-run/per-worker dir: Vitest workers are separate processes (forks pool,
// distinct pid) or worker threads (distinct VITEST_WORKER_ID), so parallel
// files never share state. Each test file gets a fresh empty dir (setUp runs
// per file) and the afterAll below removes only that dir.
vi.mock("@/lib/data-dir", async () => {
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const fallback = join(
    tmpdir(),
    "pictorium-vitest-data",
    `${process.pid}-${process.env.VITEST_WORKER_ID ?? "0"}`,
  )
  return {
    // Getter, not a frozen value: the mock factory result is cached per
    // worker, so the env precedence must be read at each access (tests stub
    // the env then `vi.resetModules()` + re-import, exactly like the real
    // module resolves at module evaluation).
    get DATA_DIR(): string {
      const canonical = process.env.PICTORIUM_DATA_DIR
      const legacy = process.env.POSTERIUM_DATA_DIR
      const configured = canonical !== undefined ? canonical : legacy
      return configured || fallback
    },
  }
})

// Must match the fallback above (module-scope vars are in TDZ when the mock
// factory runs during setup imports, so the expression is intentionally
// duplicated instead of shared).
const TEST_DATA_DIR_ROOT = path.join(os.tmpdir(), "pictorium-vitest-data")
const TEST_DATA_DIR = path.join(
  TEST_DATA_DIR_ROOT,
  `${process.pid}-${process.env.VITEST_WORKER_ID ?? "0"}`,
)

try {
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true })
} catch (error) {
  // Fail fast: silently falling back to the repo ./data is exactly the bug
  // this isolation removes.
  throw new Error(
    `[vitest setup] cannot create the isolated test DATA_DIR '${TEST_DATA_DIR}': ${
      error instanceof Error ? error.message : String(error)
    }. Refusing to fall back to the repository ./data directory.`,
  )
}

afterAll(() => {
  const root = path.resolve(TEST_DATA_DIR_ROOT)
  const target = path.resolve(TEST_DATA_DIR)
  // Never delete anything outside the per-run temp root (in particular never
  // the real ./data). rmSync is best-effort: a locked file on Windows must not
  // fail an otherwise green test file.
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`[vitest setup] refusing to remove '${target}': outside the isolated test DATA_DIR root.`)
  }
  try {
    fs.rmSync(target, { recursive: true, force: true })
  } catch (error) {
    console.warn(
      `[vitest setup] could not remove the isolated test DATA_DIR '${target}': ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
  }
})

expect.extend(matchers)

// next/font/google non gira fuori da Next (i webfont dei campioni del
// selettore font badge): stub deterministico, solo className. Export
// espliciti: vitest richiede forma statica (niente Proxy).
vi.mock("next/font/google", () => {
  const stub = (name: string) => () => ({ className: `mock-font-${name}` })
  return {
    Barlow_Condensed: stub("Barlow_Condensed"),
    Oswald: stub("Oswald"),
  }
})

// Lo scenario "istanza pubblica" (POSTERIUM_PUBLIC_INSTANCE=1, route admin
// aperte senza ADMIN_TOKEN) non esiste più: le route admin sono fail-closed in
// produzione e i test che le esercitano configurano un ADMIN_TOKEN esplicito e
// inviano l'header x-admin-token (nessun bypass implicito nel setup globale).
//
// I default di HARDENING poster restano quelli di un deploy condiviso, come
// prima: la suite simula l'hosting ElfHosted (trigger supportato e reale per
// presets mode + preview blindata, vedi poster-params-hardening.ts). Non ha
// alcun effetto sull'autenticazione admin.
process.env.PICTORIUM_HOSTED_BY = "elfhosted"

// The own filler snapshot refreshes remotely by default in production. Unit
// tests stay offline; the remote loader test overrides this with vi.stubEnv.
process.env.PICTORIUM_FILLER_OWN_URL = "off"

// Node >=25 defines a global `localStorage` accessor that returns undefined
// without --localstorage-file (ExperimentalWarning). Since it is an
// own-property of globalThis, the Vitest jsdom environment does not forward the
// real Storage from the jsdom window (getWindowKeys skips keys already present
// on globals unless hardcoded in KEYS): globalThis.localStorage and
// window.localStorage stay undefined. The same filter excludes
// sessionStorage (here the native Node one remains, not the isolated per-file
// jsdom instance). Rebind to the REAL Storages of the jsdom window created by
// Vitest (globalThis.jsdom, no mock/fake): true DOM semantics and
// localStorage === window.localStorage identity. With --no-experimental-webstorage
// or Node without global WebStorage, Vitest already forwards jsdom and the block is a no-op.
const jsdomWindow = (
  globalThis as unknown as { jsdom?: { window?: Pick<Window, "localStorage" | "sessionStorage"> } }
).jsdom?.window
for (const key of ["localStorage", "sessionStorage"] as const) {
  const real = jsdomWindow?.[key]
  if (real && (globalThis as unknown as Record<string, unknown>)[key] !== real) {
    Object.defineProperty(globalThis, key, {
      value: real,
      writable: true,
      configurable: true,
    })
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  _resetPinCache()
  // Stato fetch TMDB (negative cache 401) isolato tra i test: senza, un 401
  // reale (mock esauriti → rete) marchierebbe la chiave per i test seguenti.
  __resetKey401Cache()
})

const itDict: Record<string, string> = {
  "badge.newMovie": "Nuovo film",
  "badge.newSeries": "Nuova serie",
  "badge.newSeason": "Nuova stagione",
  "badge.newSeasonN": "Nuova S{n}",
  "badge.anime": "Anime",
  "badge.today": "Oggi",
  "badge.movie": "Film",
  "badge.series": "Serie",
  "badge.week": "Settimana",
  "badge.topRated": "Absolute Cinema",
  "badge.miniseries": "Miniserie",
  "badge.trueStory": "Tratto da una storia vera",
  "badge.basedOnBook": "Tratto da un libro",
  "badge.nextEpisode": "Nuovo episodio · {date}",
  "badge.onlyEpisodes": "Solo {n} episodi",
  "badge.returning": "Ritorna",
  "badge.returningSeason": "S{n} · {date}",
  "badge.justAddedMovie": "Appena aggiunto",
  "badge.justAddedSeries": "Appena aggiunta",
  "badge.seriesEnded": "Serie conclusa",
  "badge.upcomingRelease": "In uscita {date}",
  "ui.deleteFailed": "Errore nella cancellazione di {count} poster",
  // Miniature position hint: asserted by text in the settings target spec.
  // Filler banner labels: the route renders them on the episode thumbnail.
  "ui.thumbnailFillerStatusManga": "Manga Canon",
  "ui.thumbnailFillerStatusAnime": "Anime Canon",
  "ui.thumbnailFillerStatusFiller": "Filler",
  "ui.thumbnailFillerStatusMixed": "Misto",
  // Filler toggle (settings): label + honest scope hint.
  "ui.thumbnailFillerBadge": "Banner filler",
  "ui.thumbnailFillerBadgeHint": "Mostra un banner con il tipo di episodio (manga canon, anime canon, filler, misto) sulle miniature degli episodi anime. Compare solo per gli episodi classificati: gli anime sconosciuti non mostrano alcun banner.",
  // Filler banner layout + honest editor note.
  "ui.thumbnailFillerStyle": "Stile banner filler",
  "ui.thumbnailFillerStyleCorner": "Angolo",
  "ui.thumbnailFillerStyleStrip": "Barra",
  "ui.thumbnailFillerPreviewSample": "L'anteprima mostra un esempio: il banner reale compare solo per gli episodi classificati.",
  "ui.thumbnailFillerUnavailable": "Nessuna classificazione filler disponibile per questo episodio: l'anime potrebbe non essere ancora coperto.",
  "ui.loadingCatalogs": "Caricamento cataloghi...",
  "ui.confirmDelete": "Eliminare questo poster?",
  "ui.confirmDeleteMsg": "Vuoi eliminare {title}? Non può essere annullata.",
  "ui.confirmDeleteSelected": "Eliminare {count} poster selezionati?",
  "ui.confirmDeleteSelectedMsg": "Questa azione rimuoverà {count} poster selezionati. Non può essere annullata.",
  "ui.retry": "Riprova",
  "ui.close": "Chiudi",
  "ui.back": "Indietro",
  "ui.next": "Avanti",
  "ui.errorDefaultTitle": "Qualcosa è andato storto",
  "ui.errorUnknown": "Errore sconosciuto",
  "ui.onboardingStart": "Inizia!",
  "ui.onboardingSkip": "Salta tutorial",
  "ui.slide": "Slide {n}",
  "ui.addonProxy": "Addon Proxy",
  "ui.scrollLeft": "Scorri a sinistra",
  "ui.scrollRight": "Scorri a destra",
  "ui.statusTmdbUnavailable": "Servizio TMDB non disponibile — alcuni dati potrebbero essere incompleti",
  "ui.rename": "Rinomina",
  "ui.collectionNamePh": "Nome collezione",
  "ui.collectionOptions": "Opzioni collezione",
  "ui.posterWithLogo": "Poster con logo",
  "ui.cleanPoster": "Poster clean",
  "ui.emptyPostersSub": "Nessun poster salvato. Personalizza un poster dai cataloghi e apparirà qui.",
  "ui.backdrops": "Sfondi",
  "ui.testStremioUrl": "Testa URL Stremio",
  "ui.emptyCollectionTitle": "Collezione vuota",
  "ui.emptyCollectionSub": "Aggiungi poster dal menu ⋯ di una tessera nella griglia.",
  "ui.showAllPosters": "Mostra tutti ({count})",
  "ui.noFilteredResultsSub": "Nessun risultato corrisponde a questo filtro.",
  "ui.confirmDeleteCollection": "Elimina collezione",
  "ui.confirmDeleteCollectionMsg": "Eliminare \"{name}\"?",
  "ui.savedOn": "Salvato il",
  "ui.noCollections": "Questo poster non è in nessuna collezione.",
  "ui.openInEditor": "Apri nell'editor",
  "ui.profileLoaded": "Profilo caricato con successo!",
  "ui.loadError": "Errore di caricamento",
  "ui.profileUnlockHint": "Inserisci la password del profilo salvato",
  "ui.profileUnlock": "Accedi",
  "ui.continueWithoutProfile": "Continua senza profilo",
  "ui.proxyTitle": "Generatore Addon Proxy",
  "ui.proxySubtitle": "Inietta i poster di Pictorium in qualsiasi Add-on Stremio",
  "ui.proxyPasteLabel": "Incolla il link manifest.json dell'Add-on originale:",
  "ui.proxyPresets": "Preset rapidi:",
  "ui.proxyGeneratedLabel": "URL Addon Proxy generato:",
  "ui.proxyCopyLink": "Copia Link Proxy",
  "ui.proxyOpenStremio": "Apri su Stremio",
  "ui.proxyHint": "Inserisci l'URL di un add-on per generare il tuo link proxy personalizzato.",
  "ui.profileCreateOrAccess": "Crea o accedi ad un profilo per iniziare",
  "ui.uuidGenerating": "Generazione UUID...",
  "ui.copyUuid": "Copia UUID",
  "ui.aiomLinkTitle": "Link per AIO e custom URL:",
  "ui.aiomLinkDesc": "Usa questo template URL nei campi AIOMetadata o Custom URL della tua app o add-on per visualizzare i poster di Pictorium:",
  "ui.copyUrl": "Copia URL",
  "ui.copyUrlTooltip": "Copia l'URL del poster personalizzato da usare in AIOMetadata o Stremio",
  "ui.existingProfileUuid": "UUID Profilo Esistente",
  "ui.profileYourPassword": "La tua password",
  "ui.loadAndAccess": "Accedi & Carica Profilo",
  "badge.bingeWorthy": "Absolute Cinema",
  "badge.absoluteCinema": "Absolute Cinema",
  "badge.trending": "Di tendenza",
  "badge.trendingSeries": "Serie di tendenza",
  "badge.trendingAnime": "Anime di tendenza",
  "badge.director": "Di {name}",
  "badge.basedOn.novel": "Dal romanzo",
  "badge.basedOn.comic": "Dal fumetto",
  "badge.basedOn.videogame": "Dal videogioco",
  "badge.basedOn.trueStory": "Tratto da una storia vera",
  "badge.basedOn.story": "Da un racconto",
  "badge.basedOn.theater": "Dal teatro",
  "badge.basedOn.poetry": "Dalla poesia",
  "badge.basedOn.fallback": "Tratto da",
  "badge.winner": "{name}",
  "badge.top_winner": "Vincitore {name}",
  "badge.nominee": "Candidato {name}",
  "award.oscar": "Oscar",
  "award.bafta": "BAFTA",
  "award.golden_globe": "Golden Globe",
  "award.emmy": "Emmy",
  "award.david": "David",
  "award.venezia": "Venezia",
  "award.cannes": "Cannes",
  "franchise.mcu": "MCU",
  "franchise.dc_extended_universe": "DC Extended Universe",
  "franchise.star_wars": "Star Wars",
  "ui.setupPinTitle": "Proteggi il tuo pannello",
  "ui.setupPinSubtitle": "Imposta un PIN di sicurezza per accedere all'editor e salvare modifiche",
  "ui.setupPinSave": "Salva PIN e Inizia",
  "ui.setupPinSaving": "Salvataggio...",
  "ui.setupPinSkip": "Salta questo passaggio",
  "ui.setupPinMinDigits": "Il PIN deve contenere almeno 6 cifre",
  "ui.setupPinStremioNotice": "Manifest e poster Stremio restano aperti",
  "ui.spacesUsedOf": "{used}/{max} spazi ({active} attivi)",
  "ui.spacesUsed": "{used} spazi ({active} attivi)",
  "ui.spaceEntryTitle": "I tuoi poster, nel tuo spazio.",
  "ui.spaceEntrySub": "Scegli come appaiono film e serie in Stremio.",
  "ui.spaceEntryCreate": "Crea il tuo spazio",
  "ui.spaceEntryHave": "Ho già uno spazio",
  "ui.spaceEntryEnter": "Entra",
  "ui.spaceReadyTitle": "Il tuo spazio è pronto.",
  "ui.spaceReadySub": "Su questo dispositivo hai già effettuato l'accesso.",
  "ui.spaceUseAnother": "Usa un altro spazio",
  "ui.spaceNewTitle": "Scegli una password",
  "ui.spaceNewSub": "Poster, chiavi e impostazioni restano nel tuo spazio.",
  "ui.spaceNewPasswordLabel": "Password",
  "ui.spacePasswordHint": "Almeno 8 caratteri.",
  "ui.spaceShow": "Mostra",
  "ui.spaceHide": "Nascondi",
  "ui.spaceExpiryNote": "Uno spazio inutilizzato può essere rimosso.",
  "ui.spaceCreateSpace": "Crea lo spazio",
  "ui.spaceKeepTitle": "Conserva i dati di accesso",
  "ui.spaceKeepSub": "Senza email non possiamo rimandarteli.",
  "ui.spaceYourAddress": "Il tuo indirizzo",
  "ui.spaceDownload": "Scarica",
  "ui.spaceCopyAll": "Copia tutto",
  "ui.spaceSavedDownload": "Scaricati.",
  "ui.spaceSavedCopy": "Copiati.",
  "ui.spaceKeepHint": "Ti serviranno per entrare da un altro dispositivo.",
  "ui.spaceEnterWithoutSaving": "Entra senza salvare",
  "ui.spaceEnterTitle": "Entra nel tuo spazio",
  "ui.spaceEnterSub": "Serve la password per cambiare poster e impostazioni.",
  "ui.spaceLinkLabel": "Indirizzo o codice dello spazio",
  "ui.spaceLinkPlaceholder": "Incolla qui",
  "ui.spaceLinkIncomplete": "Indirizzo incompleto.",
  "ui.spaceForeignHost": "Altra istanza Pictorium.",
  "ui.spaceForgotPassword": "Password dimenticata?",
  "ui.spaceUsePassword": "Usa la password",
  "ui.spaceRecoveryTitle": "Usa la chiave di recupero",
  "ui.spaceRecoverySub": "È nel file che hai salvato quando hai creato lo spazio.",
  "ui.spaceRecoveryInvalid": "Chiave non valida.",
  "ui.spacePasswordWrong": "Password sbagliata.",
  "ui.spaceAuthRateLimited": "Troppi tentativi.",
  "ui.spaceResetTitle": "Scegli una nuova password",
  "ui.spaceResetSub": "La chiave di recupero è giusta.",
  "ui.spaceSaveAndEnter": "Salva ed entra",
  "ui.spaceLater": "Più tardi",
  "ui.spaceBack": "Indietro",
  "ui.spaceNotYours": "Non è il tuo spazio?",
  "ui.changelogTitle": "Cosa c'è di nuovo",
  "ui.changelogFeature": "Novità",
  "ui.changelogPerf": "Performance",
  "ui.changelogFix": "Fix",
  "ui.changelogRecent": "Aggiornamenti recenti",
  "ui.hostedByToggle": "Info sponsor: ElfHosted",
  "ui.hostedByTitle": "Ospitato da {name} ❤️",
  "ui.hostedByShared": "Condividi gli slot di rendering e la cache con tutti gli altri.",
  "ui.hostedByTicket": "Biglietto d’ingresso",
  "ui.installStar": "Ti piace Pictorium? Lascia una stella su GitHub",
  "ui.hostedByElfhosted": "ElfHosted",
  "ui.hostedByDeploy": "Crea la tua istanza privata su ElfHosted",
  "ui.hostedByGuide": "guida gratuita agli addon",
  "ui.hostedByGuideLine": "Nuovo di Stremio? Dai un'occhiata alla {guide}.",
  "ui.hostedByMinimize": "Riduci a icona",
  "ui.configPresetBetterPoster": "Stile BetterPoster",
  "ui.configPresetGlass": "Glass",
  "ui.configPresetApple": "Stile Apple",
  "ui.configPresetUnofficialNote": "Preset non ufficiali, senza affiliazione ai marchi citati.",
  "ui.settingsSaveAndClose": "Salva e chiudi",
  "ui.settingsSaveAndContinue": "Salva e continua",
  "ui.settingsExitWithoutSaving": "Esci senza salvare",
  "ui.settingsUnsavedTitle": "Modifiche non salvate",
  "ui.settingsUnsavedHint": "Uscire senza salvare? Le modifiche andranno perse.",
  "ui.settingsContinueEditing": "Continua a modificare",
  "ui.settingsTabTagsNetworks": "Tag e Network",
  "ui.tagExclusionsTitle": "Badge tag automatici",
  "ui.tagExclusionsHint": "Disattiva singoli badge automatici. Un badge disattivato cede il posto al successivo abilitato; i badge custom manuali vincono sempre.",
  "ui.networkExclusionsTitle": "Marchi network",
  "ui.networkExclusionsHint": "Disattiva singoli marchi network e studio. I marchi disattivati vengono saltati ovunque, incluso il fallback TMDB.",
  "ui.tagAward": "Premi vinti",
  "ui.tagNomination": "Nomination",
  "ui.tagStudio": "Studio in evidenza",
  "ui.tagDirector": "Regista in evidenza",
  "ui.tagNextEpisode": "Prossimo episodio",
  "ui.tagSubgenresAll": "Tutti i sottogeneri",
  "ui.tmdbFallbackNetworks": "Altri loghi",
  "ui.tmdbFallbackHint": "Marchi secondari integrati più loghi di studio e network da TMDB per i titoli senza marchio in evidenza. Spegnerlo non nasconde mai i marchi in evidenza qui sopra.",
  "ui.otherNetworksMixedHint": "Alcuni marchi secondari restano disattivati singolarmente. Spegni e riaccendi il gruppo per riabilitarli tutti.",
  "ui.watchProvidersLabel": "Mostra dove guardare",
  "ui.watchProvidersHint": "Sostituisce il logo del network di produzione con i servizi di streaming (in abbonamento) che hanno il titolo nel paese scelto. Usa la tua chiave TMDB.",
  "ui.watchRegionLabel": "Paese streaming",
  "ui.watchMaxLabel": "Piattaforme max",
  "ui.watchRegionSame": "Come il paese del poster",
}

function mockT(key: string, params?: Record<string, string | number>): string {
  let val = itDict[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      val = val.replace(`{${k}}`, String(v))
    }
  }
  return val
}

// The suite runs in Italian (see getLang below): a first visit must too.
vi.mock("@/lib/first-visit-lang", () => ({ FIRST_VISIT_LANG: "it" }))

vi.mock("@/lib/i18n", async (importOriginal) => {
  // The real registry stays available to the loader (canonicalDictLang,
  // registerDictionary, ...): the mock only fakes synchronous resolution.
  const actual = await importOriginal<typeof import("@/lib/i18n")>()
  return {
    ...actual,
    t: mockT,
    createT: () => mockT,
    setLang: vi.fn(),
    getLang: () => "it",
    isPrefixedKey: (val: string) => val.startsWith("__"),
    badgeKey: (val: string) => val.startsWith("__") ? val.slice(2) : val,
    resolveLabel: (val: string) => mockT(val.startsWith("__") ? val.slice(2) : val),
    resolveLabelFor: (val: string, _lang: string) => mockT(val.startsWith("__") ? val.slice(2) : val),
    isRankKey: () => null,
    BADGE_KEY_PREFIX: "__",
  }
})

// The editor panels load lazily in the app; tests render them in place, so
// they stay synchronous and never wait for a chunk.
vi.mock("@/components/edit-view/lazy-panels", async () => ({
  ...(await import("@/components/edit-view/editor-panels")),
  preloadEditorPanels: () => {},
}))

// MDBList micro-batching off by default: tests mock single GETs. Batch tests opt in.
process.env.PICTORIUM_MDBLIST_BATCH_WINDOW_MS = "0"

// Id incrociati JustWatch: spento di default, i test che contano le chiamate
// JustWatch non devono vedere quelle a Cinemeta (provato in justwatch-crossed-ids).
vi.mock("@/lib/jw-crossed-ids", () => ({ fixCrossedIds: async (edges: unknown[]) => edges }))
