"use client"

import { useState, useEffect } from "react"
import { Check, Loader2 } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { http, userFetch } from "@/lib/http"
import { EpisodePreview, plainName } from "@/components/EpisodePreview"
import { PRIMARY_BUTTON } from "@/components/settings/SettingsRows"

export function EpisodeGroupControls({
  autoOpenThumbnailStudio = false,
  onAutoOpenThumbnailStudio,
}: {
  /** Miniature-zone entry: open the episode thumbnail studio on first load. */
  autoOpenThumbnailStudio?: boolean
  /** Called once the studio has opened, so a remount never re-opens it. */
  onAutoOpenThumbnailStudio?: () => void
} = {}) {
  const { t } = useT()
  const selected = usePSelector((v) => v.selected)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const tvdbApiKey = usePSelector((v) => v.tvdbApiKey)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  // Chiave TVDB effettiva = device oppure namespace (risolta dal server via ?u=).
  const hasTvdbKey = !!tvdbApiKey || !!serverKeyStatus?.tvdb
  const allMappings = usePSelector((v) => v.allMappings)
  const loadMappings = usePSelector((v) => v.loadMappings)
  const ed = usePosterEditor()

  const [epGroups, setEpGroups] = useState<{ id: string; name: string; group_count: number; episode_count: number }[]>([])
  const [tvdbSeasonTypes, setTvdbSeasonTypes] = useState<{ type: string; name: string; alternateName?: string | null }[]>([])
  const [tvdbLoading, setTvdbLoading] = useState(false)
  const [tvdbError, setTvdbError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!selected || selected.media_type !== "tv") {
      setEpGroups([])
      return
    }
    let active = true
    userFetch(`/api/tmdb/${selected.id}/episode_groups`, {
      headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined,
    })
      .then((res) => res.json())
      .then((data) => {
        if (active) {
          const raw: { id: string; name: string; group_count: number; episode_count: number }[] = data.results || []
          // Nasconde gruppi vuoti (Re:ZERO ne ha 2 con 0 episodi: Director's Cut, Orden en Crunchyroll)
          // che altrimenti appaiono selezionabili ma producono fallback a stagioni standard
          // e danno l'impressione che "cambiando ordinamento non cambia nulla".
          const filtered = raw.filter((g) => g.episode_count > 0 && g.group_count > 0)
          setEpGroups(filtered.length > 0 ? filtered : raw)
        }
      })
      .catch(() => {
        if (active) setEpGroups([])
      })
    return () => { active = false }
  }, [selected, tmdbKey])

  // TVDB seasonTypes per mostrare tutti gli ordinamenti (La Casa de Papel ha 2)
  // Campi primitivi per il deps array (stesso motivo di EditView): l'oggetto
  // `selected` cambia identità a ogni render del parent.
  const selectedId = selected?.id
  const selectedImdbId = selected?.imdb_id
  const selectedMediaType = selected?.media_type
  useEffect(() => {
    if (selectedMediaType !== "tv" || !hasTvdbKey) {
      setTvdbSeasonTypes([])
      setTvdbLoading(false)
      setTvdbError(null)
      return
    }
    let active = true
    setTvdbLoading(true)
    setTvdbError(null)
    // prova con imdb prima (più affidabile per TVDB), poi tmdbId
    const candidates = [selectedImdbId, String(selectedId)].filter(Boolean) as string[]
    const fetchOne = (id: string) => {
      const sp = new URLSearchParams()
      if (tvdbApiKey) sp.set("tvdb_key", tvdbApiKey)
      if (tmdbKey) sp.set("tmdb_key", tmdbKey)
      const query = sp.toString() ? `?${sp.toString()}` : ""
      const headers: Record<string, string> = {}
      if (tvdbApiKey) headers["x-tvdb-key"] = tvdbApiKey
      if (tmdbKey) headers["x-tmdb-key"] = tmdbKey
      return userFetch(`/api/tvdb/${encodeURIComponent(id)}/seasonTypes${query}`, {
        headers: Object.keys(headers).length > 0 ? headers : undefined,
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({ results: [] }))
          if (d?.error && active) setTvdbError(String(d.error))
          return Array.isArray(d.results) ? d.results : []
        })
        .catch((e) => {
          if (active) setTvdbError(e instanceof Error ? e.message : String(e))
          return []
        })
    }

    ;(async () => {
      for (const cid of candidates) {
        const res = await fetchOne(cid)
        if (active && res.length > 0) {
          setTvdbSeasonTypes(res)
          setTvdbLoading(false)
          return
        }
      }
      if (active) {
        setTvdbSeasonTypes([])
        setTvdbLoading(false)
        // NB: l'errore eventualmente impostato da fetchOne resta — il vecchio
        // `if (!tvdbError) setTvdbError(null)` leggeva la stale closure del
        // render corrente (sempre null) e cancellava l'errore appena settato.
      }
    })()
    return () => { active = false }
  }, [selectedId, selectedImdbId, selectedMediaType, hasTvdbKey, tvdbApiKey, tmdbKey])

  // Reset "saved" feedback after 2s
  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(false), 2000)
    return () => clearTimeout(t)
  }, [saved])

  if (!selected || selected.media_type !== "tv") return null

  const handleSaveEpisodeGroup = async () => {
    if (!selected) return
    if ((ed.episodeGroupId === "tvdb" || ed.episodeGroupId?.startsWith("tvdb:")) && !hasTvdbKey) {
      const { toast } = await import("sonner")
      toast.warning(t("ui.epKeyMissingToast"))
      return
    }

    setSaving(true)
    try {
      const key = `${selected.media_type}:${selected.id}`
      const existing = allMappings.find((m) => `${m.mediaType}:${m.tmdbId}` === key)

      if (existing) {
        // Aggiorna solo episodeGroupId sul mapping esistente (il resto del record resta invariato)
        await http(`/api/mappings/${key}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...existing,
            episodeGroupId: ed.episodeGroupId || null,
          }),
        })
        await loadMappings()
      } else if (ed.episodeGroupId) {
        // No record yet: store the order only. A full save here would freeze
        // an auto poster the user never chose.
        await http("/api/mappings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tmdbId: selected.id,
            mediaType: selected.media_type,
            title: selected.name || selected.title || String(selected.id),
            posterPath: "",
            episodeGroupId: ed.episodeGroupId,
          }),
        })
        await loadMappings()
      }

      setSaved(true)
      const { toast } = await import("sonner")
      toast.success(t("ui.epOrderSaved"))
    } catch {
      const { toast } = await import("sonner")
      toast.error(t("ui.saveError"))
    } finally {
      setSaving(false)
    }
  }

  type SeasonType = (typeof tvdbSeasonTypes)[number]
  // "tvdb" and the default/official pair name the same order.
  const isSeasonTypeSelected = (st: SeasonType) =>
    ed.episodeGroupId === `tvdb:${st.type}` ||
    (ed.episodeGroupId === "tvdb" && (st.type === "default" || st.type === "official")) ||
    (ed.episodeGroupId === "tvdb:default" && st.type === "official") ||
    (ed.episodeGroupId === "tvdb:official" && st.type === "default")
  const seasonTypeLabel = (st: SeasonType) => st.alternateName
    ? `${st.name} (${st.alternateName})`
    : (st.name.toLowerCase() === st.type.toLowerCase() ? st.name : `${st.name} (${st.type})`)

  // A radio group holds one answer: the exact type wins over its equivalent.
  const checkedType = tvdbSeasonTypes.find((st) => ed.episodeGroupId === `tvdb:${st.type}`) ?? tvdbSeasonTypes.find(isSeasonTypeSelected)
  const order = (value: string | null, name: string, description: string, checked = ed.episodeGroupId === value) => (
    <label key={value ?? "auto"} className="ed-radio">
      <span>
        <b><bdi>{name}</bdi></b>
        <small>{description}</small>
      </span>
      <input type="radio" name="ed-episode-order" checked={checked} onChange={() => ed.setEpisodeGroupId(value)} />
    </label>
  )
  const tvdbOff = (description: string, busy?: boolean) => (
    <label className="ed-radio">
      <span>
        <b>TheTVDB</b>
        <small>{description}</small>
      </span>
      {busy && <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />}
      <input type="radio" name="ed-episode-order" disabled />
    </label>
  )
  return (
    <>
      <p className="ed-note">{t("ui.epOrderIntro")}</p>
      <div role="radiogroup" aria-label={t("ui.epOrderTitle")} className="ed-rows">
        {order(null, plainName(t("ui.epAuto")), t("ui.epAutoDesc"), !ed.episodeGroupId)}
        {order("standard", plainName(t("ui.epStandard")), t("ui.epStandardDesc"))}
        {!hasTvdbKey ? tvdbOff(t("ui.tvdbKeyRequired"))
          : tvdbLoading ? tvdbOff(t("ui.tvdbLoading"), true)
          : tvdbSeasonTypes.length === 0 ? (
            <p className="ed-radio is-text">
              <span>
                <b>{plainName(t("ui.tvdbNoTypes"))}</b>
                <small>{tvdbError ? t("ui.statusError", { msg: tvdbError }) : t("ui.tvdbNoTypesDesc")}</small>
              </span>
            </p>
          ) : tvdbSeasonTypes.map((st) => order(`tvdb:${st.type}`, `TheTVDB — ${seasonTypeLabel(st)}`, t("ui.tvdbOrder", { type: st.type }), st === checkedType))}
        {order("anizip", plainName(t("ui.anizip")), t("ui.anizipDesc"))}
        {epGroups.map((g) => order(g.id, g.name, `${t("ui.partsCount", { count: g.group_count })} · ${t("ui.episodesCount", { count: g.episode_count })}`))}
      </div>
      {epGroups.length === 0 && <p className="ed-count">{t("ui.epNoGroups")}</p>}
      <button type="button" onClick={handleSaveEpisodeGroup} disabled={saving} className={`${PRIMARY_BUTTON} ${saved ? "ed-done" : ""}`}>
        {saved ? <Check aria-hidden="true" className="h-4 w-4" /> : saving ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
        <span role="status">{saved ? t("ui.saved") : saving ? t("ui.saving") : t("ui.epSaveOrder")}</span>
      </button>
      <EpisodePreview
        autoOpenThumbnailStudio={autoOpenThumbnailStudio}
        onAutoOpenThumbnailStudio={onAutoOpenThumbnailStudio}
      />
    </>
  )
}
