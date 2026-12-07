import Link from 'next/link'

// A page that isn't in this store (an old product link, a typo). Rendered inside the store's layout,
// so it keeps the store's look; and while the store is switched off the layout shows coming soon
// instead (store-gate-logic.ts), because every page reports "not found" then.
export default function StoreNotFound() {
    return (
        <main className="container mx-auto flex min-h-[50vh] flex-col items-center justify-center px-6 py-16 text-center">
            <h1 className="text-3xl font-semibold" style={{ fontFamily: 'var(--sf-font-heading)' }}>This page isn&rsquo;t here</h1>
            <p className="mt-3 opacity-70">It may have moved or been taken down.</p>
            <Link href="./" className="mt-6 underline underline-offset-4">Back to the shop</Link>
        </main>
    )
}
