import { NextResponse } from 'next/server'
import { localPath } from './local-redirect-logic'

/** A 307 to a path on this site, with a relative Location (see local-redirect-logic.ts). */
export function localRedirect(path: string, params?: Record<string, string>): NextResponse {
  return new NextResponse(null, { status: 307, headers: { Location: localPath(path, params) } })
}
