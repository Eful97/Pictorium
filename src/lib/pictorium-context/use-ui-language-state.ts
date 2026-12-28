"use client"

import { useState, useMemo } from "react"
import { createT } from "../i18n"
import { FIRST_VISIT_LANG } from "../first-visit-lang"

/** UI language state: active language, its translator and the picker flag. */
export function useUiLanguageState() {
  const [lang, setLang] = useState(FIRST_VISIT_LANG)
  const t = useMemo(() => createT(lang), [lang])
  const [showLangPicker, setShowLangPicker] = useState(false)
  return { lang, setLang, t, showLangPicker, setShowLangPicker }
}
