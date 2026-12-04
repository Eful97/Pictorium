"use client"

import type { SeparateAnchor } from "@/lib/badge-anchor"
import { AnchorPositionSelector } from "@/components/AnchorPositionSelector"

/**
 * Selettore dell'ancora della colonna rating separati (`sepanc`, solo colonna).
 * Wrapper di AnchorPositionSelector senza "sopra/sotto il logo": il gruppo non
 * si riferisce al logo. `auto` = segue la qualità.
 */
export function SeparateAnchorSelector({ value, onChange, testId = "separate-anchor-group", previewAttrs }: {
  previewAttrs?: React.HTMLAttributes<HTMLDivElement>
  value: SeparateAnchor | null | undefined
  onChange: (v: SeparateAnchor) => void
  testId?: string
}) {
  return <AnchorPositionSelector value={value} onChange={onChange} label="ui.separateAnchor" testId={testId} optionTestPrefix="separate-anchor" previewAttrs={previewAttrs} />
}
