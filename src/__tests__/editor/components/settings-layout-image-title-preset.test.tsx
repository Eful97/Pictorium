import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { createElement, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: Record<string, unknown>[]

function openPage(page: "layout" | "image" | "title" | "preset" | "network", setup?: (ctx: PosterEditorCtx) => void) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const panel = () => createElement(SettingsPanel, { setSettingsOpen: () => {}, exportData: () => {}, importData: () => {} })
  let show: (v: boolean) => void = () => {}
  function Host() {
    const [open, setOpen] = useState(false)
    show = setOpen
    return open ? panel() : null
  }
  renderWithCtx(createElement("div", null, createElement(Probe), createElement(Host)))
  if (setup) act(() => setup(ctx as unknown as PosterEditorCtx))
  act(() => show(true))
  fireEvent.click(screen.getByTestId(`settings-page-${page}`))
}

async function save() {
  fireEvent.click(screen.getByTestId("settings-save"))
  await waitFor(() => expect(puts).toHaveLength(1))
  return puts[0]
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
const flip = (name: string) => fireEvent.click(screen.getByRole("switch", { name }))

beforeEach(() => {
  localStorage.clear()
  puts = []
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
    const ok = String(url).includes("/api/defaults")
    if (init?.method === "PUT" && ok) puts.push(JSON.parse(init.body as string))
    return { ok, status: ok ? 200 : 404, headers: { get: () => null }, json: async () => (String(url).includes("presets") ? { presets: [] } : {}) }
  }))
})

const standard = (ctx: PosterEditorCtx) => {
  ctx.setDefaultPosterLayout("standard")
  ctx.setDefaultPosterLayoutOthers("standard")
}

const land = (body: Record<string, unknown>) => (body.landscape ?? {}) as Record<string, unknown>
const landscape = () => fireEvent.click(screen.getByTestId("format-target-landscape"))
const type = (name: string, value: string) => {
  const field = screen.getByRole("textbox", { name })
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

describe("redesigned page: layout", () => {
  it("one grid sets the ranked titles first, then the others, and Card is only for the first", async () => {
    openPage("layout", standard)
    fireEvent.click(screen.getByTestId("layout-option-card"))
    press("ui.posterLayoutSkinBlack")
    fireEvent.click(screen.getByTestId("layout-other-titles"))
    expect(screen.queryByTestId("layout-option-card")).toBeNull()
    fireEvent.click(screen.getByTestId("layout-option-arco"))
    expect(await save()).toMatchObject({ posterLayout: "nuvio", posterLayoutOthers: "arco" })
  })

  it("common rules and delivery shape are saved", async () => {
    openPage("layout", standard)
    press("Oswald")
    press("ui.badgeOverflowHide")
    flip("ui.uppercaseTop")
    fireEvent.click(screen.getAllByRole("button", { name: "ui.posterShapeLandscape" }).at(-1)!)
    expect(await save()).toMatchObject({ badgeFont: "oswald", badgeOverflow: "hide", uppercaseTop: true, posterShape: "landscape" })
  })

  it("the horizontal format keeps its own layout", async () => {
    openPage("layout", standard)
    landscape()
    fireEvent.click(screen.getByTestId("layout-option-vinile"))
    const body = await save()
    expect(land(body).posterLayout).toBe("vinile")
    expect(body.posterLayout ?? "standard").toBe("standard")
  })
})

describe("redesigned page: image", () => {
  it("a ready band, one number by hand and the top shade are saved", async () => {
    openPage("image")
    fireEvent.click(screen.getByTestId("band-color"))
    type("ui.height", "60")
    type("ui.topShade", "10")
    expect(screen.getByTestId("band-color").getAttribute("aria-pressed")).toBe("false")
    expect(await save()).toMatchObject({ gradientHeight: 60, tintStrength: 75, topShade: 10 })
  })

  it("the band goes off and comes back with a ready one", async () => {
    openPage("image")
    fireEvent.click(screen.getByTestId("band-off"))
    expect(screen.queryByRole("textbox", { name: "ui.height" })).toBeNull()
    fireEvent.click(screen.getByTestId("band-black"))
    expect(screen.getByRole("textbox", { name: "ui.height" })).toBeTruthy()
    fireEvent.click(screen.getByTestId("band-off"))
    expect(await save()).toMatchObject({ blurEnabled: false })
  })

  it("the current band can be kept as a preset and deleted", () => {
    openPage("image")
    type("ui.height", "61")
    press("ui.gradientPresetAdd")
    fireEvent.change(screen.getByRole("textbox", { name: "ui.gradientPresetName" }), { target: { value: "Mio" } })
    fireEvent.submit(screen.getByRole("textbox", { name: "ui.gradientPresetName" }))
    expect(screen.getByRole("button", { name: "Mio" }).getAttribute("aria-pressed")).toBe("true")
    press("ui.gradientPresetDelete")
    expect(screen.queryByRole("button", { name: "Mio" })).toBeNull()
  })

  it("the horizontal format does not touch the vertical one", async () => {
    openPage("image")
    landscape()
    type("ui.darkness", "77")
    const body = await save()
    expect(land(body).blurDarkness).toBe(77)
    expect(body.blurDarkness).not.toBe(77)
  })
})

describe("redesigned page: title", () => {
  it("switches, position and size are saved; reset goes back to automatic", async () => {
    openPage("title", standard)
    flip("ui.logoShadow")
    press("ui.anchorTC")
    type("ui.scale", "40")
    expect(screen.queryByText("ui.settingsLogoAuto")).toBeNull()
    press("ui.reset: ui.scale")
    expect(screen.getByText("ui.settingsLogoAuto")).toBeTruthy()
    type("ui.scale", "55")
    const body = await save()
    expect(body).toMatchObject({ logoAnchor: "tc", logoScale: 55 })
    expect(typeof body.logoShadow).toBe("boolean")
  })

  it("a layout with its own look says why there is no position", () => {
    openPage("title", (ctx) => {
      ctx.setDefaultPosterLayout("arco")
      ctx.setDefaultPosterLayoutOthers("arco")
    })
    expect(screen.queryByRole("button", { name: "ui.anchorTC" })).toBeNull()
    expect(screen.getByText("ui.layoutFixedAll")).toBeTruthy()
  })
})

describe("redesigned page: network position", () => {
  it("choosing a position ties a logo fixed by hand to the title again", async () => {
    openPage("network", (ctx) => {
      standard(ctx)
      ctx.setDefaultNetworkLogo(true)
      ctx.setDefaultNetworkLogoFollowTitle(false)
      ctx.setDefaultNetworkLogoOffsetX(300)
    })
    expect(screen.queryByRole("switch", { name: "ui.followTitleLogo" })).toBeNull()
    press("ui.anchorAboveLogo")
    expect(await save()).toMatchObject({ networkLogoFollowTitle: true, networkLogoPosition: "above", networkLogoOffsetX: 0 })
  })
})

describe("redesigned page: presets", () => {
  const mine = { id: "p1", name: "Mio", shape: "portrait", values: {} as Record<string, unknown> }
  const withPresets = () => {
    const base = globalThis.fetch
    vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: RequestInit) =>
      String(url).includes("/api/defaults/presets?shape=portrait")
        ? { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ presets: [mine] }), json: async () => ({ presets: [mine] }) }
        : base(url as string, init)))
  }

  it("shows six ready looks, all of them on request, and applies one", async () => {
    openPage("preset")
    expect(screen.getAllByTestId(/^ready-preset-/)).toHaveLength(6)
    fireEvent.click(screen.getByTestId("presets-show-all"))
    expect(screen.getAllByTestId(/^ready-preset-/).length).toBeGreaterThan(20)
    fireEvent.click(screen.getByTestId("ready-preset-cinema"))
    expect(screen.getByTestId("ready-preset-cinema").getAttribute("aria-pressed")).toBe("true")
    // Back to six, with the one in use among them.
    fireEvent.click(screen.getByTestId("presets-show-all"))
    expect(screen.getAllByTestId(/^ready-preset-/)).toHaveLength(6)
    expect(screen.getByTestId("ready-preset-cinema")).toBeTruthy()
    // The list of the parts names it, until something of it changes.
    expect(screen.getByTestId("settings-page-preset").textContent).not.toContain("ui.settingsCustom")
    fireEvent.click(screen.getByTestId("settings-page-image"))
    type("ui.height", "88")
    expect(screen.getByTestId("settings-page-preset").textContent).toContain("ui.settingsCustom")
  })

  it("own presets: actions on request, delete waits for Save", async () => {
    mine.values = (await import("@/lib/ready-visual-presets")).READY_PRESET_ENTRIES[1].desired(true) as unknown as Record<string, unknown>
    withPresets()
    openPage("preset")
    await screen.findByText("Mio")
    expect(screen.queryByRole("button", { name: "ui.delete" })).toBeNull()
    press("ui.settingsActionsFor")
    expect(screen.getByRole("button", { name: "ui.presetFileExportOne" })).toBeTruthy()
    press("ui.delete")
    expect(screen.queryByText("Mio")).toBeNull()
    expect(screen.getByTestId("settings-save")).toHaveProperty("disabled", false)
  })
})
