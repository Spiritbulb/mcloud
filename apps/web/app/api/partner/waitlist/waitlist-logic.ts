/** What a waitlist insert's result means: a new signup, a repeat of one, or a failure. */
export function waitlistInsertOutcome(error: { code?: string } | null): 'new' | 'existing' | 'failed' {
    if (!error) return 'new'
    return error.code === '23505' ? 'existing' : 'failed'
}
