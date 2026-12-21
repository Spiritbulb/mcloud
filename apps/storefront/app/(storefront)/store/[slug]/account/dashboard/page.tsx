// app/(storefront)/store/[slug]/account/dashboard/page.tsx
'use client'

import { useCallback, useEffect, useState } from 'react'
import { useCustomerAuth } from '@/contexts/CustomerAuthContext'
import { useWishlist } from '@/contexts/WishlistContext'
import { useStoreContext, useStoreHref } from '@/contexts/StoreContext'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Package, Heart, LogOut, ChevronRight, ShoppingBag } from 'lucide-react'
import type { Tables } from '@mcloud/db/types'
import { ReachIcon } from '@/components/reach-logo'
import { formatMoney } from '@mcloud/merchant/currency'
import { greetingName, orderChip, orderTitle, type ChipTone } from '@/lib/account-orders-logic'

type Order = Tables<'orders'> & { order_items: Tables<'order_items'>[] }
type Customer = Tables<'customers'>
type WishlistProduct = Tables<'products'>
type Address = { line1?: string; city?: string; country?: string; label?: string }

type Tab = 'orders' | 'wishlist' | 'details'

// Plain buttons style themselves (storefront.css paints only @mcloud/ui Buttons primary).
const PLAIN = { 'data-variant': 'link' } as const

const CARD = 'rounded-(--sf-border-radius) border border-(--sf-border) bg-(--sf-background)'
const FIELD = 'w-full rounded-(--sf-border-radius) border border-(--sf-border-strong) bg-(--sf-background) px-3 py-2.5 text-sm outline-none transition-colors focus:border-(--sf-foreground)'
const PRIMARY = 'rounded-(--sf-border-radius) bg-(--sf-primary) text-(--sf-on-primary) px-5 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-40'

const TONE: Record<ChipTone, string> = {
    waiting: 'bg-(--sf-accent)/15 text-(--sf-foreground)',
    done: 'bg-(--sf-success)/10 text-(--sf-success)',
    danger: 'bg-(--sf-danger)/10 text-(--sf-danger)',
    muted: 'bg-(--sf-muted) text-(--sf-foreground-subtle)',
}

const shortDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

function Thumb({ src, alt }: { src: string | null | undefined; alt: string }) {
    return (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-(--sf-border-radius) border border-(--sf-border) bg-(--sf-muted)">
            {src
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={src} alt={alt} className="h-full w-full object-cover" />
                : <ShoppingBag className="h-5 w-5 text-(--sf-foreground-subtle)" />}
        </span>
    )
}

function Empty({ icon, title, cta, to }: { icon: React.ReactNode; title: string; cta: string; to: string }) {
    return (
        <div className={`${CARD} px-6 py-16 text-center space-y-4`}>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-(--sf-muted) text-(--sf-foreground-subtle)">{icon}</div>
            <p className="text-sm text-(--sf-foreground-subtle)">{title}</p>
            <Link href={to} className={`inline-block ${PRIMARY}`}>{cta}</Link>
        </div>
    )
}

function OrderCard({ order, to }: { order: Order; to: string }) {
    const items = order.order_items ?? []
    const chip = orderChip(order.status, order.fulfillment_status)
    const count = items.reduce((n, i) => n + i.quantity, 0)
    return (
        <Link href={to} className={`${CARD} group block p-4 sm:p-5 transition-colors hover:border-(--sf-border-strong)`}>
            <div className="flex gap-4">
                <Thumb src={items[0]?.image_url} alt={items[0]?.title ?? ''} />
                <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                        <p className="font-medium leading-snug line-clamp-2">{orderTitle(items)}</p>
                        <p className="shrink-0 font-medium">{formatMoney(order.total, order.currency)}</p>
                    </div>
                    <p className="text-xs text-(--sf-foreground-subtle)">
                        {shortDate(order.created_at)}
                        {count > 0 && ` · ${count} ${count === 1 ? 'item' : 'items'}`}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[chip.tone]}`}>
                            {chip.label}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-sm text-(--sf-foreground-subtle) group-hover:text-(--sf-foreground)">
                            Order details <ChevronRight className="h-4 w-4" />
                        </span>
                    </div>
                    <p className="font-mono text-[0.6875rem] text-(--sf-foreground-subtle) break-all">{order.order_number}</p>
                </div>
            </div>
        </Link>
    )
}

export default function DashboardPage() {
    const { user, signOut } = useCustomerAuth()
    const { wishlistIds, toggle } = useWishlist()
    const href = useStoreHref()
    const { slug, name: storeName } = useStoreContext()
    const router = useRouter()

    const [tab, setTab] = useState<Tab>('orders')
    const [customer, setCustomer] = useState<Customer | null>(null)
    const [orders, setOrders] = useState<Order[]>([])
    const [wishlistProducts, setWishlistProducts] = useState<WishlistProduct[]>([])
    const [loading, setLoading] = useState(true)

    // Profile fields
    const [firstName, setFirstName] = useState('')
    const [lastName, setLastName] = useState('')
    const [phone, setPhone] = useState('')
    const [saving, setSaving] = useState(false)
    const [saveMsg, setSaveMsg] = useState<string | null>(null)

    // Address fields (simple single address for now)
    const [addrLine1, setAddrLine1] = useState('')
    const [addrCity, setAddrCity] = useState('')
    const [addrCountry, setAddrCountry] = useState('Kenya')
    const [savingAddr, setSavingAddr] = useState(false)
    const [addrMsg, setAddrMsg] = useState<string | null>(null)

    // One server call returns customer + orders + wishlist products, scoped to the
    // verified customer. No anon DB access from the browser.
    const load = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch(`/api/store/${slug}/account`)
            const data = (await res.json().catch(() => ({}))) as {
                customer?: Customer | null
                orders?: Order[]
                wishlistProducts?: WishlistProduct[]
            }

            const c = data.customer ?? null
            if (c) {
                setCustomer(c)
                setFirstName(c.first_name ?? '')
                setLastName(c.last_name ?? '')
                setPhone(c.phone ?? '')
                const addrs = Array.isArray(c.addresses) ? (c.addresses as Address[]) : []
                if (addrs[0]) {
                    setAddrLine1(addrs[0].line1 ?? '')
                    setAddrCity(addrs[0].city ?? '')
                    setAddrCountry(addrs[0].country ?? 'Kenya')
                }
            }
            setOrders(data.orders ?? [])
            setWishlistProducts(data.wishlistProducts ?? [])
        } finally {
            setLoading(false)
        }
    }, [slug])

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the account once the shopper is known
        if (user) void load()
    }, [user, load])

    // Wishlist removals on this page update wishlistIds optimistically; reflect that
    // by filtering the loaded products rather than refetching.
    const visibleWishlist = wishlistProducts.filter((p) => wishlistIds.has(p.id))

    const flash = (set: (m: string | null) => void, msg: string) => {
        set(msg)
        setTimeout(() => set(null), 3000)
    }

    const saveProfile = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!customer) return
        setSaving(true)
        const res = await fetch(`/api/store/${slug}/account`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profile: { first_name: firstName, last_name: lastName, phone } }),
        })
        flash(setSaveMsg, res.ok ? 'Changes saved.' : 'Could not save. Try again.')
        setSaving(false)
    }

    const saveAddress = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!customer) return
        setSavingAddr(true)
        const addresses = [{ line1: addrLine1, city: addrCity, country: addrCountry, label: 'Default' }]
        const res = await fetch(`/api/store/${slug}/account`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ addresses }),
        })
        flash(setAddrMsg, res.ok ? 'Address saved.' : 'Could not save. Try again.')
        setSavingAddr(false)
    }

    const handleSignOut = async () => {
        await signOut()
        router.push(href('/'))
    }

    if (loading) return (
        <div className="min-h-screen flex items-center justify-center">
            <div className="h-7 w-7 rounded-full border-2 border-(--sf-foreground) border-t-transparent animate-spin" />
        </div>
    )

    const tabs: { id: Tab; label: string; count?: number }[] = [
        { id: 'orders', label: 'Orders', count: orders.length },
        { id: 'wishlist', label: 'Wishlist', count: wishlistIds.size },
        { id: 'details', label: 'Details' },
    ]

    return (
        <div className="min-h-screen bg-(--sf-background)">
            <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14 space-y-8">
                {/* Header */}
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                        <h1 className="text-2xl sm:text-3xl font-medium tracking-tight text-(--sf-heading)">
                            Hi, {greetingName(firstName, user?.email)}
                        </h1>
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-(--sf-foreground-subtle)">
                            <span className="break-all">{user?.email}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1.5">
                                <ReachIcon className="h-4 w-4 text-(--sf-foreground)" /> Reach account
                            </span>
                        </p>
                    </div>
                    <button
                        {...PLAIN}
                        type="button"
                        onClick={handleSignOut}
                        className="inline-flex items-center gap-1.5 rounded-(--sf-border-radius) border border-(--sf-border-strong) px-3.5 py-2 text-sm hover:bg-(--sf-muted) transition-colors"
                    >
                        <LogOut className="h-4 w-4" />
                        Sign out
                    </button>
                </div>

                {/* Tabs */}
                <div role="tablist" className="flex gap-6 border-b border-(--sf-border)">
                    {tabs.map(t => (
                        <button
                            key={t.id}
                            {...PLAIN}
                            type="button"
                            role="tab"
                            aria-selected={tab === t.id}
                            onClick={() => setTab(t.id)}
                            className={`-mb-px inline-flex items-center gap-2 border-b-2 pb-3 text-sm transition-colors ${tab === t.id
                                ? 'border-(--sf-foreground) font-medium text-(--sf-foreground)'
                                : 'border-transparent text-(--sf-foreground-subtle) hover:text-(--sf-foreground)'
                                }`}
                        >
                            {t.label}
                            {!!t.count && (
                                <span className="rounded-full bg-(--sf-muted) px-2 py-0.5 text-xs text-(--sf-foreground-subtle)">{t.count}</span>
                            )}
                        </button>
                    ))}
                </div>

                {/* ── ORDERS ── */}
                {tab === 'orders' && (
                    orders.length === 0 ? (
                        <Empty icon={<Package className="h-5 w-5" />} title="You haven't ordered anything yet." cta="Start shopping" to={href('/')} />
                    ) : (
                        <div className="space-y-3">
                            {orders.map(order => (
                                <OrderCard key={order.id} order={order} to={href(`/orders/${encodeURIComponent(order.order_number)}`)} />
                            ))}
                        </div>
                    )
                )}

                {/* ── WISHLIST ── */}
                {tab === 'wishlist' && (
                    visibleWishlist.length === 0 ? (
                        <Empty icon={<Heart className="h-5 w-5" />} title="Your wishlist is empty. Tap the heart on a product to save it here." cta="Browse products" to={href('/')} />
                    ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                            {visibleWishlist.map(product => {
                                const image = (product.images as string[] | null)?.[0]
                                return (
                                    <div key={product.id} className={`${CARD} group relative overflow-hidden transition-colors hover:border-(--sf-border-strong)`}>
                                        <Link href={href(`/${product.slug}`)}>
                                            <div className="aspect-square bg-(--sf-muted) overflow-hidden">
                                                {image ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={image} alt={product.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                                                ) : (
                                                    <div className="w-full h-full flex items-center justify-center">
                                                        <ShoppingBag className="w-8 h-8 text-(--sf-foreground-subtle)" />
                                                    </div>
                                                )}
                                            </div>
                                            <div className="p-3 space-y-0.5">
                                                <p className="text-sm font-medium line-clamp-1">{product.name}</p>
                                                <p className="text-sm text-(--sf-foreground-subtle)">{formatMoney(product.price, 'KES')}</p>
                                            </div>
                                        </Link>
                                        <button
                                            {...PLAIN}
                                            type="button"
                                            onClick={() => toggle(product.id)}
                                            className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full border border-(--sf-border) bg-(--sf-background) hover:bg-(--sf-muted) transition-colors"
                                            title="Remove from wishlist"
                                            aria-label={`Remove ${product.name} from wishlist`}
                                        >
                                            <Heart className="h-4 w-4 fill-(--sf-foreground) text-(--sf-foreground)" />
                                        </button>
                                    </div>
                                )
                            })}
                        </div>
                    )
                )}

                {/* ── DETAILS ── */}
                {tab === 'details' && (
                    <div className="space-y-6">
                        <form onSubmit={saveProfile} className={`${CARD} p-5 sm:p-6 space-y-5`}>
                            <div className="space-y-1">
                                <h2 className="font-medium text-(--sf-heading)">Your details</h2>
                                <p className="text-sm text-(--sf-foreground-subtle)">
                                    {storeName ? `${storeName} uses these to reach you about your orders.` : 'Used to reach you about your orders.'}
                                </p>
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <label htmlFor="acct-first" className="text-sm font-medium">First name</label>
                                    <input id="acct-first" value={firstName} onChange={e => setFirstName(e.target.value)} autoComplete="given-name" className={FIELD} />
                                </div>
                                <div className="space-y-1.5">
                                    <label htmlFor="acct-last" className="text-sm font-medium">Last name</label>
                                    <input id="acct-last" value={lastName} onChange={e => setLastName(e.target.value)} autoComplete="family-name" className={FIELD} />
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="acct-email" className="text-sm font-medium">Email</label>
                                <input id="acct-email" value={user?.email ?? ''} disabled className={`${FIELD} bg-(--sf-muted) text-(--sf-foreground-subtle) cursor-not-allowed`} />
                                <p className="text-xs text-(--sf-foreground-subtle)">This is your Reach account email. It is the same in every Reach store.</p>
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="acct-phone" className="text-sm font-medium">Phone</label>
                                <input id="acct-phone" value={phone} onChange={e => setPhone(e.target.value)} placeholder="e.g. 0712 345 678" inputMode="tel" autoComplete="tel" className={FIELD} />
                            </div>
                            <div className="flex items-center gap-4">
                                <button type="submit" disabled={saving} className={PRIMARY}>
                                    {saving ? 'Saving…' : 'Save changes'}
                                </button>
                                {saveMsg && <span role="status" className="text-sm text-(--sf-foreground-subtle)">{saveMsg}</span>}
                            </div>
                        </form>

                        <form onSubmit={saveAddress} className={`${CARD} p-5 sm:p-6 space-y-5`}>
                            <div className="space-y-1">
                                <h2 className="font-medium text-(--sf-heading)">Delivery address</h2>
                                <p className="text-sm text-(--sf-foreground-subtle)">Your default address for deliveries from this store.</p>
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="acct-line1" className="text-sm font-medium">Street address</label>
                                <input id="acct-line1" value={addrLine1} onChange={e => setAddrLine1(e.target.value)} placeholder="e.g. 123 Moi Avenue" autoComplete="street-address" className={FIELD} />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <label htmlFor="acct-city" className="text-sm font-medium">City</label>
                                    <input id="acct-city" value={addrCity} onChange={e => setAddrCity(e.target.value)} placeholder="Nairobi" autoComplete="address-level2" className={FIELD} />
                                </div>
                                <div className="space-y-1.5">
                                    <label htmlFor="acct-country" className="text-sm font-medium">Country</label>
                                    <input id="acct-country" value={addrCountry} onChange={e => setAddrCountry(e.target.value)} autoComplete="country-name" className={FIELD} />
                                </div>
                            </div>
                            <div className="flex items-center gap-4">
                                <button type="submit" disabled={savingAddr} className={PRIMARY}>
                                    {savingAddr ? 'Saving…' : 'Save address'}
                                </button>
                                {addrMsg && <span role="status" className="text-sm text-(--sf-foreground-subtle)">{addrMsg}</span>}
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </div>
    )
}
