/**
 * Fixed artwork of the two seasonal scenes (see `seasonal-theme.ts`): the
 * Halloween sweets bag ("Dolcetti") and the Christmas parcel ("Pacco").
 * Same for every title, so `scene-layout.ts` rasterizes each piece once.
 * Coordinates are the scene design grid: 760x1140 portrait, 1168x657 landscape.
 */

/** Hanging price tag that carries rank or score: position, tilt and scale, shared with the text printed on it. */
export interface TagPlace { readonly x: number; readonly y: number; readonly rotate: number; readonly scale: number }

const n = (v: number) => Number(v.toFixed(1))
const place = (x: number, y: number, rotate: number, scale = 1) => `transform="translate(${n(x)} ${n(y)}) rotate(${rotate}) scale(${scale})"`

/** Repeatable noise: equal requests give equal posters. */
function seeded(seed: number): () => number {
  let s = seed * 7919 + 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const starPath = "M0-1 .24-.32.95-.31.38.12.59.81 0 .4-.59.81-.38.12-.95-.31-.24-.32z"
const batPath = "M0-3C2-7 3-9 4-12 5-9 7-9 8-12 9-8 10-6 12-4 20-12 32-13 44-8 36-6 33-1 32 6 27 1 22 2 19 7 16 4 12 5 6 14 0 5-4 4-7 7-10 2-15 1-20 6-21-1-24-6-32-8-20-13-8-12 0-3z"

/** `lift` is the shadow of small things on the sheet, `drop` the one of the sheet on the artwork, `grain` paper fibres. */
const DEFS = `<filter id="lift" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-opacity="0.45"/></filter>` +
  `<filter id="drop" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="14" flood-opacity="0.6"/></filter>` +
  `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="9"/><feColorMatrix values="0 0 0 0 0.25  0 0 0 0 0.14  0 0 0 0 0.05  0.5 0 0 0 -0.18"/></filter>`

const tagPlate = (t: TagPlace, paper: string, ring: string) =>
  `<g ${place(t.x, t.y, t.rotate, t.scale)} filter="url(#lift)"><path fill="${paper}" stroke="#000" stroke-opacity="0.15" stroke-width="2" d="M-52 36-22 0H22L52 36V176H-52z"/><circle cy="20" r="9" fill="${ring}" stroke="#c9a04a" stroke-width="3"/></g>`

// -------------------------------------------------------- Halloween: sweets

export const SWEETS_TAG = {
  portrait: { x: 658, y: 940, rotate: 7, scale: 0.95 },
  landscape: { x: 1026, y: 430, rotate: 7, scale: 0.98 },
} as const satisfies Record<string, TagPlace>

function candyCorn(x: number, y: number, scale: number, rotate: number): string {
  return `<g ${place(x, y, rotate, scale)} filter="url(#lift)"><g clip-path="url(#corn)"><rect x="-50" y="-60" width="100" height="42" fill="#fffaf0"/><rect x="-50" y="-20" width="100" height="40" fill="#ff8a1c"/><rect x="-50" y="18" width="100" height="40" fill="#ffcf33"/>` +
    `<path fill="#fff" fill-opacity="0.45" d="M-8-46C-14-20-28 14-30 34L-20 36C-18 12-8-18-2-44z"/></g></g>`
}

function sweet(x: number, y: number, scale: number, rotate: number, color: string, swirl: string): string {
  return `<g ${place(x, y, rotate, scale)} filter="url(#lift)"><path fill="${color}" d="M-34 0-74-28-66-8-80 4-68 14-72 32zM34 0 74-28 66-8 80 4 68 14 72 32z"/><path stroke="#000" stroke-opacity="0.25" stroke-width="2.5" d="M-40-2-68-16M-40 2-68 20M40-2 68-16M40 2 68 20"/><circle r="38" fill="${color}"/>` +
    `<path fill="${swirl}" d="M0 0C-8-16-4-32 8-37A38 38 0 0 1 32-20C18-22 6-12 0 0zM0 0C18-4 32 4 36 14A38 38 0 0 1 14 36C20 22 12 8 0 0zM0 0C6 18-2 32-14 36A38 38 0 0 1-35 14C-20 18-6 12 0 0zM0 0C-18 2-32-6-36-14A38 38 0 0 1-14-36C-20-20-12-6 0 0z"/>` +
    `<ellipse cx="-13" cy="-17" rx="12" ry="7" fill="#fff" fill-opacity="0.6" transform="rotate(-35 -13 -17)"/></g>`
}

function lollipop(x: number, y: number, scale: number, rotate: number, color: string, swirl: string): string {
  return `<g ${place(x, y, rotate, scale)} filter="url(#lift)"><rect x="-6" y="40" width="12" height="170" rx="6" fill="#fff6e6"/><circle r="66" fill="${color}"/>` +
    `<path fill="none" stroke="${swirl}" stroke-width="13" stroke-linecap="round" d="M0 0C10-12 24 2 12 16-6 32-34 14-28-10-20-42 24-46 40-16 54 18 28 52-8 50-32 48-48 30-52 12"/><ellipse cx="-26" cy="-34" rx="18" ry="9" fill="#fff" fill-opacity="0.6" transform="rotate(-38 -26 -34)"/></g>`
}

/** Orange paper bag with a pinked edge, open over the artwork: sweets poke out of it. */
function sweetsBag(landscape: boolean): string {
  const [W, H] = landscape ? [1168, 657] : [760, 1140]
  const edge = landscape ? 700 : 850
  const step = landscape ? 26.28 : 25.3333
  const teeth: string[] = []
  for (let i = 0; i * step <= (landscape ? H : W) + 1; i++) {
    const [along, across] = [n(i * step), edge + (i % 2 ? 0 : 22)]
    teeth.push(landscape ? `${across} ${along}` : `${along} ${across}`)
  }
  const rim = `M${teeth.join("L")}`
  const bag = `${rim}${landscape ? `L${W} ${H}V0z` : `V${H}H0z`}`
  let print = ""
  for (let row = 0; row < 14; row++) for (let col = 0; col < 12; col++) {
    const [x, y] = [(landscape ? edge + 40 : 0) + col * 82 + (row % 2) * 41, (landscape ? 20 : edge + 58) + row * 68]
    if (x > W + 30 || y > H + 30) continue
    const kind = (col + row * 2) % 3
    print += `<g ${place(x, y, 0, 0.62)}>${kind === 0 ? `<path d="${batPath}"/>` : kind === 1 ? `<path transform="scale(14)" d="${starPath}"/>` : `<circle r="7"/>`}</g>`
  }
  const folds = landscape ? `M1130 0V${H}M740 0L760 ${H}` : `M34 ${edge + 20}V${H}M726 ${edge + 20}V${H}`
  const sweets = landscape
    ? lollipop(702, 470, 0.78, -16, "#7b3fd0", "#ffb52e") + candyCorn(676, 590, 0.86, -24) + sweet(770, 582, 0.78, 14, "#7bc93a", "#eaffc8") + candyCorn(842, 600, 0.72, 30) + sweet(700, 646, 0.8, -10, "#e5304a", "#ffe1e1")
    : `<g transform="translate(760 ${edge}) scale(0.8) translate(-760 -742)">` + lollipop(622, 690, 1.02, 14, "#7b3fd0", "#ffb52e") + lollipop(520, 716, 0.78, -12, "#e5304a", "#fff0dc") + candyCorn(438, 742, 0.88, -20) + sweet(702, 776, 0.92, -14, "#7bc93a", "#eaffc8") + sweet(556, 794, 0.95, 8, "#ff8a1c", "#fff0c8") + candyCorn(642, 808, 0.86, 24) + candyCorn(478, 808, 0.64, 64) + `</g>`
  return `<defs>${DEFS}<linearGradient id="bag" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4741c"/><stop offset="1" stop-color="#c94a0a"/></linearGradient><clipPath id="shape"><path d="${bag}"/></clipPath><clipPath id="corn"><path d="M0-52C12-52 42 26 40 38 38 50-38 50-40 38-42 26-12-52 0-52z"/></clipPath></defs>` +
    `<path d="${bag}" fill="url(#bag)" filter="url(#drop)"/><g clip-path="url(#shape)"><g fill="#b8420a" fill-opacity="0.5">${print}</g><rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.5"/>` +
    `<path fill="none" stroke="#000" stroke-opacity="0.16" stroke-width="3" d="${folds}"/><path fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="3" d="${rim}"/></g>` +
    sweets + tagPlate(SWEETS_TAG[landscape ? "landscape" : "portrait"], "#fbf4e4", "#3a2614")
}

// -------------------------------------------------------- Christmas: parcel

export const PARCEL_TAG = {
  portrait: { x: 644, y: 912, rotate: 8, scale: 0.98 },
  landscape: { x: 730, y: 496, rotate: 8, scale: 0.82 },
} as const satisfies Record<string, TagPlace>

function parcelPaper(landscape: boolean): string {
  const [W, H] = landscape ? [1168, 657] : [760, 1140]
  return `<defs>${DEFS}<linearGradient id="kraft" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d3a873"/><stop offset="1" stop-color="#b58552"/></linearGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#kraft)"/><rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.7"/><path fill="none" stroke="#7b5226" stroke-opacity="0.35" stroke-width="2" d="M0 ${H - 14}H${W}M${W - 14} 0V${H}"/>`
}

/** One twig as a single path: needles on both sides, shorter towards the tip. */
function twig(rnd: () => number, x: number, y: number, angle: number, length: number): string {
  let d = `M${n(x)} ${n(y)}l${n(Math.cos(angle) * length)} ${n(Math.sin(angle) * length)}`
  const count = Math.round(length / 5)
  for (let i = 0; i < count; i++) {
    const t = i / count
    const needle = Math.min(34, length * (0.24 - t * 0.12)) * (0.85 + rnd() * 0.3)
    for (const side of [-1, 1]) {
      const a = angle + side * (0.85 - t * 0.35)
      d += `M${n(x + Math.cos(angle) * length * t)} ${n(y + Math.sin(angle) * length * t)}l${n(Math.cos(a) * needle)} ${n(Math.sin(a) * needle)}`
    }
  }
  return d
}

function firBranch(x: number, y: number, angle: number, length: number, seed: number): string {
  const rnd = seeded(seed)
  // Angle from the main stem, share of its length, how far along the stem it starts.
  const twigs = [[0, 1, 0], [0.27, 0.86, 0], [-0.27, 0.86, 0], [0.58, 0.62, 0], [-0.58, 0.62, 0], [0.5, 0.42, 0.42], [-0.5, 0.42, 0.42], [0.45, 0.3, 0.66], [-0.45, 0.3, 0.66]]
  return `<g filter="url(#lift)" fill="none" stroke-linecap="round">${twigs.reverse().map(([turn, share, along]) => {
    const [bx, by] = [x + Math.cos(angle) * length * along, y + Math.sin(angle) * length * along]
    const a = angle + turn + (rnd() - 0.5) * 0.1
    const l = length * share
    return `<path stroke="#0b2b1d" stroke-width="4.5" d="${twig(rnd, bx, by, a, l)}"/><path stroke="#1f6a45" stroke-width="2.6" d="${twig(rnd, bx, by, a, l)}"/><path stroke="#5fae74" stroke-width="1.2" d="${twig(rnd, bx - 1, by - 1, a, l * 0.97)}"/>` +
      `<path stroke="#6b4a2c" stroke-width="3" d="M${n(bx)} ${n(by)}l${n(Math.cos(a) * l * 0.8)} ${n(Math.sin(a) * l * 0.8)}"/>`
  }).join("")}</g>`
}

const TWINE = "#fdf6e8"
const RED = "#cf2733"
const twine = (d: string) =>
  `<path d="${d}" stroke="#000" stroke-opacity="0.32" stroke-width="12" transform="translate(3 5)"/><path d="${d}" stroke="${TWINE}" stroke-width="10"/><path d="${d}" stroke="${RED}" stroke-width="10" stroke-dasharray="9 9"/>`

/** Red and white twine around the parcel, tied over fir, cinnamon and berries. */
function parcelTwine(landscape: boolean): string {
  const [W, H] = landscape ? [1168, 657] : [760, 1140]
  const [x, y] = landscape ? [700, 424] : [620, 850]
  const cinnamon = (cx: number, cy: number, rotate: number) =>
    `<g ${place(cx, cy, rotate)}><rect x="-10" y="-95" width="20" height="190" rx="9" fill="#8a4a22"/><rect x="-6" y="-95" width="5" height="190" fill="#c47a43"/><rect x="3" y="-95" width="3" height="190" fill="#5b2c12"/></g>`
  const berries = [[0, 0], [17, -6], [8, 13]].map(([dx, dy]) => `<circle cx="${dx}" cy="${dy}" r="10" fill="url(#berry)"/><circle cx="${dx - 3}" cy="${dy - 3.5}" r="2.5" fill="#fff" fill-opacity="0.8"/>`).join("")
  return `<defs>${DEFS}<radialGradient id="berry" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#ff8078"/><stop offset="0.5" stop-color="#d01f2d"/><stop offset="1" stop-color="#6d0914"/></radialGradient>` +
    `<linearGradient id="edge" x1="0" y1="0" x2="${landscape ? 1 : 0}" y2="${landscape ? 0 : 1}"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>` +
    (landscape ? `<rect x="${x}" width="22" height="${H}" fill="url(#edge)"/>` : `<rect y="${y}" width="${W}" height="24" fill="url(#edge)"/>`) +
    `<g fill="none">${[-8, 8].map((o) => twine(`M${x + o} 0V${H}`)).join("")}${[-8, 8].map((o) => twine(`M0 ${y + o}H${W}`)).join("")}</g>` +
    `<g transform="translate(${x} ${y}) scale(${landscape ? 1 : 0.8}) translate(${-x} ${-y})">` +
    firBranch(x - 10, y + 6, Math.PI + 0.35, landscape ? 210 : 240, 5) + firBranch(x + 6, y + 4, landscape ? 0.42 : -0.55, landscape ? 190 : 180, 8) +
    cinnamon(x - 46, y - 34, 62) + cinnamon(x - 34, y - 12, 74) +
    `<g fill="none" stroke-linecap="round" transform="translate(${x} ${y})">${[
      "M0 0C-30-90-150-96-140-28S-40 10 0 0",
      "M0 0C30-90 140-90 132-26S40 10 0 0",
      "M0 0C-20 50-70 50-86 104",
      "M0 0C14 40 34 50 30 84",
    ].map(twine).join("").replaceAll(`stroke-dasharray="9 9"`, `stroke-dasharray="9 9" stroke-linecap="butt"`)}</g>` +
    `<circle cx="${x}" cy="${y}" r="17" fill="${RED}" stroke="${TWINE}" stroke-width="5"/><g ${place(x - 74, y + 22, 0, landscape ? 1 : 1.2)}>${berries}</g></g>` +
    tagPlate(PARCEL_TAG[landscape ? "landscape" : "portrait"], "#fbf4e4", "#a5763f")
}

const both = (draw: (landscape: boolean) => string) => ({ portrait: draw(false), landscape: draw(true) })

export const SWEETS_BAG = both(sweetsBag)
export const PARCEL_PAPER = both(parcelPaper)
export const PARCEL_TWINE = both(parcelTwine)
