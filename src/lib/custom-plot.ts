/**
 * Trama personalizzata per titolo (`Mapping.customPlot`). Testo libero che
 * finisce nel JSON di `/meta`: lunghezza limitata e caratteri di controllo
 * rimossi (resta solo `\n` per andare a capo). Vuoto = nessun override.
 */

export const CUSTOM_PLOT_MAX = 1000

/** Testo pulito, `null` se vuoto/assente (nessun override), `undefined` se non è una stringa. */
export function sanitizeCustomPlot(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) return raw === null ? null : undefined
  if (typeof raw !== "string") return undefined
  const clean = raw
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex -- strip controlli tranne \n (0x0A)
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u2028\u2029]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  if (!clean) return null
  return clean.slice(0, CUSTOM_PLOT_MAX)
}
