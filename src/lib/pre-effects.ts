// Effetti del trattamento pre-digitale (`prefx`): b = sfocatura artwork,
// g = scala di grigio, l = il grigio include logo e badge (nastro escluso).
// Assente = tutti attivi (render storico, URL esistenti invariati).
// "0" = nessuno. Il velo scuro resta sempre attivo.
// Una lettera finale facoltativa sceglie lo stile dell'etichetta: v = nastro di
// vetro, f = filo rosso, a = "si accende" (blur e grigio sfumano verso il basso).
// Senza lettera = nastro rosso pieno, la resa storica.

export const PRE_STYLES = ["nastro", "vetro", "filo", "accende"] as const
export type PreStyle = (typeof PRE_STYLES)[number]

const STYLE_LETTER: Record<PreStyle, string> = { nastro: "", vetro: "v", filo: "f", accende: "a" }

/** Formato accettato in ingresso da default salvati, preset e config token. */
export const PRE_EFFECTS_PATTERN = /^(0|[bgl]{1,3})[vfa]?$/

export interface PreEffects {
  readonly blur: boolean
  readonly gray: boolean
  readonly logo: boolean
  readonly style: PreStyle
}

export const PRE_EFFECTS_ALL = "bgl"

/**
 * Preview-only (needs `demosamples=1`): paint the effect on a movie that is not
 * really in theaters, so the user can see what the toggle does.
 */
export const PRE_SAMPLE_FLAG = "presample"

export const PRE_EFFECTS_DEFAULT: PreEffects = { blur: true, gray: true, logo: true, style: "nastro" }

/** Stringa canonica ("bgl" sottoinsieme ordinato, "0" = nessuno) o null se non valida. */
export function canonicalPreEffects(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const v = raw.trim().toLowerCase()
  const style = PRE_STYLES.map((s) => STYLE_LETTER[s]).find((c) => c && v.endsWith(c)) ?? ""
  const fx = style ? v.slice(0, -1) : v
  if (fx === "0") return fx + style
  const out = [...PRE_EFFECTS_ALL].filter((c) => fx.includes(c)).join("")
  return out ? out + style : null
}

/** Valore da serializzare: null quando coincide col default (parametro omesso). */
export function preEffectsParam(raw: string | null | undefined): string | null {
  const c = canonicalPreEffects(raw)
  return c === null || c === PRE_EFFECTS_ALL ? null : c
}

export function parsePreEffects(raw: string | null | undefined): PreEffects {
  const c = canonicalPreEffects(raw)
  if (c === null) return PRE_EFFECTS_DEFAULT
  return { blur: c.includes("b"), gray: c.includes("g"), logo: c.includes("l"), style: PRE_STYLES.find((s) => STYLE_LETTER[s] && c.endsWith(STYLE_LETTER[s])) ?? "nastro" }
}

export function serializePreEffects(fx: PreEffects): string {
  const s = `${fx.blur ? "b" : ""}${fx.gray ? "g" : ""}${fx.logo ? "l" : ""}`
  return (s || "0") + STYLE_LETTER[fx.style]
}
