/**
 * Space-wide exclusions, part 5: Tag e Network tab follow-up.
 *
 * - fieldset/legend association: every `legend` is a direct `fieldset` child
 *   (no legend nested inside a div).
 * - network rows show small consistent local-SVG thumbnails (contain, lazy,
 *   decorative empty alt with the text label) on the 24 featured rows only;
 *   tag rows show no icons.
 * - one `Altri loghi` (Other) group toggle with the official TMDB logo
 *   controls every non-featured bundled mark together with all
 *   otherwise-unlisted TMDB fallback marks; featured toggles stay
 *   independent (group enable/disable-all moves featured rows only, never
 *   the Other toggle — and the Other toggle never touches featured rows).
 * - turning Other ON clears the sentinel plus stored hidden IDs (explicit
 *   bulk intent); turning it OFF only adds the sentinel (nothing silently
 *   dropped). A mixed Other-ON group (stored hidden IDs remain) shows the
 *   honest mixed caption instead of pretending all-ON.
 */
import type { ReactNode } from "react"
import { describe, expect, it, vi, beforeEach } from "vitest"
import { act, render, screen, fireEvent } from "@testing-library/react"
import { PosterEditorProvider, usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { TranslationProvider } from "@/lib/contexts/TranslationContext"
import { TagsNetworksSection } from "@/components/settings/TagsNetworksSection"
import { createT } from "@/lib/i18n"
import type { PictoriumCtx } from "@/lib/context"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function uiWrapper({ children }: { children: ReactNode }) {
  const fake = { lang: "en", pickLang: () => {}, t: createT("en") } as unknown as PictoriumCtx
  return (
    <PosterEditorProvider>
      <TranslationProvider value={fake}>{children}</TranslationProvider>
    </PosterEditorProvider>
  )
}

/** Stages an explicit disabled-networks list, then exposes the staged value. */
function StageNetworks({ ids }: { ids: string[] }) {
  const ed = usePosterEditor()
  return (
    <>
      <button
        type="button"
        data-testid="stage-hidden"
        onClick={() => ed.setDefaultDisabledNetworks(ids)}
      >
        stage
      </button>
      <span data-testid="staged-networks">{JSON.stringify(ed.defaultDisabledNetworks)}</span>
    </>
  )
}

describe("TagsNetworksSection follow-up", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/")
  })

  const netflix = () => screen.getByRole("button", { name: "Netflix" })
  const other = () => screen.getByRole("switch", { name: "Altri loghi" })

  it("shows a local logo on each of the 24 main marks, none of the minor ones", () => {
    render(<TagsNetworksSection part="networks" />, { wrapper: uiWrapper })
    const logos = Array.from(screen.getByTestId("network-group").querySelectorAll('img[alt=""]'))
    expect(logos).toHaveLength(24)
    for (const img of logos) {
      expect(img.getAttribute("loading")).toBe("lazy")
      expect(img.getAttribute("src") ?? "").toMatch(/^\/networks\//)
      expect(img.className).toMatch(/object-contain/)
    }
    for (const name of ["Netflix", "Peacock", "Discovery+", "BBC", "Starz"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument()
    }
    for (const name of ["AMC", "CBS", "Amazon MGM Studios"]) expect(screen.queryByText(name)).toBeNull()
  })

  it("the other logos and the main marks do not touch each other", () => {
    render(<TagsNetworksSection part="networks" />, { wrapper: uiWrapper })
    fireEvent.click(other())
    expect(other()).toHaveAttribute("aria-checked", "false")
    expect(netflix()).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(screen.getByRole("button", { name: "ui.disableAll" }))
    expect(netflix()).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(screen.getByRole("button", { name: "ui.enableAll" }))
    expect(netflix()).toHaveAttribute("aria-pressed", "true")
    expect(other()).toHaveAttribute("aria-checked", "false")
  })

  it("turning Other ON clears the sentinel plus stored hidden IDs; OFF only adds the sentinel", () => {
    render(
      <>
        <StageNetworks ids={["amc", "__tmdb_fallback"]} />
        <TagsNetworksSection part="networks" />
      </>,
      { wrapper: uiWrapper },
    )
    const otherSwitch = other()
    // Stage a pre-group stored list: one hidden ID plus the sentinel.
    act(() => {
      fireEvent.click(screen.getByTestId("stage-hidden"))
    })
    expect(screen.getByTestId("staged-networks").textContent).toBe(
      JSON.stringify(["amc", "__tmdb_fallback"]),
    )
    expect(otherSwitch.getAttribute("aria-checked")).toBe("false")
    // ON clears the sentinel AND the hidden ID (explicit bulk intent).
    fireEvent.click(otherSwitch)
    expect(otherSwitch.getAttribute("aria-checked")).toBe("true")
    expect(screen.getByTestId("staged-networks").textContent).toBe(JSON.stringify([]))
    // OFF only adds the sentinel: featured choices are never dropped.
    fireEvent.click(otherSwitch)
    expect(otherSwitch.getAttribute("aria-checked")).toBe("false")
    expect(screen.getByTestId("staged-networks").textContent).toBe(
      JSON.stringify(["__tmdb_fallback"]),
    )
  })

  it("shows the honest mixed caption when hidden IDs remain with Other ON", () => {
    render(
      <>
        <StageNetworks ids={["amc"]} />
        <TagsNetworksSection part="networks" />
      </>,
      { wrapper: uiWrapper },
    )
    act(() => {
      fireEvent.click(screen.getByTestId("stage-hidden"))
    })
    // Other is ON (no sentinel) but a stored hidden ID remains: mixed.
    expect(other().getAttribute("aria-checked")).toBe("true")
    expect(
      screen.getByText(
        "Alcuni marchi secondari restano disattivati singolarmente. Spegni e riaccendi il gruppo per riabilitarli tutti.",
      ),
    ).toBeInTheDocument()
  })
})
