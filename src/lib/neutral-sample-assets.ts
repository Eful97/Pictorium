import fsp from "node:fs/promises"
import path from "node:path"
import { renderSVG, TEXT_LOGO_RENDER_WIDTH } from "./svg-badge"

/**
 * Bundled artwork of the neutral style sample (`sample=neutral`, preview
 * only): a generated sunset base and the Pictorium logo. Never fetched from
 * the network, rendered once per process and reused (immutable bytes).
 *
 * The sentinel paths are what the render pipeline sees as `posterPath`,
 * `backdropPath` and `logoPath`; the pre-resolved buffers short-circuit every
 * download, so no sentinel ever reaches a URL builder.
 */
export const NEUTRAL_SAMPLE_POSTER_PATH = "pictorium:neutral"
export const NEUTRAL_SAMPLE_LOGO_PATH = "pictorium:logo"

const LOGO_FILE = path.join(process.cwd(), "public", "pictorium.svg")

/**
 * Stylized sunset (sun behind three mountain ridges): reads as a real poster,
 * keeps the badge areas dark enough, and gives the styles that take their
 * colour from the artwork (Ink, Split, …) something to pick up.
 */
function neutralBaseSvg(landscape: boolean): string {
  const [width, height] = landscape ? [1920, 1080] : [1000, 1500]
  const scene = landscape
    ? {
        sun: `cx="960" cy="470"`, sunR: 115, haloR: 520,
        ridges: [
          "M0 640L230 520 430 610 690 480 930 600 1180 500 1420 610 1660 500 1920 620V1080H0Z",
          "M0 740L260 640 520 750 800 630 1100 760 1370 650 1640 750 1920 660V1080H0Z",
          "M0 850L320 760 640 860 980 770 1300 870 1610 780 1920 850V1080H0Z",
        ],
      }
    : {
        sun: `cx="500" cy="720"`, sunR: 135, haloR: 480,
        ridges: [
          "M0 900L170 780 300 860 470 740 640 870 800 770 1000 890V1500H0Z",
          "M0 1010L140 920 330 1020 520 900 720 1030 870 940 1000 1000V1500H0Z",
          "M0 1130L210 1040 420 1140 640 1050 830 1140 1000 1080V1500H0Z",
        ],
      }
  const vertical = (id: string, stops: ReadonlyArray<readonly [number, string]>): string =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">`
    + stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("")
    + `</linearGradient>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<defs>`
    + vertical("sky", [[0, "#1d2347"], [0.38, "#6b3a63"], [0.62, "#d9693f"], [0.75, "#f0a05a"]])
    + vertical("sun", [[0, "#fff0cf"], [1, "#ffb469"]])
    + vertical("ridge0", [[0, "#8a4056"], [1, "#5a2c4c"]])
    + vertical("ridge1", [[0, "#4a2748"], [1, "#2a1a38"]])
    + vertical("ridge2", [[0, "#221734"], [1, "#0d0a18"]])
    + `<radialGradient id="halo"><stop offset="0" stop-color="#ffd9a0" stop-opacity="0.75"/><stop offset="1" stop-color="#ffd9a0" stop-opacity="0"/></radialGradient>`
    + `</defs>`
    + `<rect width="100%" height="100%" fill="url(#sky)"/>`
    + `<circle ${scene.sun} r="${scene.haloR}" fill="url(#halo)"/>`
    + `<circle ${scene.sun} r="${scene.sunR}" fill="url(#sun)"/>`
    + scene.ridges.map((d, index) => `<path d="${d}" fill="url(#ridge${index})"/>`).join("")
    + `</svg>`
}

let portraitBase: Promise<Buffer> | null = null
let landscapeBase: Promise<Buffer> | null = null
let logo: Promise<Buffer> | null = null

/** A failed render is not memoized: the next request retries. */
function memo(slot: Promise<Buffer> | null, make: () => Promise<Buffer>, set: (p: Promise<Buffer> | null) => void): Promise<Buffer> {
  if (slot) return slot
  const next = make().catch((error: unknown) => {
    set(null)
    throw error
  })
  set(next)
  return next
}

export function neutralSampleBase(landscape: boolean): Promise<Buffer> {
  return landscape
    ? memo(landscapeBase, () => renderSVG(neutralBaseSvg(true), 1920), (p) => { landscapeBase = p })
    : memo(portraitBase, () => renderSVG(neutralBaseSvg(false), 1000), (p) => { portraitBase = p })
}

export function neutralSampleLogo(): Promise<Buffer> {
  return memo(logo, async () => renderSVG(await fsp.readFile(LOGO_FILE, "utf8"), TEXT_LOGO_RENDER_WIDTH), (p) => { logo = p })
}
