"use client"

import { useEffect, useState } from "react"
import { Loader2, X, Trash2, Plus } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { userFetch } from "@/lib/http"
import { toast } from "sonner"

interface ResolvedImage {
  imageUrl: string
  source: "direct" | "og:image"
  width?: number
  height?: number
}

interface Props {
  /** Chiamato con l'URL diretto risolto: il parent aggiunge il tile in griglia. */
  onAdd: (image: { url: string; width: number; height: number }) => void
  /** Chiamato dopo la rimozione del custom salvato: il parent pulisce i tile. */
  onRemove: (removedUrl: string) => void
}

/**
 * External-URL base (Pinterest/Imgur/Reddit/Postimages plus direct TPDb asset links
 * "Copy Poster Link" /api/assets/<id>/view — never poster/set pages) for the
 * selected title, in the editing shape: portrait freezes `customPosterUrl`,
 * landscape freezes `customBackdropUrl` (per-format independent bases). Live
 * visual verification runs in the central preview (the preview already emits
 * `poster=`/`backdrop=`: the selected custom tile travels in query and the
 * server validates it through the same flow as the saved one).
 *
 * Add-only semantics: "Add" resolves the URL and immediately appends the tile
 * to the grid (selected). Saving stays on the main Save button (freezes the
 * custom in the mapping); removal deletes the saved custom of ONLY the
 * editing shape (the other shape stays intact).
 */
export function CustomPosterUrl({ onAdd, onRemove }: Props) {
  const selected = usePSelector((v) => v.selected)
  const mappingsMap = usePSelector((v) => v.mappingsMap)
  const loadMappings = usePSelector((v) => v.loadMappings)
  const posterShape = usePosterEditor().posterShape
  const { t } = useT()

  const key = selected ? `${selected.media_type}:${selected.id}` : null
  // Saved base of the editing shape: the two bases are independent —
  // add/remove here touch only the shown shape.
  const isLandscape = posterShape === "landscape"
  const savedUrl = key
    ? (isLandscape
      ? (mappingsMap.get(key)?.customBackdropUrl ?? null)
      : (mappingsMap.get(key)?.customPosterUrl ?? null))
    : null

  const [input, setInput] = useState("")
  const [resolving, setResolving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  // Clear the input on title or shape change (session tiles live in the
  // parent, separated per shape: never leak between portrait and landscape).
  useEffect(() => {
    setInput("")
    setError(null)
  }, [key, isLandscape])

  if (!selected) return null

  const handleAdd = async () => {
    const url = input.trim()
    if (!url || resolving) return
    setResolving(true)
    setError(null)
    try {
      const res = await userFetch(`/api/resolve-image?url=${encodeURIComponent(url)}`, { timeout: 25000 })
      const data = (await res.json()) as ResolvedImage & { error?: string }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      setInput("")
      onAdd({ url: data.imageUrl, width: data.width ?? 0, height: data.height ?? 0 })
      toast.success(t("ui.customPosterAdded"))
    } catch (e) {
      setError(e instanceof Error ? e.message : t("ui.customPosterError"))
    } finally {
      setResolving(false)
    }
  }

  const handleRemove = async () => {
    if (!key || removing) return
    // Removed URL captured at click time: after PUT + loadMappings the mapping
    // may not have recommitted yet (same staleness documented for logos in
    // EditView) — the parent must not re-read it from the mapping.
    const removedUrl = savedUrl
    if (!removedUrl) return
    setRemoving(true)
    try {
      const { http } = await import("@/lib/http")
      // Removes ONLY the editing shape's base (the other shape stays intact
      // in the mapping: server-side per-key merge PUT).
      const body = isLandscape ? { customBackdropUrl: null } : { customPosterUrl: null }
      await http(`/api/mappings/${key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      await loadMappings()
      onRemove(removedUrl)
      toast.success(t("ui.customPosterRemoved"))
    } catch {
      toast.error(t("ui.saveError"))
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div data-testid="custom-poster-url">
      <div className="flex gap-1.5">
        <input
          type="url"
          value={input}
          onChange={(e) => { setInput(e.target.value); setError(null) }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleAdd() } }}
          placeholder={t("ui.customPosterPh")}
          spellCheck={false}
          aria-label={t("ui.customPosterTitle")}
          // Machine-readable image URL: always LTR even under RTL document.
          dir="ltr"
          className="min-w-0 flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-accent-orange/60"
        />
        <button
          type="button"
          onClick={() => { void handleAdd() }}
          disabled={!input.trim() || resolving}
          className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-accent-orange text-white text-xs font-semibold hover:brightness-110 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {resolving
            ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            : <Plus className="w-3.5 h-3.5" aria-hidden="true" />}
          {resolving ? t("ui.customPosterResolving") : t("ui.customPosterAdd")}
        </button>
      </div>
      {error && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-red-300" role="alert">
          <X className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
          {error}
        </p>
      )}
      {savedUrl && (
        <button
          type="button"
          onClick={() => { void handleRemove() }}
          disabled={removing}
          className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-red-300 transition-colors disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          {t("ui.customPosterRemove")}
        </button>
      )}
    </div>
  )
}
