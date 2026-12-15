#!/usr/bin/env node
// Vercel only: functions cannot keep a downloaded file, so the IMDb ratings
// index is built here and shipped with the deployment. Never fails the build.
import { mkdir, writeFile } from "node:fs/promises"

const url = (process.env.PICTORIUM_IMDB_DATASETS_URL ?? "").trim() || "https://datasets.imdbws.com"

if (process.env.VERCEL && url.toLowerCase() !== "off") {
  try {
    const { downloadImdbIndex } = await import("../src/lib/imdb-index.mjs")
    const buffer = await downloadImdbIndex(url.replace(/\/+$/, ""))
    await mkdir("data", { recursive: true })
    await writeFile("data/imdb-ratings.bin", buffer)
    console.log(`IMDb ratings index: ${(buffer.length / 1e6).toFixed(1)} MB`)
  } catch (error) {
    console.warn("IMDb ratings index skipped:", error instanceof Error ? error.message : error)
  }
}
