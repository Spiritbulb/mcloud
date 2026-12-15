'use client'

import { useState } from 'react'
import { addReview } from '@/lib/admin/review-actions'
import { normaliseAddedReview } from '@/lib/admin/review-logic'
import { Button } from '@mcloud/ui/kit/button'
import { Field, FormActions, FormGrid, TextArea, TextInput } from '@mcloud/ui/kit/form'
import { Icon } from '@mcloud/ui/kit/icon'
import { Notice } from '@mcloud/ui/kit/notice'
import { Panel } from '@mcloud/ui/kit/panel'
import ImageField from '../editor/image-field'
import ImagePicker from '../editor/image-picker'
import ProductPicker from '../editor/product-picker'

/**
 * A review the merchant adds from a customer's message, with a screenshot of it if they have one.
 * It is published straight away and shows in the Testimonials section and, with a product, on
 * that product's page.
 */
export default function AddReviewForm({ storeId, onDone, onCancel }: { storeId: string; onDone: () => void; onCancel: () => void }) {
    const [name, setName] = useState('')
    const [place, setPlace] = useState('')
    const [rating, setRating] = useState(5)
    const [body, setBody] = useState('')
    const [image, setImage] = useState('')
    const [product, setProduct] = useState<string[]>([])
    const [picking, setPicking] = useState<{ value: string; apply: (url: string) => void } | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    const submit = async () => {
        const input = { author_name: name, author_place: place, rating, body, image_url: image, product_id: product[0] ?? '' }
        const checked = normaliseAddedReview(input)
        if (!checked.ok) { setError(checked.error); return }
        setSaving(true)
        const res = await addReview(storeId, input)
        setSaving(false)
        if (!res.ok) { setError(res.error); return }
        onDone()
    }

    return (
        <Panel title="Add a review" description="From a customer's WhatsApp or Instagram message. It is published at once, in your Testimonials section and on the product's page if you choose one.">
            <div className="space-y-4">
                <FormGrid>
                    <Field label="Customer's name">
                        <TextInput value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Achieng" />
                    </Field>
                    <Field label="Town (optional)">
                        <TextInput value={place} maxLength={80} onChange={(e) => setPlace(e.target.value)} placeholder="Nakuru" />
                    </Field>
                </FormGrid>
                <Field label="Stars" as="div">
                    <div className="flex gap-1" role="radiogroup" aria-label="Stars">
                        {[1, 2, 3, 4, 5].map((n) => (
                            <button
                                key={n}
                                type="button"
                                role="radio"
                                aria-checked={rating === n}
                                aria-label={`${n} star${n === 1 ? '' : 's'}`}
                                onClick={() => setRating(n)}
                                className={`text-[1.375rem] leading-none ${n <= rating ? 'text-amber-500' : 'text-muted-foreground/40'}`}
                            >★</button>
                        ))}
                    </div>
                </Field>
                <Field label="What they said" hint="Leave it empty if the screenshot says it all.">
                    <TextArea rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
                </Field>
                <Field label="Screenshot of their message (optional)" as="div">
                    <ImageField value={image} onChange={setImage} pickImage={(value, apply) => setPicking({ value, apply })} />
                </Field>
                <Field label="Product (optional)" as="div" hint="With a product, the review also shows on its page.">
                    <ProductPicker storeId={storeId} value={product} max={1} onChange={setProduct} />
                </Field>
                {error && <Notice tone="error">{error}</Notice>}
                <FormActions>
                    <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
                    <Button variant="primary" onClick={submit} disabled={saving}>
                        <Icon name="add" size={15} />
                        {saving ? 'Adding…' : 'Add review'}
                    </Button>
                </FormActions>
            </div>
            {picking && (
                <ImagePicker
                    value={picking.value}
                    storeId={storeId}
                    onPick={(url) => { picking.apply(url); setPicking(null) }}
                    onClose={() => setPicking(null)}
                />
            )}
        </Panel>
    )
}
