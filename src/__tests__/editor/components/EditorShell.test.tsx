import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import EditView from "@/components/EditView"
import { renderWithCtx } from "@/__tests__/test-utils"
import { t } from "@/lib/i18n"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { GRADIENT_PRESET_COLOR, GRADIENT_PRESET_NERO } from "@/lib/gradient-presets"
import type { Mapping, SearchResult } from "@/lib/types"
import { separateBadgeScaleToUI, uiToSeparateBadgeScale } from "@/lib/badge-styles"

// The shipped mark pack is empty: one test adds a mark to show the chosen marks.
const packMarks = vi.hoisted(() => [] as string[])
vi.mock("@/lib/quality-badge-pack", async (original) => ({ ...(await original<object>()), PACK_MARK_IDS: packMarks }))

const movie: SearchResult = { id: 550, media_type: "movie", title: "Fight Club", name: "", poster_path: "/fc.jpg", release_date: "1999-10-15" }
const series: SearchResult = { ...movie, id: 1396, media_type: "tv", title: "", name: "Breaking Bad" }
const previewPoster = { file_path: "/clean.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 }
const mapping = {
  tmdbId: 550, mediaType: "movie", title: "Fight Club", posterPath: "/fc.jpg", logoPath: null, originalPosterPath: null,
  language: null, updatedAt: "2026-01-01", posterShape: "poster", customPlot: "Mia trama",
} as Mapping

const open = (ctx?: Parameters<typeof renderWithCtx>[1]) => renderWithCtx(<EditView />, { selected: movie, previewPoster, ...ctx })
const crumb = () => document.querySelector<HTMLElement>(".ed-crumb")!
const tool = (id: string) => screen.getByTestId(`editor-tool-${id}`)

describe("new editor structure (trial switch)", () => {
  // Picking a logo asks the screen width, which jsdom does not answer.
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  beforeEach(() => localStorage.setItem("pictorium_editor_preview", "1"))
  afterEach(() => localStorage.removeItem("pictorium_editor_preview"))

  it("stays off by default", () => {
    localStorage.removeItem("pictorium_editor_preview")
    const { container } = open()
    expect(screen.queryByTestId("editor-shell")).toBeNull()
    expect(container.querySelector(".editor-workspace")).toBeInTheDocument()
  })

  it("replaces the current editor and can be left", async () => {
    const { container } = open()
    expect(screen.getByTestId("editor-shell")).toBeInTheDocument()
    expect(container.querySelector(".editor-workspace")).toBeNull()
    await userEvent.click(screen.getByTitle("ui.details"))
    await userEvent.click(screen.getByText("Torna all'editor di prima"))
    expect(container.querySelector(".editor-workspace")).toBeInTheDocument()
    expect(localStorage.getItem("pictorium_editor_preview")).toBeNull()
  })

  it("keeps every control of today reachable", async () => {
    open()
    const shell = screen.getByTestId("editor-shell")
    // Layout: only the look of the badges, with no tabs around it.
    expect(tool("layout")).toHaveAttribute("aria-current", "page")
    expect(within(shell).getByTestId("layout-picker")).toBeVisible()
    expect(within(shell).queryByTestId("badge-sections")).toBeNull()
    await userEvent.click(tool("badges"))
    // Every part opens a page of its own, none of them the old panels.
    for (const part of ["ratings", "quality", "network", "colors"]) {
      await userEvent.click(screen.getByTestId(`editor-badge-${part}`))
      expect(within(shell).queryByTestId(/^badge-family-/)).toBeNull()
      expect(screen.queryAllByRole("switch", { name: t("ui.networkLogo") })).toHaveLength(part === "network" ? 1 : 0)
      await userEvent.click(crumb())
      expect(screen.getByTestId(`editor-badge-${part}`)).toHaveFocus()
    }
    await userEvent.click(tool("plot"))
    expect(within(shell).getByRole("textbox")).toBeInTheDocument()
  })

  it("offers the seasons for series only", () => {
    const { unmount } = open()
    expect(screen.queryByTestId("editor-tool-seasons")).toBeNull()
    unmount()
    open({ selected: series })
    expect(tool("seasons")).toBeInTheDocument()
  })

  it("lands on the seasons when the title comes from the orderings", async () => {
    open({ selected: series, sourceView: "orderings" })
    await waitFor(() => expect(tool("seasons")).toHaveAttribute("aria-current", "page"))
  })

  it("keeps order and thumbnails in one tool, also for a title opened from the thumbnails", async () => {
    open({ selected: series, sourceView: "thumbnails" })
    await waitFor(() => expect(tool("seasons")).toHaveAttribute("aria-current", "page"))
    expect(tool("seasons")).toHaveTextContent(t("ui.orderingAndThumbnails"))
    expect(screen.getByRole("radiogroup", { name: "ui.epOrderTitle" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "ui.episodeThumbnails" })).toBeInTheDocument()
  })

  it("has nothing to remove for a title never saved", () => {
    open()
    expect(screen.queryByRole("button", { name: "ui.remove" })).toBeNull()
  })

  it("saves, reports a failure and offers to retry", async () => {
    const saveConfig = vi.fn().mockResolvedValue(false)
    open({ saveConfig })
    await userEvent.click(screen.getByTestId("editor-save"))
    await waitFor(() => expect(screen.getByTestId("editor-save")).toHaveTextContent(t("ui.retry")))
    saveConfig.mockResolvedValue(true)
    await userEvent.click(screen.getByTestId("editor-save"))
    await waitFor(() => expect(screen.getByTestId("editor-save")).toHaveTextContent("ui.save"))
    expect(saveConfig).toHaveBeenCalledTimes(2)
  })

  it("saves only the poster from the bar, and removes only after a confirmation", async () => {
    const saveCoverOnly = vi.fn().mockResolvedValue(true)
    const removeMapping = vi.fn().mockResolvedValue(undefined)
    open({ saveCoverOnly, removeMapping, mappingsMap: new Map([["movie:550", mapping]]) })
    await userEvent.click(screen.getByRole("button", { name: "ui.saveCoverOnly" }))
    expect(saveCoverOnly).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByRole("button", { name: "ui.remove" }))
    expect(removeMapping).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole("dialog")).getByText("ui.delete"))
    expect(removeMapping).toHaveBeenCalledOnce()
  })

  it("starts over from the last save, for both shapes, only after a confirmation", async () => {
    const reopenTitle = vi.fn()
    const ref = {} as { ed: PosterEditorCtx }
    function Probe() { ref.ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, reopenTitle })
    act(() => ref.ed.setGenreBadgeScale(150))
    await userEvent.click(screen.getByRole("button", { name: "ui.posterShapeLandscape" }))
    await userEvent.click(tool("plot"))
    await userEvent.type(screen.getByRole("textbox"), "bozza")
    await userEvent.click(screen.getByTestId("editor-start-over"))
    await userEvent.click(within(screen.getByRole("dialog")).getByText("ui.cancelAction"))
    expect(reopenTitle).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox")).toHaveValue("bozza")
    await userEvent.click(screen.getByTestId("editor-start-over"))
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ui.startOver" }))
    expect(reopenTitle).toHaveBeenCalledOnce()
    expect(tool("plot")).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("textbox")).toHaveValue("")
    // The draft kept for the other shape is gone too.
    await userEvent.click(screen.getByRole("button", { name: "ui.posterShapePortrait" }))
    expect(ref.ed.genreBadgeScale).toBe(100)
  })

  it("shows the image alone until the poster changes", async () => {
    const at = (previewUrl: string) => ({ selected: movie, previewPoster, previewUrl })
    open(at("/api/poster/a"))
    const button = screen.getByTestId("editor-original")
    expect(document.querySelector(".ed-original")).toBeNull()
    await userEvent.click(button)
    expect(button).toHaveAttribute("aria-pressed", "true")
    expect(document.querySelector(".ed-original")).toHaveAttribute("src", expect.stringContaining("/w780/clean.jpg"))
    await userEvent.click(button)
    expect(document.querySelector(".ed-original")).toBeNull()
    await userEvent.click(button)
    // Nothing chosen for the horizontal shape: no image to show.
    await userEvent.click(screen.getByRole("button", { name: "ui.posterShapeLandscape" }))
    expect(document.querySelector(".ed-original")).toBeNull()
    expect(button).toBeDisabled()
  })

  it("leaves at once, without asking", async () => {
    const setSelected = vi.fn()
    open({ setSelected })
    await userEvent.click(screen.getByRole("button", { name: t("ui.back") }))
    expect(setSelected).toHaveBeenCalledWith(null)
  })

  it("offers layout, font and seasonal frame once, and no badge controls", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster })
    const shell = screen.getByTestId("editor-shell")
    expect(within(shell).getAllByTestId("layout-picker")).toHaveLength(1)
    expect(screen.queryByTestId("seasonal-frame-selector")).toBeNull()
    expect(screen.queryByTestId("badge-family-common")).toBeNull()

    await userEvent.click(screen.getByRole("button", { name: "Oswald" }))
    expect(ed.badgeFont).toBe("oswald")
    await userEvent.click(screen.getByRole("button", { name: t("ui.seasonalFrameChristmas") }))
    expect(ed.seasonalTheme).toBe("christmas")
    await userEvent.click(screen.getByRole("button", { name: t("ui.seasonalFrameAutomatic") }))
    expect(ed.seasonalTheme).toBeNull()

    // A layout with a look of its own covers the title with and without a rank; the font goes away.
    await userEvent.click(screen.getByTestId("layout-option-arco"))
    expect([ed.posterLayout, ed.posterLayoutOthers]).toEqual(["arco", "arco"])
    expect(screen.queryByRole("button", { name: "Oswald" })).toBeNull()
    expect(screen.getByTestId("layout-fixed-hint")).toBeVisible()
    await userEvent.click(screen.getByTestId("layout-option-card"))
    await userEvent.click(screen.getByTestId("layout-skin-nuvio"))
    expect([ed.posterLayout, ed.posterLayoutOthers]).toEqual(["nuvio", "standard"])
  })

  it("opens the presets as a page and comes back to the same row", async () => {
    open()
    expect(screen.queryByTestId("per-title-preset-carousel")).toBeNull()
    await userEvent.click(screen.getByTestId("editor-presets-open"))
    expect(screen.getByTestId("per-title-preset-carousel")).toBeVisible()
    expect(screen.queryByTestId("per-title-preset-toggle")).toBeNull()
    expect(screen.getAllByTestId("per-title-go-global")).toHaveLength(1)
    expect(screen.queryByTestId("layout-picker")).toBeNull()
    const back = within(screen.getByRole("region", { name: t("ui.layoutSection") })).getByRole("button", { name: t("ui.layoutSection") })
    expect(back).toHaveFocus()
    await userEvent.click(back)
    expect(screen.getByTestId("editor-presets-open")).toHaveFocus()
  })

  it("puts the pictures first and folds the rest, once", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, posters: [previewPoster, { ...previewPoster, file_path: "/two.jpg" }, { ...previewPoster, file_path: "/en.jpg", iso_639_1: "en" }] })
    // Mounted behind the other tools too: it picks the best image of a title never saved.
    expect(screen.getByTestId("editor-band")).not.toBeVisible()
    await userEvent.click(tool("image"))
    const band = screen.getByTestId("editor-band")
    expect(band).toBeVisible()
    expect(screen.queryByRole("button", { name: t("ui.transform") })).toBeNull()
    for (const id of ["editor-poster-url", "editor-poster-rotation"]) expect(screen.getAllByTestId(id)).toHaveLength(1)
    const tile = document.querySelector(".ed-panel .poster-tile")!
    expect(tile.compareDocumentPosition(screen.getByTestId("editor-poster-url")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await userEvent.click(within(band).getByTestId("band-off"))
    expect(ed.blurEnabled).toBe(false)
    expect(screen.queryByTestId("editor-band-details")).toBeNull()
    await userEvent.click(within(band).getByTestId("band-color"))
    expect([ed.blurEnabled, ed.blurIntensity]).toEqual([true, GRADIENT_PRESET_COLOR.blurIntensity])
    expect(ed.landscapeBlur.blurIntensity).not.toBeNaN()

    // Blur and top shade live here only.
    await userEvent.click(tool("layout"))
    expect(screen.queryByRole("switch", { name: t("ui.blurSection") })).toBeNull()
  })

  it("writes the landscape band apart from the portrait one", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster })
    const before = ed.blurDarkness
    act(() => ed.setPosterShape("landscape"))
    await userEvent.click(tool("image"))
    await userEvent.click(screen.getByTestId("band-black"))
    expect(ed.landscapeBlur.blurDarkness).toBe(GRADIENT_PRESET_NERO.blurDarkness)
    expect(ed.blurDarkness).toBe(before)
  })

  it("goes home from the logo", async () => {
    const goHome = vi.fn()
    open({ goHome })
    await userEvent.click(screen.getByRole("button", { name: t("ui.homeBtn") }))
    expect(goHome).toHaveBeenCalledOnce()
  })

  const logo = { file_path: "/logo.png", iso_639_1: "en", vote_average: 5, width: 800, height: 300 }

  it("title page: logos first, written title and position once", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    const selectLogo = vi.fn()
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, logos: [logo], selectedLogo: logo, selectLogo })
    await userEvent.click(tool("title"))
    const tile = document.querySelector('.ed-panel img[src*="logo.png"]')!.closest("button")!
    expect(tile).toHaveClass("poster-tile-active")
    for (const id of ["editor-title-text", "editor-title-url", "editor-title-placement"]) {
      expect(tile.compareDocumentPosition(screen.getByTestId(id)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const place = within(screen.getByTestId("editor-title-placement"))
    act(() => ed.setLogoOffsetX(12))
    await userEvent.click(place.getByRole("button", { name: t("ui.anchorTL") }))
    expect([ed.logoAnchor, ed.logoOffsetX]).toEqual(["tl", 0])

    // Written text wins over the logo; picking a logo takes its place.
    await userEvent.click(screen.getByTestId("editor-title-text").querySelector("summary")!)
    await userEvent.type(screen.getByLabelText("ui.textLogo", { selector: "input" }), "Ciao")
    expect(ed.logoText).toBe("Ciao")
    expect(tile).not.toHaveClass("poster-tile-active")
    expect(screen.getByTestId("editor-title-placement")).toBeInTheDocument()
    await userEvent.click(tile)
    expect(ed.logoText).toBe("")
    expect(selectLogo).toHaveBeenCalledOnce()

    // The badge pages no longer repeat the title.
    await userEvent.click(tool("badges"))
    await userEvent.click(screen.getByTestId("editor-badge-quality"))
    expect(screen.queryByTestId("logo-anchor-group")).toBeNull()
  })

  it("quality page: the marks go side by side on this shape only", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster })
    act(() => ed.setBadgeQuality(true))
    await userEvent.click(tool("badges"))
    await userEvent.click(screen.getByTestId("editor-badge-quality"))
    await userEvent.click(screen.getByRole("button", { name: t("ui.qualityGroupLayoutRow") }))
    expect(ed.qualityGroupLayout).toBe("row")
    expect(ed.defaultQualityGroupLayout).toBe("stacked")
    await userEvent.click(screen.getByRole("button", { name: t("ui.posterShapeLandscape") }))
    expect(ed.qualityGroupLayout).toBe("stacked")
    await userEvent.click(screen.getByRole("button", { name: t("ui.posterShapePortrait") }))
    expect(ed.qualityGroupLayout).toBe("row")
  })

  it("title page: no title takes the logo away with today's action", async () => {
    const removeLogo = vi.fn().mockResolvedValue(undefined)
    open({ logos: [logo], selectedLogo: logo, removeLogo })
    await userEvent.click(tool("title"))
    await userEvent.click(screen.getByRole("switch", { name: t("ui.withoutTitle") }))
    expect(removeLogo).toHaveBeenCalledOnce()
  })

  it("title page: a frame holds the title until it is removed", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, logos: [logo], selectedLogo: logo })
    await userEvent.click(tool("title"))
    act(() => ed.setFrame("logo", "10,10,60,20"))
    await userEvent.click(screen.getByRole("button", { name: t("ui.badgeFrameRemoveForTitle") }))
    expect(ed.logoFrame).toBe("0")
    expect(screen.getByRole("button", { name: t("ui.anchorTL") })).toBeInTheDocument()
  })

  function openBadge(part: string, ctx?: Parameters<typeof renderWithCtx>[1]) {
    const ref = {} as { ed: PosterEditorCtx }
    function Probe() { ref.ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, ...ctx })
    act(() => { ref.ed.setRankingBadges(true); ref.ed.setGlobalBadges(true) })
    return userEvent.click(tool("badges")).then(() => userEvent.click(screen.getByTestId(`editor-badge-${part}`))).then(() => ref)
  }

  it("lists what each badge shows now", async () => {
    let ed!: PosterEditorCtx
    function Probe() { ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, trendRank: 2 })
    act(() => { ed.setRankingBadges(true); ed.setGlobalBadges(false) })
    await userEvent.click(tool("badges"))
    expect(screen.getByTestId("editor-badge-ranking")).toHaveTextContent("#2")
    expect(screen.getByTestId("editor-badge-genre")).toHaveTextContent(t("ui.settingsOff"))
    act(() => { ed.setGlobalBadges(true); ed.setBadgeGenre(false); ed.setBadgeYear(false); ed.setBadgeRating(false) })
    expect(screen.getByTestId("editor-badge-genre")).toHaveTextContent(t("ui.settingsOff"))
    act(() => { ed.setRankingBadges(false); ed.setCustomBadge("Mio") })
    expect(screen.getByTestId("editor-badge-ranking")).toHaveTextContent(t("ui.settingsOff"))
    act(() => ed.setRankingBadges(true))
    expect(screen.getByTestId("editor-badge-labels")).toHaveTextContent("Mio")
  })

  it("ranking: look, place and size; the label keeps its own look", async () => {
    const ref = await openBadge("ranking")
    act(() => { ref.ed.setExtraBadgeStyle(null); ref.ed.setTopBadgeOffsetX(12) })
    await userEvent.click(screen.getByTestId("style-family-number"))
    expect([ref.ed.rankingBadgeStyle, ref.ed.ribbonEnabled]).toEqual(["number", true])
    expect(ref.ed.extraBadgeStyle).not.toBeNull()
    await userEvent.click(within(screen.getByTestId("editor-badge-placement")).getByRole("button", { name: t("ui.anchorTR") }))
    expect([ref.ed.topBadgeAnchor, ref.ed.topBadgeOffsetX]).toEqual(["tr", 0])
    await userEvent.click(screen.getByRole("switch", { name: t("ui.topBadge") }))
    expect(ref.ed.rankingBadges).toBe(false)
    expect(screen.queryByTestId("editor-badge-placement")).toBeNull()
  })

  it("labels: text by hand, style and awards", async () => {
    const ref = await openBadge("labels")
    await userEvent.selectOptions(screen.getByRole("combobox", { name: t("ui.styleGroupText") }), "__custom__")
    await userEvent.type(screen.getByPlaceholderText("ui.customBadgePlaceholder"), "Da vedere{Enter}")
    expect(ref.ed.customBadge).toBe("Da vedere")
    await userEvent.click(screen.getByRole("button", { name: t("ui.awardModeLaurel") }))
    expect(ref.ed.awardBadgeStyle).toBe("laurel")
    await userEvent.click(within(screen.getByTestId("editor-badge-placement")).getByRole("button", { name: t("ui.anchorTL") }))
    expect(ref.ed.extraBadgeAnchor).toBe("tl")
  })

  it("genre: what to show, and a frame that holds it until it is removed", async () => {
    const ref = await openBadge("genre")
    const year = ref.ed.badgeYear
    await userEvent.click(screen.getByRole("button", { name: t("ui.badgeYear") }))
    expect(ref.ed.badgeYear).toBe(!year)
    act(() => { ref.ed.setBadgeStyle("pill"); ref.ed.setFrame("genre", "10,70,60,20") })
    await userEvent.click(screen.getByRole("button", { name: t("ui.badgeFrameRemoveForTitle") }))
    expect(ref.ed.genreFrame).toBe("0")
    // The bar does not exist on a landscape poster.
    expect(screen.getByTestId("style-family-bar")).toBeInTheDocument()
    act(() => ref.ed.setPosterShape("landscape"))
    expect(screen.queryByTestId("style-variant-bar") ?? screen.queryByTestId("style-family-bar")).toBeNull()
  })

  it("a layout with a look of its own sends to the layouts", async () => {
    const ref = await openBadge("genre")
    act(() => { ref.ed.setPosterLayout("arco"); ref.ed.setPosterLayoutOthers("arco") })
    expect(screen.queryByTestId("editor-badge-placement")).toBeNull()
    await userEvent.click(within(screen.getByTestId("style-fixed")).getByRole("button"))
    expect(tool("layout")).toHaveAttribute("aria-current", "page")
  })

  const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed")

  it("rating: one source always stays on, and the order of picking is kept", async () => {
    const ref = await openBadge("ratings")
    act(() => { ref.ed.setBadgeRating(true); ref.ed.setRatingSources(["tmdb"]) })
    await userEvent.click(screen.getByRole("button", { name: t("ui.source_tmdb") }))
    expect(ref.ed.ratingSources).toEqual(["tmdb"])
    await userEvent.click(screen.getByRole("button", { name: t("ui.source_imdb") }))
    expect(ref.ed.ratingSources).toEqual(["tmdb", "imdb"])
    await userEvent.click(screen.getByRole("button", { name: t("ui.sourcesImdbOnly") }))
    expect(ref.ed.ratingSources).toEqual(["imdb"])
    await userEvent.click(screen.getByRole("button", { name: t("ui.enableAll") }))
    expect(ref.ed.ratingSources!.length).toBeGreaterThan(2)
  })

  const voteSwitch = () => screen.getByRole("switch", { name: t("ui.badgeRating") })
  const rowFlags = (ed: PosterEditorCtx) => [ed.globalBadges, ed.badgeGenre, ed.badgeYear, ed.badgeRating]

  it("rating: the switch of the part turns only the vote off, custom ratings stay", async () => {
    const ref = await openBadge("ratings")
    act(() => { ref.ed.setGlobalBadges(true); ref.ed.setBadgeGenre(true); ref.ed.setBadgeYear(true); ref.ed.setBadgeRating(true); ref.ed.setSeparateRatings(true) })
    const sources = ref.ed.ratingSources
    await userEvent.click(voteSwitch())
    expect(rowFlags(ref.ed)).toEqual([true, true, true, false])
    expect(ref.ed.separateRatings).toBe(true)
    expect(ref.ed.ratingSources).toEqual(sources)
    expect(voteSwitch()).toHaveAttribute("aria-checked", "false")
    expect(screen.getByRole("note")).toHaveTextContent(t("ui.settingsTurnOn"))
    const custom = ref.ed.customRatings
    await userEvent.click(screen.getByRole("switch", { name: t("ui.customRatings") }))
    expect(ref.ed.customRatings).toBe(!custom)
    await userEvent.click(voteSwitch())
    expect(rowFlags(ref.ed)).toEqual([true, true, true, true])
  })

  it("rating: turning the vote on with the row off leaves genre and year off the poster", async () => {
    const ref = await openBadge("ratings")
    act(() => { ref.ed.setGlobalBadges(false); ref.ed.setBadgeGenre(true); ref.ed.setBadgeYear(true); ref.ed.setBadgeRating(true) })
    expect(voteSwitch()).toHaveAttribute("aria-checked", "false")
    await userEvent.click(voteSwitch())
    expect(rowFlags(ref.ed)).toEqual([true, false, false, true])
  })

  it("rating: separate size is shown converted, and a frame holds only the moves it takes", async () => {
    const ref = await openBadge("ratings")
    act(() => { ref.ed.setBadgeRating(true); ref.ed.setSeparateRatings(true); ref.ed.setSeparateRatingsStyle("column") })
    const place = () => within(screen.getByTestId("editor-badge-placement"))
    const size = () => place().getByRole("textbox", { name: t("ui.scale") })
    expect(size()).toHaveValue(String(separateBadgeScaleToUI(ref.ed.separateBadgeScale)))
    await userEvent.clear(size())
    await userEvent.type(size(), "120{Enter}")
    expect(ref.ed.separateBadgeScale).toBe(uiToSeparateBadgeScale(120))
    act(() => ref.ed.setFrame("separate", "10,10,20,60"))
    expect(screen.queryByRole("button", { name: t("ui.anchorTL") })).toBeNull()
    await userEvent.click(place().getByRole("button", { name: t("ui.settingsPrecise") }))
    expect(place().getByRole("textbox", { name: t("ui.settingsMoveX") })).toBeDisabled()
    expect(place().getByRole("textbox", { name: t("ui.settingsMoveY") })).toBeEnabled()
    expect(size()).toBeEnabled()
    await userEvent.click(place().getByRole("button", { name: t("ui.badgeFrameRemoveForTitle") }))
    expect(ref.ed.separateFrame).toBe("0")
    expect(place().getByRole("button", { name: t("ui.anchorTL") })).toBeInTheDocument()
  })

  it("quality: chosen marks go back to automatic, and position leaves the offsets", async () => {
    packMarks.push("pack-test")
    try {
      const ref = await openBadge("quality")
      act(() => { ref.ed.setBadgeQuality(true); ref.ed.setVideoFormats(["dv"]); ref.ed.setQualityBadgeOffsetX(9) })
      await userEvent.click(screen.getByTitle(t("ui.resetAuto")))
      expect(ref.ed.videoFormats).toBeNull()
      await userEvent.click(screen.getByRole("button", { name: t("ui.anchorTL") }))
      expect([ref.ed.qualityAnchor, ref.ed.qualityBadgeOffsetX]).toEqual(["tl", 9])
    } finally {
      packMarks.length = 0
    }
  })

  it("quality: age has its own switch, and a frame can be removed with size still free", async () => {
    const ref = await openBadge("quality")
    act(() => { ref.ed.setBadgeQuality(true); ref.ed.setAgeBadge(false) })
    await userEvent.click(screen.getByRole("switch", { name: t("ui.ageBadge") }))
    expect([ref.ed.ageBadge, ref.ed.badgeQuality]).toEqual([true, true])
    expect(screen.getByRole("combobox", { name: t("ui.ageBadgeCountry") })).toBeInTheDocument()
    act(() => ref.ed.setFrame("quality", "70,10,20,20"))
    expect(screen.queryByRole("button", { name: t("ui.anchorTL") })).toBeNull()
    expect(screen.getByRole("textbox", { name: t("ui.scale") })).toBeEnabled()
    await userEvent.click(screen.getByRole("button", { name: t("ui.badgeFrameRemoveForTitle") }))
    expect(ref.ed.qualityFrame).toBe("0")
  })

  it("network: choosing a position ties it to the title again, size stays editable under a frame", async () => {
    const ref = await openBadge("network")
    await userEvent.click(screen.getByRole("switch", { name: t("ui.networkLogo") }))
    if (!ref.ed.networkLogo) await userEvent.click(screen.getByRole("switch", { name: t("ui.networkLogo") }))
    expect(screen.queryByRole("switch", { name: t("ui.followTitleLogo") })).toBeNull()
    // Fixed coordinates of the old editor must not come back as moves from the title.
    act(() => { ref.ed.setNetworkLogoFollowTitle(false); ref.ed.setNetworkLogoOffsetX(200); ref.ed.setNetworkLogoOffsetY(300) })
    await userEvent.click(screen.getByRole("button", { name: t("ui.anchorTL") }))
    expect([ref.ed.networkLogoFollowTitle, ref.ed.networkLogoPosition]).toEqual([true, "tl"])
    expect([ref.ed.networkLogoOffsetX, ref.ed.networkLogoOffsetY]).toEqual([0, 0])
    await userEvent.click(screen.getByRole("button", { name: t("ui.networkStyleIcon") }))
    expect(ref.ed.networkLogoStyle).toBe("icon")
    act(() => ref.ed.setFrame("network", "5,5,20,10"))
    await userEvent.click(screen.getByRole("button", { name: t("ui.settingsPrecise") }))
    expect(screen.getByRole("textbox", { name: t("ui.settingsMoveX") })).toBeDisabled()
    expect(screen.getByRole("textbox", { name: t("ui.settingsMoveY") })).toBeDisabled()
    const size = screen.getByRole("textbox", { name: t("ui.scale") })
    await userEvent.clear(size)
    await userEvent.type(size, "80{Enter}")
    expect(ref.ed.networkLogoScale).toBe(80)
    await userEvent.click(screen.getByRole("button", { name: t("ui.badgeFrameRemoveForTitle") }))
    expect(ref.ed.networkFrame).toBe("0")
    expect(pressed(t("ui.anchorTL"))).toBe("true")
  })

  it("colors: opening writes nothing, picking and resetting do", async () => {
    const setAccentColor = vi.fn()
    const setAccentColorTop = vi.fn()
    const base = { setAccentColor, setAccentColorTop, autoAccentColor: "#112233" }
    const first = await (async () => {
      const view = renderWithCtx(<EditView />, { selected: movie, previewPoster, ...base, accentColor: "#112233" })
      await userEvent.click(tool("badges"))
      await userEvent.click(screen.getByTestId("editor-badge-colors"))
      return view
    })()
    expect(setAccentColor).not.toHaveBeenCalled()
    expect(setAccentColorTop).not.toHaveBeenCalled()
    fireEvent.change(document.querySelector(`input[type="color"][aria-label="${t("ui.accentTop")}"]`)!, { target: { value: "#445566" } })
    expect(setAccentColorTop).toHaveBeenLastCalledWith("#445566")
    first.unmount()

    renderWithCtx(<EditView />, { selected: movie, previewPoster, ...base, accentColor: "#c2532d", accentColorTop: "#445566" })
    await userEvent.click(tool("badges"))
    await userEvent.click(screen.getByTestId("editor-badge-colors"))
    await userEvent.click(screen.getByRole("button", { name: `${t("ui.accentTop")}: ${t("ui.auto")}` }))
    expect(setAccentColorTop).toHaveBeenLastCalledWith("auto")
    await userEvent.click(screen.getByRole("button", { name: `${t("ui.accentBottom")}: ${t("ui.auto")}` }))
    expect(setAccentColor).toHaveBeenLastCalledWith("#112233")
  })
  const still = (n: number) => `https://image.tmdb.org/t/p/w300/s${n}.jpg`
  const seasons = [1, 2, 3, 4, 5].map((season) => ({
    season,
    name: `Season ${season}`,
    episodes: season === 4 ? [] : [{ id: `${season}:1`, name: "Pilot", season, episode: 1, thumbnail: still(season) }],
  }))
  function mockEpisodes() {
    const fetchMock = vi.fn(async (url: unknown, _init?: RequestInit) => {
      const path = String(url)
      const body = path.includes("/api/preview/episodes") ? { videos: seasons.flatMap((s) => s.episodes), seasons, totalSeasons: 5, totalEpisodes: 4 }
        : path.includes("/episode_groups") ? { results: [{ id: "g1", name: "Netflix Order", group_count: 2, episode_count: 4 }] }
          : path.includes("/seasonTypes") ? { results: [{ type: "official", name: "Official" }, { type: "dvd", name: "DVD" }] }
            : {}
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    return fetchMock
  }
  const writes = (fetchMock: ReturnType<typeof mockEpisodes>) => fetchMock.mock.calls
    .filter(([url, init]) => String(url).includes("/api/mappings") && init?.method && init.method !== "GET")
    .map(([url, init]) => [init!.method, String(url).replace(/\?.*$/, ""), JSON.parse(String(init!.body))])

  async function openOrders(ctx?: Parameters<typeof renderWithCtx>[1]) {
    const fetchMock = mockEpisodes()
    const ref = {} as { ed: PosterEditorCtx }
    function Probe() { ref.ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: series, previewPoster, ...ctx })
    if (ctx?.sourceView !== "thumbnails") await userEvent.click(tool("seasons"))
    return { ref, fetchMock }
  }

  it("order page: every order is a radio, and only the order is saved", async () => {
    const { ref, fetchMock } = await openOrders({ tvdbApiKey: "k" })
    await screen.findByRole("radio", { name: /Netflix Order/ })
    await screen.findByRole("radio", { name: /DVD/ })
    const group = within(screen.getByRole("radiogroup", { name: "ui.epOrderTitle" }))
    const names = ["ui.epAuto", "ui.epStandard", "Official", "DVD", "ui.anizip", "Netflix Order"]
    const values = [null, "standard", "tvdb:official", "tvdb:dvd", "anizip", "g1"]
    expect(group.getAllByRole("radio")).toHaveLength(names.length)
    for (let i = names.length - 1; i >= 0; i--) {
      await userEvent.click(group.getByRole("radio", { name: new RegExp(names[i]) }))
      expect(ref.ed.episodeGroupId).toBe(values[i])
    }
    // "tvdb" alone names the official order.
    act(() => ref.ed.setEpisodeGroupId("tvdb"))
    expect(group.getByRole("radio", { name: /Official/ })).toBeChecked()
    act(() => ref.ed.setEpisodeGroupId("g1"))
    await userEvent.click(screen.getByRole("button", { name: "ui.epSaveOrder" }))
    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    expect(writes(fetchMock)[0]).toEqual(["POST", "/api/mappings", { tmdbId: 1396, mediaType: "tv", title: "Breaking Bad", posterPath: "", episodeGroupId: "g1" }])
    expect(await screen.findByRole("button", { name: "ui.saved" })).toBeInTheDocument()
    // The old panel is gone.
    expect(screen.queryByText("ui.epPreviewTitle")).toBeNull()
    vi.unstubAllGlobals()
  })

  it("order page: TheTVDB is off without a key", async () => {
    const { fetchMock } = await openOrders()
    const off = screen.getByRole("radio", { name: /TheTVDB/ })
    expect(off).toBeDisabled()
    expect(off.closest("label")).toHaveTextContent("ui.tvdbKeyRequired")
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/seasonTypes"))).toBe(false)
    vi.unstubAllGlobals()
  })

  it("order page: a season opens in place, and an episode opens the studio on it", async () => {
    await openOrders()
    const first = await screen.findByTestId("editor-season-1")
    const third = screen.getByTestId("editor-season-3")
    expect(screen.getByTestId("editor-season-4")).toBeDisabled()
    expect(screen.getByTestId("editor-season-4")).not.toHaveAttribute("aria-expanded")
    expect(screen.queryByTestId("editor-episode-1-1")).toBeNull()

    await userEvent.click(first)
    expect(first).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByTestId("editor-episode-1-1")).toHaveTextContent("Pilot")
    expect(screen.queryByRole("dialog")).toBeNull()

    await userEvent.click(third)
    expect(first).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByTestId("editor-episode-1-1")).toBeNull()

    const episode = screen.getByTestId("editor-episode-3-1")
    await userEvent.click(episode)
    const studio = await screen.findByRole("dialog")
    await waitFor(() => expect(studio).toContainElement(document.activeElement as HTMLElement))
    expect(within(studio).getByRole("button", { pressed: true, name: /Pilot/ })).toBeInTheDocument()
    await userEvent.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(episode).toHaveFocus()
    expect(third).toHaveAttribute("aria-expanded", "true")

    await userEvent.click(third)
    expect(third).toHaveAttribute("aria-expanded", "false")
    vi.unstubAllGlobals()
  })

  it("order page: a title from the thumbnails opens the studio once", async () => {
    await openOrders({ sourceView: "thumbnails" })
    const studio = await screen.findByRole("dialog")
    await waitFor(() => expect(studio).toContainElement(document.activeElement as HTMLElement))
    await userEvent.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await userEvent.click(tool("plot"))
    await userEvent.click(tool("seasons"))
    await screen.findByTestId("editor-season-1")
    expect(screen.queryByRole("dialog")).toBeNull()
    vi.unstubAllGlobals()
  })

  it("plot page: saves and resets the plot alone", async () => {
    const fetchMock = mockEpisodes()
    const view = open()
    await userEvent.click(tool("plot"))
    const panel = () => within(screen.getByRole("region", { name: "ui.plotTab" }))
    expect(panel().getByRole("button", { name: "ui.save" })).toBeDisabled()
    expect(panel().getByRole("button", { name: "ui.customPlotReset" })).toBeDisabled()
    await userEvent.type(panel().getByRole("textbox"), "Nuova")
    await userEvent.click(panel().getByRole("button", { name: "ui.save" }))
    await waitFor(() => expect(writes(fetchMock)).toHaveLength(1))
    expect(writes(fetchMock)[0]).toEqual(["POST", "/api/mappings", { tmdbId: 550, mediaType: "movie", title: "Fight Club", posterPath: "", customPlot: "Nuova" }])
    view.unmount()

    open({ mappings: [mapping] })
    await userEvent.click(tool("plot"))
    expect(panel().getByRole("textbox")).toHaveValue("Mia trama")
    await userEvent.click(panel().getByRole("button", { name: "ui.customPlotReset" }))
    await waitFor(() => expect(writes(fetchMock)).toHaveLength(2))
    expect(writes(fetchMock)[1]).toEqual(["PATCH", "/api/mappings/movie:550", { customPlot: null }])
    vi.unstubAllGlobals()
  })
})
