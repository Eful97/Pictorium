import { useEffect, useState } from "react"
import { isMultiUserServer } from "@/lib/guest-guard"
import { currentPathUuid, isUserUnlocked, USER_UNLOCK_EVENT } from "@/lib/user-token"

/**
 * Multi-user pre-auth lock: without a space uuid or a session unlock the
 * toolbar stays disabled. Single-user is never locked.
 */
export function useToolbarLocked() {
  const [multiUserOn, setMultiUserOn] = useState<boolean | null>(null)
  // Kept in state, not derived during render: the unlocked set lives outside
  // React, and the React Compiler would cache the value on the uuid alone.
  const [lockedOut, setLockedOut] = useState(true)
  useEffect(() => {
    const syncLock = () => {
      const uuid = currentPathUuid()
      setLockedOut(!uuid || !isUserUnlocked(uuid))
    }
    syncLock()
    let live = true
    isMultiUserServer().then(
      (v) => { if (live) setMultiUserOn(v) },
      () => { if (live) setMultiUserOn(false) },
    )
    window.addEventListener(USER_UNLOCK_EVENT, syncLock)
    window.addEventListener("popstate", syncLock)
    return () => {
      live = false
      window.removeEventListener(USER_UNLOCK_EVENT, syncLock)
      window.removeEventListener("popstate", syncLock)
    }
  }, [])
  return { multiUserOn, lockedOut, toolbarLocked: multiUserOn === true && lockedOut }
}
