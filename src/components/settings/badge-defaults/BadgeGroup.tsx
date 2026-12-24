import { useId, useState, type ReactNode } from "react"
import { ChevronDown, Layers } from "lucide-react"

/** Presentational macro-group disclosure for the Badge tab. The body stays
 *  mounted and hides via `hidden` (no state loss, no tab stops when closed).
 *  Never reports a preview family: child cards keep their own `famAttrs`. */
export function BadgeGroup({ id, title, icon: Icon, defaultOpen, hidden, children, bare }: {
  id: "layout" | "style" | "base" | "overlay" | "quality"
  title: string
  icon: typeof Layers
  defaultOpen: boolean
  hidden?: boolean
  children: ReactNode
  /** Family mode: selected element cards shown directly, no macro heading. */
  bare?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const bodyId = useId()
  if (bare) {
    return (
      <div data-testid={`badge-group-${id}`} hidden={hidden} className="space-y-3.5">
        {children}
      </div>
    )
  }
  return (
    <section data-testid={`badge-group-${id}`} hidden={hidden}>
      <button
        type="button"
        data-testid={`badge-group-${id}-toggle`}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-1 py-1 min-h-[44px] cursor-pointer touch-manipulation"
      >
        <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
          <Icon className="w-3.5 h-3.5 text-accent-orange" />
          {title}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <div id={bodyId} hidden={!open} className="space-y-3.5">
        {children}
      </div>
    </section>
  )
}
