import { describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { useOutsideDismiss } from "@/lib/useOutsideDismiss"

describe("useOutsideDismiss", () => {
  it("un elemento interno che si toglie dal DOM al clic non chiude; un clic fuori sì", () => {
    const root = document.body.appendChild(document.createElement("div"))
    const item = root.appendChild(document.createElement("button"))
    // Come React nel browser: il ridisegno toglie la voce prima del listener sul document.
    item.addEventListener("click", () => item.remove())
    const onDismiss = vi.fn()
    renderHook(() => useOutsideDismiss({ active: true, ref: { current: root }, onDismiss }))

    item.click()
    expect(onDismiss).not.toHaveBeenCalled()
    document.body.click()
    expect(onDismiss).toHaveBeenCalledTimes(1)
    root.remove()
  })
})
