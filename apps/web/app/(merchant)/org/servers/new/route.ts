// app/(merchant)/org/*/route.ts
import { redirectToOrgPath } from '../../_lib/redirect'

export async function GET() {
    return redirectToOrgPath('/servers/new')
}