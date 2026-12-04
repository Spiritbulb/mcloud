// Store access roles, ranked. Someone can hold a role on the store itself and another through the
// store's org; the higher one applies.

const RANK: Record<string, number> = { owner: 3, admin: 2, member: 1 }

export function effectiveRole(storeRole: string | null | undefined, orgRole: string | null | undefined): string | null {
    if (!storeRole) return orgRole ?? null
    if (!orgRole) return storeRole
    return (RANK[orgRole] ?? 0) > (RANK[storeRole] ?? 0) ? orgRole : storeRole
}
