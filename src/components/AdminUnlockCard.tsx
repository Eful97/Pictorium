"use client"

import { useState } from "react"
import { toast } from "sonner"
import { DANGER_LINK, Row, SOFT_BUTTON, SecretField } from "@/components/settings/SettingsRows"
import {
  adminAuthHeaders,
  clearAdminToken,
  hasAdminToken,
  setAdminToken,
} from "@/lib/admin-token"

interface AdminUnlockCardProps {
  /** Funzione di traduzione (chiave → stringa). */
  t: (key: string) => string
  /** Chiamato dopo uno sblocco verificato (es. ricaricare le metriche). */
  onUnlocked?: () => void
  /** Chiamato dopo "dimentica token". */
  onLock?: () => void
}

/**
 * Riga di sblocco Admin Token condivisa (Impostazioni + pagina /status).
 * Il token vive solo in sessione e viene salvato SOLO dopo verifica
 * (probe su /api/cache/status): un typo non avvelena mai la sessione.
 */
export function AdminUnlockCard({ t, onUnlocked, onLock }: AdminUnlockCardProps) {
  const [input, setInput] = useState("")
  const [unlocked, setUnlocked] = useState<boolean>(() => hasAdminToken())
  const [busy, setBusy] = useState(false)

  const unlock = async () => {
    const v = input.trim()
    if (!v || busy) return
    setBusy(true)
    try {
      setAdminToken(v)
      const res = await fetch("/api/cache/status", { headers: adminAuthHeaders() })
      if (res.ok) {
        setInput("")
        setUnlocked(true)
        window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
        toast.success(t("ui.adminTokenUnlocked"))
        onUnlocked?.()
      } else {
        clearAdminToken()
        setUnlocked(false)
        toast.error(res.status === 401 ? t("ui.adminTokenInvalid") : t("ui.pinConnError"))
      }
    } catch {
      clearAdminToken()
      setUnlocked(false)
      toast.error(t("ui.pinConnError"))
    } finally {
      setBusy(false)
    }
  }

  const lock = () => {
    clearAdminToken()
    setInput("")
    setUnlocked(false)
    onLock?.()
  }

  return (
    <Row
      label={t("ui.adminTokenTitle")}
      hint={t("ui.adminTokenDesc")}
      below={!unlocked && (
        <div className="flex flex-wrap gap-2">
          <SecretField
            type="password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void unlock()
            }}
            placeholder={t("ui.adminTokenPlaceholder")}
            aria-label={t("ui.adminTokenTitle")}
            className="flex-1 basis-52"
          />
          <button type="button" className={SOFT_BUTTON} disabled={!input.trim() || busy} onClick={() => void unlock()}>
            {t("ui.adminTokenUnlock")}
          </button>
        </div>
      )}
    >
      {unlocked && <button type="button" className={DANGER_LINK} onClick={lock}>{t("ui.adminTokenLock")}</button>}
    </Row>
  )
}
