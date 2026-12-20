// What a store page shows while it loads: the store's header and footer stay (they come from the
// layout), and the space between holds a spinner in the store's colours, so the page never
// collapses to a header sitting on the footer. Static: no data, nothing dynamic (public-cache.test).
export default function StoreLoading() {
    return (
        <div className="flex flex-1 min-h-[60vh] items-center justify-center" role="status" aria-label="Loading">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--sf-foreground) border-t-transparent opacity-40" />
        </div>
    )
}
