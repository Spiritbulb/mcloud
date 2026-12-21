// What a manager may save into store_integrations.config, per provider. An ALLOWLIST: a key not
// listed here (platformStk, darajaEnabled on PayPal, a large blob) is refused, so a settings
// request can only write fields the payment code reads. Pure, no I/O.

type FieldKind = 'string' | 'boolean' | 'shortcode'

const FIELDS: Record<string, Record<string, FieldKind>> = {
    mpesa: {
        mpesa_type: 'string',
        mpesa_till: 'string',
        mpesa_paybill: 'string',
        mpesa_account: 'string',
        darajaEnabled: 'boolean',
        consumerKey: 'string',
        consumerSecret: 'string',
        passkey: 'string',
        shortcode: 'shortcode',
    },
    paypal: {
        paypalEnabled: 'boolean',
        clientId: 'string',
        secret: 'string',
    },
}

/** Longer than any real key, till or account; short enough that config stays small. */
export const MAX_FIELD_LENGTH = 256

export type IntegrationProvider = keyof typeof FIELDS

export function isIntegrationProvider(p: unknown): p is IntegrationProvider {
    return typeof p === 'string' && Object.hasOwn(FIELDS, p)
}

export type ParsedIntegrationSave =
    | { ok: true; config: Record<string, string | boolean>; enabled: boolean | undefined }
    | { ok: false; error: string }

/**
 * Check a settings save. `enabled` is returned apart because it is stored in is_active, not config;
 * undefined means "leave it as it is".
 */
export function parseIntegrationSave(provider: IntegrationProvider, data: Record<string, unknown>): ParsedIntegrationSave {
    const allowed = FIELDS[provider]
    const config: Record<string, string | boolean> = {}
    let enabled: boolean | undefined
    for (const [key, value] of Object.entries(data)) {
        if (key === 'enabled') {
            if (typeof value !== 'boolean') return { ok: false, error: 'Invalid settings' }
            enabled = value
            continue
        }
        const kind = Object.hasOwn(allowed, key) ? allowed[key] : undefined
        if (!kind) return { ok: false, error: `Unknown setting: ${key.slice(0, 40)}` }
        if (kind === 'boolean') {
            if (typeof value !== 'boolean') return { ok: false, error: 'Invalid settings' }
            config[key] = value
        } else {
            const text = kind === 'shortcode' && typeof value === 'number' ? String(value) : value
            if (typeof text !== 'string' || text.length > MAX_FIELD_LENGTH) return { ok: false, error: 'Invalid settings' }
            config[key] = text
        }
    }
    return { ok: true, config, enabled }
}
