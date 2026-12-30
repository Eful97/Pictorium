import { useEffect, useState } from "react"
import { isMultiUserServer } from "@/lib/guest-guard"
import { currentPathUuid, isUserUnlocked, USER_UNLOCK_EVENT } from "@/lib/user-token"

/**
 * Multi-user pre-auth lock: without a space uuid or a session unlock the
 * toolbar stays disabled. Single-user is never locked.
 */
export function useToolbarLocked() {
  const [multiUserOn, setMultiUserOn] = useState<boolean | null>(null)
  const [lockUuid, setLockUuid] = useState<string | null>(null)
  const [, setUnlockTick] = useState(0)
  useEffect(() => {
    const syncLock = () => {
      setLockUuid(currentPathUuid())
      setUnlockTick((n) => n + 1)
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
  const lockedOut = !lockUuid || !isUserUnlocked(lockUuid)
  return { multiUserOn, lockedOut, toolbarLocked: multiUserOn === true && lockedOut }
}
