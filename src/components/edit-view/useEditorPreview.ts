"use client"

import { useCallback, useState } from "react"

const KEY = "pictorium_editor_preview"

const read = () => {
  try { return window.localStorage.getItem(KEY) === "1" } catch { return false }
}

/** Trial switch between the current editor and the new one. Goes away when the new one takes over. */
export function useEditorPreview() {
  const [on, setOn] = useState(read)
  const set = useCallback((next: boolean) => {
    try {
      if (next) window.localStorage.setItem(KEY, "1")
      else window.localStorage.removeItem(KEY)
    } catch { /* storage blocked: the choice lasts until reload */ }
    setOn(next)
  }, [])
  return [on, set] as const
}
