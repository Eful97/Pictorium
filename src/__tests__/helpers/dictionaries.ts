// Every shipped UI dictionary, keyed by file name (e.g. "es-419"). Eager glob:
// direct JSON imports are untouched by the setup.ts i18n mock, and a newly
// added language is covered automatically, with no per-language import list
// or hardcoded count to update in each test.
const modules = import.meta.glob("@/lib/translations/*.json", {
  eager: true,
}) as Record<string, { default: Record<string, string> }>

export const DICTIONARIES: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.fromEntries(
  Object.entries(modules).map(([path, mod]) => [path.split("/").pop()!.replace(/\.json$/, ""), mod.default]),
)

export const DICTIONARY_LANGS: readonly string[] = Object.keys(DICTIONARIES).sort()
