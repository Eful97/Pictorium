import type { NextRequest } from "next/server"
import { handlePlexProvider } from "@/lib/plex-provider/handler"

// Plex Custom Metadata Provider: see src/lib/plex-provider/handler.ts and docs/PLEX.md.
export const maxDuration = 60

type RouteParams = { path: string[] }

export async function GET(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const { path } = await params
  return handlePlexProvider(req, path, "GET")
}

export async function POST(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const { path } = await params
  return handlePlexProvider(req, path, "POST")
}
