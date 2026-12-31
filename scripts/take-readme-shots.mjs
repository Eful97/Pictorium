// Genera gli screenshot del README (public/Screen/*).
//
// Due modalità:
//  - SENZA TMDB_KEY: usa il mock server E2E completo (gradiente al posto
//    dell'artwork) — deterministico, senza rete.
//  - CON TMDB_KEY (env): TMDB reale per dati e poster (artwork vero), mock
//    solo per JustWatch/IMDb/MDBList (classifiche deterministiche).
//
// Uso: node scripts/take-readme-shots.mjs            (mock)
//      TMDB_KEY=xxx node scripts/take-readme-shots.mjs  (poster reali)
//      TMDB_KEY=xxx SHOTS=styles node scripts/take-readme-shots.mjs
//        (solo la galleria stili del README in public/Screen/styles/;
//         SHOTS accetta homewall,home,editor,myposters,demos,styles separati da virgola)
//
// Avvia: mock server (e2e/mock-server.mjs) + `next dev` con le base URL
// puntate al mock (o a TMDB reale), poi cattura: home.jpg, editor.jpg,
// myposters.png e i poster demo.

import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import http from "node:http"
import { chromium } from "@playwright/test"

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT_DIR = path.join(ROOT, "public", "Screen")
const APP_PORT = 3100
const MOCK_PORT = 8790
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`
const APP_URL = `http://127.0.0.1:${APP_PORT}`

const TMDB_KEY = process.env.TMDB_KEY || ""
const REAL = !!TMDB_KEY
const SHOTS = (process.env.SHOTS || "homewall,home,editor,myposters,demos,styles,walls").split(",")
const RUN = (name) => SHOTS.includes(name)
console.log(`[shots] modalità: ${REAL ? "TMDB REALE (poster veri)" : "MOCK (gradiente)"}`)

/** Layout a tutto poster (galleria e wall). */
const SCENES = ["player", "museo", "trittico", "arco", "manifesto", "pellicola", "francobollo", "strappo", "vinile", "albo"]

const children = []
function start(cmd, args, env) {
  const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore" })
  children.push(child)
  return child
}

function waitForUrl(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (Date.now() > deadline) return reject(new Error(`timeout waiting for ${url}`))
      http
        .get(url, (res) => { res.resume(); resolve() })
        .on("error", () => setTimeout(attempt, 500))
    }
    attempt()
  })
}

function cleanup() {
  for (const child of children) {
    try { child.kill("SIGTERM") } catch {}
  }
}
process.on("exit", cleanup)

// localStorage comune: profilo demo, onboarding chiuso, lingua en, chiave.
// NIENTE stub di Math.random: con valore 0 il router interno di Next smette di
// navigare (visto empiricamente); i dati (mock o reali) rendono comunque
// deterministici i titoli del podio.
function initScript(key) {
  return () => {
    try {
      localStorage.setItem("pictorium_profile_id", "e2e")
      localStorage.setItem("pictorium_onboarding_done", "true")
      localStorage.setItem("preferred_lang", "en")
      localStorage.setItem("tmdb_key", key || "mock-tmdb-key-0000000000")
    } catch {}
  }
}

/** PNG screenshots weigh megabytes: ship a JPEG, 4:4:4 to keep UI text sharp. */
async function saveJpeg(page, file) {
  const sharp = (await import("sharp")).default
  await sharp(await page.screenshot())
    .jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile(path.join(OUT_DIR, file))
}

async function newPage(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.6 })
  // Congela marquee/bob/pulse: screenshot e click stabili.
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" })
  // Niente bollino dev di Next negli screenshot.
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
    document.head.insertAdjacentHTML("beforeend", "<style>nextjs-portal{display:none!important}</style>")
  }))
  await page.addInitScript(initScript(TMDB_KEY), TMDB_KEY)
  return page
}

// Cartella dati nuova (niente classifiche in cache) con classifica e lingua US,
// coerenti col README inglese.
const DATA_DIR = path.join(ROOT, ".next-e2e", REAL ? `shots-data-${Date.now()}` : "data")
if (REAL) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(path.join(DATA_DIR, "defaults.json"), JSON.stringify({ region: "US", lang: "en" }))
}

const APP_ENV = {
  // Mai il gate profili / il banner hosted del .env.local dell'utente: screenshot della UI single-user.
  PICTORIUM_MULTI_USER: "0",
  PICTORIUM_HOSTED_BY: "",
  PICTORIUM_ADMIN_TOKEN: "",
  ADMIN_TOKEN: "",
  // Chiave server-side: la UI single-user non legge più tmdb_key da localStorage.
  ...(REAL ? { PICTORIUM_TMDB_KEY: TMDB_KEY } : {}),
  NEXT_DIST_DIR: ".next-e2e",
  PICTORIUM_DATA_DIR: DATA_DIR,
  // In modalità reale NON sovrascriviamo TMDB_* (default = API/CDN reali).
  ...(REAL ? {} : {
    TMDB_BASE_URL: `${MOCK_URL}/3`,
    TMDB_IMG_URL: `${MOCK_URL}/t/p`,
    NEXT_PUBLIC_TMDB_IMG_URL: `${MOCK_URL}/t/p`,
  }),
  // Con TMDB reale anche la classifica è reale (10 titoli, non i 3 del mock).
  // MDBList reale (PICTORIUM_MDBLIST_KEY di .env.local): il mock dà gli stessi voti a ogni titolo.
  ...(REAL ? {} : { JUSTWATCH_API_URL: `${MOCK_URL}/graphql`, MDBLIST_API_URL: `${MOCK_URL}/mdblist/api` }),
  IMDB_CHART_URL: `${MOCK_URL}/chart/top`,
    TRAKT_API_URL: `${MOCK_URL}/trakt`,
    SIMKL_API_URL: `${MOCK_URL}/simkl`,
    ANIZIP_API_URL: `${MOCK_URL}/anizip`,
    ANILIST_API_URL: `${MOCK_URL}/anilist`,
    KITSU_API_URL: `${MOCK_URL}/kitsu`,
}

try {
  console.log("[shots] avvio mock server + app…")
  start(process.execPath, ["e2e/mock-server.mjs"], { MOCK_PORT: String(MOCK_PORT) })
  await waitForUrl(`${MOCK_URL}/healthz`, 15_000)
  start(process.execPath, ["./node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(APP_PORT)], APP_ENV)
  await waitForUrl(APP_URL, 120_000)

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const browser = await chromium.launch()

  // ---- 0. Muro della home (public/poster-wall): da istanza pulita, senza le impostazioni salvate di chi lancia ----
  if (RUN("homewall")) {
    if (!REAL) throw new Error("il muro della home richiede TMDB_KEY (render reali)")
    const code = await new Promise((resolve) => spawn(process.execPath, ["scripts/generate-poster-wall.mjs", APP_URL], { cwd: ROOT, stdio: "inherit" }).on("exit", resolve))
    if (code !== 0) throw new Error("muro della home non generato")
  }

  // ---- 1. Home (hero + carosello + strip di stato) ----
  if (RUN("home")) {
    const page = await newPage(browser)
    // Escluso il titolo di riserva (278), mostrato con rank 1 prima della classifica.
    // Rank del titolo nel confronto: è l'unica richiesta poster con `layout` e `rank`.
    let heroRank = 99
    page.on("request", (r) => {
      const u = r.url()
      if (u.includes("/api/poster/movie/") && !u.includes("/movie/278?") && u.includes("&layout=")) heroRank = Number(u.match(/[?&]rank=(\d+)/)?.[1] ?? 99)
    })
    await page.setViewportSize({ width: 1600, height: 1180 }) // hero + classifica intera
    await page.goto(`${APP_URL}/`, { waitUntil: "domcontentloaded" })
    // Podio caricato
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll(".p-frame img"))
      return imgs.length >= 1 && imgs.every((i) => i.complete && i.naturalWidth > 0)
    }, null, { timeout: 120_000 })
    // Poster wall: aspetta che una buona parte delle card abbia il poster caricato
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll(".poster-wall img"))
      const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0).length
      return imgs.length >= 10 && loaded >= Math.min(10, imgs.length)
    }, null, { timeout: 120_000 })
    // Il confronto pesca un film a caso: con dati reali ricarica finché è nel podio.
    for (let i = 0; REAL && i < 40; i++) {
      if (heroRank <= 3) break
      heroRank = 99
      await page.reload({ waitUntil: "domcontentloaded" })
      await page.waitForFunction(() => {
        const imgs = Array.from(document.querySelectorAll(".p-frame img"))
        return imgs.length >= 2 && imgs.every((im) => im.complete && im.naturalWidth > 0)
      }, null, { timeout: 120_000 })
      await page.waitForTimeout(500)
    }
    // Terzo stile della rotazione (Manifesto): mostra uno dei layout a tutto poster.
    const heroNext = page.locator(".hero-style button").last()
    await heroNext.click()
    await heroNext.click()
    await page.waitForTimeout(8000)
    await saveJpeg(page, "home.jpg")
    console.log("[shots] home.jpg ok")
    await page.close()
  }

  // ---- 2. Editor (flusso identico allo smoke test E2E) ----
  if (RUN("editor")) {
    const page = await newPage(browser)
    await page.goto(`${APP_URL}/`, { waitUntil: "domcontentloaded" })
    const search = page.getByPlaceholder(/search/i).first()
    await search.waitFor({ state: "visible", timeout: 60_000 })
    // Titolo fisso dell'editor nel README (il mock conosce solo Avatar).
    const title = REAL ? "Project Hail Mary" : "Avatar"
    await search.fill(title)
    await search.press("Enter")
    await page.getByText(new RegExp(title, "i")).first().waitFor({ state: "visible", timeout: 90_000 })
    // force: le card dei risultati hanno animazioni di ingresso continue che
    // rendono l'elemento "mai stabile" per l'actionability check di Playwright.
    await page.getByText(new RegExp(title, "i")).first().click({ force: true })
    // Editor: anteprima server-rendered caricata
    await page.waitForFunction(() => {
      const img = document.querySelector(".preview-frame img")
      return img && img.complete && img.naturalWidth > 0
    }, null, { timeout: 90_000 })
    // Griglia locandine e loghi: tutte le immagini a schermo caricate.
    await page.waitForFunction(() => Array.from(document.images)
      .filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.top < innerHeight && r.bottom > 0 })
      .every((i) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity !== "0"), null, { timeout: 90_000 })
    await page.waitForTimeout(3000)
    // Strumento solo di sviluppo: fuori dallo screenshot.
    await page.evaluate(() => document.querySelectorAll("button").forEach((b) => { if (/debug fit/i.test(b.textContent || "")) b.style.visibility = "hidden" }))
    await saveJpeg(page, "editor.jpg")
    console.log("[shots] editor.jpg ok")
    await page.close()
  }

  // ---- 3. I miei poster (seed di mapping via API, poi vista libreria) ----
  if (RUN("myposters")) {
    const page = await newPage(browser)
    const seed = [
      { tmdbId: 19995, mediaType: "movie", title: "Avatar", genreName: "Action" },
      { tmdbId: 157336, mediaType: "movie", title: "Interstellar", genreName: "Adventure" },
      { tmdbId: 27205, mediaType: "movie", title: "Inception", genreName: "Action" },
      { tmdbId: 66732, mediaType: "tv", title: "Stranger Things", genreName: "Sci-Fi" },
      { tmdbId: 1399, mediaType: "tv", title: "Game of Thrones", genreName: "Drama" },
      { tmdbId: 1396, mediaType: "tv", title: "Breaking Bad", genreName: "Crime" },
    ]
    // Poster path reali (TMDB) quando disponibili
    for (const m of seed) {
      let posterPath = "/mocked/avatar.jpg"
      if (REAL) {
        try {
          const res = await fetch(`https://api.themoviedb.org/3/${m.mediaType}/${m.tmdbId}?api_key=${encodeURIComponent(TMDB_KEY)}&language=en-US`)
          if (res.ok) {
            const d = await res.json()
            posterPath = d.poster_path || posterPath
          }
        } catch {}
      }
      await fetch(`${APP_URL}/api/mappings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...m,
          posterPath,
          logoPath: null,
          originalPosterPath: null,
          language: "en",
        }),
      })
    }
    await page.goto(`${APP_URL}/`, { waitUntil: "domcontentloaded" })
    await page.getByRole("button", { name: /My Posters/i }).first().click()
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll(".grid img"))
      const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0).length
      return loaded >= 4
    }, null, { timeout: 120_000 })
    await page.waitForTimeout(1200)
    await page.screenshot({ path: path.join(OUT_DIR, "myposters.png"), fullPage: true })
    console.log("[shots] myposters.png ok")
    await page.close()
  }

  // ---- 4. Poster demo (render diretti /api/poster) ----
  if (RUN("demos")) {
    const demos = [
      // Real: ramo non-mappato → badge con dati reali (genere/voto/anno reali).
      // Mock: poster esplicito (nessun fetch TMDB) + anno fisso.
      { file: "1405.jpg", type: "movie", id: 1405, mock: "poster=/mocked/avatar.jpg&year=1924", real: "" },
      { file: "66732.jpg", type: "tv", id: 66732, mock: "poster=/mocked/avatar.jpg&year=2016", real: "ranking=1&rank=2&rs=netflix" },
      { file: "85552.jpg", type: "tv", id: 85552, mock: "poster=/mocked/avatar.jpg&year=2019", real: "" },
    ]
    for (const d of demos) {
      const style = d.file === "1405.jpg" ? "bs=vetro&gradHeight=25&blur=30&bf=50&bd=40&logoFit=0"
        : d.file === "66732.jpg" ? "gradHeight=25&blur=30&bf=50&bd=40&logoFit=0"
        : "bs=bordo&gradHeight=20&blur=25&bf=50&bd=30&logoFit=0"
      const extra = REAL
        ? `&api_key=${encodeURIComponent(TMDB_KEY)}&${d.real}`
        : `&${d.mock}`
      const url = `${APP_URL}/api/poster/${d.type}/${d.id}?${style}&preview=1${extra}`
      const res = await fetch(url)
      if (!res.ok) throw new Error(`poster demo ${d.file} -> HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      fs.writeFileSync(path.join(OUT_DIR, d.file), buf)
      console.log(`[shots] ${d.file} ok (${buf.length} bytes)`)
    }
  }

  // ---- 5. Galleria stili README (solo TMDB reale: col mock non c'è artwork) ----
  if (RUN("styles")) {
    if (!REAL) throw new Error("la galleria stili richiede TMDB_KEY (render reali)")
    const sharp = (await import("sharp")).default
    const STYLE_DIR = path.join(OUT_DIR, "styles")
    fs.mkdirSync(STYLE_DIR, { recursive: true })
    // Galleria sempre in inglese (poster, logo e badge), per entrambi i README.
    const base = "lang=en&gradHeight=25&blur=30&bf=50&bd=40&logoFit=0"
    // Ritaglio unico per tutti i badge qualità: stessa scala e stesse dimensioni.
    const QUALITY_CROP = { x: 0.60, y: 0, w: 0.40, h: 0.45 }
    // Gerarchia e Filetto hanno righe di testo larghe: stesso formato, piu' ampio.
    const WIDE_QUALITY_CROP = { x: 0.40, y: 0, w: 0.60, h: 0.675 }
    // Stesso titolo per riga: cambia solo lo stile.
    const shots = [
      ...["shadow", "pill", "bar", "colored", "bordo", "vetro", "minimal", "ink", "tinta", "sfumato", "split", "editoriale", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato", "credits", "soft", "corners", "stacked", "costola", "gigante", "misura"]
        .map((bs) => ({ file: `badge-${bs}`, type: "movie", id: 24428, q: `bs=${bs}&ranking=0` })),
      ...["netflix", "number", "corner", "pill", "colored", "bordo", "vetro", "split", "tinta", "sfumato", "editoriale", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato", "credits", "costola", "gigante", "misura"]
        .map((rs) => ({ file: `rank-${rs}`, type: "tv", id: 1396, q: `ranking=1&rank=2&rs=${rs}` })),
      // pre=1 disegna il nastro solo se il film non è ancora disponibile in
      // digitale (Spider-Man: Beyond the Spider-Verse, al cinema dal 2027-06-16). Quando esce in
      // digitale scegli un altro film con
      // `COMING_ID=<id> ONLY=coming-soon SHOTS=styles`.
      { file: "coming-soon", type: "movie", id: Number(process.env.COMING_ID) || 911916, q: "pre=1&ranking=0" },
      ...[["glass", "bglv"], ["line", "bglf"], ["fade", "bgla"]]
        .map(([name, prefx]) => ({ file: `coming-soon-${name}`, type: "movie", id: Number(process.env.COMING_ID) || 911916, q: `pre=1&prefx=${prefx}&ranking=0` })),
      { file: "landscape", type: "tv", id: 1396, q: "shape=landscape&ranking=0", width: 640 },
      // Badge qualità: colonna completa (4K + formati A/V) quando il titolo li ha.
      // `crop` = ritaglio della colonna in alto a destra (frazioni del poster).
      ...["standard", "mono", "color", "knockout", "premium", "nova", "gradient", "outline", "strip", "naked", "editoriale", "gerarchia", "filetto"]
        .map((qbs) => ({ file: `quality-${qbs}`, type: "movie", id: 24428, q: `qbs=${qbs}&ranking=0`, crop: ["gerarchia", "filetto"].includes(qbs) ? WIDE_QUALITY_CROP : QUALITY_CROP, width: 240 })),
      // Artwork: sticker risoluzione/HDR + sticker età (PG-13) sotto, stesso stile.
      { file: "quality-artwork", type: "movie", id: 24428, q: "qbs=artwork&age=1&agebs=artwork&agecountry=US&ranking=0", crop: QUALITY_CROP, width: 240 },
      { file: "quality-cinema", type: "movie", id: 24428, q: "qbs=cinema&age=1&agebs=cinema&agecountry=US&ranking=0", crop: QUALITY_CROP, width: 240 },
      // Notch qualità: linguetta sul bordo destro, Impilata (qgl=stacked) e Orizzontale (qgl=row).
      ...["crema", "vetro", "inchiostro", "sfumato"]
        .map((m) => ({ file: `quality-notch-${m}`, type: "movie", id: 24428, q: `qbs=notch-${m}&qgl=stacked&ranking=0`, crop: QUALITY_CROP, width: 240 })),
      { file: "quality-notch-row", type: "movie", id: 24428, q: "qbs=notch-vetro&qgl=row&ranking=0", crop: QUALITY_CROP, width: 240 },
      // Rating separati: un voto per fonte, in colonna (a destra) o in basso.
      ...["column", "rings", "ring-number", "ring-label", "ring-capsule", "column-notch-crema", "column-notch-vetro", "column-notch-inchiostro", "column-notch-sfumato",
        "bottom-bar", "bottom-pills", "bottom-mono", "bottom-color", "bottom-rings", "bottom-ring-number", "bottom-ring-label", "bottom-ring-capsule", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato", "bottom-verdict", "column-bare", "column-ticks", "bottom-ticks"]
        .map((st) => ({ file: `sep-${st}`, type: "movie", id: 24428, q: `sep=1&sepstyle=${st}&rsrc=imdb,tmdb,tomatoes,metacritic${st === "column-bare" ? "" : ",letterboxd"}&ranking=0` })),
      // Layout alternativi (freshScope=all: valgono anche fuori classifica).
      { file: "layout-fresh", type: "tv", id: 1396, q: "layout=fresh&freshScope=all&ranking=1&rank=2" },
      ...SCENES.map((layout) => ({ file: `layout-${layout}`, type: "tv", id: 1396, q: `layout=${layout}&ranking=1&rank=2` })),
      { file: "layout-manifesto-light", type: "tv", id: 1396, q: "layout=manifesto-light&ranking=1&rank=2" },
      // Scene stagionali: sostituiscono il layout (Coraline, Mamma ho perso l'aereo).
      { file: "season-halloween", type: "movie", id: 14836, q: "theme=halloween&ranking=0" },
      { file: "season-christmas", type: "movie", id: 771, q: "theme=christmas&ranking=0" },
      ...["provider-glass", "nuvio", "stremio"]
        .map((layout) => ({ file: `card-${layout}`, type: "tv", id: 1396, q: `layout=${layout}&freshScope=all&ranking=1&rank=2` })),
      // Miniature episodio (/api/thumbnail): voto dell'episodio in tutti gli stili,
      // su Breaking Bad S5E14 ("Ozymandias"). I notch si agganciano al bordo
      // piu' vicino: `anchor=br` li mostra sul bordo inferiore.
      ...["pill", "bordo", "vetro", "shadow", "colored", "tinta", "sfumato", "naked", "score", "circle"]
        .map((bstyle) => ({ file: `thumb-${bstyle}`, thumb: "1396/season/5/episode/14", q: `bstyle=${bstyle}`, width: 400 })),
      // `source=both`: IMDb + TMDB separati (anelli/brand/notch con logo + voto).
      // Il notch a due voti e' la linguetta del poster: `anchor=tr` la mostra sul bordo destro.
      ...["branded", "rings", "ring-number", "ring-label", "ring-capsule"]
        .map((bstyle) => ({ file: `thumb-${bstyle}`, thumb: "1396/season/5/episode/14", q: `bstyle=${bstyle}&source=both`, width: 400 })),
      ...["crema", "vetro", "inchiostro", "sfumato"]
        .map((m) => ({ file: `thumb-notch-${m}`, thumb: "1396/season/5/episode/14", q: `bstyle=notch-${m}&anchor=tr&source=both`, width: 400 })),
      ...["voto", "segnalibro", "filo", "angolo", "tacche"]
        .map((l) => ({ file: `thumb-layout-${l}`, thumb: "1396/season/5/episode/14", q: `tlayout=${l}`, width: 400 })),
      // Classificazione anime canon/filler (fill passato esplicito: la resa
      // non dipende dal dataset), Naruto Shippuden S1E1.
      ...["manga", "anime", "filler", "mixed", "recap", "lightnovel", "manhwa"]
        .map((fill) => ({ file: `filler-${fill}`, thumb: "31910/season/1/episode/1", q: `fill=${fill}&fillStyle=corner&flang=en`, width: 400 })),
      { file: "filler-strip", thumb: "31910/season/1/episode/1", q: "fill=filler&fillStyle=strip&flang=en", width: 400 },
      { file: "filler-notch", thumb: "31910/season/1/episode/1", q: "fill=filler&fillStyle=notch&flang=en", width: 400 },
    ]
    const only = (process.env.ONLY || "").split(",").filter(Boolean)
    for (const s of shots) {
      if (only.length && !only.includes(s.file)) continue
      const key = `api_key=${encodeURIComponent(TMDB_KEY)}`
      const url = s.thumb
        ? `${APP_URL}/api/thumbnail/tv/${s.thumb}?${s.q}&languages=en,null&${key}`
        : `${APP_URL}/api/poster/${s.type}/${s.id}?${base}&${s.q}&preview=1&${key}`
      const res = await fetch(url)
      if (!res.ok) throw new Error(`stile ${s.file} -> HTTP ${res.status}`)
      // Miniature leggere: il README le mostra a ~200px (landscape ~400px).
      const out = path.join(STYLE_DIR, `${s.file}.webp`)
      let img = sharp(Buffer.from(await res.arrayBuffer()))
      if (s.crop) {
        const { width: W, height: H } = await img.metadata()
        img = sharp(await img.extract({ left: Math.round(W * s.crop.x), top: Math.round(H * s.crop.y), width: Math.round(W * s.crop.w), height: Math.round(H * s.crop.h) }).toBuffer())
      }
      await img.resize({ width: s.width || 320 }).webp({ quality: 82 }).toFile(out)
      console.log(`[shots] styles/${s.file}.webp ok`)
    }
  }

  // ---- 6. Poster wall collage (public/Screen/poster-wall.jpg, landscape-wall.jpg) ----
  if (RUN("walls")) {
    if (!REAL) throw new Error("i wall richiedono TMDB_KEY (render reali)")
    const sharp = (await import("sharp")).default
    const key = `api_key=${encodeURIComponent(TMDB_KEY)}`
    const titles = [
      ["movie", 693134], ["tv", 66732], ["movie", 872585], ["tv", 100088], ["movie", 299534], ["tv", 94997],
      ["movie", 634649], ["tv", 76479], ["movie", 361743], ["tv", 93405], ["movie", 475557], ["tv", 119051],
      ["tv", 106379], ["movie", 438631], ["movie", 346698], ["tv", 126308], ["movie", 496243], ["tv", 94605],
      ["movie", 414906], ["tv", 76331], ["movie", 76341], ["tv", 82856], ["movie", 533535], ["tv", 70523],
      ["movie", 545611], ["tv", 71912], ["movie", 76600], ["movie", 284054], ["tv", 136315], ["movie", 324857],
    ]
    // Ogni stile badge (genere, ranking), ogni look qualità e i rating separati
    // compaiono almeno una volta: aggiungi qui i nuovi stili quando nascono.
    // I più recenti in testa: sono i primi a comparire.
    const genreStyles = ["gigante", "misura", "soft", "corners", "stacked", "costola", "notch-vetro", "tinta", "notch-crema", "sfumato", "split", "editoriale", "notch-inchiostro", "vetro", "notch-sfumato", "bordo", "pill", "colored", "ink", "credits", "shadow", "bar", "minimal"]
    const rankStyles = ["gigante", "misura", "netflix", "netflix-color", "colored", "vetro", "costola", "notch-inchiostro", "notch-sfumato", "notch-vetro", "tinta", "split", "sfumato", "credits", "number", "corner", "pill", "editoriale", "notch-crema", "bordo"]
    const qualityStyles = ["gerarchia", "filetto", "standard", "artwork", "cinema", "mono", "color", "knockout", "premium", "nova", "gradient", "outline", "strip", "naked", "editoriale", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]
    const sepStyles = ["bottom-verdict", "column-bare", "column-ticks", "bottom-ticks", "bottom-rings", "bottom-pills", "rings", "bottom-mono", "ring-number", "bottom-color", "bottom-ring-label", "bottom-bar", "ring-capsule", "column", "bottom-ring-capsule", "ring-label", "bottom-ring-number"]
    // Contatori per famiglia, condivisi tra le due forme: così nessuno stile viene saltato.
    const used = { all: 0, genre: 0, rank: 0, sep: 0 }
    const next = (list, kind) => list[used[kind]++ % list.length]
    const badgeLook = () => {
      const k = used.all++
      const q = qualityStyles[k % qualityStyles.length]
      const quality = `&qbs=${q}${q === "artwork" || q === "cinema" ? `&age=1&agebs=${q}&agecountry=US` : ""}`
      if (k % 4 === 3) return `bs=minimal&sep=1&sepstyle=${next(sepStyles, "sep")}&rsrc=imdb,tmdb,tomatoes,metacritic&ranking=0${quality}`
      if (k % 4 === 1) return `ranking=1&rs=${next(rankStyles, "rank")}${quality}`
      return `bs=${next(genreStyles, "genre")}${quality}`
    }
    // Una tessera su tre usa un layout a tutto poster o una scena stagionale.
    // Le scene stagionali in quinta e settima posizione: cadono dentro il ritaglio di entrambi i collage.
    const wallScenes = [...SCENES, "manifesto-light", "fresh"]
    wallScenes.splice(5, 0, "halloween")
    wallScenes.splice(7, 0, "christmas")
    const THEME_TITLES = { halloween: ["movie", 14836], christmas: ["movie", 771] }
    const sceneLook = (k) => {
      const l = wallScenes[k % wallScenes.length]
      if (THEME_TITLES[l]) return `theme=${l}&ranking=0`
      const scores = k % 4 === 1 ? "&sep=1&rsrc=imdb,tmdb,tomatoes,metacritic" : ""
      return `layout=${l}&layoutOthers=${l}${l === "fresh" ? "&freshScope=all" : ""}${scores}${k % 2 === Math.floor(k / 6) % 2 ? "&ranking=1" : ""}`
    }
    const render = async (shape, n, w) => {
      const tiles = []
      for (let i = 0; i < n; i++) {
        const look = i % 3 === 1 ? sceneLook(Math.floor(i / 3)) : badgeLook()
        const [type, id] = THEME_TITLES[look.match(/theme=(\w+)/)?.[1]] ?? titles[i % titles.length]
        const rank = look.includes("ranking=1") ? `&rank=${(i % 9) + 1}` : "&ranking=0"
        const url = `${APP_URL}/api/poster/${type}/${id}?lang=en&gradHeight=25&blur=30&bf=50&bd=40&logoFit=0&${look}${rank}${shape === "landscape" ? `&shape=landscape${/^(layout|theme)=/.test(look) ? "" : "&by=0"}` : ""}&preview=1&${key}`
        const res = await fetch(url)
        if (!res.ok) { console.log(`[shots] wall skip ${id}: HTTP ${res.status}`); continue }
        tiles.push(await sharp(Buffer.from(await res.arrayBuffer())).resize({ width: w }).png().toBuffer())
      }
      return tiles
    }
    for (const shape of ["portrait", "landscape"]) {
      const w = shape === "portrait" ? 380 : 620, gap = 24
      const tiles = await render(shape, 42, w)
      const metas = await Promise.all(tiles.map((t) => sharp(t).metadata()))
      const cols = shape === "portrait" ? 7 : 5
      const S = 3400, colY = new Array(cols).fill(0).map((_, c) => -(c % 2) * 160)
      const comps = tiles.map((input, i) => {
        const c = i % cols
        const left = Math.round((S - cols * (w + gap)) / 2 + c * (w + gap))
        const top = colY[c] + 300
        colY[c] += metas[i].height + gap
        return { input, left, top }
      })
      const canvas = await sharp({ create: { width: S, height: S, channels: 3, background: "#0b0b10" } }).composite(comps.filter((c) => c.top < S)).png().toBuffer()
      const rotated = await sharp(canvas).rotate(-18, { background: "#0b0b10" }).toBuffer()
      const m = await sharp(rotated).metadata()
      const vignette = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200"><defs><radialGradient id="g" cx="50%" cy="50%" r="75%"><stop offset="45%" stop-color="#0b0b10" stop-opacity="0"/><stop offset="100%" stop-color="#0b0b10" stop-opacity="0.92"/></radialGradient></defs><rect width="2400" height="1200" fill="url(#g)"/></svg>')
      const out = shape === "portrait" ? "poster-wall.jpg" : "landscape-wall.jpg"
      await sharp(rotated).extract({ left: Math.round((m.width - 2400) / 2), top: Math.round((m.height - 1200) / 2), width: 2400, height: 1200 })
        .composite([{ input: vignette }]).jpeg({ quality: 82 }).toFile(path.join(OUT_DIR, out))
      console.log(`[shots] ${out} ok`)
    }
  }

  await browser.close()
  console.log("[shots] tutti gli screenshot generati in public/Screen/")
} finally {
  cleanup()
}
