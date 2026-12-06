// @route-kind: user
// POST /api/files/upload-url  { filename, mime, bytes } -> { id, uploadUrl }
import { NextResponse, type NextRequest } from 'next/server'
import { dbUnavailableOrThrow } from '@/lib/db'
import { presignPut } from '@/lib/files/b2'
import { createFileWithinQuota } from '@/lib/files/queries'
import { UPLOAD_LIMIT_PER_DAY, objectKey, validateUploadRequest } from '@/lib/files/upload-logic'
import { requireUser } from '@/lib/session'

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  const user = await requireUser(req)
  if (user instanceof NextResponse) return user
  if (!user.canUpload) {
    return NextResponse.json({ error: 'Uploads are invite-only for now.' }, { status: 403, headers: NO_STORE })
  }
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400, headers: NO_STORE })
  }
  const parsed = validateUploadRequest(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE })
  const { filename, bytes } = parsed.value
  const id = crypto.randomUUID()
  const b2Key = objectKey(user.id, id, filename)
  try {
    if (!(await createFileWithinQuota(user.id, { id, b2Key, filename, bytes }, UPLOAD_LIMIT_PER_DAY))) {
      return NextResponse.json(
        { error: `You can upload ${UPLOAD_LIMIT_PER_DAY} files a day. Try again tomorrow.` },
        { status: 429, headers: NO_STORE },
      )
    }
  } catch (err) {
    return dbUnavailableOrThrow(err)
  }
  const uploadUrl = await presignPut(b2Key, bytes)
  return NextResponse.json({ id, uploadUrl }, { headers: NO_STORE })
}
