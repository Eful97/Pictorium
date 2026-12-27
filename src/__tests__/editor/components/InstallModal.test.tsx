import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import itDict from "@/lib/translations/it.json"
import { InstallModal } from "@/components/InstallModal"
import { renderWithCtx } from "@/__tests__/test-utils"

const TMDB = "https://pictorium.test/api/poster/{type}/{tmdb_id}?lang=it&rv=1"
const IMDB = "https://pictorium.test/api/poster/{type}/{imdb_id}?lang=it&rv=1"
const AUTO = "https://pictorium.test/api/poster/{type}/{tmdb_id|imdb_id}?lang=it&rv=1"
const NUVIO_TMDB = "https://pictorium.test/api/poster/{type}/{tmdb_id}?lang=it&rv=1&shape={shape}"
const NUVIO_IMDB = "https://pictorium.test/api/poster/{type}/{imdb_id}?lang=it&rv=1&shape={shape}"
const NUVIO_AUTO = "https://pictorium.test/api/poster/{type}/{tmdb_id|imdb_id}?lang=it&rv=1&shape={shape}"

function renderModal() {
  renderWithCtx(
    <InstallModal
      isOpen={true}
      onClose={vi.fn()}
      manifestUrl="https://pictorium.test/manifest.json"
      posterUrlPattern={TMDB}
      posterUrlPatternImdb={IMDB}
      posterUrlPatternAuto={AUTO}
      posterUrlPatternNuvio={NUVIO_TMDB}
      posterUrlPatternNuvioImdb={NUVIO_IMDB}
      posterUrlPatternNuvioAuto={NUVIO_AUTO}
    />
  )
}

function openStremioTab() {
  fireEvent.click(screen.getByRole("radio", { name: /stremio/i }))
}

function openAioTab() {
  fireEvent.click(screen.getByRole("radio", { name: /aio/i }))
}

function openNuvioTab() {
  fireEvent.click(screen.getByRole("radio", { name: /nuvio/i }))
}

function templateInput(): HTMLInputElement {
  const activePanel = document.querySelector('[id^="install-panel-"]:not([hidden])')
  return activePanel?.querySelector("input[type='text']") as HTMLInputElement
}

function webStremioLink(): HTMLAnchorElement {
  return document.querySelector('a[href*="web.stremio.com"]') as HTMLAnchorElement
}

describe("InstallModal", () => {
  it("does not render the GitHub star gratification footer", () => {
    renderWithCtx(
      <InstallModal isOpen={true} onClose={vi.fn()} manifestUrl="https://pictorium.test/manifest.json" />
    )

    expect(screen.queryByLabelText("Star Pictorium on GitHub")).not.toBeInTheDocument()
    expect(screen.queryByText("Lascia una stella su GitHub")).not.toBeInTheDocument()
  })

  it("selects Stremio initially", () => {
    renderModal()
    const stremioTab = screen.getByRole("radio", { name: /stremio/i })
    const aioTab = screen.getByRole("radio", { name: /aio/i })
    const nuvioTab = screen.getByRole("radio", { name: /nuvio/i })
    expect(stremioTab).toBeChecked()
    expect(aioTab).not.toBeChecked()
    expect(nuvioTab).not.toBeChecked()
    expect(document.getElementById("install-panel-stremio")).not.toHaveAttribute("hidden")
    expect(document.getElementById("install-panel-aio")).toHaveAttribute("hidden")
    expect(document.getElementById("install-panel-nuvio")).toHaveAttribute("hidden")
  })

  it("hides the destination choice when no poster templates are available", () => {
    renderWithCtx(
      <InstallModal isOpen={true} onClose={vi.fn()} manifestUrl="https://pictorium.test/manifest.json" />
    )
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    // Il percorso Stremio resta completo: deep link + web link.
    expect(document.querySelector('a[href^="stremio://"]')).toBeInTheDocument()
    expect(webStremioLink()).toBeInTheDocument()
  })

  it("turns the add-on parts into the matching mode and never allows an empty add-on", () => {
    renderModal()
    const search = screen.getByRole("switch", { name: /ui.modeSearch/ })
    const catalogs = screen.getByRole("switch", { name: /ui.modeCatalogs/ })
    expect(search).toBeChecked()
    expect(catalogs).toBeChecked()
    expect(webStremioLink().getAttribute("href")).not.toContain("mode%3D")

    fireEvent.click(catalogs)
    expect(webStremioLink().getAttribute("href")).toContain("mode%3Dsearch")
    expect(search).toBeDisabled()
    expect(search).toBeChecked()

    fireEvent.click(catalogs)
    expect(webStremioLink().getAttribute("href")).not.toContain("mode%3D")

    fireEvent.click(search)
    expect(webStremioLink().getAttribute("href")).toContain("mode%3Dcatalogs")
    expect(catalogs).toBeDisabled()
  })

  it("previews only images that exist in public/", () => {
    renderModal()
    for (const open of [openStremioTab, openAioTab, openNuvioTab]) {
      open()
      const images = [...document.querySelectorAll('[role="dialog"] img')]
      expect(images.length).toBeGreaterThan(0)
      for (const img of images) expect(existsSync(join(process.cwd(), "public", img.getAttribute("src")!))).toBe(true)
    }
  })

  it("preserves session selections when switching tabs", () => {
    renderModal()
    // Stremio: solo cataloghi (ricerca spenta).
    fireEvent.click(screen.getByRole("switch", { name: /ui.modeSearch/ }))
    // Scheda AIO: ID TMDB.
    openAioTab()
    const selectAio = document.getElementById("install-panel-aio")!.querySelector("select")!
    fireEvent.change(selectAio, { target: { value: "tmdb" } })
    expect(templateInput().value).toBe(TMDB)

    // Scheda Nuvio: conserva ID TMDB e usa il template auto-shape
    openNuvioTab()
    expect(templateInput().value).toBe(NUVIO_TMDB)

    // Torna a Stremio: la modalità è conservata nel link.
    openStremioTab()
    expect(webStremioLink().getAttribute("href")).toContain("mode%3Dcatalogs")

    // Torna ad AIO: ID conservato.
    openAioTab()
    expect(templateInput().value).toBe(TMDB)
  })

  it("copies the manifest link matching the selected mode", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } })
    renderWithCtx(
      <InstallModal isOpen={true} onClose={vi.fn()} manifestUrl="https://pictorium.test/manifest.json" />
    )
    fireEvent.click(screen.getByRole("switch", { name: /ui.modeSearch/ }))
    fireEvent.click(screen.getByRole("button", { name: /ui.copyManifest/ }))
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith("https://pictorium.test/manifest.json?mode=catalogs")
    })
  })

  it("shows the classic auto template by default in AIOMetadata tab", () => {
    renderModal()
    openAioTab()
    const input = templateInput()
    expect(input.value).toBe(AUTO)
    expect(input.value).not.toContain("{shape}")
  })

  it("shows the auto-shape template by default in Nuvio tab", () => {
    renderModal()
    openNuvioTab()
    const input = templateInput()
    expect(input.value).toBe(NUVIO_AUTO)
    expect(input.value).toContain("{shape}")
  })

  it("copies the displayed Nuvio template when clicking copy in Nuvio tab", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } })
    renderModal()
    openNuvioTab()
    const copyBtn = document.getElementById("install-panel-nuvio")!.querySelector("button")!
    fireEvent.click(copyBtn)
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(NUVIO_AUTO)
    })
  })

  it("hides the Nuvio tab and panel when no Nuvio templates are provided", () => {
    renderWithCtx(
      <InstallModal
        isOpen={true}
        onClose={vi.fn()}
        manifestUrl="https://pictorium.test/manifest.json"
        posterUrlPattern={TMDB}
        posterUrlPatternAuto={AUTO}
      />
    )
    expect(screen.getByRole("radio", { name: /stremio/i })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: /aio/i })).toBeInTheDocument()
    expect(screen.queryByRole("radio", { name: /nuvio/i })).not.toBeInTheDocument()
    expect(document.getElementById("install-panel-nuvio")).not.toBeInTheDocument()
  })

  it("shows the exact AIOMetadata path in the description", () => {
    renderWithCtx(
      <InstallModal
        isOpen={true}
        onClose={vi.fn()}
        manifestUrl="https://pictorium.test/manifest.json"
        posterUrlPatternAuto={AUTO}
      />,
      { t: (key) => (itDict as Record<string, string>)[key] ?? key }
    )
    openAioTab()
    const aioPanel = document.getElementById("install-panel-aio")!
    expect(aioPanel.textContent).toContain("Art Providers → Poster URL Pattern")
  })

  it("thumbnail pattern inherits the API key carried by the poster template", () => {
    // Local instances keep the TMDB key in localStorage, so the poster
    // template carries `api_key=...`. The thumbnail route resolves keys from
    // the request URL exactly like the poster route; dropping the key made
    // thumbnails answer 502 while posters worked.
    const KEYED = "https://pictorium.test/api/poster/{type}/{tmdb_id}?lang=it&rv=1&api_key=secret"
    renderWithCtx(
      <InstallModal
        isOpen={true}
        onClose={vi.fn()}
        manifestUrl="https://pictorium.test/manifest.json"
        posterUrlPattern={KEYED}
      />,
      { t: (key) => (itDict as Record<string, string>)[key] ?? key }
    )
    openAioTab()
    const input = screen.getByLabelText(itDict["ui.installThumbnailPatternTitle"]) as HTMLInputElement
    expect(input.value).toContain("api_key=secret")
    expect(input.value).toContain("still={thumbnail}")
    expect(input.value).toContain("blur={blur}")
    // AIO placeholders travel literally, never percent-encoded.
    expect(input.value).not.toContain("%7B")
  })

  it("shows the poster and episode-thumbnail patterns at once, each with its own copy button", async () => {
    // The AIO tab is a copy-only surface: both URLs are always visible, with
    // no thumbnail opt-in checkbox and no extra description to dismiss.
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } })
    renderWithCtx(
      <InstallModal
        isOpen={true}
        onClose={vi.fn()}
        manifestUrl="https://pictorium.test/manifest.json"
        posterUrlPattern="https://pictorium.test/api/poster/{type}/{tmdb_id}?rv=1&api_key=secret"
      />,
      { t: (key) => (itDict as Record<string, string>)[key] ?? key }
    )
    openAioTab()
    const aioPanel = document.getElementById("install-panel-aio")!

    // Both rows are mounted without any interaction, each under its own
    // static label (the top one is the poster template, the bottom one the
    // episode thumbnails).
    const posterInput = screen.getByLabelText(itDict["ui.aiomLinkTitle"]) as HTMLInputElement
    const thumbnailInput = screen.getByLabelText(itDict["ui.installThumbnailPatternTitle"]) as HTMLInputElement
    expect(posterInput.value).toContain("/api/poster/")
    expect(thumbnailInput.value).toContain("/api/thumbnail/tv/")
    expect(aioPanel.textContent).toContain(itDict["ui.poster"])
    expect(aioPanel.textContent).toContain(itDict["ui.episodeThumbnails"])
    expect(
      posterInput.compareDocumentPosition(thumbnailInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // The old opt-in checkbox + its description are gone.
    expect(aioPanel.textContent).not.toContain(itDict["ui.installThumbnailToggle"])
    expect(aioPanel.textContent).not.toContain(itDict["ui.installThumbnailDesc"])

    // Each row copies its own URL (poster first, thumbnail second).
    const copyButtons = aioPanel.querySelectorAll("button")
    expect(copyButtons).toHaveLength(2)
    fireEvent.click(copyButtons[0])
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenLastCalledWith(posterInput.value)
    })
    fireEvent.click(copyButtons[1])
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenLastCalledWith(thumbnailInput.value)
    })
  })
})

