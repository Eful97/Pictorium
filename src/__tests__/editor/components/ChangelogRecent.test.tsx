import { describe, expect, it, vi } from "vitest"
import { screen, within } from "@testing-library/react"
import { renderWithCtx } from "@/__tests__/test-utils"
import { ChangelogModal } from "@/components/ChangelogModal"
import { CHANGELOG } from "@/data/changelog"

vi.mock("@/generated/recent-changes", () => ({
  RECENT_CHANGES: [
    { type: "feature", text: "Auto entry one", sha: "abc1234", date: "2026-09-01" },
    { type: "fix", text: "Auto entry two", sha: "def5678", date: "" },
  ],
}))

describe("ChangelogModal recent section", () => {
  it("renders auto entries above the curated release history (newest first)", () => {
    renderWithCtx(<ChangelogModal isOpen={true} onClose={() => {}} />)
    expect(screen.getByTestId("changelog-recent")).not.toBeNull()
    expect(screen.getByText("Auto entry one")).not.toBeNull()
    expect(screen.getByText("2026-09-01")).not.toBeNull()
    // Curated release history still present, below the recent section
    expect(screen.getByText(`v${CHANGELOG[0].version}`)).not.toBeNull()
    expect(screen.getByText(`v${CHANGELOG[1].version}`)).not.toBeNull()
    const list = screen.getByTestId("changelog-list")
    const order = within(list).getAllByRole("generic").map((el) => el.textContent ?? "")
    const recentIdx = order.findIndex((t) => t.includes("Auto entry one"))
    const curatedIdx = order.findIndex((t) => t.includes(`v${CHANGELOG[0].version}`))
    expect(recentIdx).toBeGreaterThanOrEqual(0)
    expect(curatedIdx).toBeGreaterThanOrEqual(0)
    expect(recentIdx).toBeLessThan(curatedIdx)
  })
})
