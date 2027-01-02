import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"

const httpMock = vi.hoisted(() => vi.fn())
vi.mock("@/lib/http", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/http")>(),
  http: (...args: unknown[]) => httpMock(...args),
}))
vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/contexts/TranslationContext")>(),
  useT: () => ({ t: (key: string) => key, lang: "en" }),
}))

import { renderWithCtx } from "@/__tests__/test-utils"
import { PresetWizardBody, PresetWizardModal } from "@/components/PresetWizard"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { consumePresetApply } from "@/lib/community-preset-apply"
import { ApiError } from "@/lib/http"

function Shape() {
  const ed = usePosterEditor()
  return <button data-testid="shape" onClick={() => ed.setEditTargetShape("landscape")}>{ed.editTargetShape}</button>
}

const onClose = vi.fn()
const onCreated = vi.fn()
const setup = () => renderWithCtx(<><Shape /><PresetWizardModal onClose={onClose} onCreated={onCreated} /></>, { tmdbKey: "k" })
const heading = () => within(screen.getByTestId("preset-wizard-modal")).getByRole("heading", { level: 3 }).textContent
const next = () => fireEvent.click(within(screen.getByTestId("preset-wizard-nav")).getAllByRole("button").at(-1)!)
const choose = (yes: boolean) => fireEvent.click(screen.getByRole("button", { name: yes ? "ui.presetWizardYes" : "ui.presetWizardNo" }))
const NAME = "ui.presetWizardNameTitle"

/** Walks to the summary; `on` runs when its question is shown. */
function toSummary(on: Record<string, () => void> = {}) {
  for (let i = 0; i < 40 && heading() !== NAME; i++) {
    on[heading()!]?.()
    next()
  }
  expect(heading()).toBe(NAME)
}
const edit = (key: string) => fireEvent.click(within(screen.getByTestId("preset-wizard-review")).getByText(key))
const typeName = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: NAME }), { target: { value } })

beforeEach(() => {
  consumePresetApply("portrait")
  onClose.mockReset(); onCreated.mockReset(); httpMock.mockReset()
  httpMock.mockResolvedValue({ presets: [] })
})

describe("preset builder flow", () => {
  it("never shows an empty style step when the layout has no styles", () => {
    setup()
    toSummary({ "ui.presetWizardQLayout": () => fireEvent.click(screen.getByTestId("layout-option-fresh")) })
    edit("ui.presetWizardQGenre"); choose(true); next()
    expect(heading()).toBe(NAME)
  })

  it("asks the shared style when genre is turned on from the summary, then returns there", () => {
    setup(); toSummary()
    edit("ui.presetWizardQGenre"); choose(true); next()
    expect(heading()).toBe("ui.presetWizardStyleTitle")
    next()
    expect(heading()).toBe(NAME)
  })

  it("asks the shared style when the ratings question is skipped with genre on", () => {
    setup()
    const seen: string[] = []
    for (let i = 0; i < 40 && heading() !== NAME; i++) {
      seen.push(heading()!)
      if (heading() === "ui.presetWizardQGenre") choose(true)
      next()
    }
    expect(seen[seen.indexOf("ui.presetWizardQRate") + 1]).toBe("ui.presetWizardStyleTitle")
  })

  it("asks layout and style when the ranking is turned on from the summary", () => {
    setup(); toSummary()
    edit("ui.presetWizardQRank"); choose(true); next()
    expect(heading()).toBe("ui.presetWizardQLayout")
    next()
    expect(heading()).toBe("ui.presetWizardStyleTitle")
    next()
    expect(heading()).toBe(NAME)
  })

  it("asks the styles never shown when the layout goes back to Standard", () => {
    setup()
    toSummary({
      "ui.presetWizardQLayout": () => fireEvent.click(screen.getByTestId("layout-option-fresh")),
      "ui.presetWizardQQual": () => choose(true),
    })
    edit("ui.presetWizardQLayout"); fireEvent.click(screen.getByTestId("layout-option-standard")); next()
    expect(heading()).toBe("ui.presetWizardStyleTitle")
    next()
    expect(heading()).toBe(NAME)
  })

  it("switches the editor to portrait so the created preset is applied", async () => {
    setup()
    fireEvent.click(screen.getByTestId("shape"))
    expect(screen.getByTestId("shape").textContent).toBe("landscape")
    toSummary(); typeName("Mine"); next()
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(screen.getByTestId("shape").textContent).toBe("portrait")
    expect(consumePresetApply("portrait")?.name).toBe("Mine")
  })

  it.each([
    ["a taken name", [{ name: "Mine" }], "ui.visualPresetNameExists"],
    ["a full gallery", [{ name: "Other" }], "ui.presetWizardLimit"],
  ])("tells %s apart", async (_label, presets, message) => {
    setup(); toSummary(); typeName("Mine")
    httpMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "POST" ? Promise.reject(new ApiError(409, "conflict")) : Promise.resolve({ presets }))
    next()
    expect(await screen.findByText(message)).toBeTruthy()
    expect(onCreated).not.toHaveBeenCalled()
  })

  it("closes at once when nothing was answered, asks before losing answers", () => {
    setup()
    fireEvent.keyDown(window, { key: "Escape" })
    expect(onClose).toHaveBeenCalledTimes(1)
    onClose.mockReset()

    choose(true)
    fireEvent.keyDown(window, { key: "Escape" })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "ui.settingsContinueEditing" }))
    expect(screen.queryByTestId("preset-wizard-exit")).toBeNull()
    next()
    expect(heading()).toBe("ui.presetWizardQLayout")

    fireEvent.keyDown(window, { key: "Escape" })
    fireEvent.click(screen.getByRole("button", { name: "ui.settingsExitWithoutSaving" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("previews the layout each question changes when only ranked titles use a scene", () => {
    setup()
    const layouts: Record<string, string | null> = {}
    for (let i = 0; i < 40 && heading() !== NAME; i++) {
      const title = heading()!
      if (["ui.presetWizardQRank", "ui.presetWizardQRate", "ui.presetWizardQType"].includes(title)) choose(true)
      if (title === "ui.presetWizardQLayout") fireEvent.click(screen.getByTestId("layout-option-player"))
      const src = screen.getByRole("img", { name: "ui.presetWizardPreviewAlt" }).getAttribute("src")!
      layouts[title] = new URL(src, "http://localhost").searchParams.get("layout")
      next()
    }
    // Blur and type icon exist only on the fallback; ratings are drawn by the scene too.
    expect(layouts["ui.presetWizardQAtmo"]).toBe("standard")
    expect(layouts["ui.presetWizardQType"]).toBe("standard")
    expect(layouts["ui.presetWizardQLayout"]).toBe("player")
    expect(layouts["ui.presetWizardQRate"]).toBe("player")
  })

  it("names the skipped atmosphere instead of a dash", () => {
    setup(); toSummary()
    expect(screen.getByText("ui.presetWizardKeepCurrent")).toBeTruthy()
  })
})

describe("PresetWizardBody in first-run setup", () => {
  it("asks before 'Skip all' drops the answers", () => {
    const onFinished = vi.fn()
    renderWithCtx(<><Shape /><PresetWizardBody mode="setup" onFinished={onFinished} /></>, { tmdbKey: "k" })
    const skipAll = () => fireEvent.click(screen.getByRole("button", { name: "ui.presetWizardSkipAll" }))
    choose(true)
    skipAll()
    expect(onFinished).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "ui.settingsContinueEditing" }))
    skipAll()
    fireEvent.click(screen.getByRole("button", { name: "ui.settingsExitWithoutSaving" }))
    expect(onFinished).toHaveBeenCalledWith(false)
  })
})
