import test from 'node:test'
import assert from 'node:assert/strict'
import { computeItemStats, generateCostTrend, resolveValue } from '../src/stats.js'
import { calculateDynamicSalvageValue, getAnnualDepreciationRate } from '../src/costs.js'
import * as frontend from '../../frontend/src/lib/calculations.js'
import type { Item } from '../src/types.js'

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'cost-fixture', name: 'Device', category: 'electronics', status: 'retired',
    purchase_price: 10000, purchase_currency: 'CNY', fx_bank_fee: 0,
    purchase_date: '2025-01-01', retired_at: '2026-01-01',
    residual_value: null, expense_total: 0,
    created_at: '2025-01-01T00:00:00Z', updated_at: '2025-01-01T00:00:00Z',
    ...overrides,
  }
}

test('API and frontend call the same valuation, statistics and curve functions', () => {
  assert.equal(frontend.resolveValue, resolveValue)
  assert.equal(frontend.computeItemStats, computeItemStats)
  assert.equal(frontend.generateCostTrend, generateCostTrend)
})

test('manual value and expenses agree with daily cost, including a manual zero', () => {
  const manual = item({ residual_value: 1000, valuation_mode: 'depreciation', expense_total: 500 })
  const stats = computeItemStats(manual)
  assert.deepEqual(resolveValue(manual, 365), { value: 1000, source: 'manual' })
  assert.equal(stats.days_owned, 365)
  assert.equal(stats.total_cost, 9500)
  assert.equal(stats.daily_cost, 9500 / 365)
  assert.deepEqual(resolveValue(item({ residual_value: 0, valuation_mode: 'unknown' }), 365), {
    value: 0, source: 'manual',
  })
})

test('sale proceeds take priority over all residual estimates', () => {
  const sold = item({ status: 'sold', sold_at: '2026-01-01', sold_price: 2000, residual_value: 1000 })
  assert.deepEqual(resolveValue(sold, 365), { value: 2000, source: 'sale' })
  assert.equal(computeItemStats(sold).total_cost, 8000)
})

test('low-priced electronics depreciate without a fixed currency floor', () => {
  for (const price of [50, 99, 100, 101]) {
    const asset = item({ purchase_price: price })
    assert.equal(resolveValue(asset, 365).value, price * 0.77)
    assert.ok(computeItemStats(asset).daily_cost > 0)
    assert.ok(calculateDynamicSalvageValue(price, 3650) < price * 0.1)
  }
})

test('depreciation uses explicit assumptions, unaffected by names or note keywords', () => {
  const baseline = resolveValue(item(), 365)
  assert.deepEqual(resolveValue(item({ name: 'Logitech MX Keys', notes: '没有双击，滚轮正常' }), 365), baseline)
  assert.deepEqual(resolveValue(item({ name: 'Pixel Switch', notes: '失灵已修好' }), 365), baseline)
  assert.equal(getAnnualDepreciationRate(item({ salvage_profile: 'valueKeeper' })), 0.12)
  assert.equal(getAnnualDepreciationRate(item({ salvage_profile: 'fastDrop', annual_depreciation_rate: 0.1 })), 0.1)
})

test('unknown values stay distinguishable from a known zero', () => {
  assert.deepEqual(resolveValue(item({ category: 'other' }), 365), { value: null, source: 'unknown' })
  assert.deepEqual(resolveValue(item({ valuation_mode: 'unknown' }), 365), { value: null, source: 'unknown' })
})

test('sold and retired curves stop at closure and match the headline cost', () => {
  for (const asset of [item(), item({ status: 'sold', sold_at: '2026-01-01', sold_price: 5000 })]) {
    const stats = computeItemStats(asset)
    const curve = generateCostTrend(asset, 365, 120, new Date('2027-01-01T00:00:00Z'))
    assert.equal(curve.at(-1)?.day, stats.days_owned)
    assert.equal(curve.at(-1)?.date, '2026-01-01')
    assert.equal(curve.at(-1)?.daily_cost, stats.daily_cost)
  }
})

test('active what-if curve includes its valuation date and holds current net cost constant', () => {
  const asset = item({ status: 'active', residual_value: 1000, expense_total: 500 })
  const curve = generateCostTrend(asset, 365, 17, new Date('2026-01-01T00:00:00Z'))
  assert.equal(curve.find(point => point.day === 365)?.daily_cost, 9500 / 365)
  assert.equal(curve.at(-1)?.daily_cost, 9500 / 730)
  assert.equal(curve.at(-1)?.date, '2027-01-01')
})

test('expense fallback includes only cost-bearing entries', () => {
  const { expense_total: _, ...asset } = item({ residual_value: 1000 })
  const stats = frontend.computeItemStats({ ...asset, expenses: [
    { amount: 100, counts_in_cost: true }, { amount: 900, counts_in_cost: false },
  ] })
  assert.equal(stats.expense_total, 100)
  assert.equal(stats.total_cost, 9100)
})
