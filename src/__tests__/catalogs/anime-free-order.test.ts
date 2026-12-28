import { describe, expect, it } from "vitest"
import { ANIME_FREE_ORDER_MARKER, partitionAnimeCatalogsLast } from "@/lib/catalog-definitions"
import { keepAnimeMarker } from "@/lib/catalog-reorder"

const list = [{ id: "pictorium-anime" }, { id: "pictorium-jw-movies" }]

describe("anime in fondo salvo spostamento", () => {
  it("senza marcatore nell'ordine vanno in fondo, con il marcatore restano dove sono", () => {
    expect(partitionAnimeCatalogsLast(list, ["pictorium-anime", "pictorium-jw-movies"]).map((c) => c.id)).toEqual(["pictorium-jw-movies", "pictorium-anime"])
    expect(partitionAnimeCatalogsLast(list, ["pictorium-anime", ANIME_FREE_ORDER_MARKER])).toEqual(list)
  })

  it("chi salva un ordine senza toccare gli anime conserva il marcatore", () => {
    expect(keepAnimeMarker([ANIME_FREE_ORDER_MARKER], ["a"])).toEqual(["a", ANIME_FREE_ORDER_MARKER])
    expect(keepAnimeMarker([], ["a"])).toEqual(["a"])
  })
})
