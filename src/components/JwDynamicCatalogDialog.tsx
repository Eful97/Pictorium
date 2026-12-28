"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import {
  JW_DYNAMIC_GENRES,
  JW_DYNAMIC_KINDS,
  buildJWDynamicUrl,
  type JWDynamicKind,
} from "@/lib/catalog-provider-detect"
import { REGIONS, regionName } from "@/lib/regions"
import { PanelFooter, PanelHeader, studioField, studioLabel, studioPill, studioSubmit } from "@/components/studio-ui"
import type { CustomCatalogConfig } from "@/lib/types"

interface JwDynamicCatalogDialogProps {
  isOpen: boolean
  onClose: () => void
  /** Paese preselezionato (regione attiva dello spazio). */
  defaultCountry: string
  /** URL dei cataloghi custom già presenti (evita doppioni identici). */
  existingUrls: readonly string[]
  onAdd: (catalog: Omit<CustomCatalogConfig, "id">) => void
}

interface Planned { kind: JWDynamicKind; type: "movie" | "series"; genre?: string }

function toggle<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

export function JwDynamicCatalogDialog({ isOpen, onClose, defaultCountry, existingUrls, onAdd }: JwDynamicCatalogDialogProps) {
  const { t, lang } = useT()
  const [kinds, setKinds] = useState<ReadonlySet<JWDynamicKind>>(new Set())
  const [types, setTypes] = useState<ReadonlySet<"movie" | "series">>(new Set(["movie", "series"]))
  const [country, setCountry] = useState(REGIONS.some((r) => r.code === defaultCountry) ? defaultCountry : "IT")
  const [genres, setGenres] = useState<ReadonlySet<string>>(new Set())

  if (!isOpen) return null

  const region = REGIONS.find((r) => r.code === country)
  const genreNeeded = kinds.has("genre")

  // Una lista per (tipo × kind); "Top per genere" una per (tipo × genere).
  const planned = [...types].flatMap((type): Planned[] =>
    [...kinds].flatMap((kind): Planned[] => {
      if (kind !== "genre") return [{ kind, type }]
      return [...genres].map((genre) => ({ kind, type, genre }))
    }),
  )
  const fresh = planned.filter(
    (p) => !existingUrls.includes(buildJWDynamicUrl({ kind: p.kind, type: p.type, country, genre: p.genre })),
  )
  const canAdd = fresh.length > 0

  const handleAdd = () => {
    for (const p of fresh) {
      const kindLabel = p.kind === "genre" && p.genre ? t(`ui.jwGenre_${p.genre}`) : t(`ui.jwDynKind_${p.kind}`)
      const typeLabel = t(p.type === "movie" ? "ui.jwDynMovieName" : "ui.jwDynSeriesName")
      onAdd({
        name: `${kindLabel} · ${typeLabel} ${region?.flag ?? country}`,
        type: p.type,
        url: buildJWDynamicUrl({ kind: p.kind, type: p.type, country, genre: p.genre }),
        enabled: true,
      })
    }
    setKinds(new Set())
    setGenres(new Set())
    onClose()
  }

  return (
    <div data-testid="jw-dynamic-dialog">
      <PanelHeader title={t("ui.jwDynAdd")} sub={t("ui.jwDynDesc")} />

      <div className="space-y-4">
        <div>
          <label htmlFor="jwdyn-country" className={studioLabel}>{t("ui.jwDynCountry")}</label>
          <select id="jwdyn-country" value={country} onChange={(e) => setCountry(e.target.value)} className={`${studioField} sm:max-w-sm`}>
            {REGIONS.map((r) => (
              <option key={r.code} value={r.code}>{`${r.flag} ${regionName(r, lang)}`}</option>
            ))}
          </select>
        </div>

        <div className="rounded-2xl border border-white/10 divide-y divide-white/10">
          <div role="group" aria-label={t("ui.jwDynTypeLabel")} className="p-3">
            <p className={studioLabel}>{t("ui.jwDynTypeLabel")}</p>
            <div className="flex flex-wrap gap-1.5">
              {(["movie", "series"] as const).map((type) => (
                <button key={type} type="button" aria-pressed={types.has(type)} onClick={() => setTypes((prev) => toggle(prev, type))} className={studioPill(types.has(type))}>
                  {t(type === "movie" ? "ui.jwDynMovieName" : "ui.jwDynSeriesName")}
                </button>
              ))}
            </div>
          </div>

          <div role="group" aria-label={t("ui.jwDynKindsLabel")} className="p-3">
            <p className={studioLabel}>{t("ui.jwDynKindsLabel")}</p>
            <div className="flex flex-wrap gap-1.5">
              {JW_DYNAMIC_KINDS.map((kind) => (
                <button key={kind} type="button" aria-pressed={kinds.has(kind)} onClick={() => setKinds((prev) => toggle(prev, kind))} className={studioPill(kinds.has(kind))}>
                  {t(`ui.jwDynKind_${kind}`)}
                </button>
              ))}
            </div>
          </div>

          {genreNeeded && (
            <div role="group" aria-label={t("ui.jwDynGenresLabel")} className="p-3">
              <p className={studioLabel}>{t("ui.jwDynGenresLabel")}</p>
              <div className="flex flex-wrap gap-1.5">
                {JW_DYNAMIC_GENRES.map((genre) => (
                  <button key={genre} type="button" aria-pressed={genres.has(genre)} onClick={() => setGenres((prev) => toggle(prev, genre))} className={studioPill(genres.has(genre))}>
                    {t(`ui.jwGenre_${genre}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <PanelFooter info={canAdd ? null : <span className="text-muted font-normal">{t("ui.jwDynNeedPick")}</span>}>
          <button type="button" onClick={handleAdd} disabled={!canAdd} className={studioSubmit}>
            <Plus className="w-4 h-4" />
            {t("ui.streamAddCount", { count: fresh.length })}
          </button>
        </PanelFooter>
      </div>
    </div>
  )
}
