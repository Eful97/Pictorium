import { expect, test, type Locator, type Page } from "@playwright/test"
import { putDefaultsWithRetry } from "./defaults-retry"
import { gotoPage } from "./settings-helpers"

// Canonical factory defaults (single-source values from useDefaults factory +
// per-shape code defaults). The settings dialog renders conditional rows from
// server defaults, so tab order is only deterministic from a pinned fixture:
// without this, earlier specs' persisted state (single-instance /api/defaults
// namespace, merge-only PUT) shifts rows and focus indices desync mid-traverse.
const FACTORY_SETUP = {
  badgeStyle: "shadow",
  rankingBadgeStyle: "default",
  extraBadgeStyle: null,
  badgeFont: "inter",
  qualityBadgeStyle: "standard",
  videoFormats: null,
  blurEnabled: true,
  blurIntensity: 20,
  blurFade: 50,
  blurDarkness: 30,
  tintStrength: 20,
  topShade: 50,
  gradientHeight: 30,
  topBadgeScale: 100,
  topBadgeOffsetX: 0,
  topBadgeOffsetY: 0,
  genreBadgeScale: 100,
  qualityBadgeScale: 100,
  separateBadgeScale: 130,
  separateBadgeOffsetX: 0,
  separateBadgeOffsetY: 0,
  networkLogoScale: 100,
  genreBadgeOffsetX: 0,
  genreBadgeOffsetY: 0,
  qualityBadgeOffsetX: -10,
  qualityBadgeOffsetY: 15,
  networkLogoOffsetX: 0,
  networkLogoOffsetY: 0,
  globalBadges: true,
  rankingBadges: true,
  badgeGenre: true,
  badgeYear: true,
  badgeRating: true,
  badgeQuality: true,
  customRatings: true,
  customRatingEndpoint: "",
  customRatingApiKeyHeader: "",
  ratingSources: ["imdb", "tmdb"],
  separateRatings: false,
  separateRatingsStyle: "column",
  sashOrder: ["upcoming", "rank", "new", "award", "extra"],
  networkLogo: true,
  networkLogoPosition: "auto",
  preRelease: false,
  ribbonSide: "left",
  ribbonEnabled: true,
  posterShape: "poster",
  region: "IT",
  dateFormat: "locale",
  episodeMetadataSource: "tmdb",
  logoAlign: null,
  logoScale: null,
  logoOffsetX: null,
  logoOffsetY: null,
  defaultAutoRotateBackdrop: false,
  defaultLandscapeFitEnabled: true,
  defaultPortraitFitEnabled: true,
  disableCleanPosters: false,
  landscape: {
    qualityBadgeOffsetX: 0,
    qualityBadgeOffsetY: 0,
  },
}

async function putFactoryDefaults(page: Page) {
  await page.goto("/")
  await putDefaultsWithRetry(page, "setup defaults", FACTORY_SETUP)
}

test.beforeEach(async ({ page }) => {
  await putFactoryDefaults(page)
})

// Live tab-order helpers: the dialog legitimately gains one tab stop
// mid-traverse (focusing a family card mounts the preview "reset family"
// button), so frozen nth() indices go stale. Every keypress is asserted
// against the LIVE list by DOM-node identity: the destination node is
// resolved before the press and the focused node must be that exact node.
type LiveHandle = NonNullable<Awaited<ReturnType<Locator["elementHandle"]>>>
type FocusState = { same: boolean; hasFocus: boolean; inDialog: boolean }

async function activeDescriptor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    const testid = el?.getAttribute?.("data-testid") ?? ""
    const text = (el?.textContent ?? "").trim().slice(0, 32).replace(/\s+/g, " ")
    return `${el?.tagName ?? "none"}|${testid}|${text}`
  })
}

async function assertNativeStep(page: Page, expected: LiveHandle, direction: "forward" | "backward"): Promise<void> {
  await page.keyboard.press(direction === "forward" ? "Tab" : "Shift+Tab")
  // toBeFocused semantics (activeElement + document.hasFocus) plus dialog
  // containment: a focus drop to body or outside the dialog fails here.
  await expect
    .poll(
      (): Promise<FocusState> =>
        expected.evaluate((node) => ({
          same: document.activeElement === node,
          hasFocus: document.hasFocus(),
          inDialog: document.activeElement?.closest?.('[role="dialog"]') != null,
        })),
      { intervals: [50] },
    )
    .toEqual({ same: true, hasFocus: true, inDialog: true })
}

// One snapshot for both the current position and the destination: a control
// unmounting between two separate reads would shift the index by one.
async function liveNeighbour(controls: Locator, current: LiveHandle, direction: "forward" | "backward"): Promise<LiveHandle> {
  const live = await controls.elementHandles()
  const at = await current.evaluate((node, nodes) => (nodes as Node[]).indexOf(node), live)
  // Lost focus (body / outside the list, e.g. a remount focus-drop)
  // surfaces here as -1 instead of silently passing.
  expect(at).toBeGreaterThanOrEqual(0)
  return live[(at + (direction === "forward" ? 1 : live.length - 1)) % live.length] as LiveHandle
}

async function allLiveVisited(controls: Locator): Promise<boolean> {
  return controls.evaluateAll((nodes) => {
    const seen = (window as unknown as { __f2seen: Element[] }).__f2seen
    return nodes.every((n) => seen.includes(n))
  })
}

async function traverseToStart(
  page: Page,
  controls: Locator,
  from: LiveHandle,
  start: LiveHandle,
  direction: "forward" | "backward",
  cap: number,
  exit: "start" | "coverage",
): Promise<{ steps: number; visited: string[]; repeats: number; end: LiveHandle }> {
  const visited: string[] = []
  // Walk starts wherever focus actually is (from); start only anchors the
  // cycle-closure check, never the first step computation.
  let current = from
  let steps = 0
  let repeats = 0
  for (;;) {
    const next = await liveNeighbour(controls, current, direction)
    await assertNativeStep(page, next, direction)
    visited.push(await activeDescriptor(page))
    // Identity registry (not text: labels like "Reset" repeat across
    // sections): detects short-circuits that revisit nodes mid-cycle.
    const mark: boolean | "none" = await page.evaluate(() => {
      const seen = (window as unknown as { __f2seen: Element[] }).__f2seen
      const el = document.activeElement as Element | null
      if (!el) return "none"
      if (seen.includes(el)) return true
      seen.push(el)
      return false
    })
    expect(mark).not.toBe("none")
    if (mark === true) repeats += 1
    current = next
    steps += 1
    if (exit === "coverage") {
      if (await allLiveVisited(controls)) break
    } else {
      const backToStart = await start.evaluate((node) => document.activeElement === node)
      if (backToStart) break
    }
    if (steps >= cap)
      throw new Error(
        exit === "coverage"
          ? "tab coverage incomplete within step budget"
          : `tab cycle did not return to start within ${cap} steps`,
      )
  }
  return { steps, visited, repeats, end: current }
}

async function coverAll(
  page: Page,
  controls: Locator,
  from: LiveHandle,
  start: LiveHandle,
  direction: "forward" | "backward",
  cap: number,
  firstExit: "start" | "coverage",
): Promise<{ steps: number; visited: string[]; rounds: number; distinct: number; end: LiveHandle }> {
  // Fresh identity registry per phase. Round 1 is a single clean live cycle;
  // a missed node (a focus-caused insertion behind the pointer, desktop
  // only: the static preview chip) is picked up by continuing to walk
  // instead of restarting, which would re-trigger the unmount/remount chase.
  await page.evaluate(() => {
    ;(window as unknown as { __f2seen: Element[] }).__f2seen = []
  })
  const visited: string[] = []
  let steps = 0
  // Round 1 must be a single clean live cycle (zero repeats proves the trap
  // has no short-circuit); it also validates both wraps by construction.
  const first = await traverseToStart(page, controls, from, start, direction, cap, firstExit)
  expect(first.repeats).toBe(0)
  visited.push(...first.visited)
  steps += first.steps
  const distinctAfterFirst: number = await page.evaluate(
    () => (window as unknown as { __f2seen: Element[] }).__f2seen.length,
  )
  if (await allLiveVisited(controls)) return { steps, visited, rounds: 1, distinct: distinctAfterFirst, end: first.end }
  // A focus-caused insertion landed behind the pointer (mobile reset button
  // mounts in the preview above the controls). Keep walking from the current
  // position instead of restarting: a fresh cycle would re-trigger the
  // unmount/remount chase on every pass and never converge.
  const second = await traverseToStart(page, controls, first.end, start, direction, cap, "coverage")
  visited.push(...second.visited)
  steps += second.steps
  const distinct: number = await page.evaluate(
    () => (window as unknown as { __f2seen: Element[] }).__f2seen.length,
  )
  return { steps, visited, rounds: 2, distinct, end: second.end }
}

test.afterEach(async ({ page }) => {
  await page.waitForTimeout(1200)
  await putFactoryDefaults(page)
  const got = await page.evaluate(async () => {
    const r = await fetch("/api/defaults")
    if (!r.ok) throw new Error(`verify defaults: ${r.status}`)
    return (await r.json()) as Record<string, unknown>
  })
  expect(got).toMatchObject(FACTORY_SETUP)
})

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
]) {
  test(`settings keyboard navigation at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(() => {
      localStorage.setItem("pictorium_profile_id", "e2e-settings-keyboard")
      localStorage.setItem("pictorium_profile_stateless", "1")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "it")
    })
    await page.goto("/")
    await expect(page.getByPlaceholder(/cerca/i)).toBeVisible({ timeout: 30_000 })
    const entry = page.getByRole("button", { name: "Impostazioni", exact: true }).filter({ visible: true })
    const trigger = page.getByRole("button", { name: "Altro", exact: true }).filter({ visible: true })
    // Closing gives the focus back to whatever opened the settings.
    const opener = viewport.width < 768 ? trigger : entry
    if (viewport.width < 768) {
      // Phone: settings live in the "More" menu, opened and chosen from the keyboard.
      await trigger.focus()
      await page.keyboard.press("Enter")
      await expect(entry).toBeVisible()
      // The menu focuses its first item; the arrows stay inside it.
      for (let i = 0; i < 8; i++) {
        if (await entry.evaluate((node) => document.activeElement === node)) break
        await page.keyboard.press("ArrowDown")
      }
    } else {
      // Desktop: a button of its own in the top bar.
      await entry.focus()
    }
    await expect(entry).toBeFocused()
    await page.keyboard.press("Enter")

    const dialog = page.getByRole("dialog", { name: "Impostazioni", exact: true })
    await expect(dialog).toBeVisible()
    // Exactly one status line: the one of the Save bar.
    await expect(dialog.getByRole("status")).toHaveCount(1)
    await expect
      .poll(() => dialog.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true)
    await gotoPage(dialog, "genre")
    // Async server-defaults hydration remounts conditional rows (rank
    // appearance/variant/side): start only after the first preview round-trip
    // committed them. Assertions below traverse the full order in both
    // directions against the live list (see helpers above).
    const previewImg = dialog.getByAltText("Avatar")
    await expect(previewImg).toBeVisible({ timeout: 45_000 })
    await expect
      .poll(() => previewImg.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 45_000 })
      .toBeGreaterThan(0)
    await page.waitForTimeout(500)
    // The parts of the poster are tab stops too: they must be there before the walk.
    await expect(dialog.locator('[data-testid^="badge-drag-handle-"]').first()).toBeVisible({ timeout: 30_000 })
    const controls = dialog.locator(
      ['button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])', '[tabindex]'].map((s) => `${s}:not([tabindex="-1"])`).join(", "),
    ).filter({ visible: true })
    const initialCount = await controls.count()
    expect(initialCount).toBeGreaterThan(3)
    // Re-anchor: pointer tab navigation moves focus off the close control.
    await controls.first().focus()
    const start = await controls.first().elementHandle()
    expect(start).not.toBeNull()
    if (start === null) throw new Error("initial tabbable resolved to null")
    // A full native cycle grows past the initial list once the focus-driven
    // preview reset button mounts; the cap stays proportional to the live
    // list instead of raising any timeout.
    const cap = initialCount * 2 + 8

    // Forward: every Tab must land on the exact live-next node, including
    // the wrap from the footer back to the initial close control. Coverage
    // runs until every live node was focused: on mobile the focus-caused
    // reset button mounts behind the pointer, so a second round picks it up.
    const forward = await coverAll(page, controls, start, start, "forward", cap, "start")
    expect(forward.rounds).toBeLessThanOrEqual(2)
    expect(forward.distinct).toBe(await controls.count())
    // Staged-session era (no Fine button): the footer Save is disabled while
    // the draft is clean, so it cannot be a traversal stop above. Its
    // keyboard reachability is proven explicitly below once dirty.

    // Backward: every Shift+Tab lands on the exact live-previous node,
    // including the wrap from the initial close control to the footer. The
    // walk starts wherever the forward phase left focus (not assumed to be
    // the start node); the mirror mutation happens here: focusing the
    // quick-preset card reports family "auto" and unmounts the reset button,
    // so visited identities may exceed the live list by that detached node.
    const backward = await coverAll(page, controls, forward.end, start, "backward", cap, "coverage")
    expect(backward.rounds).toBe(1)
    expect(backward.distinct).toBeGreaterThanOrEqual(await controls.count())

    // Explicit Save keyboard reachability: back to the Preset tab, dirty the
    // draft with one staged ready-preset apply (pointer; staged only, never
    // saved), re-anchor focus (the tab switch drops it), then walk native
    // Tab until the enabled Save owns focus.
    await gotoPage(dialog, "preset")
    await dialog.getByTestId("ready-preset-ratings").click()
    const saveBtn = dialog.getByTestId("settings-save")
    await expect(saveBtn).toBeEnabled()
    const saveHandle = await saveBtn.elementHandle()
    if (saveHandle === null) throw new Error("save button resolved to null")
    // Re-anchor: the tab switch + staged apply drop browser focus, so start
    // the native walk from the first stop. Only reachability matters here (the
    // exact order is asserted above): controls still mounting after the apply
    // may add stops between two presses.
    await controls.first().focus()
    for (let i = 0; i < cap; i++) {
      await page.keyboard.press("Tab")
      expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') != null)).toBe(true)
      if (await saveHandle.evaluate((node) => document.activeElement === node)) break
    }
    await expect(saveBtn).toBeFocused()

    // Dirty Escape guards instead of closing: discard the staged draft.
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("settings-dirty-dialog")).toBeVisible({ timeout: 10_000 })
    await page.getByTestId("settings-dirty-discard").click()
    await expect(dialog).toBeHidden({ timeout: 10_000 })
    await expect(opener).toBeFocused()
  })
}
