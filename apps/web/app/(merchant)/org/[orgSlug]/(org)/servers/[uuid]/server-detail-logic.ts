import { centsToKes } from '@/lib/wallet-math'

export type ServerState = 'started' | 'stopped' | 'maintenance' | 'error'

export const POLL_MS = 3000

/** Which buttons are live. Nothing while the provider is mid-transition (`maintenance`). */
export function availableActions(state: ServerState) {
    return {
        start: state === 'stopped',
        stop: state === 'started',
        restart: state === 'started',
        // A running server is stopped first (stopThenDelete); UpCloud refuses to delete it otherwise.
        remove: state !== 'maintenance',
    }
}

const kes = (n: number, digits: number) =>
    n.toLocaleString('en-KE', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export function costLine(hourlyRateCents: number | null, reverb: boolean): string {
    if (reverb) return 'Test server on reverb. Not billed.'
    if (hourlyRateCents === null) return 'No billing record for this server.'
    const hourly = centsToKes(hourlyRateCents)
    return `KSh ${kes(hourly, 2)} an hour, about KSh ${kes(Math.round(hourly * 730), 0)} a month.`
}

type DeleteDeps = {
    getState: () => Promise<ServerState>
    stop: () => Promise<void>
    remove: () => Promise<void>
    wait: (ms: number) => Promise<void>
}

/** Delete a server, stopping it first if it is running (UpCloud only deletes stopped servers). */
export async function stopThenDelete(
    state: ServerState,
    deps: DeleteDeps,
    opts: { onStep?: (message: string) => void; maxPolls?: number } = {},
): Promise<void> {
    const { onStep = () => {}, maxPolls = 60 } = opts
    if (state === 'started') {
        onStep('Stopping the server…')
        await deps.stop()
        let current: ServerState = 'maintenance'
        for (let i = 0; i < maxPolls && current !== 'stopped'; i++) {
            await deps.wait(POLL_MS)
            current = await deps.getState()
            if (current === 'error') throw new Error('The server went into an error state while stopping.')
        }
        if (current !== 'stopped') throw new Error('The server did not stop in time. Try again, or force stop it first.')
        onStep('Deleting the server…')
    }
    await deps.remove()
}
