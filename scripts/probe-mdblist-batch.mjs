// One-off probe of the MDBList batch lookup: POST /{imdb|tmdb}/{movie|show}/.
// Answers: what a batch costs in daily quota, whether it returns the fields the
// app reads, how unknown ids look, and (with --max) whether 200 ids are accepted.
// Usage: MDBLIST_KEY=... node scripts/probe-mdblist-batch.mjs [--max]
// Spends a handful of requests. Never prints the key, so the output is shareable.

const key = process.env.MDBLIST_KEY?.trim()
if (!key) {
  console.error("Manca la variabile d'ambiente MDBLIST_KEY.")
  process.exit(1)
}

const BASE = "https://api.mdblist.com"
const MOVIES = ["tt0111161", "tt0068646", "tt0468569", "tt0137523", "tt0109830"]
const SHOWS = ["tt0903747", "tt0944947"]
const UNKNOWN = "tt99999999"
const FIELDS = ["ids", "type", "released", "year", "score", "score_average", "ratings", "whatson_features"]

let previous = null

async function call(label, path, ids) {
  const res = await fetch(`${BASE}${path}?apikey=${encodeURIComponent(key)}`, {
    signal: AbortSignal.timeout(20_000),
    ...(ids && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }),
  })
  const header = res.headers.get("x-ratelimit-remaining")
  const remaining = header === null ? null : Number(header)
  const cost = remaining !== null && previous !== null ? previous - remaining : "?"
  previous = remaining ?? previous
  console.log(`\n== ${label}\nHTTP ${res.status} | quota residua ${remaining ?? "non indicata"} | costo ${cost}`)
  const text = await res.text()
  if (!res.ok) {
    console.log(`errore: ${text.slice(0, 300).replaceAll(key, "***")}`)
    return null
  }
  const json = JSON.parse(text)
  return json?.data ?? json
}

const fields = (item) => FIELDS.filter((f) => item?.[f] !== undefined && item[f] !== null)
const sources = (item) => (item?.ratings ?? []).filter((r) => r.score || r.value).map((r) => r.source).sort()

function describe(body, asked, single) {
  if (body === null) return
  if (!Array.isArray(body)) {
    console.log(`forma inattesa, chiavi: ${Object.keys(body).slice(0, 10).join(", ")}`)
    return
  }
  console.log(`richiesti ${asked.length}, restituiti ${body.length}`)
  const first = body[0]
  console.log(`campi: ${fields(first).join(", ")}`)
  console.log(`ids: ${JSON.stringify(first?.ids)}`)
  console.log(`fonti: ${sources(first).join(", ")}`)
  if (single) {
    const same = body.find((i) => i?.ids?.imdb === single.ids?.imdb)
    if (!same) return console.log("confronto con la GET: titolo non ritrovato")
    const missing = fields(single).filter((f) => !fields(same).includes(f))
    const lost = sources(single).filter((s) => !sources(same).includes(s))
    console.log(`rispetto alla GET: campi mancanti [${missing}], fonti mancanti [${lost}]`)
  }
}

const single = await call("GET singola (riferimento)", `/imdb/movie/${MOVIES[0]}/`)
if (single) console.log(`campi: ${fields(single).join(", ")}\nfonti: ${sources(single).join(", ")}`)

const movies = [...MOVIES, UNKNOWN]
describe(await call(`POST batch film (${movies.length} id, 1 inesistente)`, "/imdb/movie/", movies), movies, single)
describe(await call("POST batch serie", "/imdb/show/", SHOWS), SHOWS)
describe(await call("POST batch TMDB", "/tmdb/movie/", ["278", "238"]), ["278", "238"])
await call("GET singola (controllo del contatore)", `/imdb/movie/${MOVIES[1]}/`)

if (process.argv.includes("--max")) {
  const many = Array.from({ length: 200 }, (_, i) => `tt${String(111000 + i).padStart(7, "0")}`)
  const body = await call("POST batch da 200 id", "/imdb/movie/", many)
  if (Array.isArray(body)) console.log(`richiesti 200, restituiti ${body.length}`)
  await call("GET singola (controllo del contatore)", `/imdb/movie/${MOVIES[2]}/`)
}
