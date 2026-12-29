/**
 * Regressione: "modifico le impostazioni, clicco Salva, al rientro le ritrovo
 * come prima — solo in locale".
 *
 * Causa 1 (questo file, test 1): in dev StrictMode rimonta il provider due
 * volte; l'effect di auto-persist di useDefaults girava nello stesso commit
 * del caricamento con lo stato ancora ai factory e sovrascriveva
 * window.localStorage con i factory. Il secondo mount leggeva lo storage avvelenato
 * e la merge server+local consolidava i factory. In produzione (nessun
 * double-mount) non si manifesta.
 *
 * Causa 2 (test 2): setGradientHeight scriveva anche il default, così aprire
 * un poster (gradiente derivato dal poster) riscriveva il default salvato.
 */
import { StrictMode, type ReactNode } from "react"
import { render, renderHook, act } from "@testing-library/react"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { useDefaults } from "@/lib/useDefaults"
import { PosterEditorProvider, usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { resetGuestGuardForTests } from "@/lib/guest-guard"

// Valori utente salvati (forma del payload scritto da saveDefaults):
// badgeYear OFF, gradientHeight 45, blurIntensity 9 — tutto il resto factory.
// `region` è parte del payload da quando le classifiche sono multi-paese.
// `extraBadge*` nulli espliciti: dal split classifica/extra il payload li
// include sempre (null = fallback legacy, serve anche a propagare il reset
// al server via merge) — mai spazzatura, mai factory numerici.
// `badgePresets` nullo esplicito (G2: mappa sparsa per family, default nativo).
// `disabledContentTags`/`disabledNetworks` vuoti espliciti (chiavi canoniche
// space-wide da saveDefaults: assente = storico, mai guess).
// Trio età + profilo età landscape seedato OFF/IT/standard (task3A per-shape:
// il load materializza il profilo indipendente dai flat, mai reseed dopo).
const USER_SAVED = {
  badgeStyle: "shadow",
  rankingBadgeStyle: "default",
  extraBadgeStyle: null,
  badgeFont: "inter",
  badgePresets: null,
  // Toggle OFF/valori base sempre espliciti: la PUT fa merge, omettere la
  // chiave lascerebbe un valore ON/"hide" memorizzato (riadottato al refresh).
  badgeOverflow: "move",
  watchProviders: false,
  watchRegion: "",
  preRegion2: "",
  watchProvidersLandscape: false,
  watchProvidersMax: 3,
  typeIcon: false,
  typeIconLandscape: false,
  rankTrend: false,
  rankTrendLandscape: false,
  // Explicit authoring clear: the serializer always emits the key (`null` =
  // automatic layout) because PUT /api/defaults merges over the stored value.
  badgeItemTransforms: null,
  fallbackGeometry: null,
  qualityBadgeStyle: "standard",
  qualityGroupLayout: "stacked",
  videoFormats: ["dv", "hdr", "hdr10plus", "atmos", "imax"],
  blurEnabled: true,
  blurIntensity: 9,
  blurFade: 60,
  blurDarkness: 40,
  tintStrength: 20,
  topShade: 50,
  topShadeHeight: 25,
  gradientHeight: 45,
  topBadgeScale: 100,
  topBadgeOffsetX: 0,
  topBadgeOffsetY: 0,
  extraBadgeScale: null,
  extraBadgeOffsetX: null,
  extraBadgeOffsetY: null,
  genreBadgeScale: 100,
  qualityBadgeScale: 100,
  separateBadgeScale: 100,
  separateBadgeOffsetX: 0,
  separateBadgeOffsetY: 0,
  networkLogoScale: 100,
  genreBadgeOffsetX: 0,
  genreBadgeOffsetY: 0,
  qualityBadgeOffsetX: 0,
  qualityBadgeOffsetY: 0,
  networkLogoOffsetX: 0,
  networkLogoOffsetY: 0,
  globalBadges: true,
  rankingBadges: true,
  badgeGenre: true,
  badgeGenreShort: false,
  badgeSkipAnimationGenre: false,
  badgeSecondGenre: false,
  badgeYear: false,
  badgeRating: true,
  badgeQuality: true,
  ageBadge: false,
  ageCountry: "IT",
  ageBadgeStyle: "standard",
  awardBadgeStyle: "badge",
  customRatings: true,
  customRatingEndpoint: "",
  customRatingApiKeyHeader: "",
  ratingSources: ["imdb", "tmdb"],
  separateRatings: false,
  separateRatingsStyle: "column",
  posterLayout: "standard",
  posterFreshScope: "all",
  sashOrder: ["upcoming", "rank", "new", "award", "extra"],
  autoRotateClean: false,
  defaultRotationIncludeNonClean: false,
  defaultRotationIncludeOriginal: false,
  defaultAutoRotateBackdrop: false,
  disableCleanPosters: false,
  portraitBackdropFallback: true,
  autoWordmark: true,
  uppercaseBottom: false,
  uppercaseTop: false,
  separateNativeScale: false,
  showVoteCounts: false,
  separateRatingsMax: 5,
  sepColor: "auto",
  disabledContentTags: [],
  disabledNetworks: [],
  defaultPortraitFitEnabled: true,
  defaultLandscapeFitEnabled: true,
  networkLogo: true,
  networkLogoPosition: "auto",
  networkLogoStyle: "logo",
  logoAnchor: "auto",
  qualityAnchor: "auto",
  qualityFrame: null,
  networkFrame: null,
  separateFrame: null,
  logoFrame: null,
  rankFrame: null,
  extraFrame: null,
  genreFrame: null,
  networkFrameLandscape: null,
  qualityFrameLandscape: null,
  separateFrameLandscape: null,
  logoFrameLandscape: null,
  rankFrameLandscape: null,
  extraFrameLandscape: null,
  genreFrameLandscape: null,
  networkFrameFresh: null,
  qualityFrameFresh: null,
  networkFrameCard: null,
  qualityFrameCard: null,
  separateAnchor: "auto",
  topBadgeAnchor: "auto",
  extraBadgeAnchor: "auto",
  bottomAnchor: "auto",
  networkLogoFollowTitle: true,
  preRelease: false,
  ribbonSide: "left",
  ribbonEnabled: true,
  posterShape: "poster",
  logoAlign: null,
  episodeMetadataSource: "tvdb",
  plotSource: "tmdb",
  episodeThumbnails: false,
  // Miniature visual choices: always explicit in the payload (renderer
  // defaults), so the fixture must carry them to stay byte-equal.
  thumbnailBadgeStyle: "pill",
  thumbnailAnchor: "tr",
  thumbnailOffsetX: 0,
  thumbnailOffsetY: 0,
  thumbnailBadgeScale: 100,
  thumbnailBlur: false,
  thumbnailVoteSource: "imdb",
  thumbnailRotation: false,
  // Anime filler banner: always explicit in the payload (default OFF).
  thumbnailFillerBadge: false,
  // Filler banner layout: always explicit in the payload (default corner).
  thumbnailFillerStyle: "corner",
  thumbnailLayout: "standard",
  // Cornici miniatura: sempre esplicite ("0" = nessuna) per poter cancellare un valore salvato.
  logoShadow: true,
  thumbnailStackFrame: "0",
  thumbnailFillerFrame: "0",
  region: "IT",
  titleLang: "auto",
  dateFormat: "locale",
  imageQualityPortrait: "medium",
  imageQualityLandscape: "medium",
  imageQualityThumbnail: "medium",
  genreTopWhenFree: false,
  logoScale: null,
  logoOffsetX: null,
  logoOffsetY: null,
  landscape: {
    ageBadge: false,
    ageCountry: "IT",
    ageBadgeStyle: "standard",
    awardBadgeStyle: "badge",
  },
}

function strictWrapper({ children }: { children: ReactNode }) {
  return <StrictMode>{children}</StrictMode>
}

function createStorageStub() {
  const store = new Map<string, string>()
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v))
    },
    removeItem: (k: string) => {
      store.delete(k)
    },
    clear: () => {
      store.clear()
    },
  }
}

type StorageStub = ReturnType<typeof createStorageStub>

describe("useDefaults hydration", () => {
  let putBodies: unknown[]
  let storage: StorageStub

  beforeEach(() => {
    // Memo di rete del guest-guard isolate tra i test (il refresh consulta
    // la guard: promise memoizzate pending avvelenerebbero i test seguenti).
    resetGuestGuardForTests()
    // jsdom qui non ha localStorage (origin opaca): stub in-memory condiviso
    // sia per `localStorage` bare che per `window.localStorage`.
    storage = createStorageStub()
    vi.stubGlobal("localStorage", storage)
    storage.setItem("badgeDefaults", JSON.stringify(USER_SAVED))
    putBodies = []
    vi.useFakeTimers()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: { method?: string; body?: string }) => {
        if (init?.method === "PUT") {
          putBodies.push(JSON.parse(init.body as string))
          return { ok: true, json: async () => ({}) }
        }
        // GET /api/defaults: server senza valori (conta solo il locale)
        return { ok: true, json: async () => ({}) }
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("StrictMode double-mount non sovrascrive i default salvati con i factory", async () => {
    // Modella la latenza reale: la GET /api/defaults si risolve DOPO che il
    // mount si è assestato (in prod/dev la rete è più lenta del render).
    // Sul codice difettoso l'effect di persist scrive i factory in sync al
    // mount e la merge legge lo storage avvelenato, consolidando i factory.
    let resolveGet!: (v: { ok: boolean; json: () => Promise<Record<string, unknown>> }) => void
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: { method?: string; body?: string }) => {
        if (init?.method === "PUT") {
          putBodies.push(JSON.parse(init.body as string))
          return { ok: true, json: async () => ({}) }
        }
        return new Promise<{ ok: boolean; json: () => Promise<Record<string, unknown>> }>((res) => {
          resolveGet = res
        })
      })
    )
    // Spia sulle scritture PRIMA del mount: nessuna deve contenere i factory.
    // (la crea qui e non nel beforeEach così il seed non viene registrato)
    const writes: string[] = []
    const origSet = storage.setItem.bind(storage)
    storage.setItem = (k: string, v: string) => {
      if (k === "badgeDefaults") writes.push(v)
      origSet(k, v)
    }
    renderHook(() => useDefaults(), { wrapper: strictWrapper })
    // assesta il mount (il codice difettoso avvelena già qui lo storage)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    // ora risponde il server (vuoto: conta solo il locale)
    await act(async () => {
      resolveGet({ ok: true, json: async () => ({}) })
      await vi.advanceTimersByTimeAsync(1200)
    })
    // MAI una scrittura coi factory: è quella che avvelenava il rientro
    expect(writes.length).toBeGreaterThan(0)
    for (const w of writes) {
      const o = JSON.parse(w) as Record<string, unknown>
      expect(o.badgeYear).toBe(false)
      expect(o.gradientHeight).toBe(45)
    }
    // i valori utente devono sopravvivere al (doppio) mount
    // (preEffects: l'all-on di default ora viaggia sempre esplicito, vedi saveDefaults)
    expect(JSON.parse(storage.getItem("badgeDefaults")!)).toEqual({ ...USER_SAVED, disableCleanBackdrops: false, preEffects: "bgl", genreSeparator: "auto", genreStarTone: "auto", posterLayoutOthers: "standard" })
    // e nessun PUT spurio deve partire al mount
    expect(putBodies).toEqual([])
  })

  it("le modifiche utente dopo l'idratazione persistono ancora (no over-gating)", async () => {
    const { result } = renderHook(() => useDefaults())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    act(() => {
      result.current.update({ defaultBadgeYear: true, badgeYear: true })
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(putBodies.length).toBeGreaterThan(0)
    const last = putBodies[putBodies.length - 1] as Record<string, unknown>
    expect(last.badgeYear).toBe(true)
    expect(last.defaultBadgeYear ?? last.badgeYear).toBe(true)
    expect(JSON.parse(storage.getItem("badgeDefaults")!).badgeYear).toBe(true)
  })

  it("migra il vecchio flag unico sui due formati", async () => {
    storage.setItem("badgeDefaults", JSON.stringify({ defaultLogoFitEnabled: false }))
    const { result } = renderHook(() => useDefaults())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(result.current.defaultPortraitFitEnabled).toBe(false)
    expect(result.current.defaultLandscapeFitEnabled).toBe(false)
  })

  it.each(["imdb", "tmdb", "both", "seriesgraph"])("conserva la fonte voto miniature %s dopo il ricaricamento", async (source) => {
    storage.setItem("badgeDefaults", JSON.stringify({ defaultThumbnailVoteSource: source }))
    const { result } = renderHook(() => useDefaults())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(result.current.defaultThumbnailVoteSource).toBe(source)
  })

  it("legge il default globale dello scope rotazione dallo storage", async () => {
    storage.setItem("badgeDefaults", JSON.stringify({ defaultRotationIncludeNonClean: true }))
    const { result } = renderHook(() => useDefaults())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(result.current.defaultRotationIncludeNonClean).toBe(true)
  })

  it("setGradientHeight tocca solo il corrente, il default salvato resta", async () => {
    let latest: PosterEditorCtx | null = null
    function Probe() {
      latest = usePosterEditor()
      return null
    }
    render(
      <StrictMode>
        <PosterEditorProvider>
          <Probe />
        </PosterEditorProvider>
      </StrictMode>
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(latest!.defaultGradientHeight).toBe(45)
    act(() => {
      latest!.setGradientHeight(50)
    })
    expect(latest!.gradientHeight).toBe(50)
    expect(latest!.defaultGradientHeight).toBe(45)
  })

  it("su path /u/<uuid> legge/scrive badgeDefaults:<uuid>, mai il globale", async () => {
    const uuid = "11111111-1111-4111-8111-111111111111"
    window.history.replaceState({}, "", `/u/${uuid}/configure`)
    try {
      // Avanzi di un altro profilo nel globale: non devono inquinare.
      storage.setItem("badgeDefaults", JSON.stringify({ ...USER_SAVED, badgeYear: true, gradientHeight: 10 }))
      storage.setItem(`badgeDefaults:${uuid}`, JSON.stringify(USER_SAVED))
      const { result } = renderHook(() => useDefaults())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1200)
      })
      // Vale il namespaced (badgeYear false), non il globale (true).
      expect(result.current.badgeYear).toBe(false)
      expect(result.current.defaultGradientHeight).toBe(45)
      act(() => {
        result.current.update({ defaultBadgeYear: true, badgeYear: true })
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1200)
      })
      // Scritture sul namespaced; il globale resta intatto.
      expect(JSON.parse(storage.getItem(`badgeDefaults:${uuid}`)!).badgeYear).toBe(true)
      expect(JSON.parse(storage.getItem("badgeDefaults")!).badgeYear).toBe(true)
      expect(JSON.parse(storage.getItem("badgeDefaults")!).gradientHeight).toBe(10)
    } finally {
      window.history.replaceState({}, "", "/")
    }
  })
})
