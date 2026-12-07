'use client'

// "Grow your shop" on Home: the setup steps as Reach rows, done ones ticked. Each open step goes to
// its settings page; "Share your link" copies the link. Steps and copy are in setup-checklist-logic.ts.

import { useState } from 'react'
import { Button } from '@mcloud/ui/kit/button'
import { Row } from '@mcloud/ui/kit/reach/row'
import { Section } from '@mcloud/ui/kit/reach/section'
import { updateSetupChecklist } from '@/lib/admin/setup-checklist-actions'
import { checklistProgress, runChecklistSave, stepLabels, type ChecklistStep } from './setup-checklist-logic'

const ICONS: Record<ChecklistStep['id'], string> = {
    product: 'inventory_2',
    payments: 'payments',
    delivery: 'local_shipping',
    logo: 'palette',
    share: 'share',
}

export function SetupChecklist({ storeId, steps, settingsHref, onCopyLink }: {
    storeId: string
    steps: ChecklistStep[]
    settingsHref: (tab: string) => string
    /** Copies the store link; the checklist records it so the share step ticks. */
    onCopyLink: () => void
}) {
    const [hidden, setHidden] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const { done, total, complete } = checklistProgress(steps)

    if (hidden) return null

    const hide = async () => {
        setHidden(true)
        setError(null)
        // Put it back if the save failed or threw (no permission, network down).
        const failure = await runChecklistSave(() => updateSetupChecklist(storeId, { hidden: true }))
        if (failure) {
            setHidden(false)
            setError(failure)
        }
    }

    const action = (
        <span className="flex items-center gap-3">
            {!complete && <span className="text-muted-foreground">{done} of {total} done</span>}
            <Button size="sm" variant="ghost" onClick={hide}>Hide</Button>
        </span>
    )

    return (
        <div className="space-y-2">
            <Section caption="Grow your shop" action={action}>
                {complete ? (
                    <Row icon="celebration" tone="highlight" title="You're all set" subtitle="Your shop is ready for customers." />
                ) : steps.map((step) => {
                    const labels = stepLabels(step)
                    const title = <><span className="sr-only">{labels.status}: </span>{step.title}</>
                    const subtitle = step.done ? undefined : step.description
                    const tone = step.done ? 'done' : 'default'
                    if (step.tab === null) {
                        return <Row key={step.id} icon={ICONS[step.id]} tone={tone} title={title} subtitle={subtitle ?? 'Copy it again any time.'} onClick={onCopyLink} />
                    }
                    return <Row key={step.id} icon={ICONS[step.id]} tone={tone} title={title} subtitle={subtitle} href={step.done ? undefined : settingsHref(step.tab)} />
                })}
            </Section>
            {error && <p role="alert" className="px-1 text-[0.8125rem] text-destructive">{error}</p>}
        </div>
    )
}
