// Download the full official OFL-licensed CJK title font once at build time.
// The checked-in small UI subset is still used for ordinary Han badges.
// Pin both the upstream commit and the content digest; never accept changed
// bytes or a provider response in place of the expected font.
import fs from "node:fs/promises"
import path from "node:path"
import crypto from "node:crypto"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const relative = "src/assets/fonts/NotoSansCJKTC-Title-Bold.otf"
const url = "https://raw.githubusercontent.com/notofonts/noto-cjk/523d033d6cb47f4a80c58a35753646f5c3608a78/Sans/OTF/TraditionalChinese/NotoSansCJKtc-Bold.otf"
const expected = "3ee160e5015106e3ec1a394301df54fa9bbbf8a251519984aec5c0abc50840c0"
const digest = (buf) => crypto.createHash("sha256").update(buf).digest("hex")

export async function ensureTaiwanTitleFont() {
  const destination = path.join(root, relative)
  const existing = await fs.readFile(destination).catch(() => null)
  if (existing && digest(existing) === expected) return
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) throw new Error(`Unable to retrieve pinned Taiwan title font (HTTP ${response.status})`)
  const data = Buffer.from(await response.arrayBuffer())
  if (digest(data) !== expected) throw new Error("Taiwan title font SHA-256 mismatch")
  const tmp = `${destination}.${process.pid}.tmp`
  await fs.mkdir(path.dirname(destination), { recursive: true })
  try {
    await fs.writeFile(tmp, data)
    await fs.rename(tmp, destination)
  } finally {
    await fs.rm(tmp, { force: true })
  }
}
