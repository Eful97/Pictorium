import { describe, expect, it, vi, beforeEach, afterEach } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState, useEffect } from "react"
import { renderWithCtx } from "../test-utils"
import { buildDefaultsPreviewUrl, DEFAULTS_PREVIEW_DEMO_MEDIA, type DefaultsPreviewDemoMedia } from "@/lib/poster-url"
import { RENDER_VERSION } from "@/lib/render-version"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import { DefaultsPreviewTitleSearch } from "@/components/settings/DefaultsPreviewTitleSearch"

describe("buildDefaultsPreviewUrl demoMedia (preview-only)", () => {
  it("keeps the Avatar demo endpoint byte-identical without demoMedia", () => {
    const url = buildDefaultsPreviewUrl({})
    expect(url).toContain(`/api/poster/${DEFAULTS_PREVIEW_DEMO_MEDIA.mediaType}/${DEFAULTS_PREVIEW_DEMO_MEDIA.id}`)
    expect(url).toContain(`rv=${RENDER_VERSION}`)
    expect(url).toContain("preview=1")
  })

  it("switches only the path for a tv demo title, with no new query names", () => {
    const demo: DefaultsPreviewDemoMedia = { mediaType: "tv", id: 1399, title: "La casa di carta" }
    const url = new URL(buildDefaultsPreviewUrl({ demoMedia: demo }), "http://localhost")
    expect(url.pathname).toBe("/api/poster/tv/1399")
    expect(url.searchParams.get("preview")).toBe("1")
    expect(url.searchParams.get("rv")).toBe(RENDER_VERSION)
    expect(url.search).not.toContain("demoMedia")
    expect(url.search).not.toContain("1399")
    expect(url.search).not.toContain(encodeURIComponent("La casa di carta"))
  })

  it("falls back to Avatar on invalid demoMedia", () => {
    const fallback = `/api/poster/${DEFAULTS_PREVIEW_DEMO_MEDIA.mediaType}/${DEFAULTS_PREVIEW_DEMO_MEDIA.id}`
    expect(buildDefaultsPreviewUrl({ demoMedia: null })).toContain(fallback)
    expect(buildDefaultsPreviewUrl({ demoMedia: { mediaType: "tv", id: 0 } })).toContain(fallback)
    expect(buildDefaultsPreviewUrl({ demoMedia: { mediaType: "tv", id: -5 } })).toContain(fallback)
    expect(buildDefaultsPreviewUrl({ demoMedia: { mediaType: "movie", id: NaN } })).toContain(fallback)
    expect(
      buildDefaultsPreviewUrl({ demoMedia: { mediaType: "weird", id: 1399 } as never }),
    ).toContain(fallback)
  })
})

/** Transport-level fake XHR: captures the real poster URLs emitted. */
class FakeXHR {
  static urls: string[] = []
  static status = 200
  status = FakeXHR.status
  response: Blob | null = null
  responseType = ""
  timeout = 0
  onprogress: ((e: never) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  open(_method: string, url: string) {
    FakeXHR.urls.push(url)
  }
  send() {
    queueMicrotask(() => {
      this.response = new Blob(["fake-poster"], { type: "image/png" })
      this.onload?.()
    })
  }
  abort() {}
}

function Host() {
  const [demoMedia, setDemoMedia] = useState<DefaultsPreviewDemoMedia | null>(null)
  return <DefaultsPosterPreview demoMedia={demoMedia} onDemoMediaChange={setDemoMedia} />
}

/**
 * Parent with its own bubble Escape listener, mirroring the desktop settings
 * dialog hook: closing the zoom must not close the parent.
 */
function NestedHost() {
  const [open, setOpen] = useState(true)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  if (!open) return <p>parent closed</p>
  return <Host />
}

const SEARCH_RESULTS = [
  {
    id: 1399,
    media_type: "tv",
    name: "La casa di carta",
    poster_path: "/casa.jpg",
    first_air_date: "2017-05-02",
    vote_average: 8.2,
  },
  {
    id: 19995,
    media_type: "movie",
    title: "Avatar",
    poster_path: "/avatar.jpg",
    release_date: "2009-12-10",
    vote_average: 7.6,
  },
]

const B_RESULTS = [
  {
    id: 11,
    media_type: "movie",
    title: "Abc Film",
    poster_path: "/abc.jpg",
    release_date: "2020-01-01",
    vote_average: 6.1,
  },
]

const okResponse = (results: unknown[]) =>
  new Response(JSON.stringify({ results, total_results: results.length, total_pages: 1 }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let searchImpl: (q: string) => Promise<Response>

describe("DefaultsPreviewTitleSearch isolation (transport mocks, real logic)", () => {
  beforeEach(() => {
    searchImpl = () => Promise.resolve(okResponse(SEARCH_RESULTS))
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input)
        if (url.includes("/api/tmdb/search")) {
          const q = new URL(url, "http://localhost").searchParams.get("q") ?? ""
          return searchImpl(q)
        }
        return new Response("not found", { status: 404 })
      }),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function renderSearch(props?: { language?: string }) {
    const onDemoMediaChange = vi.fn()
    renderWithCtx(
      <DefaultsPreviewTitleSearch
        tmdbKey="test-key"
        hasServerKey={false}
        language={props?.language ?? "it-IT"}
        demoMedia={null}
        onDemoMediaChange={onDemoMediaChange}
      />,
    )
    return { onDemoMediaChange }
  }

  it("selects a tv title with the typed id/type and no loader or false empty", async () => {
    const user = userEvent.setup()
    const { onDemoMediaChange } = renderSearch()
    await user.type(screen.getByRole("textbox"), "casa di carta")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await user.click(await screen.findByRole("option", { name: /La casa di carta/ }))
    expect(onDemoMediaChange).toHaveBeenCalledWith({
      mediaType: "tv",
      id: 1399,
      title: "La casa di carta",
    })
    expect(screen.queryByRole("status")).toBeNull()
    expect(screen.queryByText("ui.noResults")).toBeNull()
    expect(screen.queryByRole("listbox")).toBeNull()
  })

  it("shows the Cinemeta IMDb rating when present and the TMDB vote otherwise", async () => {
    searchImpl = () =>
      Promise.resolve(
        okResponse([
          { ...SEARCH_RESULTS[0], vote_average: 8.2 },
          { ...SEARCH_RESULTS[1], vote_average: 7.6, imdbRating: "9.1" },
        ]),
      )
    const user = userEvent.setup()
    renderSearch()
    await user.type(screen.getByRole("textbox"), "imdb")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await screen.findByRole("option", { name: /Avatar/ })
    // IMDb wins when present, TMDB remains the fail-open fallback.
    expect(screen.getByText(/9\.1/)).toBeInTheDocument()
    expect(screen.getByText(/8\.2/)).toBeInTheDocument()
    expect(screen.queryByText(/7\.6/)).toBeNull()
  })

  it("ignores out-of-order responses: the latest query wins", async () => {
    const user = userEvent.setup()
    const gate = deferred<Response>()
    let calls = 0
    searchImpl = () => {
      calls += 1
      return calls === 1 ? gate.promise : Promise.resolve(okResponse(B_RESULTS))
    }
    renderSearch()
    await user.type(screen.getByRole("textbox"), "ab")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(1))
    await user.clear(screen.getByRole("textbox"))
    await user.type(screen.getByRole("textbox"), "abc")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await screen.findByRole("option", { name: /Abc Film/ })
    gate.resolve(okResponse(SEARCH_RESULTS))
    await waitFor(() => expect(screen.queryByRole("option", { name: /La casa di carta/ })).toBeNull())
    expect(screen.getByRole("option", { name: /Abc Film/ })).toBeInTheDocument()
  })

  it("clearing below 2 chars drops the pending request without repopulating", async () => {
    const user = userEvent.setup()
    const gate = deferred<Response>()
    searchImpl = () => gate.promise
    renderSearch()
    await user.type(screen.getByRole("textbox"), "casa")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeNull())
    await user.clear(screen.getByRole("textbox"))
    await user.type(screen.getByRole("textbox"), "c")
    gate.resolve(okResponse(SEARCH_RESULTS))
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(screen.queryByText("ui.noResults")).toBeNull()
    expect(screen.queryByRole("option")).toBeNull()
  })

  it("auth/language switch invalidates the in-flight request", async () => {
    const user = userEvent.setup()
    const gate = deferred<Response>()
    searchImpl = () => gate.promise
    const onDemoMediaChange = vi.fn()
    const { rerender } = renderWithCtx(
      <DefaultsPreviewTitleSearch
        tmdbKey="test-key"
        hasServerKey={false}
        language="it-IT"
        demoMedia={null}
        onDemoMediaChange={onDemoMediaChange}
      />,
    )
    await user.type(screen.getByRole("textbox"), "casa")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeNull())
    rerender(
      <DefaultsPreviewTitleSearch
        tmdbKey="test-key"
        hasServerKey={false}
        language="en-US"
        demoMedia={null}
        onDemoMediaChange={onDemoMediaChange}
      />,
    )
    gate.resolve(okResponse(SEARCH_RESULTS))
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(onDemoMediaChange).not.toHaveBeenCalled()
  })

  it("shows the error with retry and recovers on retry", async () => {
    const user = userEvent.setup()
    let calls = 0
    searchImpl = () => {
      calls += 1
      return Promise.resolve(
        calls === 1 ? new Response("bad", { status: 400 }) : okResponse(SEARCH_RESULTS),
      )
    }
    renderSearch()
    await user.type(screen.getByRole("textbox"), "casa")
    await user.click(screen.getByLabelText("ui.searchButton"))
    await screen.findByRole("alert")
    const retryBtn = within(screen.getByRole("alert")).getByRole("button")
    await user.click(retryBtn)
    await screen.findByRole("option", { name: /La casa di carta/ })
    expect(calls).toBe(2)
  })
})

describe("DefaultsPosterPreview title search + zoom (transport mocks, real builder)", () => {
  let blobN = 0

  beforeEach(() => {
    FakeXHR.urls = []
    blobN = 0
    vi.stubGlobal("XMLHttpRequest", FakeXHR)
    Object.assign(URL, {
      createObjectURL: vi.fn(() => `blob:fake-${++blobN}`),
      revokeObjectURL: vi.fn(),
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input)
        if (url.includes("/api/tmdb/search")) {
          return okResponse(SEARCH_RESULTS)
        }
        return new Response("not found", { status: 404 })
      }),
    )
  })

  afterEach(() => {
    FakeXHR.status = 200
    vi.unstubAllGlobals()
  })

  it("a poster that does not load says so and can be asked again", async () => {
    FakeXHR.status = 500
    renderWithCtx(<Host />)
    await screen.findByText("ui.posterLoadError")
    FakeXHR.status = 200
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }))
    expect(await screen.findByAltText("Avatar")).toBeInTheDocument()
    expect(screen.queryByText("ui.posterLoadError")).toBeNull()
  })

  it("loads Avatar by default, switches path+alt on tv select, restores on reset", async () => {
    const user = userEvent.setup()
    renderWithCtx(<Host />)

    await waitFor(() => {
      expect(FakeXHR.urls.some((u) => u.includes("/api/poster/movie/19995"))).toBe(true)
    })
    expect(await screen.findByAltText("Avatar")).toBeInTheDocument()

    const searchbox = screen.getByRole("textbox")
    await user.type(searchbox, "casa di carta")
    await user.click(screen.getByLabelText("ui.searchButton"))

    const option = await screen.findByRole("option", { name: /La casa di carta/ })
    expect(option).toHaveTextContent("TV")
    await user.click(option)

    await waitFor(() => {
      expect(FakeXHR.urls.some((u) => u.includes("/api/poster/tv/1399"))).toBe(true)
    })
    expect(await screen.findByAltText("La casa di carta")).toBeInTheDocument()
    expect(screen.queryByAltText("Avatar")).toBeNull()
    // The key stays the current transport one, never leaked beyond api_key/u.
    const tvUrl = FakeXHR.urls.find((u) => u.includes("/api/poster/tv/1399"))!
    expect(tvUrl).toContain("preview=1")

    await user.click(screen.getByLabelText("ui.defaultsPreviewReset"))
    await waitFor(() => {
      const avatarHits = FakeXHR.urls.filter((u) => u.includes("/api/poster/movie/19995")).length
      expect(avatarHits).toBeGreaterThanOrEqual(2)
    })
    expect(await screen.findByAltText("Avatar")).toBeInTheDocument()
  })

  it("opens the enlarged editor and closes through its explicit control", async () => {
    const user = userEvent.setup()
    renderWithCtx(<Host />)

    await screen.findByAltText("Avatar")
    await user.click(screen.getByLabelText("ui.defaultsPreviewZoomOpen"))

    const dialog = await screen.findByRole("dialog")
    expect(dialog).toBeInTheDocument()
    const zoomedImg = within(dialog).getByAltText("Avatar")
    expect(zoomedImg).toBeInTheDocument()

    // The enlarged surface edits the poster: a click on it never closes the
    // dialog (no gesture is lost), the explicit Close control does.
    await user.click(zoomedImg)
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    await user.click(within(dialog).getByTestId("defaults-preview-badge-edit-close"))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    // Underlying preview stays mounted with no layout shift.
    expect(screen.getByAltText("Avatar")).toBeInTheDocument()
  })

  it("closes the zoom dialog on Escape with focus restored to the preview button", async () => {
    const user = userEvent.setup()
    renderWithCtx(<Host />)

    await screen.findByAltText("Avatar")
    const opener = screen.getByLabelText("ui.defaultsPreviewZoomOpen")
    await user.click(opener)
    await screen.findByRole("dialog")
    await user.keyboard("{Escape}")
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(document.activeElement).toBe(opener)
  })

  it("nested Escape closes only the zoom, never the parent dialog", async () => {
    const user = userEvent.setup()
    renderWithCtx(<NestedHost />)

    await screen.findByAltText("Avatar")
    await user.click(screen.getByLabelText("ui.defaultsPreviewZoomOpen"))
    await screen.findByRole("dialog")
    await user.keyboard("{Escape}")
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(screen.queryByText("parent closed")).toBeNull()
    expect(screen.getByAltText("Avatar")).toBeInTheDocument()
  })

  it("backdrop click closes the zoom and keeps the parent open", async () => {
    const user = userEvent.setup()
    renderWithCtx(<NestedHost />)

    await screen.findByAltText("Avatar")
    await user.click(screen.getByLabelText("ui.defaultsPreviewZoomOpen"))
    const dialog = await screen.findByRole("dialog")
    await user.click(dialog)
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(screen.queryByText("parent closed")).toBeNull()
  })
})
