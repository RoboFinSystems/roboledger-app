import { readJsonBody } from '@/lib/request-body'
import { sidebarCookie, type SidebarCookie } from '@robosystems/core'
import type { NextRequest } from 'next/server'

export async function POST(req: NextRequest) {
  const read = await readJsonBody(req)
  if (!read.ok) {
    return read.reason === 'too_large'
      ? Response.json({ error: 'Request too large' }, { status: 413 })
      : Response.json({ error: 'Invalid request body' }, { status: 400 })
  }
  const body = read.body as SidebarCookie | null

  // Awaited: the handler must not return before the cookie is on the response.
  await sidebarCookie.set({ isCollapsed: Boolean(body?.isCollapsed) })

  return Response.json({})
}
