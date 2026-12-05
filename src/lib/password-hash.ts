import crypto from "node:crypto"

/**
 * Hashing delle credenziali (password utente e PIN d'istanza) con scrypt
 * ASINCRONO e un tetto di concorrenza.
 *
 * Prima ogni verifica usava `crypto.scryptSync`: ~25-100 ms di CPU sul thread
 * principale per tentativo. Bastavano poche decine di richieste al secondo con
 * una password sbagliata (anche su UUID inventati, che pagano lo scrypt dummy
 * per l'uniformità dei tempi) per fermare poster e cataloghi di tutta
 * l'istanza. Ora lo scrypt gira nel threadpool di libuv e al massimo
 * `MAX_CONCURRENT` calcoli sono in volo; oltre `MAX_QUEUED` in attesa la
 * verifica fallisce subito (`PasswordHashBusyError`) invece di accodare
 * lavoro illimitato. Il threadpool è condiviso con fs e dns.lookup: il tetto
 * lascia sempre thread liberi per il resto del server.
 *
 * Stessi parametri di prima (N=16384, r=8, p=1, keylen 64, salt hex 16 byte):
 * gli hash già salvati restano validi byte-identici.
 */

const KEY_LEN = 64
const MAX_CONCURRENT = 2
const MAX_QUEUED = 16

/** Troppe verifiche in corso: il chiamante tratta la credenziale come non valida. */
export class PasswordHashBusyError extends Error {
  constructor() {
    super("Password hashing is busy")
    this.name = "PasswordHashBusyError"
  }
}

let active = 0
const waiters: Array<() => void> = []

function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active++
    return Promise.resolve()
  }
  if (waiters.length >= MAX_QUEUED) return Promise.reject(new PasswordHashBusyError())
  return new Promise((resolve) => {
    waiters.push(() => {
      active++
      resolve()
    })
  })
}

function release(): void {
  active--
  const next = waiters.shift()
  if (next) next()
}

/** scrypt(secret, salt) in hex, asincrono e con tetto di concorrenza. */
export async function scryptHex(secret: string, salt: string): Promise<string> {
  await acquire()
  try {
    return await new Promise<string>((resolve, reject) => {
      crypto.scrypt(secret, salt, KEY_LEN, (err, derived) => {
        if (err) reject(err)
        else resolve(derived.toString("hex"))
      })
    })
  } finally {
    release()
  }
}

/** Nuovo hash `salt:derived` (salt casuale 16 byte hex). */
export async function hashSecretWithSalt(secret: string, salt?: string): Promise<{ salt: string; hash: string; stored: string }> {
  const s = salt || crypto.randomBytes(16).toString("hex")
  const hash = await scryptHex(secret, s)
  return { salt: s, hash, stored: `${s}:${hash}` }
}

/** Confronto timing-safe di due stringhe hex di pari lunghezza. */
export function hexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
}
