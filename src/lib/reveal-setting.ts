const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled])"

function ownText(el: Element): string {
  return Array.from(el.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "")
    .join("")
    .trim()
}

/**
 * Porta in vista il controllo impostazioni con questa etichetta e sposta il
 * focus sul suo comando. Prima il testo esatto, poi il prefisso (etichette
 * con suffisso, es. "Qualità immagini · Verticale"). False = non visibile
 * (es. dentro una sezione chiusa): la tab resta comunque quella giusta.
 */
export function revealSetting(root: HTMLElement, label: string): boolean {
  const visible = Array.from(root.querySelectorAll<HTMLElement>("*")).filter((el) => el.getClientRects().length > 0)
  const names = (el: HTMLElement) => [ownText(el), el.getAttribute("aria-label") ?? ""]
  const match =
    visible.find((el) => names(el).includes(label)) ??
    visible.find((el) => names(el).some((name) => name.startsWith(label + " ")))
  if (!match) return false
  match.scrollIntoView({ block: "center" })
  let row: HTMLElement | null = match
  while (row && row !== root) {
    const control: HTMLElement | null = row.matches(FOCUSABLE) ? row : row.querySelector<HTMLElement>(FOCUSABLE)
    if (control) {
      control.focus({ preventScroll: true })
      break
    }
    row = row.parentElement
  }
  return true
}
