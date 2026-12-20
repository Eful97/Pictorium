// Effetti del trattamento pre-digitale (`prefx`): b = sfocatura artwork,
// g = scala di grigio, l = il grigio include logo e badge (nastro escluso).
// Assente = tutti attivi (render storico, URL esistenti invariati).
// "0" = nessuno. Il velo scuro resta sempre attivo.

export interface PreEffects {
  readonly blur: boolean
  readonly gray: boolean
  readonly logo: boolean
}

export const PRE_EFFECTS_ALL = "bgl"

/**
 * Preview-only (needs `demosamples=1`): paint the effect on a movie that is not
 * really in theaters, so the user can see what the toggle does.
 */
export const PRE_SAMPLE_FLAG = "presample"

export const PRE_EFFECTS_DEFAULT: PreEffects = { blur: true, gray: true, logo: true }

/** Stringa canonica ("bgl" sottoinsieme ordinato, "0" = nessuno) o null se non valida. */
export function canonicalPreEffects(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const v = raw.trim().toLowerCase()
  if (v === "0") return "0"
  const out = [...PRE_EFFECTS_ALL].filter((c) => v.includes(c)).join("")
  return out || null
}

/** Valore da serializzare: null quando coincide col default (parametro omesso). */
export function preEffectsParam(raw: string | null | undefined): string | null {
  const c = canonicalPreEffects(raw)
  return c === null || c === PRE_EFFECTS_ALL ? null : c
}

export function parsePreEffects(raw: string | null | undefined): PreEffects {
  const c = canonicalPreEffects(raw)
  if (c === null) return PRE_EFFECTS_DEFAULT
  return { blur: c.includes("b"), gray: c.includes("g"), logo: c.includes("l") }
}

export function serializePreEffects(fx: PreEffects): string {
  const s = `${fx.blur ? "b" : ""}${fx.gray ? "g" : ""}${fx.logo ? "l" : ""}`
  return s || "0"
}
