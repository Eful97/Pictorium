import fs from "node:fs/promises"
import path from "node:path"
import crypto from "node:crypto"
import { fileURLToPath } from "node:url"
import { ensureTaiwanTitleFont } from "./ensure-taiwan-title-font.mjs"

await ensureTaiwanTitleFont()

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// File il cui contenuto determina l'output visivo del poster. Quando uno di
// questi cambia, RENDER_VERSION cambia da sola: la cache server e le URL
// Stremio vengono invalidate senza dover bumpare nulla a mano.
// NB: NON includere `render-version.ts` (è l'output dello script).
// File esclusi intenzionalmente: poster-runtime-cache.ts, cache.ts,
// flixpatrol.ts — influenzano ranking/cache ma non il rendering visivo
// byte-level; non devono invalidare rv. justwatch.ts È incluso da quando le
// offerte JW guidano l'effetto pre-digitale (velo + badge). imdb-top250.ts
// (con imdb-top250-data.ts) È incluso da quando il rank Top100 decide i pixel
// del badge Absolute Cinema (rank 100 in, 101 out): parsing rank + snapshot
// ordinato guidano il render, non solo ranking/cache. ratings.ts È
// incluso da quando i layout Card aggregano i valori separati (cap condiviso
// + normalizzazione /10 guidano i pixel della banda card via card-layout.ts);
// prima guidava solo ranking/cache ed era fuori elenco (fail-closed
// render-version-files.test.ts).
const RENDER_FILES = [
  "src/app/api/poster/[type]/[id]/route.ts",
  "src/app/api/poster/[type]/[id]/phases.ts",
  "src/app/api/poster/[type]/[id]/constants.ts",
  "src/app/api/poster/[type]/[id]/display-state.ts",
  "src/app/api/poster/[type]/[id]/fetch-render-data.ts",
  "src/app/api/poster/[type]/[id]/quality.ts",
  "src/app/api/poster/[type]/[id]/render-base.ts",
  "src/app/api/poster/[type]/[id]/resolve-sources.ts",
  "src/app/api/poster/[type]/[id]/sources.ts",
  "src/app/api/poster/[type]/[id]/backdrop-fallback.ts",
  "src/app/api/poster/[type]/[id]/ratings-wait.ts",
  "src/app/api/poster/[type]/[id]/polarity.ts",
  "src/app/api/poster/[type]/[id]/title-overrides.ts",
  "src/lib/accent-color.ts",
  "src/lib/award-ids.ts",
  "src/lib/award-logo-files.ts",
  "src/lib/award-logos.ts",
  "src/lib/awards.ts",
  "src/lib/badge-item-transforms.ts",
  "src/lib/badge-geometry-params.ts",
  "src/lib/badge-redraw.ts",
  "src/lib/fallback-geometry.ts",
  "src/lib/badge-labels.ts",
  "src/lib/badge-priority.ts",
  "src/lib/imdb-top250-data.ts",
  "src/lib/imdb-top250.ts",
  "src/lib/av-specs.ts",
  "src/data/av-specs.json",
  "src/lib/badge-styles.ts",
  "src/lib/quality-badge-styles.ts",
  "src/lib/badge-svg-shared.ts",
  "src/lib/badge-svg/age-artwork.ts",
  "src/lib/badge-svg/age-emphasis.ts",
  "src/lib/badge-svg/quality-list.ts",
  "src/lib/scene-layout.ts",
  "src/lib/seasonal-scene-art.ts",
  "src/lib/poster-scene-compose.ts",
  "src/lib/promise-lru.ts",
  "src/lib/poster-layout-resolve.ts",
  "src/lib/badge-svg/award-laurel.ts",
  "src/lib/badge-svg/core.ts",
  "src/lib/badge-svg/costola.ts",
  "src/lib/badge-svg/editorial-credits.ts",
  "src/lib/badge-svg/genre-basic.ts",
  "src/lib/badge-svg/genre-styles.ts",
  "src/lib/badge-svg/gigante-misura.ts",
  "src/lib/badge-svg/gradient-mark.ts",
  "src/lib/badge-svg/house.ts",
  "src/lib/badge-svg/notch.ts",
  "src/lib/badge-svg/primitives.ts",
  "src/lib/badge-svg/quality-naked.ts",
  "src/lib/badge-svg/quality-standard.ts",
  "src/lib/badge-svg/strip.ts",
  "src/lib/badge-svg/text-logo.ts",
  "src/lib/badge-svg/top-badges.ts",
  "src/lib/badges.ts",
  "src/lib/blur.ts",
  "src/lib/card-layout-geometry.ts",
  "src/lib/card-layout-skins.ts",
  "src/lib/card-layout.ts",
  "src/lib/config-token.ts",
  "src/lib/custom-image-validate.ts",
  "src/lib/custom-poster-base.ts",
  "src/lib/demo-samples.ts",
  "src/lib/fonts.ts",
  "src/lib/fresh-layout.ts",
  "src/lib/frame-provider-fit.ts",
  "src/lib/genre-normalize.ts",
  "src/lib/i18n.ts",
  "src/lib/image-quality.ts",
  "src/lib/image-utils.ts",
  "src/lib/justwatch.ts",
  "src/lib/logo-contrast.ts",
  "src/lib/logo-layout.ts",
  "src/lib/badge-anchor.ts",
  "src/lib/logo-selection.ts",
  "src/lib/title-language.ts",
  "src/lib/multi-rating-renderer.ts",
  "src/lib/network-files.ts",
  "src/lib/network-icon.ts",
  "src/lib/network-follow.ts",
  "src/lib/network-keys.ts",
  "src/lib/network-svgs.ts",
  "src/lib/watch-providers-render.ts",
  "src/lib/type-icon-render.ts",
  "src/lib/poster-auto-fit.ts",
  "src/lib/poster-badge.ts",
  "src/lib/genre-abbrev.ts",
  "src/lib/genre-select.ts",
  "src/lib/poster-cache-infra.ts",
  "src/lib/poster-overlay-cache.ts",
  "src/lib/poster-image-cache.ts",
  "src/lib/poster-final-composite.ts",
  "src/lib/poster-layout-helpers.ts",
  "src/lib/poster-generation-input.ts",
  "src/lib/poster-card-helpers.ts",
  "src/lib/poster-card-compose.ts",
  "src/lib/poster-badge-geometry.ts",
  "src/lib/rank-trend-label.ts",
  "src/lib/poster-accent-meta.ts",
  "src/lib/poster-badge-placement.ts",
  "src/lib/poster-bottom-placement.ts",
  "src/lib/poster-genre-placement.ts",
  "src/lib/poster-network-placement.ts",
  "src/lib/poster-quality-placement.ts",
  "src/lib/badge-frame.ts",
  "src/lib/poster-rank-placement.ts",
  "src/lib/poster-separate-placement.ts",
  "src/lib/poster-fresh-compose.ts",
  "src/lib/badge-layout.ts",
  "src/lib/quality-badges.ts",
  "src/lib/poster-config.ts",
  "src/lib/poster-fit-adjust.ts",
  "src/lib/poster-fit-score.ts",
  "src/lib/poster-params-hardening.ts",
  "src/lib/poster-render-helpers.ts",
  "src/lib/poster-rotation.ts",
  "src/lib/poster-service.ts",
  "src/lib/poster-top-badge-select.ts",
  "src/lib/poster-logo-resolve.ts",
  "src/lib/poster-accent-resolve.ts",
  "src/lib/poster-network-resolve.ts",
  "src/lib/poster-url.ts",
  "src/lib/pre-release.ts",
  "src/lib/pre-digital-detect.ts",
  "src/lib/theatrical-remote.ts",
  "src/lib/awards-remote.ts",
  "src/lib/pre-effects.ts",
  "src/lib/provider-brand-palette.ts",
  "src/lib/quality-badge-pack.ts",
  "src/lib/quality-marks-selection.ts",
  "src/data/quality-badge-pack.json",
  "src/lib/ratings.ts",
  "src/lib/release-badge.ts",
  "src/lib/separate-rating-renderer.ts",
  "src/lib/rating-icon.ts",
  "src/lib/seriesgraph-ratings.ts",
  "src/lib/server-defaults.ts",
  "src/lib/seasonal-theme.ts",
  "src/lib/stream-quality.ts",
  "src/lib/stremio-poster-params.ts",
  "src/lib/stremio-poster-url.ts",
  "src/lib/subgenres.ts",
  "src/lib/text-case.ts",
  "src/lib/text-logo.ts",
  "src/lib/thumbnail-renderer.ts",
  "src/lib/thumbnail-layout.ts",
  // The ★ value drawn on thumbnails (TMDB→IMDb episode mapping).
  "src/lib/episode-ratings-provider.ts",
  "src/lib/types.ts",
  "src/lib/svg-badge.ts",
  // Neutral style sample (preset thumbnails): generated base + bundled logo.
  "src/lib/neutral-sample-assets.ts",
  "public/pictorium.svg",
  "public/quality-badges/mono/4k-label-icon.svg",
  "public/quality-badges/mono/full-hd-label-icon.svg",
  "public/quality-badges/mono/hd-label-icon.svg",
  "public/quality-badges/mono/sd-label-icon.svg",
  "public/quality-badges/color/4k-label-color-icon.svg",
  "public/quality-badges/color/full-hd-icon.svg",
  "public/quality-badges/color/full-hd-label-color-icon.svg",
  "public/quality-badges/color/hd-label-color-icon.svg",
  "public/quality-badges/color/sd-label-color-icon.svg",
  "public/quality-badges/video/dolby-vision.svg",
  "public/quality-badges/video/dolby-atmos.svg",
  "public/quality-badges/video/dolby-vision-atmos.svg",
  "public/quality-badges/video/imax.svg",
  "public/quality-badges/video/hdr.svg",
  "public/quality-badges/video/hdr10-plus.svg",
  "src/assets/fonts/Inter-Black.ttf",
  "src/assets/fonts/NotoSansCJKTC-UI-Bold.otf",
  "src/assets/fonts/NotoSansCJKTC-Title-Bold.otf",
  "src/lib/translations/zh-tw.json",
  "src/assets/fonts/Inter-Bold.ttf",
  "src/assets/fonts/Inter-Regular.ttf",
  "src/assets/fonts/BarlowCondensed-Regular.ttf",
  "src/assets/fonts/BarlowCondensed-Bold.ttf",
  "src/assets/fonts/BarlowCondensed-Black.ttf",
  "src/assets/fonts/Oswald-Regular.ttf",
  "src/assets/fonts/Oswald-SemiBold.ttf",
  "src/assets/fonts/Oswald-Bold.ttf",
  "src/assets/fonts/NotoSansSymbols2-Regular.ttf",
  "src/assets/fonts/Rubik-Black.ttf",
  "src/assets/fonts/Rubik-Bold.ttf",
  "src/assets/fonts/Rubik-Regular.ttf",
]

const outputPath = path.join(rootDir, "src", "lib", "render-version.ts")

// Cartelle i cui file (ricorsivi) entrano nell'hash: aggiungere un asset del
// pack non richiede di elencarlo a mano. Ordine deterministico, path
// repo-relative con "/" (identico su Windows e Linux).
const RENDER_DIRS = [
  "public/quality-badges/pack",
  "public/quality-badges/artwork",
  "public/quality-badges/cinema",
  "public/networks/icons",
  "public/rating",
]

async function walkRenderDir(rel) {
  const out = []
  const entries = await fs.readdir(path.join(rootDir, rel), { withFileTypes: true })
  for (const entry of entries) {
    const child = `${rel}/${entry.name}`
    if (entry.isDirectory()) out.push(...(await walkRenderDir(child)))
    else out.push(child)
  }
  return out
}

// Normalizza i fine riga (CRLF -> LF): la working copy su Windows usa CRLF,
// mentre CI/Linux usa LF. Senza normalizzazione l'hash differirebbe tra le
// due, invalidando la cache in modo non deterministico. I file binari
// (PNG/WebP dei pack) entrano come byte grezzi: la normalizzazione testo li
// corromperebbe e renderebbe l'hash dipendente dalla decodifica UTF-8.
const TEXT_RENDER_EXT_RE = /\.(ts|tsx|json|svg|mjs|css)$/i
async function readRenderFile(rel) {
  const raw = await fs.readFile(path.join(rootDir, rel))
  if (!TEXT_RENDER_EXT_RE.test(rel)) return raw
  return Buffer.from(raw.toString("utf-8").replace(/\r\n?/g, "\n"), "utf-8")
}

const hash = crypto.createHash("sha256")
for (const rel of RENDER_FILES) {
  hash.update(rel)
  hash.update("\0")
  hash.update(await readRenderFile(rel))
  hash.update("\0")
}
const dirFiles = (await Promise.all(RENDER_DIRS.map(walkRenderDir))).flat().sort()
for (const rel of dirFiles) {
  hash.update(rel)
  hash.update("\0")
  hash.update(await readRenderFile(rel))
  hash.update("\0")
}
const version = hash.digest("hex").slice(0, 10)

const output = [
  "// AUTO-GENERATED by scripts/write-render-version.mjs — do not edit manually.",
  "// Cambia automaticamente quando i file di rendering (badges, blur, logo, font,",
  "// route poster) cambiano: invalida cache server e URL Stremio senza bump manuali.",
  `export const RENDER_VERSION = "${version}"`,
  "/** @alias */",
  "export const POSTER_URL_VERSION = RENDER_VERSION",
  "",
].join("\n")

await fs.mkdir(path.dirname(outputPath), { recursive: true })
await fs.writeFile(outputPath, output)
