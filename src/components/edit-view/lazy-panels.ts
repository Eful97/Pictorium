"use client"

import dynamic from "next/dynamic"

// The home page needs none of these panels: they load on their own, so the
// home content does not wait for the editor code. (Tests get the plain
// components instead, see src/__tests__/setup.ts.)
const load = () => import("./editor-panels")

export const PerTitleBadgeEditor = dynamic(() => load().then((m) => m.PerTitleBadgeEditor), { ssr: false })
export const AssetsPanel = dynamic(() => load().then((m) => m.AssetsPanel), { ssr: false })
export const CustomizePanel = dynamic(() => load().then((m) => m.CustomizePanel), { ssr: false })
export const EditorShell = dynamic(() => load().then((m) => m.EditorShell), { ssr: false })
export const PreviewPanel = dynamic(() => load().then((m) => m.PreviewPanel), { ssr: false })

/** Fetches the panels ahead of time, so opening a title does not wait. */
export function preloadEditorPanels(): void {
  load().catch(() => { /* retried when a title opens */ })
}
