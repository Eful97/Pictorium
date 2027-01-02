import { NextRequest } from "next/server"
import sharp from "sharp"
import { adminAuthResponse, requireAdminToken } from "@/lib/auth"
import { cacheStatus } from "@/lib/cache"
import { getPosterSlotStats, getPosterStats, posterErrorStats } from "@/lib/poster-runtime-cache"
import { getTMDBStats } from "@/lib/tmdb"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { isMdblistBreakerOpen } from "@/lib/ratings"
import { getMdbQuotaSummary } from "@/lib/mdblist-quota"
import { getMdbStats } from "@/lib/mdblist-stats"
import { isJustwatchBreakerOpen } from "@/lib/justwatch"
import { isTvdbBreakerOpen } from "@/lib/tvdb"
import { outboundStats } from "@/lib/outbound-stats"
import { imageBytesStats } from "@/lib/image-bytes-cache"

export async function GET(req: NextRequest) {
  const rl = await rateLimit(rateLimitKey(req), "default")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  // Telemetria sensibile (conteggi globali, memoria, pipeline): fail-closed
  // stretto — solo ADMIN_TOKEN o sessione PIN valida, anche su istanze
  // pubbliche (dove checkAdminToken resterebbe aperto a chiunque).
  if (!(await requireAdminToken(req))) return adminAuthResponse()

  // Frequent benchmark samples must not scan the cache or sort latency samples.
  if (req.headers.get("x-pictorium-slot-poll") === "1") {
    return Response.json({ poster: getPosterSlotStats() }, { headers: { "Cache-Control": "no-store" } })
  }

  const sharpCache = sharp.cache()
  const sharpCounters = sharp.counters()
  const procMem = process.memoryUsage()

  const systemStats = {
    sharp: {
      memory: sharpCache,
      counters: sharpCounters,
      concurrency: sharp.concurrency(),
      simd: sharp.simd(),
    },
    memory: {
      rssMb: Math.round((procMem.rss / (1024 * 1024)) * 10) / 10,
      heapUsedMb: Math.round((procMem.heapUsed / (1024 * 1024)) * 10) / 10,
      heapTotalMb: Math.round((procMem.heapTotal / (1024 * 1024)) * 10) / 10,
      externalMb: Math.round((procMem.external / (1024 * 1024)) * 10) / 10,
      arrayBuffersMb: Math.round(((procMem.arrayBuffers ?? 0) / (1024 * 1024)) * 10) / 10,
    },
    uptimeSeconds: Math.round(process.uptime()),
  }

  return Response.json({
    ...cacheStatus(),
    posterErrors: posterErrorStats(),
    poster: getPosterStats(),
    tmdb: getTMDBStats(),
    outbound: outboundStats(),
    imageBytes: imageBytesStats(),
    system: systemStats,
    circuitBreakers: {
      mdblist: isMdblistBreakerOpen(),
      justwatch: isJustwatchBreakerOpen(),
      tvdb: isTvdbBreakerOpen(),
    },
    // Parked-key counts and reset timing only, per process.
    mdblistQuota: getMdbQuotaSummary(),
    mdblist: getMdbStats(),
  }, {
    headers: {
      "Cache-Control": "no-store",
    },
  })
}
