/** Which ledger accounts a budget line measures. Actuals come from the ledger, never from a hand-edited column. */

export type CategoryAccount = { category: string; account_id: string }
export type EventAccount = { event_key: string; account_id: string }
export type BalanceMovement = { account_id: string; account_type: string; movement: number | string }

/** Categories that also include the fleet cost-of-service accounts (fuel and vehicle maintenance post there). */
const EXTRA_EVENT_KEYS: Record<string, string[]> = {
  fuel: ['fuel_expense'],
  maintenance: ['maintenance_expense'],
}

/** null means "all expense accounts" (budget line without a category). */
export function budgetAccountIds(
  category: string | null | undefined,
  categoryMap: CategoryAccount[],
  eventMap: EventAccount[],
): Set<string> | null {
  const cat = (category ?? '').trim().toLowerCase()
  if (!cat) return null
  const ids = new Set<string>()
  const mapped = categoryMap.find((c) => c.category.toLowerCase() === cat)
  if (mapped) ids.add(mapped.account_id)
  for (const key of EXTRA_EVENT_KEYS[cat] ?? []) {
    const e = eventMap.find((x) => x.event_key === key)
    if (e) ids.add(e.account_id)
  }
  return ids
}

/** Spend in pesos: debit minus credit of the budget's accounts over the period's movements. */
export function budgetActual(rows: BalanceMovement[], ids: Set<string> | null): number {
  const cents = rows
    .filter((r) => (ids ? ids.has(r.account_id) : r.account_type === 'expense'))
    .reduce((sum, r) => sum + Math.round(Number(r.movement) * 100), 0)
  return cents / 100
}
