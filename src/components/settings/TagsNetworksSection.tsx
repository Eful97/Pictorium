"use client"

import { useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { LogoTiles } from "@/components/settings/LogoTiles"
import { Choices, Group, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { Toggle } from "@/components/Toggle"
import { SUBGENRE_TAG_KEYS, SUBGENRE_TAG_PREFIX, sanitizeDisabledContentTags } from "@/lib/content-tags"
import { FEATURED_NETWORK_IDS, NETWORK_DISPLAY_NAMES, TMDB_FALLBACK_SENTINEL, sanitizeDisabledNetworks } from "@/lib/network-keys"
import { networkAssetUrl } from "@/lib/network-assets"
import { WHITE_WHEN_BARE } from "@/lib/network-files"
import { getSubGenreLabelByKey } from "@/lib/subgenres"

interface TagRow {
  id: string
  label: string
}

/**
 * Settings tab "Tag e Network" (defaults-only, space-wide).
 *
 * Two exclusion groups, both shared across shapes (portrait/landscape) with
 * no per-title fields and no preset recipes:
 * - automatic tag badges (`defaultDisabledContentTags`, canonical IDs);
 * - network marks: 24 featured marks with individual rows
 *   (`FEATURED_NETWORK_IDS`) plus the shared Other group (`Altri loghi`
 *   toggle with the official TMDB logo: every other bundled mark together
 *   with all otherwise-unlisted TMDB fallback marks).
 *
 * Staged like every other defaults edit: toggles write the shared session
 * only (single global Save PUTs, closing without saving discards). An
 * absent/empty list preserves historical behavior. Ranking switches stay in
 * the existing tab and are never duplicated here.
 *
 * Other-group semantics (explicit user intent, never a silent migration):
 * -Other OFF adds the `__tmdb_fallback` sentinel: every non-featured local
 *   mark is skipped before load and the whole TMDB fallback before fetch.
 * - Other ON clears the sentinel AND any stored hidden (non-featured) IDs
 *   (explicit bulk intent: the group is genuinely all-ON afterwards).
 * - Stored hidden IDs are otherwise preserved verbatim (read/save roundtrip
 *   keeps them, the renderer keeps honoring them): when they make an
 *   Other-ON group mixed, an honest caption says so instead of showing all-ON.
 *
 * Network rows show small consistent local-SVG thumbnails (contain,
 * lazy-loaded on tab visibility, decorative empty alt beside the text
 * label) from the explicit client-safe asset map; tag rows show no icons.
 */
export function TagsNetworksSection({ part }: { part: "tags" | "networks" }) {
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const [query, setQuery] = useState("")

  const disabledTags = ed.defaultDisabledContentTags ?? []
  const disabledNetworks = ed.defaultDisabledNetworks ?? []

  const setTagEnabled = (id: string, enabled: boolean) => {
    ed.setDefaultDisabledContentTags((prev) => {
      const list = Array.isArray(prev) ? prev : []
      if (enabled) return list.filter((v) => v !== id)
      return sanitizeDisabledContentTags([...list, id])
    })
  }

  const setNetworkEnabled = (id: string, enabled: boolean) => {
    ed.setDefaultDisabledNetworks((prev) => {
      const list = Array.isArray(prev) ? prev : []
      if (enabled) return list.filter((v) => v !== id)
      return sanitizeDisabledNetworks([...list, id])
    })
  }

  const FEATURED_SET = new Set(FEATURED_NETWORK_IDS)
  const isHiddenNetworkId = (id: string) =>
    id !== TMDB_FALLBACK_SENTINEL && !FEATURED_SET.has(id)

  // Other group (`Altri loghi`): OFF = sentinel present (every non-featured
  // local mark skipped before load + whole TMDB fallback before fetch).
  // ON = sentinel absent. Turning ON explicitly clears stored hidden
  // (non-featured) IDs too — explicit bulk intent, the group is genuinely
  // all-ON afterwards. Turning OFF only adds the sentinel: stored featured
  // choices and hidden IDs are never silently dropped.
  const setOtherNetworksEnabled = (enabled: boolean) => {
    ed.setDefaultDisabledNetworks((prev) => {
      const list = Array.isArray(prev) ? prev : []
      if (enabled) return sanitizeDisabledNetworks(list.filter((v) => FEATURED_SET.has(v)))
      return sanitizeDisabledNetworks([...list, TMDB_FALLBACK_SENTINEL])
    })
  }

  const setAllTags = (ids: readonly string[], enabled: boolean) => {
    ed.setDefaultDisabledContentTags((prev) => {
      const list = Array.isArray(prev) ? [...prev] : []
      if (enabled) return list.filter((v) => !ids.includes(v))
      return sanitizeDisabledContentTags([...list, ...ids])
    })
  }

  const setAllNetworks = (ids: readonly string[], enabled: boolean) => {
    ed.setDefaultDisabledNetworks((prev) => {
      const list = Array.isArray(prev) ? [...prev] : []
      if (enabled) return list.filter((v) => !ids.includes(v))
      return sanitizeDisabledNetworks([...list, ...ids])
    })
  }

  const tagRows = (ids: readonly string[], labels: Record<string, string>): TagRow[] =>
    ids.map((id) => ({ id, label: labels[id] ?? id }))

  const upcomingRows: TagRow[] = [
    { id: "upcoming", label: t("ui.sash_upcoming") },
    { id: "inTheaters", label: t("badge.inTheaters") },
  ]
  const newRows: TagRow[] = tagRows(["newMovie", "newSeries", "justAdded", "newSeason"], {
    newMovie: t("badge.newMovie"),
    newSeries: t("badge.newSeries"),
    justAdded: t("badge.justAddedMovie"),
    newSeason: t("badge.newSeason"),
  })
  newRows.push({ id: "nextEpisode", label: t("ui.tagNextEpisode") })
  const awardRows: TagRow[] = tagRows(["award", "nomination", "absoluteCinema"], {
    award: t("ui.tagAward"),
    nomination: t("ui.tagNomination"),
    absoluteCinema: t("badge.absoluteCinema"),
  })
  const extraRows: TagRow[] = [
    { id: "subgenre", label: t("ui.tagSubgenresAll") },
    ...SUBGENRE_TAG_KEYS.map((k) => ({
      id: `${SUBGENRE_TAG_PREFIX}${k}`,
      label: getSubGenreLabelByKey(k, lang) ?? k,
    })),
    { id: "trueStory", label: t("badge.trueStory") },
    { id: "basedOnBook", label: t("badge.basedOnBook") },
    { id: "kdrama", label: "K-Drama" },
    { id: "director", label: t("ui.tagDirector") },
    { id: "studio", label: t("ui.tagStudio") },
    { id: "miniseries", label: t("badge.miniseries") },
    { id: "returning", label: t("badge.returning") },
    { id: "seriesEnded", label: t("badge.seriesEnded") },
  ]

  if (part === "tags") {
    const isSubgenre = (id: string) => id === "subgenre" || id.startsWith(SUBGENRE_TAG_PREFIX)
    const noSubgenres = disabledTags.includes("subgenre")
    const groups = [
      { id: "upcoming", title: t("ui.sash_upcoming"), rows: upcomingRows },
      { id: "new", title: t("ui.sash_new"), rows: newRows },
      { id: "award", title: t("ui.sash_award"), rows: awardRows },
      { id: "subgenres", title: t("ui.settingsSubgenres"), rows: extraRows.filter((r) => isSubgenre(r.id)) },
      { id: "extra", title: t("ui.sash_extra"), rows: extraRows.filter((r) => !isSubgenre(r.id)) },
    ]
    const q = query.trim().toLocaleLowerCase()
    const found = groups
      .map((g) => ({ ...g, shown: g.rows.filter((r) => r.label.toLocaleLowerCase().includes(q)) }))
      .filter((g) => g.shown.length > 0)
    return (
      <div data-testid="settings-tags-networks" className="max-w-[660px]">
        <h4 className="text-[15px] font-semibold text-foreground">{t("ui.tagExclusionsTitle")}</h4>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{t("ui.tagExclusionsHint")} {t("ui.settingsBothFormats")}</p>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("ui.settingsFindLabel")}
          aria-label={t("ui.settingsFindLabel")}
          className="settings-row-field mt-3 min-h-11 w-full rounded-xl bg-surface2 px-3.5 text-sm text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent-orange"
        />
        {found.length === 0 && <p role="status" className="py-4 text-[13px] text-muted">{t("ui.settingsSearchEmpty")}</p>}
        {found.map((g) => {
          const ids = g.rows.map((r) => r.id)
          const on = ids.filter((id) => !disabledTags.includes(id)).length
          return (
            <section key={g.id} data-testid={`tag-group-${g.id}`} className="mt-5">
              <div className="flex min-h-10 items-center justify-between gap-4">
                <h5 className="text-sm font-semibold text-foreground">
                  {g.title} <span className="ms-1 text-[13px] font-normal text-muted">{on} / {ids.length}</span>
                </h5>
                <button type="button" className={LINK_BUTTON} aria-label={`${g.title}: ${t(on === ids.length ? "ui.disableAll" : "ui.enableAll")}`} onClick={() => setAllTags(ids, on < ids.length)}>
                  {t(on === ids.length ? "ui.disableAll" : "ui.enableAll")}
                </button>
              </div>
              <Choices
                label={g.title}
                options={g.shown.map((r) => {
                  const enabled = !disabledTags.includes(r.id)
                  return {
                    id: r.id,
                    name: r.label,
                    active: enabled,
                    disabled: noSubgenres && r.id.startsWith(SUBGENRE_TAG_PREFIX),
                    onPick: () => setTagEnabled(r.id, !enabled),
                  }
                })}
              />
            </section>
          )
        })}
      </div>
    )
  }

  const networkEnabledCount = FEATURED_NETWORK_IDS.filter((id) => !disabledNetworks.includes(id)).length
  const tmdbFallbackLabel = t("ui.tmdbFallbackNetworks")
  // Other group state: ON = sentinel absent. Stored hidden (non-featured)
  // IDs are preserved verbatim, so an Other-ON group can be mixed: the
  // caption below says so honestly instead of showing all-ON.
  const otherNetworksEnabled = !disabledNetworks.includes(TMDB_FALLBACK_SENTINEL)
  const hiddenDisabledCount = disabledNetworks.filter(isHiddenNetworkId).length
  const otherNetworksMixed = otherNetworksEnabled && hiddenDisabledCount > 0

  const allOn = networkEnabledCount === FEATURED_NETWORK_IDS.length
  return (
    <div data-testid="settings-tags-networks" className="mt-7">
      <Group
        title={t("ui.networkExclusionsTitle")}
        note={<>{t("ui.networkExclusionsHint")} {t("ui.settingsBothFormats")}</>}
        data-testid="network-group"
        action={(
          <button type="button" className={LINK_BUTTON} onClick={() => setAllNetworks(FEATURED_NETWORK_IDS, !allOn)}>
            {t(allOn ? "ui.disableAll" : "ui.enableAll")}
          </button>
        )}
      >
        <LogoTiles
          label={t("ui.networkExclusionsTitle")}
          className="grid-cols-3 sm:grid-cols-4 md:grid-cols-6"
          tiles={FEATURED_NETWORK_IDS.map((id) => {
            const enabled = !disabledNetworks.includes(id)
            const asset = networkAssetUrl(id)
            return {
              id,
              name: NETWORK_DISPLAY_NAMES[id] ?? id,
              on: enabled,
              // eslint-disable-next-line @next/next/no-img-element -- local SVG asset
              logo: asset && <img src={asset} alt="" loading="lazy" className={`h-8 w-16 object-contain ${WHITE_WHEN_BARE.has(id) ? "brightness-0 invert" : ""}`} />,
              onPick: () => setNetworkEnabled(id, !enabled),
            }
          })}
        />
        <Row label={tmdbFallbackLabel} hint={t(otherNetworksMixed ? "ui.otherNetworksMixedHint" : "ui.tmdbFallbackHint")}>
          <Toggle value={otherNetworksEnabled} onChange={setOtherNetworksEnabled} label={tmdbFallbackLabel} />
        </Row>
      </Group>
    </div>
  )
}
