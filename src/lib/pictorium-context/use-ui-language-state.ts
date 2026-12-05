"use client"

import { useState, useMemo } from "react"
import { createT } from "../i18n"

/** UI language state: active language, its translator and the picker flag. */
export function useUiLanguageState() {
  const [lang, setLang] = useState("it")
  const t = useMemo(() => createT(lang), [lang])
  const [showLangPicker, setShowLangPicker] = useState(false)
  return { lang, setLang, t, showLangPicker, setShowLangPicker }
}
