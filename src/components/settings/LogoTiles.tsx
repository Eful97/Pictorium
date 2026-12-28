import type { ReactNode } from "react"

/** Grid of marks that go on and off one by one. */
export function LogoTiles({ label, className, tiles }: {
  label: string
  /** Columns of the grid. */
  className: string
  tiles: ReadonlyArray<{ id: string; name: string; on: boolean; logo: ReactNode; onPick: () => void }>
}) {
  return (
    <div role="group" aria-label={label} className={`grid gap-2 py-2 ${className}`}>
      {tiles.map((tile) => (
        <button
          key={tile.id}
          type="button"
          aria-pressed={tile.on}
          title={tile.name}
          onClick={tile.onPick}
          className={`group min-w-0 self-start cursor-pointer text-center text-xs focus-visible:outline-none ${tile.on ? "text-foreground" : "text-muted"}`}
        >
          <span
            aria-hidden="true"
            dir="ltr"
            className="relative flex h-[54px] items-center justify-center rounded-[10px] bg-[#2a2622] px-2 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent-orange"
          >
            <span className={`flex max-w-full items-center justify-center transition-opacity ${tile.on ? "" : "opacity-30 grayscale"}`}>{tile.logo}</span>
            {tile.on && <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-accent-orange-strong" />}
          </span>
          <span className="mt-1 line-clamp-2 leading-snug wrap-anywhere">{tile.name}</span>
        </button>
      ))}
    </div>
  )
}
