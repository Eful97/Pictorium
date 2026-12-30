"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { fetchServerStatus } from "@/lib/guest-guard"

const MINIMIZED_KEY_PREFIX = "pictorium_elfhosted_minimized_"
const TOGGLE_EVENT = "pictorium:elfhosted-toggle"
export const ELFHOSTED_URL =
  "https://store.elfhosted.com/product/pictorium/?utm_source=pictorium-public&utm_medium=landing&utm_campaign=upgrade"

export type ElfHostedScope = "desktop" | "mobile"

function storageKey(scope: ElfHostedScope): string {
  return `${MINIMIZED_KEY_PREFIX}${scope}`
}

/** Open unless the user minimised it during this session ("1"). */
function readMinimized(scope: ElfHostedScope): boolean {
  try {
    return window.sessionStorage?.getItem(storageKey(scope)) === "1"
  } catch {
    return false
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

/* Notches on the tear line: a mask, so the background really shows in both themes. */
const notches = (y: "0" | "100%") => {
  const half = (x: "0" | "100%") => `radial-gradient(circle 8px at ${x} ${y}, #0000 98%, #000) ${x === "0" ? "left" : "right"} / 51% 100% no-repeat`
  const mask = `${half("0")}, ${half("100%")}`
  return { mask, WebkitMask: mask }
}

// The drop from the slot plays once per page load, not on every return home.
let dropped = false

/**
 * Sponsor ticket hanging from the top bar (desktop) or from the logo (mobile).
 * Minimised, only its pull cord stays out.
 */
export function ElfHostedTicket({ scope }: { scope: ElfHostedScope }) {
  const { t } = useT()
  const { visible, open, toggle } = useElfHostedMenu(scope)
  const cord = useRef<HTMLButtonElement>(null)
  if (!visible) return null
  const mobile = scope === "mobile"
  const title = t("ui.hostedByTitle", { name: t("ui.hostedByElfhosted") })
  // eslint-disable-next-line @next/next/no-img-element -- local SVG asset
  const elf = <img src="/elfhosted.svg" alt="" aria-hidden="true" className={mobile ? "h-[26px] w-[26px]" : "h-9 w-9"} />

  return (
    <div className={mobile ? "md:hidden relative z-20 flex justify-center" : "tkh-anchor hidden md:block w-full max-w-[1180px] mx-auto px-4"} data-testid={`elf-ticket-${scope}`}>
      {/* The orange button is the only link: a tap anywhere else closes (or reopens) the
          ticket. Keyboard users get the same toggle from the pull cord. */}
      <div
        className={`tkh${mobile ? " tkh-mobile" : ""}${dropped ? "" : " tkh-drop"}`}
        data-open={open}
        onAnimationEnd={() => { dropped = true }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) return
          toggle()
          if (e.detail === 0) cord.current?.focus({ preventScroll: true }) // keyboard only
        }}
      >
        <div className="tkh-clip">
          <div className="tkh-slide">
          <div inert={!open}>
            <div className="tkh-paper tkh-head" style={notches("100%")}>
              <span className="shrink-0">{elf}</span>
              <div className="min-w-0 flex-1">
                {!mobile && <span className="block text-xs font-semibold text-[#a8401b]">{t("ui.hostedByTicket")}</span>}
                <span className={`block break-words font-extrabold leading-snug ${mobile ? "text-xs" : "text-[15px]"}`}>{title}</span>
              </div>
            </div>
            <div className="tkh-paper px-2.5" style={notches("0")}>
              <div className="border-t-2 border-dashed border-[#b9ac99] pt-2 pb-1">
                <a href={ELFHOSTED_URL} target="_blank" rel="noopener noreferrer" className={`flex items-center justify-center rounded-lg bg-[#c2491d] px-2 py-1 text-center text-xs font-bold leading-snug text-[#fff] text-balance hover:bg-[#a93d16] focus-visible:outline-2 focus-visible:outline-[#1c1712] ${mobile ? "min-h-11" : "min-h-9"}`}>
                  {t("ui.hostedByDeploy")}
                </a>
              </div>
            </div>
          </div>
          <div className="tkh-teeth" aria-hidden="true" />
          <button ref={cord} type="button" aria-expanded={open} aria-label={t("ui.hostedByToggle")} title={open ? t("ui.hostedByMinimize") : t("ui.hostedByToggle")} className="tkh-cord" />
          </div>
        </div>
      </div>
    </div>
  )
}
