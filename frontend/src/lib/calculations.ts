// The API and client use the same pure rules; keep this boundary free of server imports.
export {
  computeItemStats, generateCostTrend, resolveValue,
  calculateDynamicSalvageValue, getAnnualDepreciationRate, SALVAGE_PROFILE_RATES,
} from '../../../backend/src/costs'

/** Format a number as Chinese currency */
export function formatCNY(value: number, decimals = 2): string {
  return `¥${value.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
}

/** Format daily cost with up to 2 decimal places */
export function formatDailyCost(value: number): string {
  if (value >= 100) return value.toFixed(0)
  if (value >= 10) return value.toFixed(1)
  return value.toFixed(2)
}
