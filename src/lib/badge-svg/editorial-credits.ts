import { formatVoteCount } from "../rating-weights"
import type { BadgeFont } from "../badge-styles"
import { TYPE_ICON_PATHS, TYPE_ICON_INK_W } from "../type-icon-glyphs"
import { escSvg, estimateTextWidth, fontFamilyFor } from "./core"
import { GenreParts, GenreSeparator, normalizeParts, round2, starPath, starToneDefs } from "./genre-basic"
import { accessibleInkHex, usableAccent } from "./genre-styles"
import { TOP_SHADOW_PAD, badgeTextBox, bareInkShadow } from "./primitives"

/** Text-only parts: the material builders reused by top badges (rank/extra label). */
export const TOP_TEXT_ONLY: GenreParts = { showGenre: true, showYear: false, showRating: false }


/** Glifo separatore delle righe editorial/credits (`auto` = resa storica dello stile). */
function lineSeparator(sep: GenreSeparator, autoGlyph: string): string {
  if (sep === "dot") return "\u00b7"
  if (sep === "bar") return "|"
  if (sep === "slash") return "/"
  return sep === "none" ? "" : autoGlyph
}


/** Margine laterale dei marchi editoriali qualità/età (em di fs). */
export const EDITORIAL_MARK_PAD_X_FACTOR = 0.35


/** Tracking dell'etichetta editoriale (em di fs). */
export const EDITORIAL_TRACKING_EM = 0.18


/** Votanti dopo il voto ★: più piccoli e attenuati. Senza dato non occupa spazio. */
function voterSuffix(votes: number | null | undefined, fs: number, font: BadgeFont | undefined) {
  const text = votes ? formatVoteCount(votes) : ""
  const size = Math.round(fs * 0.72)
  const w = text ? Math.round(estimateTextWidth(text, size, font)) : 0
  return {
    w,
    extra: text ? w + Math.round(fs * 0.35) : 0,
    el: (x: number, y: number) => text
      ? `<text x="${round2(x)}" y="${round2(y)}" dominant-baseline="central" font-family="${fontFamilyFor(text, font)}" font-weight="600" font-size="${size}" fill-opacity="0.65" textLength="${w}" lengthAdjust="spacingAndGlyphs">${text}</text>`
      : "",
  }
}

/**
 * Stile `editoriale` (genere/rating): tipografia maiuscola Oswald SemiBold
 * con tracking largo, separatori "·", stella + voto, e una lineetta sottile
 * centrata sopra. Nessuna placca: sempre bianco con ombra
 * morbida (nessuna polarità chiaro/scuro). Usa sempre Oswald (è parte dello stile), salvo
 * ebraico/arabo che restano Rubik via `fontFamilyFor`.
 */
export function buildGenreEditorialSvg(genreName: string, voteStr: string, yearStr: string, fs0: number, parts?: GenreParts) {
  const opts = normalizeParts(parts)
  const fs = Math.round(fs0 * 0.92)
  const ls = round2(fs * EDITORIAL_TRACKING_EM)
  const ink = "rgba(255,255,255,0.95)"
  const segs: { kind: "text" | "star" | "sep" | "icon"; text: string }[] = []
  const sepGlyph = lineSeparator(opts.separator, "·")
  const pushSep = () => { if (segs.length && sepGlyph) segs.push({ kind: "sep", text: sepGlyph }) }
  if (opts.typeIcon) segs.push({ kind: "icon", text: "" })
  if (opts.showGenre && genreName) { pushSep(); segs.push({ kind: "text", text: genreName.toLocaleUpperCase() }) }
  if (opts.showYear && yearStr) { pushSep(); segs.push({ kind: "text", text: yearStr }) }
  if (opts.showRating && voteStr) { pushSep(); segs.push({ kind: "star", text: voteStr }) }
  const gap = Math.round(fs * 0.55)
  const starW = Math.round(fs * 0.8)
  const starGap = Math.round(fs * 0.25)
  const textW = (text: string) => estimateTextWidth(text, fs, "oswald") + ls * Math.max(0, [...text].length - 1)
  const iconW = Math.round(fs * 0.8)
  const count = voterSuffix(opts.voteCount, fs, "oswald")
  const widths = segs.map((sg) => sg.kind === "icon" ? iconW : (sg.kind === "star" ? starW + starGap + count.extra : 0) + textW(sg.text))
  const contentW = widths.reduce((acc, w) => acc + w, 0) + gap * Math.max(0, segs.length - 1)
  const pad = Math.round(fs * 0.6)
  const ruleGap = Math.round(fs * 0.4)
  const textH = Math.round(fs * 1.1)
  const renderW = Math.max(1, Math.round(contentW + pad * 2))
  const ruleY = Math.round(pad * 0.5)
  // Margine basso = riserva ombra degli altri stili: stessa linea visiva.
  const renderH = Math.round(ruleY + 1.5 + ruleGap + textH + TOP_SHADOW_PAD)
  const ty = ruleY + 1.5 + ruleGap + textH / 2
  const textEl = (text: string, x: number, w: number, extra = "") =>
    `<text x="${round2(x)}" y="${round2(ty)}" dominant-baseline="central" font-family="${fontFamilyFor(text, "oswald")}" font-weight="600" font-size="${fs}" letter-spacing="${ls}"${extra} textLength="${Math.max(1, Math.round(w))}" lengthAdjust="spacing">${escSvg(text)}</text>`
  let x = pad
  let out = ""
  segs.forEach((sg, i) => {
    if (sg.kind === "icon" && opts.typeIcon) {
      const k = iconW / TYPE_ICON_INK_W
      out += `<path fill-rule="evenodd" transform="translate(${round2(x - 3 * k)},${round2(ty - 12 * k)}) scale(${round2(k)})" d="${TYPE_ICON_PATHS[opts.typeIcon]}"/>`
    } else if (sg.kind === "star") {
      const r = starW / 2
      out += `<g transform="translate(${round2(x + r)},${round2(ty + r * 0.0955)})"${opts.starTone === "gold" ? ' fill="url(#starg)"' : ""}><path d="${starPath(r)}"/></g>`
      out += textEl(sg.text, x + starW + starGap, widths[i] - starW - starGap - count.extra)
      out += count.el(x + widths[i] - count.w, ty)
    } else {
      out += textEl(sg.text, x, widths[i], sg.kind === "sep" ? ` fill-opacity="0.7"` : "")
    }
    x += widths[i] + gap
  })
  const ruleW = Math.round(fs * 2.8)
  const rule = `<rect x="${round2((renderW - ruleW) / 2)}" y="${ruleY}" width="${ruleW}" height="1.5" fill-opacity="0.85"/>`
  const shadowDef = `<filter id="ged" x="-10%" y="-40%" width="120%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.75"/></filter>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${starToneDefs(parts)}${shadowDef}</defs><g fill="${ink}" filter="url(#ged)">${rule}${out}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


/** Tracking della riga `credits` (em di fs). */
export const CREDITS_TRACKING_EM = 0.24

/**
 * Floor del font `credits`. La riga è già la più piccola del sistema (0.62×fs
 * del badge), e il tracking largo peggiora la resa man mano che il font
 * scende: a 165px di poster il fattore dava 8px, il vecchio floor, cioè un
 * testo con tracking 0.24em praticamente illeggibile. 10px resta la soglia
 * minima in cui le maiuscole spaziate continuano a leggersi.
 */
const CREDITS_MIN_FS = 10

/** Larghezza della linea `credits` come frazione della larghezza badge (`pw`). */
export const CREDITS_RULE_WIDTH_FACTOR = 0.82


/**
 * Stile `credits` (genere/rating): linea sottile a tutta larghezza nell'accento
 * (assente → inchiostro neutro) con sotto una riga maiuscola spaziata
 * `ANNO / GENERE / ★ voto` allineata a sinistra, come i titoli di coda. Nessuna
 * placca. Il testo resta neutro (leggibile su ogni scena), l'accento dipinge la
 * linea e i separatori. Pensato con `bottomAnchor=bl` sotto il logo a sinistra.
 */
export function buildGenreCreditsSvg(genreName: string, voteStr: string, yearStr: string, fs0: number, bottomLight: boolean, accentColor: string | undefined, pw: number, parts?: GenreParts, font?: BadgeFont) {
  const opts = normalizeParts(parts)
  const fs = Math.max(CREDITS_MIN_FS, Math.round(fs0 * 0.62))
  const ls = round2(fs * CREDITS_TRACKING_EM)
  const ink = bottomLight ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.92)"
  // Linea e separatori senza placca: accento schiarito/scurito quanto basta (come `ink`).
  const accent = accessibleInkHex(usableAccent(accentColor), bottomLight).base
  const segs: { kind: "text" | "star" | "sep" | "icon"; text: string }[] = []
  const sepGlyph = lineSeparator(opts.separator, "/")
  const pushSep = () => { if (segs.length && sepGlyph) segs.push({ kind: "sep", text: sepGlyph }) }
  if (opts.typeIcon) segs.push({ kind: "icon", text: "" })
  if (opts.showYear && yearStr) { pushSep(); segs.push({ kind: "text", text: yearStr }) }
  if (opts.showGenre && genreName) { pushSep(); segs.push({ kind: "text", text: genreName.toLocaleUpperCase() }) }
  if (opts.showRating && voteStr) { pushSep(); segs.push({ kind: "star", text: voteStr }) }
  const gap = Math.round(fs * 1.1)
  const starW = Math.round(fs * 0.8)
  const starGap = Math.round(fs * 0.3)
  const textW = (text: string) => estimateTextWidth(text, fs, font) + ls * Math.max(0, [...text].length - 1)
  const iconW = Math.round(fs * 0.9)
  const count = voterSuffix(opts.voteCount, fs, font)
  const widths = segs.map((sg) => sg.kind === "icon" ? iconW : sg.kind === "sep" ? Math.round(fs * 0.4) : (sg.kind === "star" ? starW + starGap + count.extra : 0) + textW(sg.text))
  const contentW = widths.reduce((acc, w) => acc + w, 0) + gap * Math.max(0, segs.length - 1)
  const padX = 3
  const ruleH = Math.max(2, Math.round(fs * 0.14))
  const ruleGap = Math.round(fs * 0.9)
  const textH = Math.round(fs * 1.1)
  const renderW = Math.max(1, Math.round(Math.max(contentW + padX * 2 + ls, pw * CREDITS_RULE_WIDTH_FACTOR)))
  const ruleY = 2
  const ty = ruleY + ruleH + ruleGap + textH / 2
  const renderH = Math.round(ruleY + ruleH + ruleGap + textH + TOP_SHADOW_PAD)
  const family = fontFamilyFor(genreName || yearStr || voteStr, font)
  const textEl = (text: string, x: number, w: number, fill?: string) =>
    `<text x="${round2(x)}" y="${round2(ty)}" dominant-baseline="central" font-family="${family}" font-weight="500" font-size="${fs}" letter-spacing="${ls}"${fill ? ` fill="${fill}"` : ""} textLength="${Math.max(1, Math.round(w))}" lengthAdjust="spacing">${escSvg(text)}</text>`
  let x = padX
  let out = ""
  segs.forEach((sg, i) => {
    if (sg.kind === "icon" && opts.typeIcon) {
      const k = iconW / TYPE_ICON_INK_W
      out += `<path fill-rule="evenodd" transform="translate(${round2(x - 3 * k)},${round2(ty - 12 * k)}) scale(${round2(k)})" d="${TYPE_ICON_PATHS[opts.typeIcon]}"/>`
    } else if (sg.kind === "star") {
      const r = starW / 2
      out += `<g transform="translate(${round2(x + r)},${round2(ty + r * 0.0955)})"${opts.starTone === "gold" ? ' fill="url(#starg)"' : ""}><path d="${starPath(r)}"/></g>`
      out += textEl(sg.text, x + starW + starGap, widths[i] - starW - starGap - count.extra)
      out += count.el(x + widths[i] - count.w, ty)
    } else if (sg.kind === "sep") {
      out += textEl(sg.text, x, widths[i], accent ?? ink)
    } else {
      out += textEl(sg.text, x, widths[i])
    }
    x += widths[i] + gap
  })
  const rule = `<rect x="${padX}" y="${ruleY}" width="${Math.max(1, renderW - padX * 2)}" height="${ruleH}" fill="${accent ?? ink}"/>`
  const shadowDef = bottomLight ? "" : `<filter id="gcr" x="-10%" y="-40%" width="120%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="0.7"/></filter>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${starToneDefs(parts)}${shadowDef}</defs><g fill="${ink}"${bottomLight ? "" : ` filter="url(#gcr)"`}>${rule}${out}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


/**
 * Stile `credits` (classifica/extra): stessa lingua del genere `credits` per i
 * badge in alto — etichetta maiuscola spaziata allineata a sinistra con una
 * linea accent larga come il testo SOTTO (il badge pende dal bordo alto).
 * Nessuna placca; ombra morbida su banda scura. Ancorato come `corner`.
 */
export function buildCreditsLabelSvg(label: string, fs0: number, light: boolean, accentColor: string | undefined, font?: BadgeFont) {
  const text = label.toLocaleUpperCase()
  const fs = Math.max(CREDITS_MIN_FS, Math.round(fs0 * 0.62))
  const ls = round2(fs * CREDITS_TRACKING_EM)
  const ink = light ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.92)"
  const accent = accessibleInkHex(usableAccent(accentColor), light).base
  const padX = 3
  const padTop = 2
  const textH = Math.round(fs * 1.1)
  const ruleH = Math.max(2, Math.round(fs * 0.14))
  const ruleGap = Math.round(fs * 0.5)
  const textW = Math.round(estimateTextWidth(text, fs, font) + ls * Math.max(0, [...text].length - 1))
  // + tracking: l'ultimo glifo sfora la stima di ~1 lettera-spaziatura (ritagliato altrimenti).
  const renderW = Math.max(1, textW + padX * 2 + Math.round(ls))
  const ty = padTop + textH / 2
  const ruleY = padTop + textH + ruleGap
  const renderH = Math.round(ruleY + ruleH + TOP_SHADOW_PAD)
  const shadowDef = light ? "" : `<filter id="gcl" x="-10%" y="-40%" width="120%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="0.7"/></filter>`
  const textEl = `<text x="${padX}" y="${round2(ty)}" dominant-baseline="central" font-family="${fontFamilyFor(text, font)}" font-weight="500" font-size="${fs}" letter-spacing="${ls}" textLength="${Math.max(1, textW)}" lengthAdjust="spacing">${escSvg(text)}</text>`
  const rule = `<rect x="${padX}" y="${ruleY}" width="${Math.max(1, textW)}" height="${ruleH}" fill="${accent ?? ink}"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${shadowDef}</defs><g fill="${ink}"${light ? "" : ` filter="url(#gcl)"`}>${textEl}${rule}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


/**
 * Etichetta editoriale a riga singola (classifica/extra): maiuscolo Oswald 600
 * tracciato come il genere `editoriale`, lineetta sottile SOTTO (il badge sta
 * in alto), nessuna placca, sempre bianco con ombra morbida sul testo.
 * `padTop` = riserva sopra come la pill (il badge galleggia sotto il bordo).
 */
export function buildEditorialLabelSvg(label: string, fs0: number, padTop = TOP_SHADOW_PAD) {
  const text = label.toLocaleUpperCase()
  const fs = Math.round(fs0 * 0.95)
  const ls = round2(fs * EDITORIAL_TRACKING_EM)
  const textW = estimateTextWidth(text, fs, "oswald") + ls * Math.max(0, [...text].length - 1)
  const pad = Math.round(fs * 0.6)
  const textH = Math.round(fs * 1.1)
  const ruleGap = Math.round(fs * 0.35)
  const renderW = Math.max(1, Math.round(textW + pad * 2))
  const ty = padTop + textH / 2
  const ruleY = Math.round(padTop + textH + ruleGap)
  const renderH = ruleY + 2 + TOP_SHADOW_PAD
  const ink = "rgba(255,255,255,0.95)"
  const ruleW = Math.round(Math.min(textW, fs * 2.8))
  const shadowDef = `<filter id="gel" x="-10%" y="-40%" width="120%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.75"/></filter>`
  const body = `<text x="${round2(renderW / 2)}" y="${round2(ty)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(text, "oswald")}" font-weight="600" font-size="${fs}" letter-spacing="${ls}" textLength="${Math.max(1, Math.round(textW))}" lengthAdjust="spacing">${escSvg(text)}</text>` +
    `<rect x="${round2((renderW - ruleW) / 2)}" y="${ruleY}" width="${ruleW}" height="1.5" fill-opacity="0.85"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${shadowDef}</defs><g fill="${ink}" filter="url(#gel)">${body}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


/**
 * Marchio editoriale del gruppo qualità (tier, età, marchi A/V): STESSA scatola
 * di testo degli altri marchi (`badgeTextBox` + riserva `TOP_SHADOW_PAD`, così
 * colonna/home/anchor restano invariati), contenuto = etichetta maiuscola
 * Oswald 600 tracciata con lineetta sottile sotto, nessuna placca. `targetW`
 * pinna la colonna comune (font ridotto per stare dentro, mai stirato).
 */
export function buildEditorialMarkSvg(label: string, fs: number, targetW?: number) {
  const text = label.toLocaleUpperCase()
  // Senza placca la scatola piena (1.8fs) lascia troppo vuoto tra i marchi
  // della colonna: altezza 1.35fs e margini laterali 0.35fs (la pila avanza
  // per altezza visibile, quindi il gruppo resta compatto).
  const { glyphFs, totalW } = badgeTextBox(text, fs, EDITORIAL_MARK_PAD_X_FACTOR, "oswald", targetW)
  const boxH = Math.round(fs * 1.35)
  const efs = Math.round(glyphFs * 0.92)
  const ls = round2(efs * 0.12)
  const maxTextW = Math.max(1, totalW - Math.round(glyphFs * 0.3) * 2)
  const textW = Math.min(maxTextW, estimateTextWidth(text, efs, "oswald") + ls * Math.max(0, [...text].length - 1))
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const cx = TOP_SHADOW_PAD + totalW / 2
  const ty = TOP_SHADOW_PAD + boxH / 2 - efs * 0.08
  const ruleW = Math.round(Math.min(textW, efs * 1.6))
  const ruleY = Math.round(TOP_SHADOW_PAD + boxH / 2 + efs * 0.62)
  const ink = "rgba(255,255,255,0.95)"
  const shadowDef = bareInkShadow("gem")
  const body = `<text x="${round2(cx)}" y="${round2(ty)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(text, "oswald")}" font-weight="600" font-size="${efs}" letter-spacing="${ls}" textLength="${Math.max(1, Math.round(textW))}" lengthAdjust="spacing">${escSvg(text)}</text>` +
    `<rect x="${round2(cx - ruleW / 2)}" y="${ruleY}" width="${ruleW}" height="1.5" fill-opacity="0.8"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${shadowDef}</defs><g fill="${ink}" filter="url(#gem)">${body}</g></svg>`
  return { svg, w: renderW, h: renderH }
}
