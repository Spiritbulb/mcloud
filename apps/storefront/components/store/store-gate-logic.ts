// When a store is switched off (stores.is_active = false) visitors see a coming soon page on every
// page, wherever the store is served. The Editor's preview is the exception, so a seller can build
// the store before opening it; the preview is only real with a valid token (store-home.tsx).

const PREVIEW = /(^|\/)-preview$/

export function showsComingSoon(isActive: boolean | null | undefined, pathname: string): boolean {
    return isActive === false && !PREVIEW.test(pathname)
}
