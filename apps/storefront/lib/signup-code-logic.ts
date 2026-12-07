// Shopper email confirmation by code: Supabase emails {{ .Token }} and the
// register/login pages check it with verifyOtp instead of a confirmation link.

// Supabase OTPs are 6 digits by default and can be set up to 10 in the project.
export const MAX_CODE_LENGTH = 10
export const MIN_CODE_LENGTH = 6

// Keep only digits, so a pasted "123 456" or "123-456" still works.
export function cleanCode(raw: string): string {
    return raw.replace(/\D/g, '').slice(0, MAX_CODE_LENGTH)
}

export function isCodeReady(code: string): boolean {
    return code.length >= MIN_CODE_LENGTH && code.length <= MAX_CODE_LENGTH
}

type AuthErrorLike = { code?: string; message?: string } | null | undefined

// Sign-in with a password whose email was never confirmed.
export function isEmailNotConfirmed(error: AuthErrorLike): boolean {
    if (!error) return false
    if (error.code === 'email_not_confirmed') return true
    return /email not confirmed/i.test(error.message ?? '')
}

// What to show the shopper when checking or resending a code fails.
export function codeErrorMessage(error: AuthErrorLike): string {
    switch (error?.code) {
        case 'otp_expired':
            return 'That code has expired or is wrong. Check it, or send a new one.'
        case 'over_email_send_rate_limit':
        case 'over_request_rate_limit':
            return 'Too many attempts. Wait a minute and try again.'
        default:
            return 'We could not check that code. Try again.'
    }
}
