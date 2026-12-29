"use client"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { Toggle } from "@/components/Toggle"
import { Choices, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { useT } from "@/lib/contexts/TranslationContext"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import type { RatingSource } from "@/lib/rating-weights"

const ICON_BUTTON = "flex h-10 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground transition hover:bg-surface2/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent"

/** Main colour of each provider: it tints the end of its row. */
const COLORS: Record<RatingSource, string> = {
  imdb: "#f5c518", tmdb: "#01b4e4", mdblist: "#4284ca", tomatoes: "#fa320a", popcorntime: "#f5b50a",
  letterboxd: "#00c030", metacritic: "#ffcc33", metacriticuser: "#00ce7a", trakt: "#ed1c24", simkl: "#7a8b99",
  filmweb: "#ffc200", filmwebcritics: "#d08c00", rogerebert: "#b91c1c", mal: "#2e51a2", anilist: "#02a9ff",
  kitsu: "#f75239", tvmaze: "#3c948b",
}

const EASE = "cubic-bezier(.2,.8,.2,1)"
/** Band at the edges of the scrolling panel where a drag scrolls it. */
const EDGE = 64

/** The panel that scrolls around the list. */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

/** The active sources back in their default order; which ones are on does not change. */
export function defaultSourceOrder(sources: readonly string[]): string[] {
  const rank = (id: string) => UI_RATING_SOURCES.findIndex((s) => s.id === id)
  return [...sources].sort((a, b) => rank(a) - rank(b))
}

export function ResetOrderButton({ sources, onChange }: { sources: readonly string[]; onChange: (sources: string[]) => void }) {
  const { t } = useT()
  const sorted = defaultSourceOrder(sources)
  return (
    <button type="button" className={LINK_BUTTON} disabled={sorted.join() === sources.join()} onClick={() => onChange(sorted)}>
      {t("ui.resetOrder")}
    </button>
  )
}

/** How many of the separate ratings show on the poster. */
export function RatingsShownRow({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { t } = useT()
  return (
    <Row label={t("ui.ratingsShown")} hint={t("ui.ratingsShownHint")}>
      <Choices
        label={t("ui.ratingsShown")}
        options={[1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: n, active: value === n, onPick: () => onChange(n) }))}
      />
    </Row>
  )
}

/**
 * The rating sources as one list: logo, switch and, when `ordered`, their place
 * on the poster (drag or arrows). Active ones first, in the order they show;
 * those past `max` only stand in for a missing vote.
 */
export function RatingSourceList({ sources, onChange, ordered, max = Infinity }: {
  sources: readonly string[]
  onChange: (sources: string[]) => void
  ordered: boolean
  max?: number
}) {
  const { t } = useT()
  const [drag, setDrag] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  // Without an order to show, the sources keep their usual place.
  const ids: string[] = ordered
    ? [...sources, ...UI_RATING_SOURCES.map((s) => s.id).filter((id) => !sources.includes(id))]
    : UI_RATING_SOURCES.map((s) => s.id)

  const move = (id: string, to: number) => {
    const from = sources.indexOf(id)
    if (from < 0 || to < 0 || to >= sources.length || from === to) return
    const next = sources.filter((s) => s !== id)
    next.splice(to, 0, id)
    onChange(next)
  }

  // Rows slide from where they were to their new place (arrows, switch, drop).
  const tops = useRef(new Map<string, number>())
  const order = useRef("")
  useLayoutEffect(() => {
    const changed = order.current !== ids.join()
    order.current = ids.join()
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    Array.from(list.current?.children ?? []).forEach((child, i) => {
      const el = child as HTMLElement
      const before = tops.current.get(ids[i])
      if (changed && !still && before !== undefined && before !== el.offsetTop) {
        el.animate?.([{ transform: `translateY(${before - el.offsetTop}px)` }, { transform: "translateY(0)" }], { duration: 240, easing: EASE })
      }
      if (!drag) tops.current.set(ids[i], el.offsetTop)
    })
  })

  const grab = useRef(0)
  const live = useRef({ move, ids, active: sources.length })
  useEffect(() => { live.current = { move, ids, active: sources.length } })

  // While dragging the order does not change: the held row follows the pointer
  // and the others make room. It is saved on release.
  useEffect(() => {
    const ul = list.current
    if (!drag || !ul) return
    const rows = Array.from(ul.children) as HTMLElement[]
    const { ids: start, active } = live.current
    const from = start.indexOf(drag)
    const held = rows[from]
    const step = held.offsetHeight + (rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop - rows[0].offsetHeight : 0)
    const last = rows[active - 1]
    const scroller = scrollerOf(ul)
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    rows.forEach((row) => { if (row !== held && !still) row.style.transition = `transform 200ms ${EASE}` })
    let y: number | null = null
    let to = from
    let frame = 0
    const place = () => {
      if (y === null) return
      const min = rows[0].offsetTop - held.offsetTop
      const max = last.offsetTop + last.offsetHeight - held.offsetHeight - held.offsetTop
      const dy = Math.min(max, Math.max(min, y - ul.getBoundingClientRect().top - grab.current - held.offsetTop))
      held.style.transform = `translateY(${dy}px) scale(1.02)`
      const center = held.offsetTop + dy + held.offsetHeight / 2
      to = rows.slice(0, active).filter((row) => row !== held && row.offsetTop + row.offsetHeight / 2 < center).length
      rows.forEach((row, i) => {
        if (row === held) return
        const shift = i > from && i <= to ? -step : i < from && i >= to ? step : 0
        row.style.transform = shift ? `translateY(${shift}px)` : ""
      })
    }
    const tick = () => {
      if (y !== null && scroller) {
        const box = scroller.getBoundingClientRect()
        const speed = y < box.top + EDGE ? y - box.top - EDGE : y > box.bottom - EDGE ? y - box.bottom + EDGE : 0
        if (speed) { scroller.scrollTop += speed / 5; place() }
      }
      frame = requestAnimationFrame(tick)
    }
    const over = (e: PointerEvent) => { y = e.clientY; place() }
    const reset = () => rows.forEach((row) => { row.style.transition = ""; row.style.transform = "" })
    const end = () => {
      // Start the settling animation from what is on screen now.
      const base = ul.getBoundingClientRect().top
      rows.forEach((row, i) => tops.current.set(start[i], row.getBoundingClientRect().top - base))
      reset()
      setDrag(null)
      if (to !== from) live.current.move(drag, to)
      else if (!still) held.animate?.([{ transform: `translateY(${tops.current.get(drag)! - held.offsetTop}px)` }, { transform: "translateY(0)" }], { duration: 200, easing: EASE })
    }
    const cancel = () => { reset(); setDrag(null) }
    window.addEventListener("pointermove", over)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", cancel)
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("pointermove", over)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", cancel)
    }
  }, [drag])

  return (
    <div role="group" aria-label={t("ui.ratingSources")}>
      <ul ref={list} className="relative grid gap-1.5 py-2">
        {ids.map((id) => {
          const source = UI_RATING_SOURCES.find((s) => s.id === id)
          const name = source ? t(source.labelKey) : id
          const place = sources.indexOf(id)
          const on = place >= 0
          const reserve = ordered && place >= max
          const held = drag === id
          return (
            <li
              key={id}
              style={{ "--tint": COLORS[id as RatingSource] ?? "#888888", "--strength": on && !reserve ? "55%" : "18%" } as CSSProperties}
              className={`relative flex min-h-14 items-center gap-2 rounded-xl border bg-surface bg-[linear-gradient(270deg,color-mix(in_srgb,var(--tint)_var(--strength),transparent),color-mix(in_srgb,var(--tint)_calc(var(--strength)/3),transparent)_12rem,transparent_28rem)] px-2 py-1.5 rtl:bg-[linear-gradient(90deg,color-mix(in_srgb,var(--tint)_var(--strength),transparent),color-mix(in_srgb,var(--tint)_calc(var(--strength)/3),transparent)_12rem,transparent_28rem)] ${held ? "z-10 border-accent-orange shadow-xl shadow-black/50" : "border-border"}`}
            >
              {ordered && (
                // Pointer only: from the keyboard the arrows do the same.
                <span
                  aria-hidden="true"
                  data-testid={`drag-${id}`}
                  className={`flex h-10 w-6 shrink-0 touch-none select-none items-center justify-center text-muted ${on ? (held ? "cursor-grabbing" : "cursor-grab") : "opacity-25"}`}
                  onPointerDown={(e) => {
                    if (!on || e.button !== 0 || !list.current) return
                    e.preventDefault()
                    const row = e.currentTarget.parentElement!
                    grab.current = e.clientY - list.current.getBoundingClientRect().top - row.offsetTop
                    setDrag(id)
                  }}
                >
                  <GripVertical className="h-4 w-4" />
                </span>
              )}
              <span aria-hidden="true" dir="ltr" className="flex h-9 w-14 shrink-0 items-center justify-center rounded-lg bg-[#2a2622] px-1">
                <span className={on ? "" : "opacity-30 grayscale"}><RatingSourceIcon id={id} className="h-6 w-11" /></span>
              </span>
              <span className={`min-w-0 flex-1 text-sm font-medium ${on && !reserve ? "text-foreground" : "text-muted"}`}>
                <span className="block leading-snug wrap-anywhere">{name}</span>
                {reserve && <span className="block text-[12px] font-normal leading-snug">{t("ui.ratingReserve")}</span>}
              </span>
              {/* At least one always stays on. */}
              <Toggle
                value={on}
                label={name}
                onChange={(next) => {
                  if (next) onChange([...sources, id])
                  else if (sources.length > 1) onChange(sources.filter((s) => s !== id))
                }}
              />
              {ordered && (
                <span className="flex">
                  <button type="button" className={ICON_BUTTON} disabled={!on || place === 0} aria-label={`${t("ui.moveUp")}: ${name}`} onClick={() => move(id, place - 1)}>
                    <ChevronUp aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" className={ICON_BUTTON} disabled={!on || place === sources.length - 1} aria-label={`${t("ui.moveDown")}: ${name}`} onClick={() => move(id, place + 1)}>
                    <ChevronDown aria-hidden="true" className="h-4 w-4" />
                  </button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
