#!/usr/bin/env node
// Pregenera le immagini statiche del poster wall della home
// (public/poster-wall/*.webp + src/data/poster-wall.json).
//
// Il wall usava render live di /api/poster: a cache fredda decine di render in
// parallelo rallentavano ~4× i poster Stremio concorrenti. Ora sono file
// statici: rigenerali quando cambia la resa (RENDER_VERSION) o la lista.
//
// Uso: avvia un server Pictorium con una chiave TMDB lato server, poi
//   node scripts/generate-poster-wall.mjs [baseUrl] [scenes]   (default http://localhost:3000)
import { mkdir, writeFile, rm } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"

const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "")
const ROOT = join(import.meta.dirname, "..")
const OUT_DIR = join(ROOT, "public", "poster-wall")
const MANIFEST = join(ROOT, "src", "data", "poster-wall.json")
/** 2× la colonna del wall (170px desktop). */
const WIDTH = 340

// Titoli più popolari 2015–2025. Resa in inglese (`lang=en`: logo, genere,
// etichette) così l'immagine statica non dipende dalla lingua del profilo del
// server e vale per tutte le lingue del sito.
const TITLES = [
  ["movie", 693134, "Dune: Part Two"],
  ["tv", 66732, "Stranger Things"],
  ["movie", 872585, "Oppenheimer"],
  ["tv", 100088, "The Last of Us"],
  ["movie", 299534, "Avengers: Endgame"],
  ["tv", 94997, "House of the Dragon"],
  ["movie", 634649, "Spider-Man: No Way Home"],
  ["tv", 76479, "The Boys"],
  ["movie", 361743, "Top Gun: Maverick"],
  ["tv", 93405, "Squid Game"],
  ["movie", 475557, "Joker"],
  ["tv", 119051, "Wednesday"],
  ["tv", 106379, "Fallout"],
  ["movie", 438631, "Dune"],
  ["movie", 346698, "Barbie"],
  ["tv", 126308, "Shōgun"],
  ["movie", 496243, "Parasite"],
  ["tv", 94605, "Arcane"],
  ["movie", 414906, "The Batman"],
  ["tv", 76331, "Succession"],
  ["movie", 324857, "Spider-Man: Into the Spider-Verse"],
  ["tv", 136315, "The Bear"],
  ["movie", 76341, "Mad Max: Fury Road"],
  ["tv", 82856, "The Mandalorian"],
  ["movie", 533535, "Deadpool & Wolverine"],
  ["tv", 70523, "Dark"],
  ["movie", 545611, "Everything Everywhere All at Once"],
  ["tv", 71912, "The Witcher"],
  ["movie", 76600, "Avatar: The Way of Water"],
  ["movie", 284054, "Black Panther"],
  // Titoli delle scene stagionali.
  ["movie", 14836, "Coraline"],
  ["movie", 771, "Home Alone"],
]

// Titoli resi con un layout a tutto poster invece che con uno stile badge.
// `scenes` come secondo argomento rigenera solo questi, senza toccare gli altri.
const SCENES = {
  693134: "manifesto", 299534: "player", 94997: "trittico", 119051: "museo", 414906: "arco", 545611: "pellicola",
  361743: "francobollo", 346698: "vinile", 126308: "strappo", 324857: "player", 76341: "trittico", 70523: "pellicola",
  76479: "strappo", 438631: "vinile", 94605: "manifesto-light", 136315: "fresh",
}
/** Scene stagionali: sostituiscono il layout. */
const THEMES = { 14836: "halloween", 771: "christmas" }
const ONLY_SCENES = process.argv[3] === "scenes"

// Varietà di stili mostrata nel wall: ogni stile badge (genere, ranking) e ogni
// look qualità/età compare almeno una volta (ciclica sui titoli). Aggiungi qui i
// nuovi stili quando nascono.
const GENRE_STYLES = ["gigante", "misura", "soft", "corners", "stacked", "costola", "vetro", "bordo", "bar", "shadow", "colored", "pill", "notch-vetro", "tinta", "notch-crema", "sfumato", "editoriale", "notch-inchiostro", "split", "notch-sfumato", "credits", "minimal", "ink"]
const RANK_STYLES = ["gigante", "misura", "netflix", "netflix-color", "colored", "vetro", "notch-inchiostro", "costola", "notch-sfumato", "number", "corner", "pill", "split", "tinta", "sfumato", "editoriale", "notch-vetro", "notch-crema", "credits", "bordo"]
const QUALITY_STYLES = ["gerarchia", "filetto", "standard", "mono", "color", "knockout", "premium", "nova", "gradient", "outline", "strip", "naked", "editoriale", "artwork", "cinema", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]
/** Stili voti separati più recenti: uno ogni tre poster senza layout a tutto poster. */
const SEP_STYLES = ["bottom-verdict", "column-bare", "column-ticks", "bottom-ticks"]
const ACCENTS = { bar: "&ac=%23f39c12", pill: "&ac=%23e74c3c" }
const BASE_LOOK = "&gradHeight=25&blur=30&bf=50&bd=40"
const STYLES = Array.from({ length: 36 }, (_, k) => {
  const isRank = k % 3 === 2
  const name = isRank ? RANK_STYLES[Math.floor(k / 3) % RANK_STYLES.length] : GENRE_STYLES[(k - Math.floor((k + 1) / 3)) % GENRE_STYLES.length]
  const q = QUALITY_STYLES[k % QUALITY_STYLES.length]
  const age = q === "artwork" || q === "cinema" ? `&age=1&agebs=${q}&agecountry=US` : ""
  const lead = isRank ? `ranking=&rs=${name}&tl=${k % 2}` : `bs=${name}&tl=${k % 2}${ACCENTS[name] ?? ""}`
  return `${lead}${BASE_LOOK}&qbs=${q}${age}`
})

const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

const PLAIN = TITLES.filter(([, id]) => !SCENES[id] && !THEMES[id]).map(([, id]) => id)

async function render([type, id, title], i) {
  const landscape = i % 3 === 1
  const n = PLAIN.indexOf(id)
  const look = n % 3 === 2 && SEP_STYLES[(n - 2) / 3]
    ? `bs=minimal&sep=1&sepstyle=${SEP_STYLES[(n - 2) / 3]}&rsrc=imdb,tmdb,tomatoes,metacritic${BASE_LOOK}&qbs=${QUALITY_STYLES[n % QUALITY_STYLES.length]}`
    : STYLES[Math.max(n, 0) % STYLES.length]
  let params = `${look}&lang=en&logoFit=0&fmt=webp${process.env.TMDB_KEY ? `&api_key=${encodeURIComponent(process.env.TMDB_KEY)}` : ""}`
  const scene = SCENES[id]
  const theme = THEMES[id]
  if (theme) params = params.replace(/^.*?(?=&lang=)/, `theme=${theme}&ranking=0`)
  else if (scene) params = params.replace(/^.*?(?=&lang=)/, `${scene === "fresh" ? "freshScope=all&" : ""}layout=${scene}&layoutOthers=${scene}&ranking=${i % 2 ? 0 : 1}&bg=1&by=1&br=1&bq=1&age=0${i % 4 === 0 ? "&sep=1&rsrc=imdb,tmdb,tomatoes,metacritic" : ""}`)
  else params = `layout=standard&layoutOthers=standard&${params}`
  if ((!scene && params.includes("&ranking=&")) || (scene && !theme && i % 2 === 0)) params += `&rank=${(i % 10) + 1}`
  // In orizzontale logo e badge stanno sulla stessa riga: senza anno il badge non copre il logo.
  if (landscape) params += `&shape=landscape${scene || theme ? "" : "&by=0"}`
  const url = `${BASE}/api/poster/${type}/${id}?${params}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${title}: HTTP ${res.status} (${url})`)
  const file = `${slug(title)}.webp`
  const buf = await sharp(Buffer.from(await res.arrayBuffer())).resize({ width: WIDTH }).webp({ quality: 78 }).toBuffer()
  await writeFile(join(OUT_DIR, file), buf)
  console.log(`${String(i + 1).padStart(2)} ${title.padEnd(36)} ${landscape ? "16:9" : "2:3 "} ${(buf.length / 1024).toFixed(0)} KB`)
  return { src: `/poster-wall/${file}`, landscape }
}

if (!ONLY_SCENES) await rm(OUT_DIR, { recursive: true, force: true })
await mkdir(OUT_DIR, { recursive: true })
// Pochi alla volta: è un render completo per titolo.
const entries = new Array(TITLES.length)
let next = 0
await Promise.all(Array.from({ length: 3 }, async () => {
  while (next < TITLES.length) {
    const i = next++
    if (ONLY_SCENES && !SCENES[TITLES[i][1]] && !THEMES[TITLES[i][1]]) continue
    entries[i] = await render(TITLES[i], i)
  }
}))
if (!ONLY_SCENES) await writeFile(MANIFEST, JSON.stringify(entries, null, 2) + "\n")
console.log(`\n${entries.length} poster → public/poster-wall/, manifest → src/data/poster-wall.json`)
