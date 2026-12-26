import dns, { type LookupOptions } from "node:dns"
import { createHash } from "node:crypto"
import { createLogger } from "@/lib/logger"

const log = createLogger("safe-remote-fetch")

/** Un hostname è un letterale IPv4 (es. 10.0.0.1) e non un nome DNS. */
export function isIpv4Literal(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)
}

/** Blocca richieste a IP privati / localhost per prevenire SSRF.
 *
 * Importante: i check sui prefissi IP (RFC 1918, fc00::/7, fe80::/10, …) si
 * applicano SOLO ai letterali IP. Un nome DNS come "fcbarcelona.com" non deve
 * essere bloccato solo perché inizia con "fc": per i nomi DNS la protezione
 * arriva dal resolve (resolveAndCheckBlocked/isPrivateIp sugli indirizzi
 * risolti), non da un match di prefisso sul testo.
 */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h === "localhost") return true
  if (h.endsWith(".local") || h.endsWith(".internal")) return true

  // Letterale IPv6 — rimuovi le parentesi per un match uniforme.
  if (h.includes(":")) {
    const bare = h.replace(/^\[|\]$/g, "")
    return (
      bare === "::1" || bare === "::" ||           // loopback / unspecified
      bare.startsWith("::ffff:") ||                // IPv4-mapped IPv6
      bare.startsWith("fc") || bare.startsWith("fd") ||  // fc00::/7 ULA
      /^fe[89ab]/.test(bare)                       // fe80::/10 link-local
    )
  }

  // Letterale IPv4 — i check RFC 1918 / link-local valgono solo qui.
  if (isIpv4Literal(h)) {
    return (
      /^127\./.test(h) ||                          // loopback 127.0.0.0/8
      /^0\./.test(h) ||                            // 0.0.0.0/8 "this network"
      h.startsWith("10.") ||                       // RFC 1918 10.0.0.0/8
      h.startsWith("192.168.") ||                  // RFC 1918 192.168.0.0/16
      /^192\.0\.0\./.test(h) ||                    // 192.0.0.0/24 IETF protocol assignments
      /^192\.88\.99\./.test(h) ||                  // 192.88.99.0/24 6to4 relay anycast
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||      // RFC 1918 172.16.0.0/12
      /^169\.254\./.test(h) ||                     // link-local
      /^100\.(6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])\./.test(h) || // CGNAT 100.64.0.0/10 (v1.23.0)
      /^198\.(18|19)\./.test(h) ||                 // benchmarking 198.18.0.0/15 (v1.23.0)
      h.startsWith("192.0.2.") ||                  // TEST-NET-1 (v1.23.0)
      h.startsWith("198.51.100.") ||               // TEST-NET-2 (v1.23.0)
      h.startsWith("203.0.113.") ||                // TEST-NET-3 (v1.23.0)
      /^(22[4-9]|23\d)\./.test(h) ||               // multicast 224.0.0.0/4
      /^(24\d|25[0-5])\./.test(h)                  // reserved 240.0.0.0/4 (incl. broadcast)
    )
  }

  // Nome DNS: mai bloccato dal testo, sarà valutato sugli IP risolti.
  return false
}

/**
 * Espande un IPv6 nei suoi otto gruppi da 16 bit. Ritorna null se non è un
 * IPv6 valido. Serve a classificare l'indirizzo per valore (loopback, ULA,
 * link-local, IPv4-mapped) invece che per prefisso testuale: forme esadecimali
 * come ::ffff:7f00:1 non sono riconducibili con split(":").
 */
function parseIpv6Groups(address: string): number[] | null {
  let bare = address.toLowerCase().replace(/^\[|\]$/g, "")
  if (!bare.includes(":")) return null

  // Coda IPv4 dotted (::ffff:127.0.0.1): convertila nei due gruppi esadecimali.
  const dotted = bare.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (dotted) {
    const octets = dotted[2].split(".").map(Number)
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null
    const hi = (octets[0] << 8) | octets[1]
    const lo = (octets[2] << 8) | octets[3]
    bare = `${dotted[1]}${hi.toString(16)}:${lo.toString(16)}`
  }

  const halves = bare.split("::")
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(":") : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : []
  const hasGap = halves.length === 2
  const missing = 8 - left.length - right.length
  if (missing < 0 || (hasGap && missing < 1)) return null
  if (!hasGap && missing !== 0) return null

  const groups = [...left, ...Array<string>(missing).fill("0"), ...right]
  const parsed = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? Number.parseInt(g, 16) : NaN))
  return parsed.some((n) => !Number.isInteger(n)) ? null : parsed
}

/** Verifica se un indirizzo IP risolto (IPv4 o IPv6) è privato/non routabile. */
export function isPrivateIp(address: string): boolean {
  const lower = address.toLowerCase()
  const groups = parseIpv6Groups(lower)
  if (groups) {
    if (groups.every((g) => g === 0)) return true // ::
    if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true // ::1
    if ((groups[0] & 0xfe00) === 0xfc00) return true // ULA fc00::/7
    if ((groups[0] & 0xffc0) === 0xfe80) return true // link-local fe80::/10
    if ((groups[0] & 0xff00) === 0xff00) return true // multicast ff00::/8
    if ((groups[0] & 0xffc0) === 0xfec0) return true // site-local fec0::/10 (deprecato, ancora instradabile in LAN)
    if (groups[0] === 0x2001 && groups[1] === 0) return true // Teredo 2001::/32: tunnel verso IPv4 arbitrari
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true // documentazione 2001:db8::/32
    if (groups[0] === 0x0100 && groups.slice(1, 4).every((g) => g === 0)) return true // discard-only 100::/64
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) return true // NAT64 uso locale 64:ff9b:1::/48
    const v4At = (hi: number, lo: number) => `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`
    // IPv4-mapped (::ffff:a.b.c.d) e IPv4-compatible (::a.b.c.d, deprecato):
    // coda IPv4 classificata come IPv4.
    if (groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
      return isPrivateHost(v4At(groups[6], groups[7]))
    }
    // NAT64 well-known 64:ff9b::/96: il gateway traduce verso l'IPv4 in coda.
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
      return isPrivateHost(v4At(groups[6], groups[7]))
    }
    // 6to4 2002::/16: IPv4 del relay nei gruppi 1-2.
    if (groups[0] === 0x2002) return isPrivateHost(v4At(groups[1], groups[2]))
    return false
  }
  return isPrivateHost(lower)
}


/**
 * Risolve un hostname a IP (entrambe le famiglie) e verifica che nessuno sia privato.
 * Protegge da:
 * - DNS rebinding (il controllo viene fatto dopo la risoluzione DNS)
 * - IP alternativi (decimali, hex, IPv4-mapped IPv6)
 * - Hostname locali
 * - IPv6 (fetch/undici usa Happy Eyeballs: può connettersi via AAAA anche se il check
 *   considera solo A — quindi dobbiamo bloccare se QUALSIASI indirizzo risolto è privato)
 */
export async function resolveAndCheckBlocked(url: string): Promise<boolean> {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()
    // Controllo rapido su hostname prima di risolvere
    if (isPrivateHost(hostname)) return true
    // Risolvi a IP per prevenire bypass con rappresentazioni alternative.
    // family 0 + all: tutte le family, tutti gli IP. Blocca se uno qualsiasi è privato.
    const addresses = await dns.promises.lookup(hostname, { family: 0, all: true })
    for (const entry of addresses) {
      if (isPrivateIp(entry.address)) return true
    }
    return false
  } catch {
    return true // in caso di errore DNS, blocca per sicurezza
  }
}

/**
 * Lookup DNS personalizzato per l'Agent undici: risolve il hostname e restituisce
 * SOLO gli indirizzi pubblici. Chiude il TOCTOU di resolveAndCheckBlocked: la
 * connessione avviene esattamente sugli IP verificati, senza finestra di
 * DNS-rebinding tra check e fetch. Se nessun indirizzo è pubblico → errore.
 */
function safeLookup(hostname: string, options: LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: dns.LookupAddress[] | string, family?: number) => void) {
  dns.promises
    .lookup(hostname, { family: 0, all: true })
    .then((addresses) => {
      const safe = addresses.filter((a) => !isPrivateIp(a.address))
      if (safe.length === 0) {
        callback(new Error(`Blocked SSRF: no public IP for ${hostname}`), [])
        return
      }
      if (options.all) {
        callback(null, safe)
      } else {
        callback(null, safe[0].address, safe[0].family)
      }
    })
    .catch((err: NodeJS.ErrnoException) => callback(err, []))
}

/** Fetch + RetryAgent(Agent) undici caricati dalla STESSA istanza (DNS pin) —
 * lazy per non rompere la build su Node 20 (undici 8 richiede >=22.19:
 * markAsUncloneable).
 *
 * Il dispatcher DEVE appartenere alla stessa implementazione undici della
 * fetch usata: passare un Agent del pacchetto npm `undici` alla fetch globale
 * di Node (undici interno di versione diversa) fallisce ogni richiesta con
 * `invalid onRequestStart method` → 500 su tutto il proxy. Per questo la
 * coppia fetch/dispatcher viene presa dallo stesso modulo dinamico. Se la
 * coppia non è disponibile si fallisce chiuso: la fetch globale senza
 * dispatcher non applica il DNS pin alla connessione.
 *
 * Retry (undici `RetryAgent`): il RetryHandler avvolge lo STESSO Agent pinned,
 * quindi i retry avvengono sulla connessione già vincolata agli IP pubblici
 * verificati — nessun secondo trasporto, nessun bypass del lookups SSRF.
 * `retryAfter: true` onora l'header `Retry-After` (secondi o data HTTP, capped
 * da `maxTimeout` di undici e cancellabile dall'abort del chiamante: le
 * deadline hop/deadline restano autorevoli), mentre i metodi sono i soli
 * idempotenti. Breaker, negative cache e rotazione 401 dei provider restano
 * fuori da questo modulo e non vengono toccati.
 */
type SafeFetchPair = {
  fetchFn: typeof fetch
  dispatcher: InstanceType<typeof import("undici").Dispatcher>
}

/**
 * Methods eligible for transport-level retries: those RFC 9110 defines as
 * idempotent (plus HEAD/OPTIONS/TRACE). POST/PATCH are deliberately absent, so
 * a retried upstream call can never duplicate a non-idempotent side effect.
 * Undici's RetryHandler applies its own defaults when `methods` is omitted; we
 * pass this list explicitly to make the contract independent of the version.
 */
const RETRY_IDEMPOTENT_METHODS = ["GET", "HEAD", "OPTIONS", "PUT", "DELETE", "TRACE"] as const

/** Fetch sicura non disponibile: meglio fallire che usare un trasporto non
 * pinned. Un pre-check DNS una tantum non chiude il rebinding tra check e
 * connessione. */
export class SafeFetchUnavailableError extends Error {}

let safePairPromise: Promise<SafeFetchPair> | undefined

async function loadSafeFetch(): Promise<SafeFetchPair> {
  try {
    const undici = await import("undici") as typeof import("undici")
    const agent = new undici.Agent({ connect: { lookup: safeLookup } })
    // RetryAgent is the undici 8 transport-level retry dispatcher. It must wrap
    // the pinned Agent (never replace it), so every retried attempt still
    // connects only to the public IPs returned by `safeLookup`. Retry is not
    // the security boundary: when the runtime does not expose it (older undici
    // or a partial module double), keep the pinned Agent instead of failing
    // the whole safe transport closed.
    const dispatcher = createRetryDispatcher(agent, readRetryAgentCtor(undici))
    return {
      fetchFn: undici.fetch as unknown as typeof fetch,
      dispatcher,
    }
  } catch (e) {
    log.error("undici unavailable — safe fetch disabled", {
      error: e instanceof Error ? e.message : String(e),
    })
    throw new SafeFetchUnavailableError("undici unavailable: DNS-pinned fetch is required")
  }
}

/** Reads the optional RetryAgent constructor without making a missing export
 * fatal: partial module doubles (and undici builds without it) throw on the
 * property access itself, and the SSRF-pinned Agent must still be usable. */
function readRetryAgentCtor(undici: typeof import("undici")): typeof import("undici").RetryAgent | undefined {
  try {
    return undici.RetryAgent
  } catch {
    return undefined
  }
}

/** Wraps the pinned Agent in a RetryAgent when the runtime provides one. */
function createRetryDispatcher(
  agent: InstanceType<typeof import("undici").Agent>,
  RetryAgentCtor: typeof import("undici").RetryAgent | undefined,
): SafeFetchPair["dispatcher"] {
  if (typeof RetryAgentCtor !== "function") {
    log.warn("undici RetryAgent unavailable — pinned Agent without automatic retries")
    return agent
  }
  return new RetryAgentCtor(agent, {
    retryAfter: true,
    methods: [...RETRY_IDEMPOTENT_METHODS],
  })
}

/** Una sola promise di inizializzazione condivisa: due richieste concorrenti
 * non possono osservare uno stato "tentato ma non pronto" e finire su un
 * trasporto senza dispatcher. */
function getSafeFetch(): Promise<SafeFetchPair> {
  if (!safePairPromise) safePairPromise = loadSafeFetch()
  return safePairPromise
}

/** Solo per test: resetta il lazy-load della coppia fetch/dispatcher. */
export function resetSafeFetchForTests(): void {
  safePairPromise = undefined
}

/**
 * Query params that carry a credential: `key`, `token`, `sig`, `password`…
 * alone or as the last word of a longer name (`mdblist_key`, `x-api-key`,
 * `access_token`, `apiKey`).
 */
const SECRET_PARAM = /(?:^|[_-])(?:(?:api|access|auth|client|refresh|user)?(?:key|token|secret)|sig|signature|pass|password|pwd|pin|auth|authorization)$/i

export function redactUrlForLog(urlStr: string): string {
  try {
    const u = new URL(urlStr)
    for (const name of new Set(u.searchParams.keys())) {
      if (SECRET_PARAM.test(name)) u.searchParams.set(name, "[REDACTED]")
    }
    // Il path degli addon porta config/chiavi: loggato solo come hash corto.
    const pathTag = u.pathname === "/"
      ? ""
      : `/[path:${createHash("sha256").update(u.pathname).digest("hex").slice(0, 8)}]`
    return `${u.origin}${pathTag}${u.search}`
  } catch {
    return "[unparseable-url]"
  }
}

export class BodyTooLargeError extends Error {}

/** Legge il body applicando un cap sulla dimensione (anti-mem-exhaustion). */
export async function readBodyCapped(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = res.headers.get("content-length")
  if (declared && Number(declared) > maxBytes) {
    throw new BodyTooLargeError(`Response exceeds ${maxBytes} bytes`)
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > maxBytes) throw new BodyTooLargeError(`Response exceeds ${maxBytes} bytes`)
    return buf
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new BodyTooLargeError(`Response exceeds ${maxBytes} bytes`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/** Legge il body JSON applicando un cap sulla dimensione (anti-mem-exhaustion). */
export async function readJsonCapped(res: Response, maxBytes: number): Promise<unknown> {
  const buf = await readBodyCapped(res, maxBytes)
  return JSON.parse(buf.toString("utf-8"))
}

/**
 * Signal di un singolo hop: il timeout specifico dell'hop E la deadline
 * complessiva dell'operazione. Il primo hop non può superare i suoi secondi,
 * ma la somma di tutti gli hop + lettura body non può superare deadlineMs:
 * un'abort della deadline propaga come AbortError.
 */
export function hopSignal(hopTimeoutMs: number, deadlineMs: number): { signal: AbortSignal; deadline: AbortSignal } {
  const deadline = AbortSignal.timeout(deadlineMs)
  const hopTimeout = AbortSignal.timeout(hopTimeoutMs)
  let signal: AbortSignal
  if (typeof (AbortSignal as unknown as { any?: unknown }).any === "function") {
    signal = (AbortSignal as unknown as { any: (s: AbortSignal[]) => AbortSignal }).any([deadline, hopTimeout])
  } else {
    const ctrl = new AbortController()
    const onAbort = () => ctrl.abort()
    if (deadline.aborted || hopTimeout.aborted) ctrl.abort()
    else {
      deadline.addEventListener("abort", onAbort, { once: true })
      hopTimeout.addEventListener("abort", onAbort, { once: true })
    }
    signal = ctrl.signal
  }
  return { deadline, signal }
}

export type SafeFetchDeniedReason = "allowlist" | "redirect-target" | "private-target" | "too-many-redirects"

/** Il fetch è stato rifiutato per policy (non per errore di rete). */
export class SafeFetchDeniedError extends Error {
  readonly reason: SafeFetchDeniedReason
  constructor(reason: SafeFetchDeniedReason, message: string) {
    super(message)
    this.reason = reason
  }
}

export interface SafeFetchOptions {
  /** Signal già combinato (hop timeout + deadline) dal chiamante. */
  signal: AbortSignal
  /** Predicato opzionale di allowlist, valutato su OGNI hop (incluso il primo). */
  isAllowedUrl?: (url: URL) => boolean
  maxRedirects?: number
  /** Header extra (merge sopra i default). */
  headers?: Record<string, string>
}

/**
 * UA browser di default: diversi CDN/WAF (es. i.pinimg.com) rispondono 403
 * agli UA bot/undici, mentre servono i browser. Senza, il server non riesce
 * a scaricare byte che il browser carica senza problemi (thumb ok, render
 * 404). Vale per tutti i consumer: anche i manifest upstream beneficiano
 * dell'UA browser (massima compatibilità).
 */
const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

/**
 * Rifiuta un target il cui hostname è già un letterale privato/loopback.
 * È il check di HOP 0: la fetch DNS-pinned blocca gli IP risolti, ma un
 * chiamante che dimentica il pre-check non deve poter raggiungere
 * `http://127.0.0.1/...` o `http://localhost/...`. Nessuna risoluzione DNS qui
 * (costo zero, e nessun test offline): i nomi DNS restano coperti dal
 * `safeLookup` dell'Agent, che scarta gli IP privati alla connessione.
 */
function assertPublicLiteralTarget(rawUrl: string): void {
  let hostname: string
  try {
    hostname = new URL(rawUrl).hostname
  } catch {
    throw new SafeFetchDeniedError("private-target", "Invalid target URL")
  }
  const h = hostname.toLowerCase().replace(/\.$/, "")
  // isPrivateIp also decodes IPv6 literals that embed an IPv4 (NAT64, 6to4…).
  if (isPrivateHost(h) || isPrivateIp(h)) {
    log.warn("Blocked private target", { target: redactUrlForLog(rawUrl) })
    throw new SafeFetchDeniedError("private-target", "Target is a private address")
  }
}

/**
 * Esegue un fetch con redirect manuali, validando ogni destinazione.
 * Previene SSRF via redirect 302 verso IP privati. Il DNS pin (coppia
 * fetch/dispatcher undici) garantisce che ogni connessione usi solo indirizzi
 * pubblici verificati. A differenza della vecchia versione privata alla route
 * proxy, i rifiuti di policy lanciano SafeFetchDeniedError invece di
 * costruire Response: la conversione in status HTTP spetta al chiamante.
 */
export async function safeFetchRemote(
  url: string,
  options: SafeFetchOptions,
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 5
  let currentUrl = url
  let redirectCount = 0
  while (redirectCount <= maxRedirects) {
    // Hop 0 incluso: un letterale privato/loopback viene rifiutato qui anche se
    // il chiamante ha saltato il proprio pre-check (difesa in profondità).
    assertPublicLiteralTarget(currentUrl)
    if (options.isAllowedUrl && !options.isAllowedUrl(new URL(currentUrl))) {
      log.warn("Blocked by allowlist", { target: redactUrlForLog(currentUrl) })
      throw new SafeFetchDeniedError("allowlist", "Target domain not allowed")
    }
    // fetchFn e dispatcher provengono dallo stesso modulo undici (vedi
    // getSafeFetch): mescolare l'Agent npm con la fetch globale di Node
    // rompe ogni richiesta (`invalid onRequestStart method`). Se la coppia
    // sicura non è disponibile si fallisce chiuso: la fetch globale senza
    // dispatcher non applica il DNS pin alla connessione.
    const safe = await getSafeFetch()
    const fetchOpts = {
      signal: options.signal,
      redirect: "manual",
      headers: { "User-Agent": DEFAULT_UA, Accept: "*/*", ...options.headers },
      dispatcher: safe.dispatcher,
    } as unknown as RequestInit
    const res = await safe.fetchFn(currentUrl, fetchOpts)
    if (res.status < 300 || res.status >= 400) return res
    // Redirect — validiamo la destinazione
    const location = res.headers.get("location")
    if (!location) return res
    const targetUrl = new URL(location, currentUrl).href
    // Il body del 3xx non ci serve: cancellarlo rilascia subito la connessione
    // (senza, undici tiene il socket finché il GC non la chiude) — ogni hop di
    // redirect ne lascerebbe uno appeso.
    await res.body?.cancel().catch(() => {})
    if (await resolveAndCheckBlocked(targetUrl)) {
      log.warn("Blocked SSRF redirect", { from: redactUrlForLog(currentUrl), to: redactUrlForLog(targetUrl) })
      throw new SafeFetchDeniedError("redirect-target", "Redirect to blocked target")
    }
    currentUrl = targetUrl
    redirectCount++
  }
  throw new SafeFetchDeniedError("too-many-redirects", "Too many redirects")
}
