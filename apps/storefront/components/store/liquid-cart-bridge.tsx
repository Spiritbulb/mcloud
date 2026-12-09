'use client'

import { useEffect } from 'react'
import { useOptionalCart } from '@/contexts/CartContext'

/**
 * Liquid sections are plain HTML, so an Add to cart button there (the hero's product spotlight)
 * marks itself `data-sf-add-to-cart` with the product's id, name, price and image, and this adds
 * it to the cart. The price shown in the cart is only a display: checkout prices every line from
 * the database. Same behaviour as the product card's button (CartIsland).
 */
export default function LiquidCartBridge() {
    const cart = useOptionalCart()
    useEffect(() => {
        if (!cart) return
        const onClick = (e: MouseEvent) => {
            const el = (e.target as Element | null)?.closest?.('[data-sf-add-to-cart]') as HTMLElement | null
            if (!el) return
            e.preventDefault()
            const d = el.dataset
            const price = Number(d.price)
            if (!d.productId || !Number.isFinite(price)) return
            cart.addToCart({ variantId: d.productId, productId: d.productId, name: d.name ?? '', price, image: d.image ?? '', quantity: 1 })
            const label = el.textContent
            el.textContent = 'Added'
            setTimeout(() => { el.textContent = label }, 1500)
        }
        document.addEventListener('click', onClick)
        return () => document.removeEventListener('click', onClick)
    }, [cart])
    return null
}
