/**
 * LRU limitata di risultati asincroni PURI rispetto alla chiave: richieste
 * identiche simultanee condividono lo stesso calcolo e un errore non resta in
 * cache. I valori sono condivisi: mai modificarli sul posto.
 */
export function createPromiseLru<V>(maxEntries: number): (key: string, compute: () => Promise<V>) => Promise<V> {
  const entries = new Map<string, Promise<V>>()
  return (key, compute) => {
    const hit = entries.get(key)
    if (hit) {
      entries.delete(key)
      entries.set(key, hit)
      return hit
    }
    const fresh = compute()
    entries.set(key, fresh)
    if (entries.size > maxEntries) entries.delete(entries.keys().next().value!)
    fresh.catch(() => { if (entries.get(key) === fresh) entries.delete(key) })
    return fresh
  }
}
