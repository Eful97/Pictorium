"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { ArrowUpRight, Minus } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { fetchServerStatus } from "@/lib/guest-guard"

const MINIMIZED_KEY_PREFIX = "pictorium_elfhosted_minimized_"
const TOGGLE_EVENT = "pictorium:elfhosted-toggle"
export const ELFHOSTED_URL =
  "https://store.elfhosted.com/product/pictorium/?utm_source=pictorium-public&utm_medium=landing&utm_campaign=upgrade"

export type ElfHostedScope = "desktop" | "inner" | "mobile"

function storageKey(scope: ElfHostedScope): string {
  return `${MINIMIZED_KEY_PREFIX}${scope}`
}

/**
 * Default per viewport: desktop open (side card, no layout cost), mobile
 * minimized (inline panel would push the page down), desktop inner pages
 * minimized too (the card would cover their title). An explicit session
 * choice ("1" minimized / "0" open) wins over the default.
 */
function readMinimized(scope: ElfHostedScope): boolean {
  const fallback = scope !== "desktop"
  try {
    const stored = window.sessionStorage?.getItem(storageKey(scope))
    return stored === "1" ? true : stored === "0" ? false : fallback
  } catch {
    return fallback
  }
}

export interface ElfHostedMenu {
  readonly visible: boolean
  readonly open: boolean
  readonly toggle: () => void
}

/**
 * Stato del menu sponsor, indipendente per viewport (desktop e mobile sono
 * montati insieme ma se ne vede uno solo): aperto al primo avvio, collassato
 * se minimizzato in sessione. Il toggle sincronizza via evento solo le
 * istanze dello stesso scope.
 */
export function useElfHostedMenu(scope: ElfHostedScope): ElfHostedMenu {
  const [hostedBy, setHostedBy] = useState<"elfhosted" | null>(null)
  const [open, setOpen] = useState<boolean>(() => !readMinimized(scope))

  useEffect(() => {
    let live = true
    setOpen(!readMinimized(scope))
    fetchServerStatus().then(
      (s) => { if (live) setHostedBy(s.hostedBy) },
      () => {},
    )
    const sync = (e: Event) => {
      if ((e as CustomEvent<{ scope?: ElfHostedScope }>).detail?.scope !== scope) return
      if (live) setOpen(!readMinimized(scope))
    }
    window.addEventListener(TOGGLE_EVENT, sync)
    return () => {
      live = false
      window.removeEventListener(TOGGLE_EVENT, sync)
    }
  }, [scope])

  const toggle = useCallback(() => {
    const next = readMinimized(scope)
    try {
      window.sessionStorage?.setItem(storageKey(scope), next ? "0" : "1")
    } catch {}
    setOpen(next)
    window.dispatchEvent(new CustomEvent(TOGGLE_EVENT, { detail: { scope } }))
  }, [scope])

  return { visible: hostedBy === "elfhosted", open, toggle }
}

/** Link del biglietto: `primary` è il tasto pieno, l'altro una riga sottolineata. */
function MenuLink({ href, primary = false, children }: { href: string; primary?: boolean; children: ReactNode }) {
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`flex min-h-8 items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-center text-[11px] transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c1712] active:scale-[0.98] ${
          primary ? "bg-[#c2491d] font-bold text-[#fff] hover:bg-[#a93d16]" : "text-[#1c1712] underline underline-offset-2 hover:text-[#c2410c]"
        }`}
      >
        <span className="min-w-0 leading-snug">{children}</span>
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </a>
    </li>
  )
}

/* Le due tacche sullo strappo: maschera, così il fondo si vede davvero nei due temi. */
const notches = (y: "0" | "100%") => {
  const half = (x: "0" | "100%") => `radial-gradient(circle 9px at ${x} ${y}, #0000 98%, #000) ${x === "0" ? "left" : "right"} / 51% 100% no-repeat`
  const mask = `${half("0")}, ${half("100%")}`
  return { mask, WebkitMask: mask }
}

/**
 * Tendina sponsor a forma di biglietto del cinema: matrice con logo + titolo,
 * strappo, link deploy e guida. Stesso contenuto su desktop (absolute) e mobile
 * (in-flow).
 */
export function ElfHostedMenuPanel({ onMinimize }: { onMinimize: () => void }) {
  const { t } = useT()
  const name = t("ui.hostedByElfhosted")
  return (
    <div className="mx-auto w-[17rem] -rotate-1 drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)]">
      <div className="flex items-center gap-2 rounded-t-xl bg-[#f4eee4] px-2.5 py-2" style={notches("100%")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
        <img src="/elfhosted.svg" alt="" aria-hidden="true" className="h-8 w-8 shrink-0" />
        <div className="min-w-0 flex-1">
          <span className="block text-[8px] font-extrabold uppercase tracking-[0.16em] text-[#b5441d]">{t("ui.hostedByTicket")}</span>
          <a
            href="https://elfhosted.com"
            target="_blank"
            rel="noopener noreferrer"
            title={t("ui.hostedByShared")}
            className="block break-words rounded text-xs font-extrabold leading-snug text-[#1c1712] hover:text-[#b5441d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c1712]"
          >
            {t("ui.hostedByTitle", { name })}
          </a>
        </div>
        <button
          type="button"
          onClick={onMinimize}
          aria-label={t("ui.hostedByMinimize")}
          title={t("ui.hostedByMinimize")}
          className="-mr-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#5c5349] transition hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c1712] active:scale-90"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="rounded-b-xl bg-[#f4eee4] px-2.5 pb-1.5" style={notches("0")}>
        <ul className="space-y-0.5 border-t-2 border-dashed border-[#b9ac99] pt-2">
          {/* Private-instance row: ElfHosted's Pictorium product page. */}
          <MenuLink href={ELFHOSTED_URL} primary>{t("ui.hostedByDeploy")}</MenuLink>
          <MenuLink href="https://stremio-addons-guide.elfhosted.com/">
            <span className="inline-block first-letter:uppercase">{t("ui.hostedByGuide")}</span>
          </MenuLink>
        </ul>
      </div>
    </div>
  )
}
