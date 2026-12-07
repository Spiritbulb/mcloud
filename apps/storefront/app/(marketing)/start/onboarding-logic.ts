// Pure rules for the /start wizard, shared by the client form and the server action so
// both enforce the same thing. Keep database access out of here.
// There is no address to check: it comes from the name (createStoreForUser picks a free one).

export interface LaunchInput {
    name: string
}

export const NAME_MIN = 2
export const NAME_MAX = 60

/** First problem with the launch input, or null when it can be submitted. */
export function launchProblem(input: LaunchInput): string | null {
    const name = input.name.trim()
    if (name.length < NAME_MIN) return `Name must be at least ${NAME_MIN} characters`
    if (name.length > NAME_MAX) return `Name must be at most ${NAME_MAX} characters`
    return null
}
