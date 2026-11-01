import type { CostTrendPoint, Item, ItemWithStats } from './types.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * Decide what an item is worth right now.
 *
 * Sold items use the sale price. Otherwise an explicit residual_value wins.
 * Electronic items with no residual value fall back to a depreciation curve
 * instead of being treated as worthless — otherwise a 13-day-old ¥181 speaker
 * would report that it had already lost every yuan it cost.
 *
 * Kept in sync with resolveValue() in frontend/src/lib/calculations.ts: the
 * dashboard is computed here while the detail page recomputes client-side, so
 * both must agree or the same item shows two different daily costs.
 */
export function resolveValue(
  item: Item,
  days: number,
): { value: number | null; source: 'unknown' | 'manual' | 'depreciation' | 'sale' } {
  if (item.status === 'sold' && item.sold_price != null)
    return { value: item.sold_price, source: 'sale' }

  const mode =
    item.valuation_mode ??
    (item.residual_value != null
      ? 'manual'
      : item.category === 'electronics'
        ? 'depreciation'
        : 'unknown')

  if (mode === 'unknown') return { value: null, source: 'unknown' }
  if (item.residual_value != null)
    return { value: item.residual_value, source: 'manual' }
  if (mode === 'manual') return { value: null, source: 'unknown' }

  const profileRates: Record<string, number> = {
    valueKeeper: 0.12,
    steady: 0.23,
    fastDrop: 0.38,
  }
  const inferredRate = /switch|steam deck|playstation|ps5|xbox/i.test(item.name)
    ? 0.12
    : /xiaomi|redmi|oppo|vivo|oneplus|realme|honor|huawei|pixel|samsung|android|fold|ultra/i.test(
          item.name,
        )
      ? 0.38
      : 0.23
  const rate = Math.min(
    0.95,
    Math.max(
      0,
      item.annual_depreciation_rate ??
        profileRates[item.salvage_profile ?? ''] ??
        inferredRate,
    ),
  )

  return {
    value: Math.min(
      item.purchase_price,
      Math.max(
        Math.min(100, item.purchase_price),
        item.purchase_price * (1 - rate) ** (days / 365),
      ),
    ),
    source: 'depreciation',
  }
}

/**
 * This is the canonical cost calculation used by the API.
 *
 * daily_cost = (purchase_price + expense_total - recovered_value) / days_owned
 * recovered_value is sold_price for sold items, otherwise residual_value.
 * expense_total includes only later expenses that are marked as cost-bearing.
 * Retired and sold items stop accumulating days at retired_at / sold_at.
 */
export function computeItemStats(item: Item): ItemWithStats {
  const endDate =
    item.status === 'retired' && item.retired_at
      ? item.retired_at
      : item.status === 'sold' && item.sold_at
        ? item.sold_at
        : todayDateOnly()

  const daysOwned = Math.max(1, diffDays(item.purchase_date, endDate))
  const recoveredValue = resolveValue(item, daysOwned).value ?? 0

  const baseCost = Math.max(0, item.purchase_price - recoveredValue)
  const expenseTotal = item.expense_total ?? 0
  const netCost = Math.max(0, item.purchase_price + expenseTotal - recoveredValue)
  const baseDailyCost = baseCost / daysOwned
  const dailyCost = netCost / daysOwned
  const annualCost = dailyCost * 365
  const expectedDays = item.expected_years ? item.expected_years * 365 : null
  const isOverdue = expectedDays != null && daysOwned > expectedDays

  return {
    ...item,
    days_owned: daysOwned,
    base_daily_cost: baseDailyCost,
    daily_cost: dailyCost,
    annual_cost: annualCost,
    total_cost: netCost,
    is_overdue: isOverdue,
  }
}

export function generateCostTrend(
  item: Item,
  futureDays = 365,
  maxPoints = 120,
): CostTrendPoint[] {
  const current = computeItemStats(item)
  const totalDays = Math.max(1, current.days_owned + Math.max(0, futureDays))
  const recoveredValue = resolveValue(item, diffDays(item.purchase_date, todayDateOnly())).value ?? 0
  const netCost = Math.max(0, item.purchase_price + (item.expense_total ?? 0) - recoveredValue)
  const step = Math.max(1, Math.floor(totalDays / maxPoints))
  const points: CostTrendPoint[] = []

  for (let day = 1; day <= totalDays; day += step) {
    points.push({
      day,
      date: addDays(item.purchase_date, day),
      daily_cost: netCost / day,
    })
  }

  if (points[points.length - 1]?.day !== totalDays) {
    points.push({
      day: totalDays,
      date: addDays(item.purchase_date, totalDays),
      daily_cost: netCost / totalDays,
    })
  }

  return points
}

export function todayDateOnly(): string {
  return new Date().toISOString().slice(0, 10)
}

function diffDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate.slice(0, 10)}T00:00:00.000Z`)
  const end = Date.parse(`${endDate.slice(0, 10)}T00:00:00.000Z`)
  return Math.floor((end - start) / MS_PER_DAY)
}

function addDays(startDate: string, days: number): string {
  const start = Date.parse(`${startDate.slice(0, 10)}T00:00:00.000Z`)
  return new Date(start + days * MS_PER_DAY).toISOString().slice(0, 10)
}
