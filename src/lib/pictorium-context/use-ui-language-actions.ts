"use client"

import { useEffect, useRef } from "react"
import { setLang as setI18nLang, isDictionaryLoaded } from "../i18n"
import { loadLanguage } from "../i18n-loader"
import { isSupportedUiLang, defaultRegionForLang, uiLangFromBrowser } from "../regions"
import { reconcileUiLang, storeAdoptedUiLang, syncUiLangDefault } from "../save-defaults"
import { SERVER_DEFAULTS_EVENT, type ServerDefaultsEventDetail } from "../useDefaults"
import type { PosterEditorCtx } from "../contexts/PosterEditorContext"

/**
 * UI language lifecycle: the one-time init from storage (dictionary loaded
 * before the commit), the alignment with the language saved in the space and
 * the picker action. The first pick also sets the default chart region, unless
 * the user changed it meanwhile; later picks never touch the country. Only the
 * latest resolved request commits.
 */
export function useUiLanguageActions({ safeGetItem, safeSetItem, setLang, setShowLangPicker, editorCtx }: {
  safeGetItem: (key: string) => string | null
  safeSetItem: (key: string, val: string) => void
  setLang: (lang: string) => void
  setShowLangPicker: (show: boolean) => void
  editorCtx: PosterEditorCtx
}) {
  const langInit = useRef(false)
  // Serialize language commits (init + picker): only the last successfully
  // resolved request applies lang/global/storage/region.
  const langRequestRef = useRef(0)
  // StrictMode runs setup -> cleanup -> setup on mount: the flag must be
  // re-armed by every setup, otherwise the interim cleanup leaves it false
  // and the remounted init load is dropped. No request-nonce bump here: every
  // language continuation already checks this flag first, init runs add their
  // own per-run cancelled flag, and a full remount allocates fresh refs — so
  // falsifying the flag invalidates all pendings on unmount by itself.
  // (Bumping the nonce in a cleanup also trips react-hooks/exhaustive-deps,
  // which flags ref reads inside cleanups as potentially stale values.)
  const langMountedRef = useRef(false)
  useEffect(() => {
    langMountedRef.current = true
    return () => {
      langMountedRef.current = false
    }
  }, [])
  // Live mirror of the editor default region for delayed language commits:
  // their closures capture the render-time editor object, so without this
  // the commit would derive (and overwrite) from a stale region.
  const defaultRegionLiveRef = useRef(editorCtx.defaultRegion)
  defaultRegionLiveRef.current = editorCtx.defaultRegion

  useEffect(() => {
    if (langInit.current) return
    langInit.current = true
    const saved = safeGetItem("preferred_lang")
    // Only supported UI languages (SUPPORTED_UI_LANGS, including chart-less
    // ones like `vi`); a legacy value (zh/ru from the old picker) re-shows
    // the picker.
    // The picker itself speaks the browser language (never persisted: only an
    // explicit pick is saved), in English while that dictionary loads.
    const firstVisit = !saved || !isSupportedUiLang(saved)
    const code = firstVisit ? uiLangFromBrowser(navigator.languages) : saved.toLowerCase()
    if (firstVisit) {
      setShowLangPicker(true)
      if (!isDictionaryLoaded(code)) {
        setLang("en")
        setI18nLang("en")
      }
    }
    // Dictionary ready: commit immediately. Otherwise the dict loads before
    // the commit (no optimistic language with fallback labels).
    if (isDictionaryLoaded(code)) {
      setLang(code)
      setI18nLang(code)
      return
    }
    const id = ++langRequestRef.current
    let cancelled = false
    void loadLanguage(code).then(
      () => {
        if (cancelled || !langMountedRef.current || langRequestRef.current !== id) return
        setLang(code)
        setI18nLang(code)
      },
      () => {
        if (cancelled || !langMountedRef.current || langRequestRef.current !== id) return
        // Keep the active language; re-show the picker so the user can
        // choose/retry instead of sitting on a stale claimed language.
        setShowLangPicker(true)
      },
    )
    return () => {
      // Drop this run's continuations and let a remount (e.g. the second
      // StrictMode setup) retry the init instead of hitting the guard above.
      // No request-nonce bump here: falsifying the mounted flag already
      // invalidates pending requests on unmount.
      cancelled = true
      langInit.current = false
    }
  }, [safeGetItem, setLang, setShowLangPicker])

  // Space defaults loaded: adopt the language saved there (new browser, or
  // changed on another device), or send the one the server never received.
  useEffect(() => {
    const onServerDefaults = (event: Event) => {
      const { lang: serverLang } = (event as CustomEvent<ServerDefaultsEventDetail>).detail
      const pickAtStart = safeGetItem("preferred_lang")
      void (async () => {
        const code = await reconcileUiLang(serverLang)
        const superseded = () => !langMountedRef.current || safeGetItem("preferred_lang") !== pickAtStart
        if (!code || superseded()) return
        const id = ++langRequestRef.current
        if (!isDictionaryLoaded(code)) await loadLanguage(code)
        if (superseded() || langRequestRef.current !== id) return
        setLang(code)
        setI18nLang(code)
        storeAdoptedUiLang(code)
        // First visit on this browser: the space is already set up.
        if (!isSupportedUiLang(pickAtStart)) setShowLangPicker(false)
      })().catch(() => { /* dictionary not loaded: keep the active language, retried at the next load */ })
    }
    window.addEventListener(SERVER_DEFAULTS_EVENT, onServerDefaults)
    return () => window.removeEventListener(SERVER_DEFAULTS_EVENT, onServerDefaults)
  }, [safeGetItem, setLang, setShowLangPicker])

  const pickLang = (l: string) => {
    if (!isSupportedUiLang(l)) return
    const code = l.toLowerCase()
    // Only the very first pick suggests a country: afterwards it is the
    // user's own choice and a language change must leave it alone.
    const firstPick = !isSupportedUiLang(safeGetItem("preferred_lang"))
    // Snapshot the default region at request time: the wizard picks the chart
    // region right after the language while the dictionary is still loading.
    // A manual change in between must survive the delayed commit.
    const requestedRegion = editorCtx.defaultRegion
    const commit = () => {
      setLang(code)
      setI18nLang(code)
      safeSetItem("preferred_lang", code)
      void syncUiLangDefault(code)
      // A manual region change since the request wins over the language
      // default: skip only the region write, lang/global/storage still commit.
      if (!firstPick || defaultRegionLiveRef.current !== requestedRegion) return
      const matchingRegion = defaultRegionForLang(code, requestedRegion)
      if (matchingRegion) {
        editorCtx.setDefaultRegion(matchingRegion)
        editorCtx.setRegion(matchingRegion)
      }
    }
    if (isDictionaryLoaded(code)) {
      // Invalidate pending loads: this latest commit wins.
      langRequestRef.current++
      commit()
      return
    }
    const id = ++langRequestRef.current
    void loadLanguage(code).then(
      () => {
        if (!langMountedRef.current || langRequestRef.current !== id) return
        commit()
      },
      () => {
        // No commit: the active language stays consistent, retry stays possible.
      },
    )
  }
  return { pickLang }
}
