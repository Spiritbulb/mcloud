// Helpers for the shopper's emailed sign-in code (ShopperSignIn).

// Codes are 6 digits; up to 10 is tolerated.
export const MAX_CODE_LENGTH = 10
export const MIN_CODE_LENGTH = 6

// Keep only digits, so a pasted "123 456" or "123-456" still works.
export function cleanCode(raw: string): string {
    return raw.replace(/\D/g, '').slice(0, MAX_CODE_LENGTH)
}

export function isCodeReady(code: string): boolean {
    return code.length >= MIN_CODE_LENGTH && code.length <= MAX_CODE_LENGTH
}
