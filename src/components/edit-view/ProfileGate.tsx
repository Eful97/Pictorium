"use client"

import { SpaceEntry } from "@/components/space-home/SpaceEntry"

/**
 * Gate profili (multi-user senza UUID nel path): la scena a tutta pagina
 * di `SpaceEntry`. La condizione resta in `useProfileGate`; qui cambia
 * solo la presentazione.
 */
export function ProfileGate() {
  return <SpaceEntry />
}
