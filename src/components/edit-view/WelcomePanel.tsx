"use client"

import type { ReactNode } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { requestSettingsPage } from "@/lib/settings-request"

export function WelcomePanel({ searchBar, multiUserOn }: { searchBar: ReactNode, multiUserOn: boolean }) {
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const { t } = useT()
  return (
    <div>
      {searchBar}
      <div className="max-w-md mx-auto mt-8 mb-16">
      <div className="glass-panel relative overflow-hidden p-8 flex flex-col items-center text-center animate-fade-scale-in-hero">
        <div className="welcome-accent" />
        <span className="hero-kicker mb-4">{t("ui.welcomePanelKicker")}</span>
        <div className="w-14 h-14 rounded-2xl bg-accent-orange/15 border border-accent-orange/20 flex items-center justify-center mb-5">
          <svg className="w-7 h-7 text-accent-orange" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <polygon points="9.5 8 15.5 12 9.5 16 9.5 8" fill="currentColor" stroke="none"/>
          </svg>
        </div>
        <h2 className="text-lg font-bold text-zinc-100 mb-2">{t("ui.welcomePanelTitle")}</h2>
        <p className="text-sm text-muted mb-6 leading-relaxed">{t("ui.noKey")}</p>
        <button type="button" onClick={() => { requestSettingsPage(multiUserOn ? "space" : "keys"); setSettingsOpen(true) }} className="btn-primary px-5 py-2.5 text-sm">
          {t("ui.configureKeys")}
        </button>
        <div className="grid grid-cols-3 gap-3 mt-8 w-full">
          <div className="feature-card">
            <div className="feature-icon">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="feature-card-title">{t("ui.welcomeFeature1Title")}</span>
              <span className="feature-card-desc">{t("ui.welcomeFeature1Desc")}</span>
            </div>
          </div>
          <div className="feature-card">
            <div className="feature-icon">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><polygon points="9.5 8 15.5 12 9.5 16 9.5 8" fill="currentColor" stroke="none"/></svg>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="feature-card-title">{t("ui.welcomeFeature2Title")}</span>
              <span className="feature-card-desc">{t("ui.welcomeFeature2Desc")}</span>
            </div>
          </div>
          <div className="feature-card">
            <div className="feature-icon">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="feature-card-title">{t("ui.welcomeFeature3Title")}</span>
              <span className="feature-card-desc">{t("ui.welcomeFeature3Desc")}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  )
}
