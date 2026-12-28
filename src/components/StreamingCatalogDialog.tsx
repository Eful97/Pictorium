"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, AlertCircle } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import {
  choiceSlug,
  countAddableLists,
  countryToChartSlug,
  fetchStreamingAvailability,
  genericSelectionKey,
  groupChoicesIntoEntries,
  isChoiceOffered,
  selectableCountries,
  selectableServicesForCountry,
  type AvailabilityLoadState,
  type BatchAddResult,
  type GenericAddEntry,
  type StreamingChoice,
  type StreamingSourceFilter,
} from "@/lib/streaming-catalog-client"
import { type SanitizedGenericStreamingSelection } from "@/lib/streaming-catalogs"
import { PanelFooter, PanelHeader, studioField, studioSubmit } from "@/components/studio-ui"
import { CatalogSourceBadge } from "@/components/CatalogSourceBadge"
import { displayCountryForSlug, sortCountryDisplays } from "@/lib/streaming-country-display"



interface StreamingCatalogDialogProps {
  isOpen: boolean
  onClose: () => void
  /** Current explicit selections (for duplicate/max feedback). */
  existing: readonly SanitizedGenericStreamingSelection[]
  /** True when the space is still legacy-absent: first Add needs consent. */
  isLegacy: boolean
  /** Region code preselected in the country menu, when the index covers it. */
  defaultCountry?: string
  /** Batch add (multiselect): merges section sets per identity, bounds to 200. */
  onAddBatch: (entries: GenericAddEntry[]) => BatchAddResult
}

const SOURCE_OPTIONS: StreamingSourceFilter[] = ["auto", "flixpatrol", "justwatch"]

/**
 * "Aggiungi Top 10" panel: country and source menus (the space region is
 * preselected) → one row per provider with a toggle per offered list
 * (Film / Serie / Mista + variant) → Add batch. Clicking the provider name
 * toggles all its lists. Only selected lists are ever loaded; unavailable
 * pairs are never offered; overall-only pairs surface only as Mista.
 */
export function StreamingCatalogDialog({ isOpen, onClose, existing, isLegacy, defaultCountry, onAddBatch }: StreamingCatalogDialogProps) {
  const { t, lang } = useT()
  const [source, setSource] = useState<StreamingSourceFilter>("auto")
  const [availability, setAvailability] = useState<AvailabilityLoadState>({ kind: "idle" })
  const homeSlug = defaultCountry ? countryToChartSlug(defaultCountry) : null
  const [country, setCountry] = useState<string | null>(homeSlug)
  /**
   * Draft selection: ONE entry per actual offered choice (catalog id), never
   * per provider. The same provider's Film/Serie/Mista (and variants) toggle
   * independently; only the checked choices submit (grouped into entries by
   * `groupChoicesIntoEntries`). Country/source switches reset the draft (the
   * ids encode that identity); section filters only hide, never reset.
   */
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [consent, setConsent] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async (src: StreamingSourceFilter, signal?: AbortSignal) => {
    setAvailability({ kind: "loading" })
    setAvailability(await fetchStreamingAvailability(src, signal))
  }, [])

  // Fresh state on every open; availability refetched per source (server caches 12h).
  useEffect(() => {
    if (!isOpen) return
    setSource("auto")
    setCountry(homeSlug)
    setSelected(new Set())
    setConsent(false)
    setMessage(null)
    const ctrl = new AbortController()
    void load("auto", ctrl.signal)
    return () => ctrl.abort()
  }, [isOpen, load, homeSlug])

  const pickSource = (src: StreamingSourceFilter) => {
    setSource(src)
    setSelected(new Set())
    setMessage(null)
    void load(src)
  }

  if (!isOpen) return null

  const choices = availability.kind === "ready" ? availability.availability.choices : []
  // Country picker display: localized names in the CURRENT UI language
  // (Intl.DisplayNames, live on language change), alphabetical per
  // Intl.Collator with GLOBAL 🌐 always first, flags from the factual
  // ISO mapping (display-only: slug identity, API values and persisted
  // codes are untouched — server flag/label never leak here).
  const countries = sortCountryDisplays(
    selectableCountries(choices).map((c) =>
      displayCountryForSlug(c.slug, lang, t("ui.regionGlobal")),
    ),
    lang,
  )
  // A preselected (or previously picked) country the source does not cover
  // shows the placeholder again, never an empty list.
  const activeCountry = country && countries.some((c) => c.slug === country) ? country : ""
  const services = activeCountry ? selectableServicesForCountry(choices, activeCountry) : []

  const visibleChoices = services.flatMap((row) => row.choices.filter((c) => isChoiceOffered(c)))
  const pickedChoices = visibleChoices.filter((c) => selected.has(c.catalogId))
  const entries: GenericAddEntry[] = groupChoicesIntoEntries(pickedChoices)
  const { addable, total } = countAddableLists(existing, entries)
  const canAdd =
    pickedChoices.length > 0 && addable > 0 && (!isLegacy || consent)

  const handleAdd = () => {
    setMessage(null)
    if (entries.length === 0) return
    const result = onAddBatch(entries)
    if (result.status === "added" || result.status === "merged") {
      onClose()
      return
    }
    setMessage(result.status === "full" ? t("ui.streamMaxReached") : t("ui.streamAlreadyAdded"))
  }

  const toggleChoice = (catalogId: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(catalogId)) next.delete(catalogId)
      else next.add(catalogId)
      return next
    })
    setMessage(null)
  }

  /** Provider name: checks (or clears) all of this provider's lists. */
  const toggleProvider = (row: { choices: readonly StreamingChoice[] }) => {
    const ids = row.choices.filter((c) => isChoiceOffered(c)).map((c) => c.catalogId)
    setSelected((prev) => {
      const next = new Set(prev)
      if (ids.every((id) => next.has(id))) {
        for (const id of ids) next.delete(id)
      } else {
        for (const id of ids) next.add(id)
      }
      return next
    })
    setMessage(null)
  }

  const pickCountry = (slug: string) => {
    setCountry(slug)
    setSelected(new Set())
    setMessage(null)
  }

  return (
    <div data-testid="streaming-catalog-dialog">
      <PanelHeader title={t("ui.streamDialogTitle")} sub={t("ui.streamDialogSub")} />

      {availability.kind === "loading" || availability.kind === "idle" ? (
        <p role="status" className="flex items-center gap-2 text-xs text-muted py-8 justify-center">
          <span className="w-4 h-4 border-2 border-accent-orange/30 border-t-accent-orange rounded-full animate-spin" />
          {t("ui.streamLoadingCoverage")}
        </p>
      ) : availability.kind === "error" ? (
        <div role="alert" className="p-3 rounded-xl bg-black/20 border border-white/5 text-xs text-muted flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-danger" />
            {t("ui.streamCoverageError")}
          </span>
          <button
            type="button"
            onClick={() => { void load(source) }}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-surface2/60 text-zinc-200 hover:bg-surface2 border border-white/10 transition-colors"
          >
            {t("ui.retry")}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {availability.availability.indexStatus === "stale" && (
            <p role="status" className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
              {t("ui.streamCoverageStale")}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-zinc-300">
              {t("ui.streamPickCountry")}
              <select
                value={activeCountry}
                onChange={(e) => pickCountry(e.target.value)}
                className={`${studioField} mt-1.5`}
              >
                <option value="" disabled>—</option>
                {countries.map((c) => (
                  <option key={c.slug} value={c.slug}>{`${c.flag} ${c.label}`}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-zinc-300">
              {t("ui.streamPickSource")}
              <select
                value={source}
                onChange={(e) => pickSource(e.target.value as StreamingSourceFilter)}
                className={`${studioField} mt-1.5`}
              >
                {SOURCE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{t(sourceLabelKey(opt))}</option>
                ))}
              </select>
            </label>
          </div>

          {countries.length === 0 && (
            <p role="status" className="text-xs text-muted">{t("ui.streamCoverageError")}</p>
          )}

          {activeCountry && (
            <div className="rounded-2xl border border-white/10 divide-y divide-white/10">
              {services.map((row) => {
                const offered = row.choices.filter((c) => isChoiceOffered(c))
                const firstChoice = row.choices[0]
                const already = firstChoice
                  ? rowAlreadyStored(existing, row.service, choiceSlug(firstChoice), source)
                  : false
                const note = offered.find((c) => c.note)?.note
                return (
                  <div key={row.service} role="group" aria-label={row.serviceName} className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleProvider(row)}
                        className="text-sm font-semibold text-foreground text-start hover:text-accent-orange transition-colors"
                      >
                        {row.serviceName}
                        {already && <span aria-hidden="true" className="ms-1.5 text-emerald-400">✓</span>}
                      </button>
                      <div className="flex flex-wrap gap-1.5">
                        {offered.map((c) => (
                          <ListToggle
                            key={c.catalogId}
                            choice={c}
                            sectionLabel={t(c.section === "movies" ? "ui.movie" : c.section === "series" ? "ui.tvSeries" : "ui.streamSectionMixed")}
                            checked={selected.has(c.catalogId)}
                            onChange={() => toggleChoice(c.catalogId)}
                          />
                        ))}
                      </div>
                    </div>
                    {note && <p className="mt-1 text-[11px] leading-relaxed text-muted">{note}</p>}
                  </div>
                )
              })}
            </div>
          )}

          {/* Legacy → curated conversion consent (never silent). */}
          {isLegacy && entries.length > 0 && (
            <label className="flex items-start gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-orange-500"
              />
              <span>
                <span className="block font-semibold text-amber-300 mb-0.5">{t("ui.streamLegacyTitle")}</span>
                <span className="block text-muted">{t("ui.streamLegacyBody")}</span>
                <span className="block mt-1 font-medium">{t("ui.streamLegacyConfirm")}</span>
              </span>
            </label>
          )}

          {message && (
            <p role="alert" className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
              {message}
            </p>
          )}

          <p className="text-[11px] text-muted">{t("ui.streamExpectedNote")}</p>

          <PanelFooter info={<p role="status">{t("ui.streamSelectedCount", { count: pickedChoices.length, lists: total })}</p>}>
            <button type="button" onClick={handleAdd} disabled={!canAdd} className={studioSubmit}>
              <Plus className="w-4 h-4" />
              {t("ui.streamAddCount", { count: addable })}
            </button>
          </PanelFooter>
        </div>
      )}
    </div>
  )
}

function sourceLabelKey(source: StreamingSourceFilter): string {
  if (source === "flixpatrol") return "ui.streamSourceOnlyFp"
  if (source === "justwatch") return "ui.streamSourceOnlyJw"
  return "ui.streamSourceAuto"
}

/** True when the service row is already stored for this slug + source. */
function rowAlreadyStored(
  existing: readonly SanitizedGenericStreamingSelection[],
  service: string,
  slug: string,
  source: StreamingSourceFilter,
): boolean {
  const want = genericSelectionKey({ service, country: slug, source })
  return existing.some((s) => genericSelectionKey(s) === want)
}

/** One selectable list of a provider; the accessible name keeps the source. */
function ListToggle({
  choice,
  sectionLabel,
  checked,
  onChange,
}: {
  choice: StreamingChoice
  sectionLabel: string
  checked: boolean
  onChange: () => void
}) {
  const full = choice.potential === "flixpatrol" ? choice.displayFp : choice.displayJw
  const variant = typeof choice.variant === "string" && choice.variant ? choice.variant : null
  const label = variant ? `${full} · ${variant}` : full
  return (
    <label
      title={label}
      className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
        checked
          ? "bg-accent-orange/20 border-accent-orange/60 text-foreground"
          : "bg-surface2/60 border-white/10 text-zinc-300 hover:border-white/25"
      }`}
    >
      {/* Transparent, covering the pill: clickable and focusable as a real checkbox. */}
      <input type="checkbox" checked={checked} onChange={onChange} aria-label={label} className="absolute inset-0 w-full h-full m-0 opacity-0 cursor-pointer" />
      <CatalogSourceBadge actual={choice.potential === "flixpatrol" ? "flixpatrol" : "justwatch"} iconOnly />
      {variant ? `${sectionLabel} · ${variant}` : sectionLabel}
    </label>
  )
}
