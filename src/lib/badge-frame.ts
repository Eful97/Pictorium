/**
 * Cornice (frame) di un chrome badge: riquadro "x,y,w,h" in permille del canvas
 * (0..1000). Parametri `nfr` (logo network + loghi "dove guardare") e `qfr`
 * (gruppo qualità, badge età incluso). Portrait e landscape (chiavi landscape
 * separate: `networkFrameLandscape`/`qualityFrameLandscape`, permille 768x432).
 *
 * Semantica: la cornice vince sulle ancore/offset/coordinate
 * fisse della stessa famiglia. Il contenuto è scalato per RIEMPIRE la cornice
 * (anche ingrandito, entro un tetto per famiglia) e centrato, proporzioni
 * preservate. `none` (`0` o vuoto) = nessuna cornice esplicita, utile per
 * azzerare un valore ereditato.
 *
 * Browser-safe: solo zod (schema di persistenza) + helper puri, nessun I/O.
 */

import { z } from "zod"

export interface BadgeFrame {
  /** Permille 0..1000 del canvas. */
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  /**
   * Allineamento verticale del contenuto nella cornice, famiglie `logo`, `rank`,
   * `extra` (significato assoluto): 0 = alto, 1 = centro, 2 = basso. Assente =
   * default della famiglia (logo: basso; rank/extra: centro, storico), nessun
   * suffisso serializzato: URL, chiavi cache e byte dei poster esistenti restano
   * identici. Un valore pari al default viene eliminato in canonicalizzazione.
   */
  readonly a?: 0 | 1 | 2
}

export type FrameAlignY = "top" | "middle" | "bottom"
const ALIGN_Y_VALUE: Record<FrameAlignY, 0 | 1 | 2> = { top: 0, middle: 1, bottom: 2 }
/** Default per famiglia con allineamento (assenza di `a`); le altre famiglie non lo supportano. */
const ALIGN_Y_DEFAULT = { logo: 2, rank: 1, extra: 1 } as const
export function frameSupportsAlignY(family: string): family is keyof typeof ALIGN_Y_DEFAULT {
  return family in ALIGN_Y_DEFAULT
}
/** Allineamento verticale effettivo (unica regola per server e UI). */
export function frameAlignY(family: keyof typeof ALIGN_Y_DEFAULT, frame: BadgeFrame): FrameAlignY {
  const a = frame.a ?? ALIGN_Y_DEFAULT[family]
  return a === 0 ? "top" : a === 1 ? "middle" : "bottom"
}
/** Cornice con l'allineamento scelto; il default della famiglia non scrive `a` (forma canonica). */
export function frameWithAlignY(family: keyof typeof ALIGN_Y_DEFAULT, frame: BadgeFrame, align: FrameAlignY): BadgeFrame {
  const a = ALIGN_Y_VALUE[align]
  const { x, y, w, h } = frame
  return a === ALIGN_Y_DEFAULT[family] ? { x, y, w, h } : { x, y, w, h, a }
}

export const BADGE_FRAME_MIN_SIZE = 20
export const BADGE_FRAME_MAX = 1000

/** Valore canonico dell'assenza esplicita di cornice (`qfr=0`). */
export const BADGE_FRAME_NONE = "0"

const INT_RE = /^-?\d+$/

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/**
 * Campo persistito (mapping, preset, defaults, config token): stringa canonica
 * `x,y,w,h` o `"0"`. Input non valido è rifiutato; valido è normalizzato.
 */
export const badgeFrameFieldSchema = z
  .string()
  .max(24)
  .refine((v) => canonicalBadgeFrameParam(v) !== null, { message: "invalid badge frame" })
  .transform((v) => canonicalBadgeFrameParam(v) as string)

/** Clamp deterministico: prima w/h in [20,1000], poi x in [0,1000-w] e y in [0,1000-h]. */
export function clampBadgeFrame(frame: BadgeFrame): BadgeFrame {
  const w = clamp(frame.w, BADGE_FRAME_MIN_SIZE, BADGE_FRAME_MAX)
  const h = clamp(frame.h, BADGE_FRAME_MIN_SIZE, BADGE_FRAME_MAX)
  const x = clamp(frame.x, 0, BADGE_FRAME_MAX - w)
  const y = clamp(frame.y, 0, BADGE_FRAME_MAX - h)
  return { x, y, w, h, ...alignOf(frame) }
}

/** Propaga l'allineamento (se presente) quando un helper ricostruisce `{x,y,w,h}`. */
function alignOf(frame: BadgeFrame): { a?: 0 | 1 | 2 } {
  return frame.a === undefined ? {} : { a: frame.a }
}

/**
 * Canonicalizza una cornice da `int,int,int,int[,a]` (poi clamp). `a` (solo
 * logo): `0` alto, `1` centro; `2` = basso = forma canonica senza suffisso.
 * Ritorna null se la forma non è valida. NON gestisce il valore "none": vedi
 * `parseBadgeFrame`.
 */
export function canonicalizeBadgeFrame(raw: string): BadgeFrame | null {
  const parts = raw.trim().split(",")
  if (parts.length !== 4 && parts.length !== 5) return null
  if (!parts.every((p) => INT_RE.test(p.trim()))) return null
  const [x0, y0, w0, h0, a0] = parts.map((p) => Number(p.trim()))
  if (a0 !== undefined && a0 !== 0 && a0 !== 1 && a0 !== 2) return null
  return clampBadgeFrame({ x: x0, y: y0, w: w0, h: h0, ...(a0 === 0 || a0 === 1 || a0 === 2 ? { a: a0 } : {}) })
}

/** Sposta la cornice di `dx,dy` permille preservando w/h (clamp sul canvas). */
export function moveFrame(frame: BadgeFrame, dx: number, dy: number): BadgeFrame {
  return clampBadgeFrame({ x: frame.x + dx, y: frame.y + dy, w: frame.w, h: frame.h, ...alignOf(frame) })
}

export type FrameCorner = "nw" | "ne" | "sw" | "se"

/**
 * Ridimensiona da un angolo: il lato OPPOSTO resta fermo. Ogni lato mosso è
 * clampato contro il bordo canvas e contro il lato fisso (min 20). Niente
 * scivolamento del lato fisso.
 */
export function resizeFrame(frame: BadgeFrame, corner: FrameCorner, dx: number, dy: number): BadgeFrame {
  let l = frame.x
  let r = frame.x + frame.w
  let t = frame.y
  let b = frame.y + frame.h
  if (corner === "nw" || corner === "sw") l = clamp(l + dx, 0, r - BADGE_FRAME_MIN_SIZE)
  if (corner === "ne" || corner === "se") r = clamp(r + dx, l + BADGE_FRAME_MIN_SIZE, BADGE_FRAME_MAX)
  if (corner === "nw" || corner === "ne") t = clamp(t + dy, 0, b - BADGE_FRAME_MIN_SIZE)
  if (corner === "sw" || corner === "se") b = clamp(b + dy, t + BADGE_FRAME_MIN_SIZE, BADGE_FRAME_MAX)
  return { x: l, y: t, w: r - l, h: b - t, ...alignOf(frame) }
}

/**
 * Cornice di una linguetta notch: la linguetta vive SOLO sui bordi verticali
 * del poster (destra/sinistra), quindi la cornice si riduce a scegliere il lato.
 * Dato il lato corrente, la X viene spinta al bordo scelto; Y e misure restano
 * quelle della cornice virtuale (il notch è agganciato al bordo del gruppo
 * qualità). Usato dall'editor per limitare il gesto ai due bordi.
 */
export function notchFrameToEdge(frame: BadgeFrame, edge: "right" | "left"): BadgeFrame {
  const x = edge === "right" ? BADGE_FRAME_MAX - frame.w : 0
  return clampBadgeFrame({ x, y: frame.y, w: frame.w, h: frame.h, ...alignOf(frame) })
}

/**
 * Risolve la catena di una cornice: il primo livello PRESENTE vince (query >
 * mapping > config token > server defaults). Presenza = non null/undefined.
 * `"0"` (o vuoto) = none esplicito -> null, fermando la catena. Valore
 * garbage = assente (cade al livello successivo, come le ancore).
 */
export function resolveBadgeFrameChain(...levels: ReadonlyArray<string | null | undefined>): BadgeFrame | null {
  for (const raw of levels) {
    if (raw === null || raw === undefined) continue
    const t = raw.trim()
    if (t === "" || t === BADGE_FRAME_NONE) return null
    const f = canonicalizeBadgeFrame(t)
    if (f) return f
  }
  return null
}

/** Valore persistito di una cornice: canonico `x,y,w,h`, `"0"` per none esplicito. */
export function frameToStoredValue(frame: BadgeFrame | null): string {
  return frame ? serializeBadgeFrame(frame) : BADGE_FRAME_NONE
}

/** Forma canonica stringa (`x,y,w,h[,a]`), usata sia in URL sia in chiave cache. */
export function serializeBadgeFrame(frame: BadgeFrame): string {
  const base = `${frame.x},${frame.y},${frame.w},${frame.h}`
  return frame.a === undefined ? base : `${base},${frame.a}`
}

/**
 * Parsing lato render: assente, vuoto, `0` o invalido = nessuna cornice (null).
 * Fail-closed: un valore garbage non applica nulla.
 */
export function parseBadgeFrame(raw: string | null | undefined): BadgeFrame | null {
  if (raw === null || raw === undefined) return null
  const t = raw.trim()
  if (t === "" || t === BADGE_FRAME_NONE) return null
  return canonicalizeBadgeFrame(t)
}

/**
 * Canonicalizzazione del parametro in URL (hardening): valido -> forma
 * canonica; vuoto / `0` -> `"0"` (none esplicito, presenza preservata);
 * invalido -> null (il chiamante elimina il parametro). `allowAlign` false
 * scarta il 5° componente (famiglie diverse da `logo`: nessun effetto visivo,
 * niente chiavi cache superflue).
 */
export function canonicalBadgeFrameParam(raw: string, allowAlign = true, defaultA: 0 | 1 | 2 = 2): string | null {
  const t = raw.trim()
  if (t === "" || t === BADGE_FRAME_NONE) return BADGE_FRAME_NONE
  const f = canonicalizeBadgeFrame(t)
  if (!f) return null
  return serializeBadgeFrame(allowAlign && f.a !== undefined && f.a !== defaultA ? f : { x: f.x, y: f.y, w: f.w, h: f.h })
}

/** Spec di una famiglia per la shape (null = la famiglia non ha cornice in quella shape). */
export function frameShapeSpec<F extends BadgeFrameFamily>(
  family: F,
  shape: string | null | undefined,
): BadgeFrameShapeSpec | null {
  const spec = BADGE_FRAME_REGISTRY[family].shapes
  return shape === "landscape" ? spec.landscape : spec.poster
}

/** La famiglia ha una cornice per la shape (gate condiviso server/client). */
export function frameShapeApplies(family: BadgeFrameFamily, shape: string | null | undefined): boolean {
  return frameShapeSpec(family, shape) !== null
}

/** Cornice in pixel del canvas (arrotondamento deterministico). */
export function frameToPx(frame: BadgeFrame, CW: number, CH: number): { left: number; top: number; w: number; h: number } {
  return {
    left: Math.round((frame.x * CW) / 1000),
    top: Math.round((frame.y * CH) / 1000),
    w: Math.round((frame.w * CW) / 1000),
    h: Math.round((frame.h * CH) / 1000),
  }
}

/**
 * Fattore di scala per riempire un box `visW x visH` dentro `boxW x boxH`
 * (proporzioni preservate, lato che tocca prima vince). Può ingrandire fino a
 * `maxScale`; oltre il tetto il contenuto resta al tetto, centrato nella cornice.
 * Ritorna 1 per dimensioni non valide.
 */
export function containScale(visW: number, visH: number, boxW: number, boxH: number, maxScale = Infinity): number {
  if (!(visW > 0) || !(visH > 0) || !(boxW > 0) || !(boxH > 0)) return 1
  // Box piccoli: uno scarto relativo di 1% vale pochi decimi di px, ma
  // ~3% sull'altezza. Sotto 1.5px per asse è già la dimensione: niente resample.
  if (Math.abs(boxW - visW) <= 1.5 && Math.abs(boxH - visH) <= 1.5) return 1
  const r = Math.min(maxScale, boxW / visW, boxH / visH)
  // Sotto 0.01 di scarto il contenuto è già alla dimensione: niente resample (zero jitter).
  return Math.abs(r - 1) < 0.01 ? 1 : r
}

/**
 * Cornice effettiva per una famiglia (stessa regola in server e client):
 * il valore del titolo vince sul default globale; `"0"` = nessuna. Una famiglia
 * senza spec per la shape (`frameShapeApplies` false) non emette mai nulla
 * (`undefined`, parametro non emesso, cache invariata). Ritorna `undefined`
 * quando non va emesso, `null` per none esplicito, altrimenti il box.
 */
export function resolveFrameParam(
  family: BadgeFrameFamily,
  shape: string | null | undefined,
  titleValue: string | null | undefined,
  serverDefault: string | null | undefined,
): BadgeFrame | null | undefined {
  if (!frameShapeApplies(family, shape)) return undefined
  const resolved = resolveBadgeFrameChain(titleValue, serverDefault)
  if (resolved) return resolved
  return resolveBadgeFrameChain(serverDefault) ? null : undefined
}

/**
 * Variante PREVIEW di `resolveFrameParam`: la preview carica comunque mapping e
 * default salvati dal server, quindi "nessuna cornice" deve essere esplicito
 * (`null` -> `0`) per ogni famiglia con spec nella shape, altrimenti la cornice
 * salvata riaffiora finché non si salva. Famiglie senza spec: `undefined`.
 * Gli URL Stremio restano minimali (`resolveFrameParam`).
 */
export function resolvePreviewFrameParam(
  family: BadgeFrameFamily,
  shape: string | null | undefined,
  titleValue: string | null | undefined,
  serverDefault: string | null | undefined,
): BadgeFrame | null | undefined {
  const v = resolveFrameParam(family, shape, titleValue, serverDefault)
  return v === undefined && frameShapeApplies(family, shape) ? null : v
}

/**
 * Canonicalizza IN PLACE i parametri cornice di una query (hardening + chiave
 * cache, una sola regola): valido -> forma canonica; vuoto / `0` -> `0`;
 * garbage -> ELIMINATO (il render lo tratta come assente).
 * Niente quantizzazione: l'editor deve restare identico.
 */
export function canonicalizeFrameParams(params: URLSearchParams, landscape: boolean): void {
  for (const family of BADGE_FRAME_FAMILIES) {
    const key = BADGE_FRAME_REGISTRY[family].param
    if (!params.has(key)) continue
    if (landscape && !frameShapeApplies(family, "landscape")) {
      params.delete(key)
      continue
    }
    const canonical = canonicalBadgeFrameParam(params.get(key) ?? "", frameSupportsAlignY(family), family === "rank" || family === "extra" ? 1 : 2)
    if (canonical !== null) params.set(key, canonical)
    else params.delete(key)
  }
  // Varianti per layout (Fresh/Card): solo portrait; in landscape eliminate (nessun cache-bust).
  for (const key of VARIANT_FRAME_PARAMS) {
    if (!params.has(key)) continue
    const canonical = landscape ? null : canonicalBadgeFrameParam(params.get(key) ?? "", false)
    if (canonical !== null) params.set(key, canonical)
    else params.delete(key)
  }
}

/** Valore persistito normalizzato: canonico `x,y,w,h` / `"0"`, altrimenti null (= eredita). */
export function normalizeStoredFrame(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  return canonicalBadgeFrameParam(raw)
}

/** Box riportato dal renderer (canvas px), solo le coordinate che servono. */
export interface ReportedBox {
  readonly left: number
  readonly top: number
  readonly w: number
  readonly h: number
}

/**
 * Cornice iniziale da un box riportato: il box cresce di `pad` (frazione della
 * sua dimensione, metà per lato) e viene riportato in permille del canvas,
 * poi clampato. Pura e deterministica (arrotondamento al permille intero).
 */
export function frameFromReportedBox(box: ReportedBox, canvasW: number, canvasH: number, pad = 0.1): BadgeFrame {
  const padX = (box.w * pad) / 2
  const padY = (box.h * pad) / 2
  const toX = (px: number) => Math.round((px * 1000) / canvasW)
  const toY = (px: number) => Math.round((px * 1000) / canvasH)
  const x = toX(box.left - padX)
  const y = toY(box.top - padY)
  const w = toX(box.w + padX * 2)
  const h = toY(box.h + padY * 2)
  return clampBadgeFrame({ x, y, w, h })
}


/**
 * Cornice per-titolo da salvare nel mapping. La bozza è già il valore DEL titolo
 * (non il globale): `null` senza valore precedente = nessun override, quindi
 * `undefined` (non scritto, eredita il globale). Altrimenti la bozza
 * (`null` = eredita, `"0"`/canonico = esplicito).
 */
export function titleFrameToSave(
  draft: string | null,
  previous: string | null | undefined,
): string | null | undefined {
  if ((previous === undefined || previous === null) && draft === null) return undefined
  return draft
}

// ---------------------------------------------------------------------------
// Registry delle famiglie di cornice (network, quality). Le chiavi restano FLAT
// sul wire e in storage (nfr/qfr, networkFrame/qualityFrame, default*Frame,
// *FrameLandscape, default*FrameLandscape): il registry genera nomi, schemi e liste.
// ---------------------------------------------------------------------------

export const BADGE_FRAME_FAMILIES = ["network", "quality", "separate", "logo", "rank", "extra", "genre"] as const
export type BadgeFrameFamily = (typeof BADGE_FRAME_FAMILIES)[number]

/**
 * Sottoinsieme delle famiglie che hanno una cornice ANCHE per layout
 * (Fresh/Card, solo portrait). `separate` ne è escluso: in Fresh/Card i rating
 * separati sono righe di testo nella colonna meta, non una colonna
 * incorniciabile, quindi la sua cornice esiste solo Standard.
 */
export const FRAME_VARIANT_FAMILIES = ["network", "quality"] as const
export type FrameVariantFamily = (typeof FRAME_VARIANT_FAMILIES)[number]

/** Chiave persistita di una famiglia (es. `networkFrame`). */
export type FrameKey<F extends BadgeFrameFamily = BadgeFrameFamily> = `${F}Frame`
/** Chiave del default globale (es. `defaultNetworkFrame`). */
export type DefaultFrameKey<F extends BadgeFrameFamily = BadgeFrameFamily> = `default${Capitalize<F>}Frame`
/** Parametro URL di una famiglia. */
export type BadgeFrameParam = "nfr" | "qfr" | "sfr" | "lfr" | "rfr" | "xfr" | "gfr"

/** Chiave landscape flat di una famiglia (es. `networkFrameLandscape`). */
export type LandFrameKey<F extends BadgeFrameFamily = BadgeFrameFamily> = `${F}FrameLandscape`
/** Chiave landscape del default globale (es. `defaultNetworkFrameLandscape`). */
export type DefaultLandFrameKey<F extends BadgeFrameFamily = BadgeFrameFamily> = `default${Capitalize<F>}FrameLandscape`

/** Geometria di una cornice per shape: box di default (permille del canvas della shape) e tetto di upscale. */
export interface BadgeFrameShapeSpec {
  readonly maxUpscale: number
  readonly defaultBox: BadgeFrame
}

export interface BadgeFrameFamilySpec<F extends BadgeFrameFamily> {
  readonly param: BadgeFrameParam
  readonly key: FrameKey<F>
  readonly defaultKey: DefaultFrameKey<F>
  /** Chiavi landscape flat (generate: `${F}FrameLandscape`, `default${F}FrameLandscape`). */
  readonly landKey: LandFrameKey<F>
  readonly defaultLandKey: DefaultLandFrameKey<F>
  /** Spec per shape. `landscape: null` = la famiglia non ha cornice in landscape (chiave ignorata). */
  readonly shapes: { readonly poster: BadgeFrameShapeSpec; readonly landscape: BadgeFrameShapeSpec | null }
  readonly geometryKey: BadgeFrameFamily
  /** Chiave i18n già usata dall'editor per la famiglia (nessuna nuova traduzione). */
  readonly labelKey: string
  /** La famiglia ha cornici per layout Fresh/Card (portrait). Default true. */
  readonly variants?: boolean
}

type RawFrameSpec<F extends BadgeFrameFamily> = Omit<BadgeFrameFamilySpec<F>, "landKey" | "defaultLandKey">

/** Chiavi landscape derivate dal nome della famiglia (un solo punto di generazione). */
function withLandKeys<F extends BadgeFrameFamily>(family: F, raw: RawFrameSpec<F>): BadgeFrameFamilySpec<F> {
  const cap = family.charAt(0).toUpperCase() + family.slice(1)
  return {
    ...raw,
    landKey: `${family}FrameLandscape` as LandFrameKey<F>,
    defaultLandKey: `default${cap}FrameLandscape` as DefaultLandFrameKey<F>,
  }
}

const RAW_BADGE_FRAME_REGISTRY: { readonly [F in BadgeFrameFamily]: RawFrameSpec<F> } = {
  network: {
    param: "nfr",
    key: "networkFrame",
    defaultKey: "defaultNetworkFrame",
    // Landscape (768x432): stesso tetto; box calibrati sul box riportato (virtual frame, pad 0.1).
    shapes: {
      // Tetto di upscale del logo network (sorgente originale ricampionata, nitidezza).
      poster: { maxUpscale: 3, defaultBox: { x: 700, y: 20, w: 260, h: 90 } },
      landscape: { maxUpscale: 3, defaultBox: { x: 44, y: 37, w: 54, h: 163 } },
    },
    geometryKey: "network",
    labelKey: "ui.networkLogo",
  },
  quality: {
    param: "qfr",
    key: "qualityFrame",
    defaultKey: "defaultQualityFrame",
    shapes: {
      // Con poche icone la cornice non ingigantisce il gruppo qualità.
      poster: { maxUpscale: 1.1, defaultBox: { x: 60, y: 600, w: 880, h: 80 } },
      landscape: { maxUpscale: 1.1, defaultBox: { x: 867, y: 51, w: 90, h: 104 } },
    },
    geometryKey: "quality",
    labelKey: "ui.badgeGroupQuality",
  },
  separate: {
    param: "sfr",
    key: "separateFrame",
    defaultKey: "defaultSeparateFrame",
    // Solo Standard: in Fresh/Card i rating separati sono righe di testo nella
    // colonna meta, non una colonna incorniciabile (niente chiavi varianti).
    variants: false,
    shapes: {
      // Colonna rating (pill/rings): il gruppo è già piccolo, non ingigantirlo.
      poster: { maxUpscale: 1.6, defaultBox: { x: 780, y: 120, w: 160, h: 460 } },
      landscape: { maxUpscale: 1.6, defaultBox: { x: 690, y: 40, w: 60, h: 340 } },
    },
    geometryKey: "separate",
    labelKey: "ui.separateRatings",
  },
  logo: {
    param: "lfr",
    key: "logoFrame",
    defaultKey: "defaultLogoFrame",
    // Solo Standard (Fresh/Card hanno i loro slot titolo e i controlli scala/offset).
    variants: false,
    shapes: {
      // Tetto di upscale sulla sorgente del logo (TMDB ~500px): oltre resta centrato.
      poster: { maxUpscale: 2, defaultBox: { x: 150, y: 760, w: 700, h: 200 } },
      landscape: { maxUpscale: 2, defaultBox: { x: 47, y: 740, w: 400, h: 240 } },
    },
    geometryKey: "logo",
    labelKey: "ui.logoSection",
  },
  // Badge superiore: classifica (`rfr`) ed extra (`xfr`) hanno una cornice ciascuna
  // (stesso slot alto). Solo Standard (portrait + landscape); nastro/Coming Soon e Fresh/Card ignorano.
  rank: {
    param: "rfr",
    key: "rankFrame",
    defaultKey: "defaultRankFrame",
    variants: false,
    shapes: {
      poster: { maxUpscale: 1.5, defaultBox: { x: 104, y: 13, w: 794, h: 132 } },
      landscape: { maxUpscale: 1.5, defaultBox: { x: 255, y: 0, w: 491, h: 183 } },
    },
    geometryKey: "rank",
    labelKey: "ui.rankFamily",
  },
  extra: {
    param: "xfr",
    key: "extraFrame",
    defaultKey: "defaultExtraFrame",
    variants: false,
    shapes: {
      poster: { maxUpscale: 1.5, defaultBox: { x: 310, y: 0, w: 380, h: 104 } },
      landscape: { maxUpscale: 1.5, defaultBox: { x: 300, y: 0, w: 400, h: 183 } },
    },
    geometryKey: "extra",
    labelKey: "ui.badgeExtraToggle",
  },
  // Bitmap genere Standard (genere + rating + anno + icona): fuori da bar/notch.
  genre: {
    param: "gfr",
    key: "genreFrame",
    defaultKey: "defaultGenreFrame",
    variants: false,
    shapes: {
      poster: { maxUpscale: 1.5, defaultBox: { x: 70, y: 907, w: 860, h: 83 } },
      landscape: { maxUpscale: 1.5, defaultBox: { x: 474, y: 808, w: 526, h: 169 } },
    },
    geometryKey: "genre",
    labelKey: "ui.genreRatingBadge",
  },
}

export const BADGE_FRAME_REGISTRY: { readonly [F in BadgeFrameFamily]: BadgeFrameFamilySpec<F> } = Object.fromEntries(
  BADGE_FRAME_FAMILIES.map((f) => [f, withLandKeys(f, RAW_BADGE_FRAME_REGISTRY[f])]),
) as { readonly [F in BadgeFrameFamily]: BadgeFrameFamilySpec<F> }

/** Liste derivate dal registry, nell'ordine deterministico di BADGE_FRAME_FAMILIES. */
export const FRAME_PARAMS: readonly BadgeFrameParam[] = BADGE_FRAME_FAMILIES.map((f) => BADGE_FRAME_REGISTRY[f].param)
export const FRAME_KEYS: readonly FrameKey[] = BADGE_FRAME_FAMILIES.map((f) => BADGE_FRAME_REGISTRY[f].key)
export const DEFAULT_FRAME_KEYS: readonly DefaultFrameKey[] = BADGE_FRAME_FAMILIES.map(
  (f) => BADGE_FRAME_REGISTRY[f].defaultKey,
)
/** Chiavi landscape flat. */
export const LAND_FRAME_KEYS: readonly LandFrameKey[] = BADGE_FRAME_FAMILIES.map((f) => BADGE_FRAME_REGISTRY[f].landKey)
export const DEFAULT_LAND_FRAME_KEYS: readonly DefaultLandFrameKey[] = BADGE_FRAME_FAMILIES.map(
  (f) => BADGE_FRAME_REGISTRY[f].defaultLandKey,
)
/** Campi cornice per-titolo (chiavi flat generate dal registry). */
export type FrameFields = { [F in BadgeFrameFamily as FrameKey<F>]?: string | null }
/** Campi cornice landscape flat (mapping, token, server defaults). */
export type LandFrameFields = { [F in BadgeFrameFamily as LandFrameKey<F>]?: string | null }
export const frameSlotSchema = badgeFrameFieldSchema.nullable().optional()
type FrameSlotSchema = typeof frameSlotSchema

/** Schemi zod dei campi flat cornice (mapping, config token). */
export function frameFieldSchemas(): { [F in BadgeFrameFamily as FrameKey<F>]: FrameSlotSchema } {
  return Object.fromEntries(
    BADGE_FRAME_FAMILIES.map((f) => [BADGE_FRAME_REGISTRY[f].key, frameSlotSchema]),
  ) as { [F in BadgeFrameFamily as FrameKey<F>]: FrameSlotSchema }
}

/** Schemi zod dei default globali di cornice (`defaultQualityFrame`). */
export function defaultFrameFieldSchemas(): { [F in BadgeFrameFamily as DefaultFrameKey<F>]: FrameSlotSchema } {
  return Object.fromEntries(
    BADGE_FRAME_FAMILIES.map((f) => [BADGE_FRAME_REGISTRY[f].defaultKey, frameSlotSchema]),
  ) as { [F in BadgeFrameFamily as DefaultFrameKey<F>]: FrameSlotSchema }
}

/** Schemi zod delle chiavi landscape flat (`networkFrameLandscape`, ...). */
export function landFrameFieldSchemas(): { [F in BadgeFrameFamily as LandFrameKey<F>]: FrameSlotSchema } {
  return Object.fromEntries(
    BADGE_FRAME_FAMILIES.map((f) => [BADGE_FRAME_REGISTRY[f].landKey, frameSlotSchema]),
  ) as { [F in BadgeFrameFamily as LandFrameKey<F>]: FrameSlotSchema }
}

/** Cornici risolte per famiglia (assente = nessuna cornice). */
export type BadgeFrames = Partial<Record<BadgeFrameFamily, BadgeFrame>>
/** Livelli di precedenza per famiglia (primo presente vince, vedi resolveBadgeFrameChain). */
export type BadgeFrameLevels = Partial<Record<BadgeFrameFamily, ReadonlyArray<string | null | undefined>>>
/** Valori da emettere per famiglia: undefined = non emesso, null = `0` (none esplicito). */
export type BadgeFrameParamValues = Partial<Record<BadgeFrameFamily, BadgeFrame | null | undefined>>

/** Risolve ogni famiglia con la catena di livelli; le famiglie senza cornice sono omesse. */
export function resolveFrames(levels: BadgeFrameLevels): BadgeFrames {
  const out: BadgeFrames = {}
  for (const f of BADGE_FRAME_FAMILIES) {
    const frame = resolveBadgeFrameChain(...(levels[f] ?? []))
    if (frame) out[f] = frame
  }
  return out
}

/** Coppie `[param, valore]` dei parametri `qfr` in ordine di famiglia (solo definiti; null -> `0`). */
export function frameParamEntries(values: BadgeFrameParamValues): Array<[BadgeFrameParam, string]> {
  const out: Array<[BadgeFrameParam, string]> = []
  for (const f of BADGE_FRAME_FAMILIES) {
    const v = values[f]
    if (v === undefined) continue
    out.push([BADGE_FRAME_REGISTRY[f].param, v === null ? BADGE_FRAME_NONE : serializeBadgeFrame(v)])
  }
  return out
}

/** Per famiglia, `resolveFrameParam` (stessa regola di `0`; famiglie senza spec per la shape omesse). */
export function resolveFramesForShape(
  shape: string | null | undefined,
  effective: Partial<Record<BadgeFrameFamily, string | null | undefined>>,
  serverDefaults: Partial<Record<BadgeFrameFamily, string | null | undefined>>,
): BadgeFrameParamValues {
  const out: BadgeFrameParamValues = {}
  for (const f of BADGE_FRAME_FAMILIES) {
    const v = resolveFrameParam(f, shape, effective[f], serverDefaults[f])
    if (v !== undefined) out[f] = v
  }
  return out
}

/** Flag `framed` per famiglia (chiave = geometryKey), da cornici già risolte/gated. */
export function framedFlags(frames: BadgeFrames): Record<BadgeFrameFamily, boolean> {
  const out = {} as Record<BadgeFrameFamily, boolean>
  for (const f of BADGE_FRAME_FAMILIES) out[BADGE_FRAME_REGISTRY[f].geometryKey] = frames[f] !== undefined
  return out
}

// ---------------------------------------------------------------------------
// Cornici PER LAYOUT (Fresh / Card): ogni layout renderizzato ha la propria
// cornice per famiglia (una sola per le tre skin Card). Solo portrait: in
// landscape Fresh/Card restano senza cornice. Il server sceglie la variante dal
// layout EFFETTIVAMENTE renderizzato (Fresh/Card ricaduto su Standard = cornice
// Standard). Chiavi flat generate: `nfrf`/`qfrf`, `nfrc`/`qfrc`;
// `networkFrameFresh`, `defaultNetworkFrameFresh`, ... .
// ---------------------------------------------------------------------------

export const FRAME_LAYOUT_VARIANTS = ["fresh", "card"] as const
export type FrameLayoutVariant = (typeof FRAME_LAYOUT_VARIANTS)[number]
/** Layout renderizzato ai fini della cornice. */
export type FrameLayout = "standard" | FrameLayoutVariant

export type VariantFrameKey<F extends BadgeFrameFamily = FrameVariantFamily, V extends FrameLayoutVariant = FrameLayoutVariant> = `${F}Frame${Capitalize<V>}`
export type DefaultVariantFrameKey<F extends BadgeFrameFamily = FrameVariantFamily, V extends FrameLayoutVariant = FrameLayoutVariant> = `default${Capitalize<F>}Frame${Capitalize<V>}`
export type VariantFrameParam = "nfrf" | "qfrf" | "nfrc" | "qfrc"

export interface FrameLayoutSpec {
  readonly param: VariantFrameParam
  readonly key: VariantFrameKey
  readonly defaultKey: DefaultVariantFrameKey
  /** Tetto di upscale della famiglia nel layout (portrait). */
  readonly maxUpscale: number
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** Tetti per layout: il network Fresh/Card parte da slot piccoli (158x64 / 98x60), stesso tetto 3 dello Standard. */
const VARIANT_MAX_UPSCALE: { readonly [F in FrameVariantFamily]: { readonly [V in FrameLayoutVariant]: number } } = {
  network: { fresh: 3, card: 3 },
  quality: { fresh: 1.1, card: 1.1 },
}

/** Spec di una famiglia per un layout variante (nomi generati; solo famiglie con `variants`). */
export function frameLayoutSpec(family: FrameVariantFamily, variant: FrameLayoutVariant): FrameLayoutSpec {
  return {
    param: `${BADGE_FRAME_REGISTRY[family].param}${variant.charAt(0)}` as VariantFrameParam,
    key: `${family}Frame${cap(variant)}` as VariantFrameKey,
    defaultKey: `default${cap(family)}Frame${cap(variant)}` as DefaultVariantFrameKey,
    maxUpscale: VARIANT_MAX_UPSCALE[family][variant],
  }
}

const VARIANT_SPECS: readonly FrameLayoutSpec[] = FRAME_LAYOUT_VARIANTS.flatMap((v) =>
  FRAME_VARIANT_FAMILIES.map((f) => frameLayoutSpec(f, v)),
)
export const VARIANT_FRAME_PARAMS: readonly VariantFrameParam[] = VARIANT_SPECS.map((s) => s.param)
export const VARIANT_FRAME_KEYS: readonly VariantFrameKey[] = VARIANT_SPECS.map((s) => s.key)
export const DEFAULT_VARIANT_FRAME_KEYS: readonly DefaultVariantFrameKey[] = VARIANT_SPECS.map((s) => s.defaultKey)

export type VariantFrameFields = { [K in VariantFrameKey]?: string | null }

export function variantFrameFieldSchemas(): { [K in VariantFrameKey]: FrameSlotSchema } {
  return Object.fromEntries(VARIANT_FRAME_KEYS.map((k) => [k, frameSlotSchema])) as { [K in VariantFrameKey]: FrameSlotSchema }
}

/** Layout cornice dal layout CONFIGURATO (Fresh / skin Card / altro = Standard). */
export function frameLayoutOfPosterLayout(posterLayout: string | null | undefined): FrameLayout {
  if (posterLayout === "fresh") return "fresh"
  if (posterLayout === "provider-glass" || posterLayout === "nuvio" || posterLayout === "stremio") return "card"
  return "standard"
}

/** Layout cornice dal layout RENDERIZZATO (dopo la decisione ranked/fallback). */
export function renderedFrameLayout(isFresh: boolean, isCard: boolean): FrameLayout {
  return isFresh ? "fresh" : isCard ? "card" : "standard"
}

/** La famiglia ha cornice per shape + layout (varianti: solo portrait e solo famiglie con `variants`). */
export function frameAppliesFor(family: BadgeFrameFamily, shape: string | null | undefined, layout: FrameLayout): boolean {
  if (layout === "standard") return frameShapeApplies(family, shape)
  if (BADGE_FRAME_REGISTRY[family].variants === false) return false
  return shape !== "landscape" && frameShapeApplies(family, "poster")
}

/** Chiave del default globale letta/scritta dall'editor per shape + layout. */
export function defaultFrameKeyFor(
  family: BadgeFrameFamily,
  shape: string | null | undefined,
  layout: FrameLayout,
): DefaultFrameKey | DefaultLandFrameKey | DefaultVariantFrameKey {
  if (layout !== "standard" && BADGE_FRAME_REGISTRY[family].variants !== false) {
    return frameLayoutSpec(family as FrameVariantFamily, layout).defaultKey
  }
  return shape === "landscape" ? BADGE_FRAME_REGISTRY[family].defaultLandKey : BADGE_FRAME_REGISTRY[family].defaultKey
}

/** Tetto di upscale per famiglia + layout (portrait per le varianti). */
export function frameMaxUpscale(family: BadgeFrameFamily, shape: string | null | undefined, layout: FrameLayout): number {
  if (layout !== "standard" && BADGE_FRAME_REGISTRY[family].variants !== false) {
    return frameLayoutSpec(family as FrameVariantFamily, layout).maxUpscale
  }
  return frameShapeSpec(family, shape)?.maxUpscale ?? 1
}

/** Coppie `[param, valore]` della variante (solo definiti; null -> `0`). */
export function variantFrameParamEntries(variant: FrameLayoutVariant, values: BadgeFrameParamValues): Array<[VariantFrameParam, string]> {
  const out: Array<[VariantFrameParam, string]> = []
  for (const f of FRAME_VARIANT_FAMILIES) {
    const v = values[f]
    if (v === undefined) continue
    out.push([frameLayoutSpec(f, variant).param, v === null ? BADGE_FRAME_NONE : serializeBadgeFrame(v)])
  }
  return out
}

/** Valori per-famiglia di una variante da un record flat (`networkFrameFresh`, ...). */
export function variantFrameValues(
  variant: FrameLayoutVariant,
  rec: object | null | undefined,
  keyOf: "key" | "defaultKey" = "key",
): Partial<Record<FrameVariantFamily, string | null | undefined>> {
  const out: Partial<Record<FrameVariantFamily, string | null | undefined>> = {}
  for (const f of FRAME_VARIANT_FAMILIES) {
    const v = (rec as Record<string, unknown> | null | undefined)?.[frameLayoutSpec(f, variant)[keyOf]]
    out[f] = typeof v === "string" ? v : v === null ? null : undefined
  }
  return out
}

/**
 * Emissione Stremio/preview delle varianti per una shape: landscape -> nulla.
 * `preview` = `resolvePreviewFrameParam` (none esplicito), altrimenti minima.
 */
export function variantFrameEntriesForShape(
  shape: string | null | undefined,
  effective: Partial<Record<FrameLayoutVariant, Partial<Record<BadgeFrameFamily, string | null | undefined>>>>,
  serverDefaults: Partial<Record<FrameLayoutVariant, Partial<Record<BadgeFrameFamily, string | null | undefined>>>>,
  preview = false,
): Array<[VariantFrameParam, string]> {
  if (shape === "landscape") return []
  const out: Array<[VariantFrameParam, string]> = []
  for (const v of FRAME_LAYOUT_VARIANTS) {
    const values: BadgeFrameParamValues = {}
    for (const f of BADGE_FRAME_FAMILIES) {
      const r = (preview ? resolvePreviewFrameParam : resolveFrameParam)(f, "poster", effective[v]?.[f], serverDefaults[v]?.[f])
      if (r !== undefined) values[f] = r
    }
    out.push(...variantFrameParamEntries(v, values))
  }
  return out
}

/** Risolve le cornici di una variante dai livelli flat (query > mapping > token > defaults). Landscape: nessuna. */
export function resolveVariantFrames(
  variant: FrameLayoutVariant,
  landscape: boolean,
  query: URLSearchParams,
  levels: ReadonlyArray<Partial<Record<string, unknown>> | null | undefined>,
): BadgeFrames {
  if (landscape) return {}
  const lv: BadgeFrameLevels = {}
  for (const f of FRAME_VARIANT_FAMILIES) {
    const spec = frameLayoutSpec(f, variant)
    lv[f] = [query.get(spec.param), ...levels.map((l) => {
      const x = l?.[spec.key]
      return typeof x === "string" ? x : undefined
    })]
  }
  return resolveFrames(lv)
}
