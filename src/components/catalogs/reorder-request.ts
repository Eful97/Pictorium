/** "Riordina" chiesto da fuori (le impostazioni), anche se la pagina è già aperta. */
const KEY = "cataloghi:reorder"

export function requestCatalogReorder() {
  try { sessionStorage.setItem(KEY, "1") } catch { /* storage non disponibile */ }
  window.dispatchEvent(new Event(KEY))
}

/** Chiama `open` per una richiesta in sospeso e per le successive; restituisce la pulizia. */
export function onCatalogReorderRequest(open: () => void): () => void {
  const consume = () => {
    try {
      if (!sessionStorage.getItem(KEY)) return
      sessionStorage.removeItem(KEY)
    } catch { return }
    open()
  }
  consume()
  window.addEventListener(KEY, consume)
  return () => window.removeEventListener(KEY, consume)
}
