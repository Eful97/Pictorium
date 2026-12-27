"use client"

import { useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { http } from "@/lib/http"

export interface CustomRatingTestResult {
  ok: boolean
  status: number | null
  ms: number
  ratings?: { id: string; name: string; value: number; format: string }[]
  error?: string
}

const ERROR_KEYS: Record<string, string> = {
  disabled: "ui.customRatingTestErrDisabled",
  "no-endpoint": "ui.customRatingTestErrNoEndpoint",
  "unsafe-endpoint": "ui.customRatingTestErrUnsafe",
  "http-error": "ui.customRatingTestErrHttp",
  oversized: "ui.customRatingTestErrOversized",
  "invalid-response": "ui.customRatingTestErrInvalid",
}

/** Test of the custom rating provider: fixed sample and key stay on the server, on the saved settings. */
export function useCustomRatingTest({ blocked, beforeTest }: {
  /** Unsaved changes: the server would test the old address. */
  blocked: boolean
  /** Saves what was just typed, where no session does it. */
  beforeTest?: () => Promise<unknown>
}) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CustomRatingTestResult | null>(null)
  const run = async () => {
    if (blocked) return
    setBusy(true)
    setResult(null)
    try {
      await beforeTest?.()
      setResult(await http("/api/custom-rating/test", { method: "POST" }) as CustomRatingTestResult)
    } catch {
      setResult({ ok: false, status: null, ms: 0, error: "unreachable" })
    } finally {
      setBusy(false)
    }
  }
  const errorLabel = (code?: string) => t((code && ERROR_KEYS[code]) || "ui.customRatingTestErrUnreachable")
  return { busy, result, run, errorLabel }
}
