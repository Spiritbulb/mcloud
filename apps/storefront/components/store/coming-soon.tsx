// What visitors see while a store is switched off (see store-gate-logic.ts). In the store's own
// colours and fonts, so it reads as the store, not as an error.

export default function ComingSoon({ store }: {
    store: { name: string; logo_url?: string | null; description?: string | null; hideBranding?: boolean }
}) {
    return (
        <main className="flex min-h-[100dvh] flex-col items-center justify-center px-6 py-16 text-center">
            {store.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={store.logo_url} alt={store.name} className="mb-8 max-h-20 w-auto max-w-[240px] object-contain" />
            ) : (
                <p className="mb-6 text-2xl font-semibold" style={{ fontFamily: 'var(--sf-font-heading)' }}>{store.name}</p>
            )}
            <h1 className="text-4xl font-semibold tracking-tight md:text-5xl" style={{ fontFamily: 'var(--sf-font-heading)' }}>
                Coming soon
            </h1>
            <p className="mt-4 max-w-md text-base opacity-70">
                {store.description?.trim() || `${store.name} is getting ready. Check back soon.`}
            </p>
            {!store.hideBranding && (
                <a href="https://mcloud.co.ke" className="mt-16 text-xs opacity-50 hover:opacity-80">Made with Menengai Cloud</a>
            )}
        </main>
    )
}
