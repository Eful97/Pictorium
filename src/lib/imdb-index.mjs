/**
 * Compact in-memory index of IMDb's non-commercial datasets (title.ratings +
 * title.episode). Plain ESM: shared by the server (`imdb-ratings-db.ts`) and the
 * Vercel build step (`scripts/build-imdb-index.mjs`).
 *
 * The parser scans bytes (no string per line: ~9M lines) into typed arrays,
 * which live outside the V8 heap.
 */
import { Readable, pipeline } from "node:stream"
import { createGunzip } from "node:zlib"

const MAGIC = 0x44424d49 // "IMBD"
const VERSION = 2
const HEADER_BYTES = 16
const TAB = 9
const NEWLINE = 10
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const MIN_TITLES = 100_000

function column(Type) {
  let data = new Type(1 << 16)
  let length = 0
  return {
    push(value) {
      if (length === data.length) {
        const next = new Type(length * 2)
        next.set(data)
        data = next
      }
      data[length++] = value
    },
    values: () => data.subarray(0, length),
  }
}

async function eachLine(chunks, onLine) {
  let rest = null
  for await (let chunk of chunks) {
    if (rest) chunk = Buffer.concat([rest, chunk])
    let start = 0
    let end
    while ((end = chunk.indexOf(NEWLINE, start)) !== -1) {
      onLine(chunk, start, end)
      start = end + 1
    }
    rest = start < chunk.length ? Buffer.from(chunk.subarray(start)) : null
  }
  if (rest) onLine(rest, 0, rest.length)
}

/** Cursor over the current line: one shared object, no allocation per field. */
const cursor = { buf: null, pos: 0, end: 0 }

/** Unsigned integer field; -1 for anything else (`\N`, header). Consumes the tab. */
function readInt() {
  const { buf, end } = cursor
  let value = 0
  let digits = 0
  let valid = true
  while (cursor.pos < end) {
    const byte = buf[cursor.pos++]
    if (byte === TAB) break
    if (byte >= 48 && byte <= 57) {
      value = value * 10 + (byte - 48)
      digits++
    } else if (byte !== 13) valid = false
  }
  return valid && digits > 0 ? value : -1
}

/** `tt1234567` as a number; -1 when the field is not an IMDb title id. */
function readTconst() {
  const { buf, pos } = cursor
  if (buf[pos] !== 116 || buf[pos + 1] !== 116) {
    readInt()
    return -1
  }
  cursor.pos += 2
  return readInt()
}

/** `5.7` as 57; -1 when the field is not a rating. */
function readRatingTenths() {
  const { buf, end } = cursor
  let value = 0
  let decimals = -1
  let digits = 0
  while (cursor.pos < end) {
    const byte = buf[cursor.pos++]
    if (byte === TAB) break
    if (byte === 46) decimals = 0
    else if (byte >= 48 && byte <= 57) {
      if (decimals >= 1) continue
      value = value * 10 + (byte - 48)
      digits++
      if (decimals === 0) decimals = 1
    } else return -1
  }
  if (digits === 0) return -1
  return decimals === 1 ? value : value * 10
}

function setLine(buf, start, end) {
  cursor.buf = buf
  cursor.pos = start
  cursor.end = end
}

/** Position of `id` in a sorted array, or -1. */
function lowerBound(sorted, id) {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (sorted[mid] < id) low = mid + 1
    else high = mid
  }
  return low
}

async function parseRatings(chunks) {
  // id * ROWS + row fits a double exactly, so the native numeric sort orders
  // by id (the file is sorted as text, not by number).
  const ROWS = 2 ** 24
  const packed = column(Float64Array)
  const tenthsColumn = column(Uint8Array)
  const votesColumn = column(Uint32Array)
  let row = 0
  await eachLine(chunks, (buf, start, end) => {
    setLine(buf, start, end)
    const id = readTconst()
    if (id < 0) return
    const tenths = readRatingTenths()
    if (!(tenths > 0 && tenths <= 100)) return
    packed.push(id * ROWS + row++)
    tenthsColumn.push(tenths)
    votesColumn.push(Math.max(0, readInt())) // 0 = unknown
  })
  if (row > ROWS) throw new Error("Too many title rows")
  const sorted = packed.values().sort()
  const ids = new Uint32Array(sorted.length)
  const ratings = new Uint8Array(sorted.length)
  const votes = new Uint32Array(sorted.length)
  const tenthsValues = tenthsColumn.values()
  const voteValues = votesColumn.values()
  for (let i = 0; i < sorted.length; i++) {
    ids[i] = Math.floor(sorted[i] / ROWS)
    ratings[i] = tenthsValues[sorted[i] % ROWS]
    votes[i] = voteValues[sorted[i] % ROWS]
  }
  return { ids, ratings, votes }
}

async function parseEpisodes(chunks, titles) {
  const parents = column(Uint32Array)
  const seasons = column(Uint16Array)
  const episodes = column(Uint16Array)
  const ratings = column(Uint8Array)
  await eachLine(chunks, (buf, start, end) => {
    setLine(buf, start, end)
    const id = readTconst()
    if (id < 0) return
    const parent = readTconst()
    const season = readInt()
    const episode = readInt()
    if (parent < 0 || season < 0 || season > 0xffff || episode < 0 || episode > 0xffff) return
    const at = lowerBound(titles.ids, id)
    if (titles.ids[at] !== id) return // unrated episodes are not stored
    parents.push(parent)
    seasons.push(season)
    episodes.push(episode)
    ratings.push(titles.ratings[at])
  })

  // Group rows by series: sort `parent * 2^21 + row`, then permute.
  const parentValues = parents.values()
  const ROWS = 2 ** 21
  if (parentValues.length >= ROWS * 4) throw new Error("Too many episode rows")
  const SPAN = ROWS * 4
  const order = new Float64Array(parentValues.length)
  for (let i = 0; i < order.length; i++) order[i] = parentValues[i] * SPAN + i
  order.sort()
  const out = {
    parents: new Uint32Array(order.length),
    seasons: new Uint16Array(order.length),
    episodes: new Uint16Array(order.length),
    ratings: new Uint8Array(order.length),
  }
  const s = seasons.values()
  const e = episodes.values()
  const r = ratings.values()
  for (let i = 0; i < order.length; i++) {
    const row = order[i] % SPAN
    out.parents[i] = parentValues[row]
    out.seasons[i] = s[row]
    out.episodes[i] = e[row]
    out.ratings[i] = r[row]
  }
  return out
}

/** Serialized layout: header, u32 columns, u16 columns, u8 columns. */
export async function buildImdbIndex(ratingsChunks, episodeChunks) {
  const titles = await parseRatings(ratingsChunks)
  const eps = await parseEpisodes(episodeChunks, titles)
  const header = new Uint32Array([MAGIC, VERSION, titles.ids.length, eps.parents.length])
  const parts = [header, titles.ids, titles.votes, eps.parents, eps.seasons, eps.episodes, titles.ratings, eps.ratings]
  return Buffer.concat(parts.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)))
}

function imdbNumber(imdbId) {
  return typeof imdbId === "string" && /^tt\d+$/.test(imdbId) ? Number(imdbId.slice(2)) : -1
}

export function loadImdbIndex(buffer) {
  const bytes = new Uint8Array(buffer).buffer // aligned copy
  const [magic, version, nTitles, nEpisodes] = new Uint32Array(bytes, 0, 4)
  if (magic !== MAGIC || version !== VERSION || bytes.byteLength !== HEADER_BYTES + nTitles * 9 + nEpisodes * 9) {
    throw new Error("Invalid IMDb index")
  }
  let offset = HEADER_BYTES
  const take = (Type, length) => {
    const view = new Type(bytes, offset, length)
    offset += view.byteLength
    return view
  }
  const titleIds = take(Uint32Array, nTitles)
  const titleVotes = take(Uint32Array, nTitles)
  const parents = take(Uint32Array, nEpisodes)
  const seasons = take(Uint16Array, nEpisodes)
  const episodes = take(Uint16Array, nEpisodes)
  const titleRatings = take(Uint8Array, nTitles)
  const episodeRatings = take(Uint8Array, nEpisodes)

  return {
    titleCount: nTitles,
    /** 0-10 rating of any title (movie, series or episode), or null. */
    rating(imdbId) {
      const id = imdbNumber(imdbId)
      const at = lowerBound(titleIds, id)
      return id >= 0 && titleIds[at] === id ? titleRatings[at] / 10 : null
    },
    /** Number of IMDb voters of a title, or null. */
    votes(imdbId) {
      const id = imdbNumber(imdbId)
      const at = lowerBound(titleIds, id)
      return id >= 0 && titleIds[at] === id && titleVotes[at] > 0 ? titleVotes[at] : null
    },
    /** Rated episodes of a series, keyed `"<season>:<episode>"`. */
    episodes(imdbId) {
      const id = imdbNumber(imdbId)
      const map = new Map()
      if (id < 0) return map
      for (let i = lowerBound(parents, id); parents[i] === id; i++) {
        map.set(`${seasons[i]}:${episodes[i]}`, episodeRatings[i] / 10)
      }
      return map
    },
  }
}

async function openDataset(baseUrl, name, signal) {
  const res = await fetch(`${baseUrl}/${name}.tsv.gz`, { signal, cache: "no-store" })
  if (!res.ok || !res.body) throw new Error(`IMDb dataset ${name}: HTTP ${res.status}`)
  const gunzip = createGunzip()
  // Errors destroy `gunzip`, so the consumer's iteration throws.
  pipeline(Readable.fromWeb(res.body), gunzip, () => {})
  return gunzip
}

/** Download both datasets from IMDb and return the serialized index. */
export async function downloadImdbIndex(baseUrl, minTitles = MIN_TITLES) {
  const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  // One file at a time: ratings must be indexed before episodes are filtered.
  const ratings = await openDataset(baseUrl, "title.ratings", signal)
  const lazyEpisodes = (async function* () {
    yield* await openDataset(baseUrl, "title.episode", signal)
  })()
  const buffer = await buildImdbIndex(ratings, lazyEpisodes)
  if (buffer.readUInt32LE(8) < minTitles) throw new Error("IMDb dataset too small")
  return buffer
}
