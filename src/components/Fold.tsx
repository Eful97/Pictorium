import type { ReactNode } from "react"
import { ChevronDown } from "lucide-react"

/** One row of the title editor that opens in place; `value` tells its state while closed. */
export function Fold({ label, value, children, testId }: { label: ReactNode; value?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <details className="ed-fold" data-testid={testId}>
      <summary>
        <span>{label}</span>
        {value != null && value !== "" && <em>{value}</em>}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div>{children}</div>
    </details>
  )
}
