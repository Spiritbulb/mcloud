// Crediting a successful wallet top-up exactly once. PalPluss may deliver the same callback more
// than once and retries any non-2xx, so a "still pending?" read followed by a credit lets two
// deliveries both credit. Instead the top-up is claimed first (a conditional pending → success
// update that only one caller can win), the wallet is credited only by the winner, and a failed
// credit hands the claim back so PalPluss's retry can try again.

export interface TopupClaims {
  /** Move the top-up from pending to success. True only for the one caller that did it. */
  claim(): Promise<boolean>
  /** Put a claimed top-up back to pending after the credit failed. */
  release(): Promise<void>
}

export type TopupSettlement = { credited: false } | { credited: true; balanceCents: number }

export async function settleSuccessfulTopup(
  claims: TopupClaims,
  credit: () => Promise<number>,
): Promise<TopupSettlement> {
  if (!(await claims.claim())) return { credited: false }
  try {
    return { credited: true, balanceCents: await credit() }
  } catch (e) {
    await claims.release()
    throw e
  }
}
