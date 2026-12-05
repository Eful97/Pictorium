"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Copy, Loader2 } from "lucide-react"
import { copyText } from "@/lib/clipboard"
import { useT } from "@/lib/contexts/TranslationContext"
import {
  currentPathUuid,
  fetchWithUserAuthRetry,
  isUserUnlocked,
  USER_UNLOCK_EVENT,
} from "@/lib/user-token"

interface TokenStatus {
  active: boolean
  createdAt: string | null
  providerEnabled: boolean
}

interface MediaServerTokenSectionProps {
  /** Rendered by SettingsPanel: skip the status fetch while another tab is active. */
  active?: boolean
}

/** Provider URLs for a fresh token. The token is shown once, right after creation. */
export function mediaServerProviderUrls(origin: string, token: string): { movie: string; tv: string } {
  const base = `${origin.replace(/\/+$/, "")}/api/plex/t/${encodeURIComponent(token)}`
  return { movie: `${base}/movie`, tv: `${base}/tv` }
}

function UrlRow({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  const { t } = useT()
  return (
    <div className="space-y-1">
      <span className="text-[10px] text-zinc-400">{label}</span>
      <div className="flex items-center gap-1.5">
        <code className="flex-1 min-w-0 truncate rounded bg-black/30 px-2 py-1 text-[10px] text-zinc-200" dir="ltr">
          {value}
        </code>
        <button
          type="button"
          aria-label={`${copyLabel}: ${label}`}
          onClick={() => void copyText(value).then((ok) => ok && toast.success(t("ui.copied")))}
          className="shrink-0 rounded p-1 text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}

/**
 * Settings → Space: the revocable media server token used by the Plex
 * metadata provider. The clear token only exists in this component's state
 * right after creation (never stored on the device, never in a URL of this
 * page); afterwards only its status is shown.
 */
export function MediaServerTokenSection({ active = true }: MediaServerTokenSectionProps) {
  const { t } = useT()
  const [uuid, setUuid] = useState<string | null>(null)
  const [status, setStatus] = useState<TokenStatus | null>(null)
  const [fresh, setFresh] = useState<{ movie: string; tv: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const reqRef = useRef(0)

  const refresh = useCallback(async (id: string) => {
    const my = ++reqRef.current
    try {
      const res = await fetchWithUserAuthRetry(id, `/api/users/${id}/media-server-token`)
      if (reqRef.current !== my || currentPathUuid() !== id || !res.ok) return
      const data = (await res.json().catch(() => null)) as Partial<TokenStatus> | null
      if (!data || reqRef.current !== my) return
      setStatus({
        active: data.active === true,
        createdAt: typeof data.createdAt === "string" ? data.createdAt : null,
        providerEnabled: data.providerEnabled === true,
      })
    } catch {
      // Status is informative only: keep the last known state.
    }
  }, [])

  useEffect(() => {
    const id = currentPathUuid()
    setUuid(id)
    setFresh(null)
    if (id && active && isUserUnlocked(id)) void refresh(id)
    const onUnlock = () => {
      const target = currentPathUuid()
      setUuid(target)
      setFresh(null)
      if (target && isUserUnlocked(target)) void refresh(target)
      else {
        reqRef.current += 1
        setStatus(null)
      }
    }
    window.addEventListener(USER_UNLOCK_EVENT, onUnlock)
    return () => {
      reqRef.current += 1
      window.removeEventListener(USER_UNLOCK_EVENT, onUnlock)
    }
  }, [refresh, active])

  const mutate = useCallback(
    async (method: "POST" | "DELETE") => {
      if (!uuid || busyRef.current) return
      const id = uuid
      busyRef.current = true
      setBusy(true)
      try {
        const res = await fetchWithUserAuthRetry(id, `/api/users/${id}/media-server-token`, { method })
        if (currentPathUuid() !== id) return
        if (res.status === 401) {
          toast.error(t("ui.userKeysAuthError"))
          return
        }
        if (res.status === 429) {
          toast.error(t("ui.customErrRateLimited"))
          return
        }
        if (!res.ok) {
          toast.error(t("ui.mstError"))
          return
        }
        const data = (await res.json().catch(() => null)) as { token?: unknown; createdAt?: unknown } | null
        if (method === "POST" && data && typeof data.token === "string") {
          setFresh(mediaServerProviderUrls(window.location.origin, data.token))
        } else {
          setFresh(null)
          if (method === "DELETE") toast.success(t("ui.mstRevoked"))
        }
        await refresh(id)
      } catch {
        toast.error(t("ui.mstError"))
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [uuid, refresh, t],
  )

  if (!uuid || !status) return null

  const since = status.createdAt ? new Date(status.createdAt).toLocaleDateString() : ""
  const buttonClass =
    "flex-1 py-1.5 rounded-lg text-[11px] font-semibold disabled:opacity-40 transition cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-1.5"

  return (
    <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-2.5 shadow-sm">
      <span className="font-semibold text-zinc-200">{t("ui.mstTitle")}</span>
      <p className="text-[11px] text-muted leading-relaxed">{t("ui.mstDesc")}</p>
      {!status.providerEnabled && (
        <p role="note" className="text-[10px] text-zinc-400 leading-relaxed">{t("ui.mstDisabled")}</p>
      )}
      <p role="status" className="text-[11px]">
        <span className={status.active ? "font-medium text-emerald-400" : "font-medium text-zinc-500"}>
          {status.active ? t("ui.mstActive", { date: since }) : t("ui.mstInactive")}
        </span>
      </p>
      {fresh && (
        <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] p-2.5">
          <p className="text-[10px] text-amber-200/90 leading-relaxed">{t("ui.mstUrlsHint")}</p>
          <UrlRow label={t("ui.mstMoviesUrl")} value={fresh.movie} copyLabel={t("ui.mstCopy")} />
          <UrlRow label={t("ui.mstTvUrl")} value={fresh.tv} copyLabel={t("ui.mstCopy")} />
        </div>
      )}
      {status.providerEnabled && (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void mutate("POST")}
            className={`${buttonClass} bg-amber-500 text-black hover:bg-amber-400`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {status.active ? t("ui.mstRegenerate") : t("ui.mstCreate")}
          </button>
          {status.active && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void mutate("DELETE")}
              className={`${buttonClass} bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200`}
            >
              {t("ui.mstRevoke")}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
