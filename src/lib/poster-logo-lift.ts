import { inkBounds } from "./poster-layout-helpers"
import type { PosterComposite } from "./poster-render-helpers"

interface Rect { left: number; top: number; w: number; h: number }

async function inkRect(layer: PosterComposite): Promise<Rect | null> {
  const ink = await inkBounds(layer.input as Buffer)
  return ink ? { left: layer.left + ink.x, top: layer.top + ink.y, w: ink.w, h: ink.h } : null
}

/**
 * Passo finale anti-collisione: se un badge dal centro in giù tocca
 * l'inchiostro del logo titolo, il logo sale sopra di lui. Ritorna di quanto.
 * `attached` sono i layer posizionati rispetto al logo (`above`/`below`): non
 * fanno da ostacolo, il chiamante li sposta insieme al logo.
 */
export async function logoLiftFor(p: {
  logo: PosterComposite
  badges: readonly PosterComposite[]
  attached: ReadonlySet<PosterComposite>
  CH: number
}): Promise<number> {
  const { logo, badges, attached, CH } = p
  const own = await inkRect(logo)
  if (!own) return 0
  const gap = Math.round(6 * CH / 570)
  const obstacles = (await Promise.all(badges.filter((b) => !attached.has(b)).map(inkRect)))
    .filter((r): r is Rect => !!r && r.top + r.h / 2 >= CH * 0.45)
    // Dal basso verso l'alto: ogni salita può scoprire un nuovo ostacolo.
    .sort((a, b) => b.top - a.top)
  let top = own.top
  for (const r of obstacles) {
    const sideBySide = r.left >= own.left + own.w || r.left + r.w <= own.left
    if (sideBySide || r.top >= top + own.h || r.top + r.h <= top) continue
    top = r.top - gap - own.h
  }
  return Math.max(0, Math.min(own.top - top, own.top))
}
