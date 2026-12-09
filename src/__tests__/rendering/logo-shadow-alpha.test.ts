/** La sagoma dell'ombra segue l'alpha del logo: trasparente fuori, mai un riquadro pieno. */
import sharp from "sharp"
import { expect, it } from "vitest"
import { buildLogoShadow } from "@/lib/logo-contrast"

it("shadow alpha follows the logo shape (corner transparent, core ~0.65)", async () => {
  const logo = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: 60, height: 30, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }, left: 70, top: 35 }])
    .png().toBuffer()
  const sh = await buildLogoShadow(logo, 200, 100)
  expect(sh).not.toBeNull()
  const { data, info } = await sharp(sh!.png).raw().toBuffer({ resolveWithObject: true })
  const a = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3]
  expect(a(0, 0)).toBe(0)
  const core = a(info.width >> 1, info.height >> 1)
  expect(core).toBeGreaterThan(140)
  expect(core).toBeLessThan(180)
})
