import { useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/shared/EmptyState'
import {
  CheckBanner,
  StatementShell,
  StatementTable,
  currentYear,
  useBalances,
  useDistributionPercentages,
  withPrior,
  type ComparativeRow,
} from '@/features/operations/statementShared'
import {
  allocateSurplus,
  buildCashFlows,
  buildChangesInEquity,
  buildFinancialCondition,
  buildOperations,
  distributionRows,
  formatStatementAmount,
  runChecks,
  type AccountBalance,
  type DistributionPercentages,
  type SurplusAllocation,
} from '@/lib/statements'

function useStatementData() {
  const [year, setYear] = useState(currentYear())
  const data = useBalances(year)
  return { year, setYear, ...data }
}

function Loading({ error, isLoading }: { error: Error | null; isLoading: boolean }) {
  if (error) {
    return (
      <EmptyState
        title="Could not load statement data"
        description={`${error.message}. Run migrations 029-032 in the Supabase SQL Editor if you have not yet.`}
      />
    )
  }
  if (isLoading) return <p className="text-sm text-slate-500">Loading statement…</p>
  return null
}

export function FinancialConditionPage() {
  const { year, setYear, current, prior, isLoading, error } = useStatementData()
  const built = useMemo(() => (current ? buildFinancialCondition(current) : null), [current])
  const builtPrior = useMemo(() => (prior ? buildFinancialCondition(prior) : null), [prior])
  const rows: ComparativeRow[] = built ? withPrior(built.rows, builtPrior?.rows) : []
  const checks = current ? runChecks(current) : null

  return (
    <StatementShell
      title="Statement of Financial Condition"
      subtitle="Assets, liabilities and members' equity as of December 31. Computed live from the ledger."
      year={year}
      onYear={setYear}
      rows={rows}
      banner={
        built && checks ? (
          <CheckBanner
            items={[
              {
                ok: built.imbalance === 0,
                label: 'Assets equal liabilities plus equity',
                detail: `out of balance by ${formatStatementAmount(built.imbalance)}`,
              },
              {
                ok: checks.unmappedBalances.length === 0,
                label: 'Every account with a balance is mapped to a statement line',
                detail: checks.unmappedBalances.map((b) => `${b.code} ${b.name}`).join(', '),
              },
            ]}
          />
        ) : null
      }
    >
      <Loading error={error} isLoading={isLoading} />
      {built ? <StatementTable rows={rows} year={year} /> : null}
    </StatementShell>
  )
}

function allocationFor(balances: AccountBalance[], netSurplus: number, pct: DistributionPercentages) {
  const posted = (code: string) => -(balances.find((b) => b.code === code)?.special ?? 0)
  const interest = posted('2410')
  const patronage = posted('2420')
  const decided = posted('3110') !== 0 || interest !== 0 || patronage !== 0
  if (!decided) return { allocation: allocateSurplus(netSurplus, pct), decided: false }
  const allocation: SurplusAllocation = {
    netSurplus,
    reserve: posted('3110'),
    cetfLocal: posted('3120'),
    cetfApex: posted('2430'),
    optional: posted('3140'),
    community: posted('3130'),
    remainder: interest + patronage,
    interestOnShareCapital: interest,
    patronageRefund: patronage,
  }
  return { allocation, decided: true }
}

export function OperationsStatementPage() {
  const { year, setYear, current, prior, isLoading, error } = useStatementData()
  const pct = useDistributionPercentages()
  const built = useMemo(() => (current ? buildOperations(current) : null), [current])
  const builtPrior = useMemo(() => (prior ? buildOperations(prior) : null), [prior])

  const rows: ComparativeRow[] = useMemo(() => {
    if (!built || !current) return []
    const cur = allocationFor(current, built.netSurplus, pct)
    const pri = prior && builtPrior ? allocationFor(prior, builtPrior.netSurplus, pct) : null
    const curDist = distributionRows(cur.allocation, pct, cur.decided)
    // Prior uses the same row structure as current so the columns line up
    const priDist = pri ? distributionRows(pri.allocation, pct, cur.decided && pri.decided) : []
    return [
      ...withPrior(built.rows, builtPrior?.rows),
      ...withPrior(curDist, priDist.length === curDist.length ? priDist : undefined),
    ]
  }, [built, builtPrior, current, prior, pct])

  const checks = current ? runChecks(current) : null

  return (
    <StatementShell
      title="Statement of Operations"
      subtitle="Revenue, expenses and net surplus for the year, with distribution of net surplus."
      year={year}
      onYear={setYear}
      rows={rows}
      banner={
        checks ? (
          <CheckBanner
            items={[
              {
                ok: checks.unmappedBalances.length === 0,
                label: 'Every income and expense account is mapped to a statement line',
                detail: checks.unmappedBalances.map((b) => `${b.code} ${b.name}`).join(', '),
              },
            ]}
          />
        ) : null
      }
    >
      <Loading error={error} isLoading={isLoading} />
      {built ? <StatementTable rows={rows} year={year} /> : null}
    </StatementShell>
  )
}

export function CashFlowsPage() {
  const { year, setYear, current, prior, isLoading, error } = useStatementData()
  const built = useMemo(() => (current ? buildCashFlows(current) : null), [current])
  const builtPrior = useMemo(() => (prior ? buildCashFlows(prior) : null), [prior])
  const rows = built ? withPrior(built.rows, builtPrior?.rows) : []
  const checks = current ? runChecks(current) : null

  return (
    <StatementShell
      title="Statement of Cash Flows"
      subtitle="Indirect method, built from ledger movements. Ending cash is checked against the cash accounts."
      year={year}
      onYear={setYear}
      rows={rows}
      banner={
        built && checks ? (
          <CheckBanner
            items={[
              {
                ok: built.reconciles,
                label: 'Net change in cash equals the movement of the cash accounts',
                detail: `statement ${formatStatementAmount(built.netChange)} vs accounts ${formatStatementAmount(built.cashMovement)}. A non-cash account is probably missing its cash-flow class.`,
              },
              {
                ok: checks.surplusAgrees,
                label: 'Net surplus agrees with the Statement of Operations',
              },
            ]}
          />
        ) : null
      }
    >
      <Loading error={error} isLoading={isLoading} />
      {built ? <StatementTable rows={rows} year={year} /> : null}
    </StatementShell>
  )
}

export function ChangesInEquityPage() {
  const { year, setYear, current, isLoading, error } = useStatementData()
  const built = useMemo(() => (current ? buildChangesInEquity(current) : null), [current])

  const flat: ComparativeRow[] = built
    ? [...built.rows, built.total].map((r) => ({
        key: r.key,
        label: r.label,
        kind: r.key === 'total' ? 'total' : 'line',
        amount: r.ending,
        prior: r.beginning,
      }))
    : []

  return (
    <StatementShell
      title="Statement of Changes in Equity"
      subtitle="Beginning balance, provisions and net surplus, other changes (including utilization), and ending balance."
      year={year}
      onYear={setYear}
      rows={flat}
      headers={['Ending', 'Beginning']}
    >
      <Loading error={error} isLoading={isLoading} />
      {built ? (
        <Card className="border-0 shadow-none">
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-navy text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 text-left font-semibold">Particulars</th>
                  <th className="py-2 text-right font-semibold">Beginning</th>
                  <th className="py-2 text-right font-semibold">Provision / net surplus</th>
                  <th className="py-2 text-right font-semibold">Other changes / utilization</th>
                  <th className="py-2 text-right font-semibold">Ending</th>
                </tr>
              </thead>
              <tbody>
                {[...built.rows, built.total].map((r) => (
                  <tr key={r.key} className={r.key === 'total' ? 'border-y-2 border-navy bg-slate-50 font-bold text-navy' : ''}>
                    <td className="py-1.5">{r.label}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(r.beginning)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(r.provision)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(r.other)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatStatementAmount(r.ending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </StatementShell>
  )
}
