"use client"

import { useEffect, useId, useRef, useState } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { X } from "lucide-react"
import { Group, LINK_BUTTON, useSettingsRows } from "@/components/settings/SettingsRows"
import {
  SEASONAL_CUSTOM_KEYWORDS_MAX_COUNT,
  SEASONAL_CUSTOM_KEYWORD_MAX_LENGTH,
  sanitizeSeasonalCustomKeywords,
} from "@/lib/seasonal-theme"

/**
 * Custom seasonal keywords (user-scoped catalog setting): extra
 * whole-word/phrase matches for the automatic catalog-name recognition.
 * Literally matched (no regex), Halloween precedence kept, built-ins always
 * retained. Persisted through the canonical catalog PUT (see
 * `useCustomCatalogs`) and carried in profileless config tokens.
 */
function KeywordField({
  id,
  label,
  value,
  placeholder,
  onCommit,
}: {
  id: string
  label: string
  value: string[]
  placeholder: string
  onCommit: (keywords: string[]) => void
}) {
  const { t } = useT()
  const [draft, setDraft] = useState(value.join(", "))
  const [focused, setFocused] = useState(false)
  // Escape guard: the keydown reset + blur would otherwise commit the stale
  // draft via the onBlur closure (setDraft is async). The ref is visible to
  // the pending blur regardless of closure, so a canceled edit never commits.
  const cancelRef = useRef(false)

  // External updates (server hydrate, reset) refill the draft when idle.
  useEffect(() => {
    if (!focused) setDraft(value.join(", "))
  }, [value, focused])

  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false
      setFocused(false)
      return
    }
    const parts = draft.split(",").map((p) => p.trim()).filter((p) => p.length > 0)
    onCommit(sanitizeSeasonalCustomKeywords(parts))
    setFocused(false)
  }

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={draft}
        placeholder={placeholder}
        maxLength={SEASONAL_CUSTOM_KEYWORDS_MAX_COUNT * (SEASONAL_CUSTOM_KEYWORD_MAX_LENGTH + 2)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={commit}
        onKeyDown={(e) => {
          // Enter blurs to commit (see onBlur). preventDefault is REQUIRED:
          // the blur unmounts nothing but focus leaves the field, and the
          // browser's Enter default action would otherwise click whatever
          // element receives focus next (e.g. the modal X button), closing
          // the manager right after committing.
          if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur() }
          if (e.key === "Escape") {
            cancelRef.current = true
            setDraft(value.join(", "))
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        className="min-h-10 w-full rounded-xl bg-surface2 px-3.5 text-sm text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className="text-xs text-muted">
        {t("ui.seasonalKeywordsFieldHint", {
          count: value.length,
          max: SEASONAL_CUSTOM_KEYWORDS_MAX_COUNT,
        })}
      </p>
    </div>
  )
}

/** Settings panel: one chip per word, and a field that adds the next ones. */
export function KeywordChips({ id, label, value, onCommit }: {
  id: string
  label: string
  value: string[]
  onCommit: (keywords: string[]) => void
}) {
  const { t } = useT()
  const [draft, setDraft] = useState("")
  const add = () => {
    const parts = draft.split(",").map((p) => p.trim()).filter(Boolean)
    setDraft("")
    if (parts.length > 0) onCommit(sanitizeSeasonalCustomKeywords([...value, ...parts]))
  }
  const full = value.length >= SEASONAL_CUSTOM_KEYWORDS_MAX_COUNT
  return (
    <div className="py-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-foreground">{label}</label>
        <span className="text-[13px] tabular-nums text-muted">{value.length}/{SEASONAL_CUSTOM_KEYWORDS_MAX_COUNT}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {value.map((word) => (
          <button
            key={word}
            type="button"
            aria-label={`${t("ui.remove")} ${word}`}
            onClick={() => onCommit(value.filter((w) => w !== word))}
            className="flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-xl bg-surface2 px-3 text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-accent-orange"
          >
            <span className="truncate">{word}</span>
            <X className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          </button>
        ))}
        <input
          id={id}
          value={draft}
          disabled={full}
          maxLength={SEASONAL_CUSTOM_KEYWORD_MAX_LENGTH * 4}
          placeholder={t("ui.settingsAddWord")}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            // This Enter only confirms the word being composed (Japanese, Chinese, Korean).
            if (e.nativeEvent.isComposing) return
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault()
              add()
            } else if (e.key === "Escape" && draft) {
              e.stopPropagation()
              setDraft("")
            }
          }}
          className="min-h-10 min-w-40 flex-1 rounded-xl bg-surface2 px-3.5 text-[13px] text-foreground placeholder:text-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent-orange"
        />
      </div>
    </div>
  )
}

export interface SeasonalKeywordsDraft {
  halloween: string[]
  christmas: string[]
}

export interface SeasonalKeywordsSectionProps {
  /**
   * Staged mode (settings draft session): edits are buffered in local state
   * and surfaced through `onStagedChange` instead of the live catalog context,
   * so no auto-PUT fires; persistence is owned by the parent Save/discard.
   * Default `false` = immediate commit (catalog manager semantics, unchanged).
   * Staged drafts are not persisted here: no new storage keys.
   */
  staged?: boolean
  /** Receives the full staged draft (both lists) on every commit/reset. */
  onStagedChange?: (draft: SeasonalKeywordsDraft) => void
}

export function SeasonalKeywordsSection({ staged = false, onStagedChange }: SeasonalKeywordsSectionProps) {
  const { t } = useT()
  const rows = useSettingsRows()
  const contextHalloween = usePSelector((v) => v.seasonalHalloweenKeywords)
  const setHalloween = usePSelector((v) => v.setSeasonalHalloweenKeywords)
  const contextChristmas = usePSelector((v) => v.seasonalChristmasKeywords)
  const setChristmas = usePSelector((v) => v.setSeasonalChristmasKeywords)
  const resetSeasonalKeywords = usePSelector((v) => v.resetSeasonalKeywords)
  // Unique per mounted instance: Settings and the catalog manager co-mount
  // this section, so fixed IDs would collide in the DOM (duplicate
  // `id` attributes break label/hint association). useId is stable per
  // instance; strip characters that are awkward in selectors/URLs.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const titleId = `seasonal-keywords-title-${uid}`
  const halloweenId = `seasonal-keywords-halloween-${uid}`
  const christmasId = `seasonal-keywords-christmas-${uid}`

  // Staged buffer (settings draft): starts on the live references, diverges
  // only on commit/reset, so idle external updates still hydrate it.
  const [draft, setDraft] = useState<SeasonalKeywordsDraft>(() => ({
    halloween: contextHalloween,
    christmas: contextChristmas,
  }))
  const draftRef = useRef(draft)
  draftRef.current = draft
  const previousContext = useRef<SeasonalKeywordsDraft>({
    halloween: contextHalloween,
    christmas: contextChristmas,
  })
  useEffect(() => {
    if (!staged) return
    const previous = previousContext.current
    previousContext.current = { halloween: contextHalloween, christmas: contextChristmas }
    // Adopt the external truth only while the buffer still matches the
    // previous external values (no local edit to protect).
    setDraft((current) =>
      current.halloween === previous.halloween && current.christmas === previous.christmas
        ? { halloween: contextHalloween, christmas: contextChristmas }
        : current,
    )
  }, [staged, contextHalloween, contextChristmas])

  const commitStaged = (key: keyof SeasonalKeywordsDraft, keywords: string[]) => {
    const next = { ...draftRef.current, [key]: keywords }
    draftRef.current = next
    setDraft(next)
    onStagedChange?.(next)
  }

  const reset = () => {
    if (!staged) {
      resetSeasonalKeywords()
      return
    }
    const next: SeasonalKeywordsDraft = { halloween: [], christmas: [] }
    draftRef.current = next
    setDraft(next)
    onStagedChange?.(next)
  }

  const halloween = staged ? draft.halloween : contextHalloween
  const christmas = staged ? draft.christmas : contextChristmas

  if (rows) {
    return (
      <Group
        title={t("ui.seasonalKeywordsTitle")}
        note={t("ui.settingsSeasonalHint")}
        action={halloween.length > 0 || christmas.length > 0
          ? <button type="button" className={LINK_BUTTON} onClick={reset}>{t("ui.seasonalKeywordsReset")}</button>
          : undefined}
      >
        <KeywordChips
          id={halloweenId}
          label={t("ui.seasonalHalloweenKeywords")}
          value={halloween}
          onCommit={staged ? (keywords) => commitStaged("halloween", keywords) : setHalloween}
        />
        <KeywordChips
          id={christmasId}
          label={t("ui.seasonalChristmasKeywords")}
          value={christmas}
          onCommit={staged ? (keywords) => commitStaged("christmas", keywords) : setChristmas}
        />
      </Group>
    )
  }

  return (
    <section aria-labelledby={titleId} className="px-5 pb-4 sm:px-4 space-y-3 shrink-0">
      {/* The manager's disclosure button already shows this title */}
      <h4 id={titleId} className="sr-only">{t("ui.seasonalKeywordsTitle")}</h4>
      <div className="flex items-start justify-between gap-4">
        <p className="text-[13px] leading-relaxed text-muted">{t("ui.seasonalKeywordsHint")}</p>
        {(halloween.length > 0 || christmas.length > 0) && (
          <button
            type="button"
            onClick={reset}
            className={LINK_BUTTON}
          >
            {t("ui.seasonalKeywordsReset")}
          </button>
        )}
      </div>
      <KeywordField
        id={halloweenId}
        label={t("ui.seasonalHalloweenKeywords")}
        value={halloween}
        placeholder={t("ui.seasonalKeywordsPlaceholder")}
        onCommit={staged ? (keywords) => commitStaged("halloween", keywords) : setHalloween}
      />
      <KeywordField
        id={christmasId}
        label={t("ui.seasonalChristmasKeywords")}
        value={christmas}
        placeholder={t("ui.seasonalKeywordsPlaceholder")}
        onCommit={staged ? (keywords) => commitStaged("christmas", keywords) : setChristmas}
      />
    </section>
  )
}
