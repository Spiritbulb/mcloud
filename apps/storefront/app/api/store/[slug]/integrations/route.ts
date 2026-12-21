// @route-kind: public — GET exposes only an allowlist to shoppers (managers get the full non-secret view); POST requires the store owner
import { NextResponse } from 'next/server'
import { createClient } from '@mcloud/db/server'
import type { Json } from '@mcloud/db/types'
import { getSession } from '@mcloud/auth/server'
import { canManage, requireStoreAccess, requireStoreAccessById } from '@mcloud/merchant/stores'
import { getStorePlan } from '@mcloud/merchant/plans-server'
import { channelSpecFromMpesa, darajaReady, palplussStkEligible, palplussStorePaymentsOn, withPlatformStk } from '@mcloud/merchant/palpluss-store'
import { publicIntegration } from '@/lib/integration-public'
import { isIntegrationProvider, parseIntegrationSave } from '@/lib/integration-config-logic'
import { readOptionalSession } from '@/lib/optional-session'

/** Managers also learn whether the platform offers Reach's STK push at all (for the Pro upsell). */
function withManagerStkSwitch<T extends Record<string, unknown>>(view: T | null, manager: boolean): T | null {
    return view && manager ? { ...view, platformStkOffered: palplussStorePaymentsOn() } : view
}

export async function GET(
    request: Request,
    { params }: { params: Promise<{ slug: string }> }
) {
    try {
        const { slug } = await params
        const supabase = await createClient()

        const { data: store, error: storeError } = await supabase
            .from('stores')
            .select('id, org_id')
            .eq('slug', slug)
            .eq('is_active', true)
            .single()

        if (storeError || !store) {
            return NextResponse.json({ error: 'Store not found' }, { status: 404 })
        }

        // Org-level integrations act as a baseline that store-level settings can override.
        const orgMap: Record<string, any> = {}
        if (store.org_id) {
            const { data: orgIntegrations } = await supabase
                .from('org_integrations')
                .select('provider, config, is_active')
                .eq('org_id', store.org_id)

            orgIntegrations?.forEach(intg => {
                orgMap[intg.provider] = {
                    ...(typeof intg.config === 'object' && intg.config ? intg.config : {}),
                    enabled: intg.is_active,
                    _inheritedFromOrg: true,
                }
            })
        }

        const { data: pgIntegrations } = await supabase
            .from('store_integrations')
            .select('provider, config, is_active, inherited_from_org')
            .eq('store_id', store.id)

        const dataMap: Record<string, any> = { ...orgMap }
        if (pgIntegrations) {
            pgIntegrations.forEach(intg => {
                const orgBase = intg.inherited_from_org ? orgMap[intg.provider] : null
                dataMap[intg.provider] = {
                    ...(orgBase ?? {}),
                    ...(typeof intg.config === 'object' && intg.config ? intg.config : {}),
                    enabled: intg.is_active,
                    _inheritedFromOrg: !!intg.inherited_from_org,
                }
            })
        }

        const sanitize = (data: any) => {
            if (!data) return null
            const { consumerKey, consumerSecret, publishableKey, secretKey, clientId, secret, passkey, _inheritedFromOrg, ...safe } = data
            return {
                ...safe,
                hasConsumerKey: !!consumerKey,
                hasConsumerSecret: !!consumerSecret,
                hasPublishableKey: !!publishableKey,
                hasSecretKey: !!secretKey,
                hasClientId: !!clientId,
                hasSecret: !!secret,
                hasPasskey: !!passkey,
                inheritedFromOrg: !!_inheritedFromOrg,
            }
        }

        // Managers (the settings form) get every non-secret field. Everyone else, including
        // anonymous shoppers, gets only what checkout renders: an allowlist, so a config
        // field added later is private by default.
        const user = (await readOptionalSession(() => getSession(request as any)))?.user
        const manager = user ? canManage((await requireStoreAccessById(store.id, user.id)).role) : false
        const view = manager ? sanitize : publicIntegration

        // A Pro store without its own Daraja keys is charged through PalPluss (web does the push), straight
        // to its till or paybill. Shoppers are told darajaEnabled (all checkout understands); managers keep
        // their real settings and get platformStk, so testing their own store shows the shopper form.
        // Decided from the store's own M-PESA row, the same row web's stk-push reads, so the page never
        // offers a prompt the route would refuse.
        let platformStk = false
        if (palplussStorePaymentsOn()) {
            const row = pgIntegrations?.find(i => i.provider === 'mpesa')
            const spec = row?.is_active ? channelSpecFromMpesa(row.config) : null
            if (row && spec) {
                platformStk = palplussStkEligible({
                    switchOn: true,
                    plan: await getStorePlan(store.id),
                    spec,
                    darajaReady: darajaReady(row.config, row.is_active),
                })
            }
        }

        return NextResponse.json({
            mpesa: withManagerStkSwitch(withPlatformStk(view(dataMap['mpesa']), platformStk, manager), manager),
            paypal: view(dataMap['paypal']),
        })

    } catch (error) {
        console.error('Error fetching integrations:', error)
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
}

export async function POST(
    request: Request,
    { params }: { params: Promise<{ slug: string }> }
) {
    try {
        const { slug } = await params
        const supabase = await createClient()

        // WorkOS session, not supabase.auth: the db client carries no Supabase user.
        const user = (await getSession())?.user
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        // Store member or member of the store's org, with a managing role (it was owner-only, which
        // locked org admins and store admins out of Payments).
        const access = await requireStoreAccess(slug, user.id)
        if (access.error === 'not_found') return NextResponse.json({ error: 'Store not found' }, { status: 404 })
        if (access.error || !canManage(access.role)) {
            return NextResponse.json({ error: 'Only store owners and admins can change payment settings.' }, { status: 403 })
        }
        const store = { id: access.storeId }

        const body = await request.json().catch(() => null)
        const provider = body?.provider
        const data = body?.data
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return NextResponse.json({ error: 'Invalid settings' }, { status: 400 })
        }

        if (!isIntegrationProvider(provider)) {
            return NextResponse.json({ error: 'Invalid provider' }, { status: 400 })
        }
        const parsed = parseIntegrationSave(provider, data)
        if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

        // Fetch existing config to merge (preserves secrets not re-submitted)
        const { data: existing } = await supabase
            .from('store_integrations')
            .select('id, config, is_active')
            .eq('store_id', store.id)
            .eq('provider', provider)
            .maybeSingle()

        // Merged so secrets not re-submitted are kept. `enabled` lives in is_active, never in config.
        const { enabled: _legacyEnabled, ...priorConfig } = (typeof existing?.config === 'object' && existing.config && !Array.isArray(existing.config) ? existing.config : {}) as Record<string, unknown>
        const configOnly = { ...priorConfig, ...parsed.config }
        // A save that does not mention the switch leaves it as it is (new settings start on).
        const isActive = parsed.enabled ?? existing?.is_active ?? true

        const { error: saveError } = existing
            ? await supabase
                .from('store_integrations')
                .update({ config: configOnly as Json, is_active: isActive, updated_at: new Date().toISOString() })
                .eq('id', existing.id)
            : await supabase
                .from('store_integrations')
                .insert({
                    store_id: store.id,
                    provider,
                    is_active: isActive,
                    config: configOnly as Json,
                })
        if (saveError) {
            console.error('Error saving integration:', saveError.code, saveError.message)
            return NextResponse.json({ error: 'Could not save. Try again.' }, { status: 500 })
        }

        return NextResponse.json({ success: true })

    } catch (error) {
        console.error('Error saving integration:', error)
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
}
