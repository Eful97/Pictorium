import { expect, it } from "vitest"
import { screen } from "@testing-library/react"
import { LanguagePage } from "@/components/settings/GeneralPrefs"
import { AgeCountrySelect } from "@/components/settings/BadgeGalleries"
import { renderWithCtx } from "@/__tests__/test-utils"

it.each([["it", "Germania"], ["en", "Germany"], ["fr", "Allemagne"]])("country menus are in the UI language (%s)", (lang, name) => {
  renderWithCtx(<><LanguagePage /><AgeCountrySelect value="IT" onChange={() => {}} /></>, { lang })
  expect(screen.getAllByRole("option", { name }).length).toBeGreaterThan(0)
  expect(screen.getByRole("option", { name: new RegExp(`${name} \\(DE\\)`) })).toBeTruthy()
})
