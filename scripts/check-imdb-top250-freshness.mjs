import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SNAPSHOT_REFRESH_THRESHOLD_DAYS } from "./write-imdb-top250-snapshot.mjs";

// Manual freshness check for the committed IMDb Top 250 snapshot
// (src/lib/imdb-top250-data.ts provenance `importedOn`).
//
// Documented rule: re-capture the chart at least every
// SNAPSHOT_REFRESH_THRESHOLD_DAYS (90 days, quarterly) by re-running
// scripts/write-imdb-top250-snapshot.mjs with a fresh canonical HTML
// capture. The threshold lives in ONE place — the exported constant in
// write-imdb-top250-snapshot.mjs, imported here, never copied.
//
// Usage:
//   node scripts/check-imdb-top250-freshness.mjs
//
// Mirrors scripts/check-award-lists.mjs: signal-only (exit 1 when a
// refresh is due, exit 0 when fresh), never modifies the snapshot,
// badges or rendering, and is connected to no CI/runtime hook — the
// ritual stays manual, as documented in the generator header. This
// exists because the static snapshot silently becomes the source of the
// Top-250/Absolute Cinema facts whenever the live IMDb chart is blocked.

const DAY_MS = 24 * 60 * 60 * 1000;

// Pure: fresh => null, otherwise the reason a refresh is due.
// Semantics mirror checkAwardFreshness (malformed/future dates due,
// exact-threshold day still fresh, due strictly beyond the threshold).
export function checkSnapshotFreshness(importedOn, nowMs, thresholdDays = SNAPSHOT_REFRESH_THRESHOLD_DAYS) {
  if (typeof importedOn !== "string" || importedOn.length === 0) {
    return "provenance importedOn assente nello snapshot committato";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(importedOn)) {
    return `data importedOn malformata ${JSON.stringify(importedOn)} (atteso YYYY-MM-DD)`;
  }
  const t = Date.parse(`${importedOn}T00:00:00Z`);
  if (!Number.isFinite(t)) return `data importedOn non valida ${JSON.stringify(importedOn)}`;
  // Date.parse normalizes impossible dates (2026-02-31 -> Mar 3):
  // the round-trip must match the input exactly.
  const d = new Date(t);
  const pad = (n) => String(n).padStart(2, "0");
  if (`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` !== importedOn) {
    return `data importedOn impossibile ${JSON.stringify(importedOn)} (il calendario non la contiene)`;
  }
  if (t > nowMs) return `data importedOn futura ${importedOn} (anomala: verificare)`;
  if (!Number.isFinite(thresholdDays) || thresholdDays <= 0) return "soglia di refresh assente/non valida";
  const ageDays = Math.floor((nowMs - t) / DAY_MS);
  if (nowMs - t > thresholdDays * DAY_MS) {
    return `snapshot importato il ${importedOn} vecchio di ${ageDays} giorni (soglia ${thresholdDays})`;
  }
  return null;
}

// Pure: snapshot freshness for a parsed provenance object.
export function checkProvenanceFreshness(provenance, nowMs, thresholdDays = SNAPSHOT_REFRESH_THRESHOLD_DAYS) {
  if (!provenance || typeof provenance !== "object") return "provenance assente nello snapshot committato";
  return checkSnapshotFreshness(provenance.importedOn, nowMs, thresholdDays);
}

function main() {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const sourcePath = path.join(rootDir, "src", "lib", "imdb-top250-data.ts");
  let source;
  try {
    source = fs.readFileSync(sourcePath, "utf-8");
  } catch {
    console.error(`[imdb-top250] impossibile leggere ${sourcePath}`);
    process.exit(2);
  }
  const m = /IMDB_TOP_250_PROVENANCE\s*=\s*(\{[^}]*\})/.exec(source);
  let provenance = null;
  if (m) {
    try { provenance = JSON.parse(m[1]); } catch { provenance = null; }
  }
  const reason = checkProvenanceFreshness(provenance, Date.now());
  if (reason) {
    console.error(`[imdb-top250] REFRESH DUE: ${reason}.`);
    console.error(`[imdb-top250] Ricattura la chart IMDb (HTML canonico) e rilancia: node scripts/write-imdb-top250-snapshot.mjs "<external-HTML>" --imported-on ${new Date().toISOString().slice(0, 10)} --write-fixture src/__tests__/fixtures/imdb-top250-chart.json`);
    process.exit(1);
  }
  console.log(`[imdb-top250] OK: snapshot importato il ${provenance.importedOn} entro la soglia di ${SNAPSHOT_REFRESH_THRESHOLD_DAYS} giorni.`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
