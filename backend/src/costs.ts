/** Pure cost rules shared by the API and web client. No runtime dependencies. */
export interface CostItem {
  category: string
  status: string
  purchase_price: number
  purchase_date: string
  residual_value?: number | null
  valuation_mode?: 'unknown' | 'manual' | 'depreciation'
  salvage_profile?: string | null
  annual_depreciation_rate?: number | null
  retired_at?: string
  sold_at?: string
  sold_price?: number
  expected_years?: number
  expense_total?: number
  expenses?: { counts_in_cost: boolean; amount: number }[]
}

const MS_PER_DAY = 86_400_000
export const SALVAGE_PROFILE_RATES = {
  valueKeeper: 0.12,
  steady: 0.23,
  fastDrop: 0.38,
} as const

export function getAnnualDepreciationRate(item: Pick<CostItem, 'salvage_profile' | 'annual_depreciation_rate'>): number {
  const profile = item.salvage_profile as keyof typeof SALVAGE_PROFILE_RATES | undefined
  return Math.min(0.95, Math.max(0,
    item.annual_depreciation_rate ?? SALVAGE_PROFILE_RATES[profile ?? 'steady'] ?? SALVAGE_PROFILE_RATES.steady,
  ))
}

export function calculateDynamicSalvageValue(
  purchasePrice: number,
  daysUsed: number,
  annualDepreciationRate: number = SALVAGE_PROFILE_RATES.steady,
): number {
  if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) return 0
  const rate = Math.min(0.95, Math.max(0, annualDepreciationRate))
  return purchasePrice * (1 - rate) ** (Math.max(0, daysUsed) / 365)
}

export function resolveValue(item: CostItem, days: number): {
  value: number | null
  source: 'unknown' | 'manual' | 'depreciation' | 'sale'
} {
  if (item.status === 'sold' && item.sold_price != null) {
    return { value: item.sold_price, source: 'sale' }
  }
  // Explicit values, including zero, take precedence over model estimates.
  if (item.residual_value != null) return { value: item.residual_value, source: 'manual' }
  const mode = item.valuation_mode ?? (item.category === 'electronics' ? 'depreciation' : 'unknown')
  if (mode !== 'depreciation') return { value: null, source: 'unknown' }
  return {
    value: calculateDynamicSalvageValue(item.purchase_price, days, getAnnualDepreciationRate(item)),
    source: 'depreciation',
  }
}

export function computeItemStats<T extends CostItem>(item: T) {
  return computeAtDate(item, todayDateOnly())
}

function computeAtDate<T extends CostItem>(item: T, asOf: string) {
  const endDate = item.status === 'retired' && item.retired_at
    ? item.retired_at
    : item.status === 'sold' && item.sold_at ? item.sold_at : asOf
  const daysOwned = Math.max(1, diffDays(item.purchase_date, endDate))
  const recoveredValue = resolveValue(item, daysOwned).value ?? 0
  const expenseTotal = item.expense_total ?? item.expenses?.reduce(
    (sum, expense) => sum + (expense.counts_in_cost ? expense.amount : 0), 0,
  ) ?? 0
  const baseCost = Math.max(0, item.purchase_price - recoveredValue)
  const netCost = Math.max(0, item.purchase_price + expenseTotal - recoveredValue)
  return {
    ...item,
    expense_total: expenseTotal,
    days_owned: daysOwned,
    base_daily_cost: baseCost / daysOwned,
    daily_cost: netCost / daysOwned,
    annual_cost: netCost / daysOwned * 365,
    total_cost: netCost,
    is_overdue: item.expected_years != null && daysOwned > item.expected_years * 365,
  }
}

/** What-if curve holding today's net cost constant; closed assets stop at closure. */
export function generateCostTrend(
  item: CostItem,
  futureDays = 0,
  maxPoints = 120,
  asOf = new Date(),
) {
  const current = computeAtDate(item, asOf.toISOString().slice(0, 10))
  const horizon = Number.isFinite(futureDays) ? Math.min(3650, Math.max(0, Math.floor(futureDays))) : 0
  const count = Number.isFinite(maxPoints) ? Math.min(1000, Math.max(2, Math.floor(maxPoints))) : 120
  const totalDays = current.days_owned + (item.status === 'active' ? horizon : 0)
  const step = Math.max(1, Math.ceil(totalDays / count))
  const days = new Set([1, current.days_owned, totalDays])
  for (let day = 1; day <= totalDays; day += step) days.add(day)
  return [...days].sort((a, b) => a - b).map(day => ({
    day,
    date: addDays(item.purchase_date, day),
    daily_cost: current.total_cost / day,
  }))
}

export function todayDateOnly(): string {
  return new Date().toISOString().slice(0, 10)
}

function diffDays(start: string, end: string): number {
  return Math.floor((Date.parse(`${end.slice(0, 10)}T00:00:00Z`) - Date.parse(`${start.slice(0, 10)}T00:00:00Z`)) / MS_PER_DAY)
}

function addDays(start: string, days: number): string {
  return new Date(Date.parse(`${start.slice(0, 10)}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10)
}
