import { describe, expect, it } from "vitest"
import { ratingIconKey } from "@/lib/rating-icon"
import { loadSeparateRatingLogo } from "@/lib/separate-rating-renderer"

describe("ratingIconKey", () => {
  it("usa il confine 60% sulla scala interna 0–10", () => {
    expect(ratingIconKey("tomatoes", 5.9)).toBe("tomatoes-rotten")
    expect(ratingIconKey("tomatoes", 6)).toBe("tomatoes")
    expect(ratingIconKey("tomatoes", 10)).toBe("tomatoes")
    expect(ratingIconKey("popcorntime", 5.9)).toBe("popcorntime-stale")
    expect(ratingIconKey("popcorntime", 6)).toBe("popcorntime")
  })

  it("senza voto, o per altre fonti, non cambia icona", () => {
    expect(ratingIconKey("tomatoes")).toBe("tomatoes")
    expect(ratingIconKey("popcorntime", Number.NaN)).toBe("popcorntime")
    expect(ratingIconKey("imdb", 2)).toBe("imdb")
  })

  it("il loader disegna davvero due marchi diversi ai lati del confine", async () => {
    for (const source of ["tomatoes", "popcorntime"]) {
      const good = await loadSeparateRatingLogo(source, 32, 6)
      const bad = await loadSeparateRatingLogo(source, 32, 5.9)
      expect(good && bad).toBeTruthy()
      expect(good!.png.equals(bad!.png)).toBe(false)
    }
  })
})
