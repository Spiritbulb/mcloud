import 'server-only'
import { createClient } from '@mcloud/db/server'

/** Platform admin: `users.role = 'admin'`, read with the service-role client (the same flag requireAdmin checks). */
export async function isPlatformAdmin(userId: string): Promise<boolean> {
    const supabase = await createClient()
    const { data } = await supabase.from('users').select('role').eq('id', userId).single()
    return data?.role === 'admin'
}
