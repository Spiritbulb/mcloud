// How a server's state reads everywhere it is shown: the list, and the panel header.
import type { BadgeTone } from '@mcloud/ui/kit/badge'

export const STATE_TONE: Record<string, BadgeTone> = {
    started: 'success',
    stopped: 'neutral',
    maintenance: 'warning',
    error: 'danger',
}

const LABEL: Record<string, string> = { started: 'Running', stopped: 'Stopped', maintenance: 'Working on it', error: 'Error' }

export function stateLabel(state: string): string {
    return LABEL[state] ?? state
}
