import { RatingSourceIcon } from "@/components/RatingSourceIcon"

/** Source icon overlaid on an artwork tile. The tile provides the tooltip. */
export function SourceBadge({ id, label, className = "top-1" }: { id: string; label: string; className?: string }) {
  return (
    <span role="img" aria-label={label} className={`absolute ${className} left-1 z-20 grid place-items-center rounded-md bg-black/60 p-1 backdrop-blur-md border border-white/10 pointer-events-none`}>
      <RatingSourceIcon id={id} className="w-3 h-3" />
    </span>
  )
}
