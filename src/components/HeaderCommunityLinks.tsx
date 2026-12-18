"use client"

import { DiscordIcon, GithubIcon, KofiIcon } from "@/components/icons/BrandIcons"
import { ElfHostedMenuPanel, useElfHostedMenu } from "@/components/ElfHostedMenu"
import { useT } from "@/lib/contexts/TranslationContext"

/**
 * Floating island in alto a sinistra per desktop (speculare alla toolbar di destra).
 */
export function DesktopCommunityLinks({ inner = false }: { inner?: boolean }) {
  const menu = useElfHostedMenu(inner ? "inner" : "desktop")
  const { t } = useT()

  return (
    <div className="hidden md:flex absolute top-4 left-4 z-20">
      <div className="flex w-max flex-col items-start">
      <div className="flex w-max items-center gap-0.5 p-1 rounded-2xl bg-black/60 backdrop-blur-xl border border-white/10 shadow-2xl shadow-black/50 relative z-50">
        {/* GitHub Button */}
        <a
          href="https://github.com/Eful97/Pictorium"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="GitHub Repository"
          title="GitHub Repository"
          className="h-8 w-8 rounded-xl text-zinc-400 active:scale-90 transition duration-150 flex items-center justify-center cursor-pointer hover:text-white hover:bg-white/[0.08]"
        >
          <GithubIcon className="w-4 h-4" />
        </a>

        {/* Discord Button */}
        <a
          href="https://discord.gg/sYfWyXYVUp"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Discord Community"
          title="Discord Community"
          className="h-8 w-8 rounded-xl text-zinc-400 active:scale-90 transition duration-150 flex items-center justify-center cursor-pointer hover:text-[#8f9aff] hover:bg-[#5865f2]/15"
        >
          <DiscordIcon className="w-4 h-4" />
        </a>

        {/* ElfHosted sponsor (solo istanze hostedBy=elfhosted) */}
        {menu.visible && (
          <button
            type="button"
            onClick={menu.toggle}
            aria-expanded={menu.open}
            aria-label={t("ui.hostedByToggle")}
            title={t("ui.hostedByToggle")}
            className={`h-8 w-8 rounded-xl active:scale-90 transition duration-150 flex items-center justify-center cursor-pointer ${
              menu.open ? "bg-white/10" : "hover:bg-white/[0.08]"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
            <img src="/elfhosted.svg" alt="" aria-hidden="true" className="w-5 h-5" />
          </button>
        )}

        {/* Ko-fi Icon Button */}
        <a
          href="https://ko-fi.com/eful97"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Support on Ko-fi"
          title="Support on Ko-fi"
          className="h-8 w-8 rounded-xl text-zinc-400 active:scale-90 transition duration-150 flex items-center justify-center cursor-pointer text-[#ff7f7d]/80 hover:text-[#ff5e5b] hover:bg-[#ff5e5b]/15"
        >
          <KofiIcon className="w-4 h-4" />
        </a>
      </div>
      {/* Tendina sponsor sotto la island, aperta al primo avvio */}
      {menu.visible && menu.open && (
        <div className="mt-2 w-max max-w-[min(19rem,calc(100vw-2rem))] animate-fade-scale-in">
          <ElfHostedMenuPanel onMinimize={menu.toggle} />
        </div>
      )}
      </div>
    </div>
  )
}

/**
 * Barra compatta per mobile visualizzata nell'header sotto la tagline.
 */
export function MobileCommunityLinks() {
  const menu = useElfHostedMenu("mobile")
  const { t } = useT()

  return (
    <>
    <div className="md:hidden flex items-center justify-center gap-2 mb-3 mt-1 animate-fade-in">
      {/* GitHub Button */}
      <a
        href="https://github.com/Eful97/Pictorium"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="GitHub Repository"
        className="relative flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-zinc-300 active:scale-95 transition duration-150 after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']"
      >
        <GithubIcon className="w-3.5 h-3.5" />
        <span className="text-[11px] font-medium">GitHub</span>
      </a>

      {/* Discord Button */}
      <a
        href="https://discord.gg/sYfWyXYVUp"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Discord Community"
        className="relative flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-zinc-300 active:scale-95 transition duration-150 after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']"
      >
        <DiscordIcon className="w-3.5 h-3.5" />
        <span className="text-[11px] font-medium">Discord</span>
      </a>

      {/* ElfHosted sponsor (solo istanze hostedBy=elfhosted) */}
      {menu.visible && (
        <button
          type="button"
          onClick={menu.toggle}
          aria-expanded={menu.open}
          aria-label={t("ui.hostedByToggle")}
          className={`relative flex items-center px-2 py-1 rounded-xl border after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[''] active:scale-95 transition duration-150 cursor-pointer ${
            menu.open
              ? "bg-white/10 border-white/20"
              : "bg-white/[0.05] border-white/10"
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
          <img src="/elfhosted.svg" alt="" aria-hidden="true" className="w-4 h-4" />
        </button>
      )}

      {/* Ko-fi Icon Button */}
      <a
        href="https://ko-fi.com/eful97"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Support on Ko-fi"
        title="Support on Ko-fi"
        className="relative flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-zinc-300 active:scale-95 transition duration-150 after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']"
      >
        <KofiIcon className="w-3.5 h-3.5" />
        <span className="text-[11px] font-medium">Ko-fi</span>
      </a>
    </div>
    {/* Tendina sponsor sotto la barra, aperta al primo avvio */}
    {menu.visible && menu.open && (
      <div className="md:hidden w-full max-w-sm mx-auto px-3 mb-3 animate-fade-scale-in">
        <ElfHostedMenuPanel onMinimize={menu.toggle} />
      </div>
    )}
    </>
  )
}
