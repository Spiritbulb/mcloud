/** The token from an `Authorization: Bearer <token>` header, or null. */
export function bearerToken(header: string | null | undefined): string | null {
    return header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || null
}
