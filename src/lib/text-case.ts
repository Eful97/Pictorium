/**
 * Maiuscolo dei badge sotto/sopra (`ucaseb`/`ucaset` = 1, default `uppercaseBottom`/`uppercaseTop`).
 *
 * Modulo puro (client + server): la trasformazione avviene sulle STRINGHE
 * SORGENTE prima dei builder SVG, così `estimateTextWidth`, `textLength` e le
 * chiavi cache misurano/identificano esattamente il testo rasterizzato.
 * `locale` = lingua del poster (turco: i → İ). Un tag non valido non deve mai
 * far fallire il render: ricade sull'uppercase senza locale.
 */
export function applyUppercase<T extends string | null | undefined>(
  text: T,
  upper: boolean,
  locale?: string | null,
): T {
  if (!upper || typeof text !== "string" || text === "") return text
  try {
    return (locale ? text.toLocaleUpperCase(locale) : text.toLocaleUpperCase()) as T
  } catch {
    return text.toUpperCase() as T
  }
}
