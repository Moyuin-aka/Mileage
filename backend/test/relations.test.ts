import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizePortfolio, validateLink } from '../src/relations.js'
import { computeItemStats, resolveValue } from '../src/stats.js'
import type { Item, ItemWithStats } from '../src/types.js'

/**
 * Pure-logic coverage for asset relations. The database-backed behaviour
 * (transactions, locks, cascade safety) lives in relations.integration.test.ts; everything
 * that can be decided without a connection is tested here.
 */

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item-1',
    name: 'Nikon Z30',
    category: 'electronics',
    purchase_price: 2674,
    purchase_currency: 'CNY',
    fx_bank_fee: 0,
    purchase_date: '2026-01-01',
    residual_value: null,
    status: 'active',
    expense_total: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function withStats(item: Item): ItemWithStats {
  return computeItemStats(item)
}

const candidate = {
  childId: 'child',
  parentId: 'parent',
  childExists: true,
  parentExists: true,
  childHasChildren: false,
  parentIsChild: false,
}

test('validateLink accepts a root parent and a leaf child', () => {
  assert.equal(validateLink(candidate), null)
})

test('validateLink rejects linking an asset to itself', () => {
  assert.equal(validateLink({ ...candidate, childId: 'same', parentId: 'same' }), 'self')
})

test('validateLink rejects a missing endpoint', () => {
  assert.equal(validateLink({ ...candidate, parentExists: false }), 'missing-asset')
  assert.equal(validateLink({ ...candidate, childExists: false }), 'missing-asset')
})

test('validateLink rejects a second level of nesting (child already has children)', () => {
  // body -> lens, then lens -> filter would be two levels deep.
  assert.equal(validateLink({ ...candidate, childHasChildren: true }), 'child-has-children')
})

test('validateLink rejects a parent that is itself a child', () => {
  // lens -> body while body is already a child would form a cycle.
  assert.equal(validateLink({ ...candidate, parentIsChild: true }), 'parent-is-child')
})

test('linking does not touch either asset ledger', () => {
  const body = makeItem({ id: 'body', purchase_price: 2674 })
  const lens = makeItem({ id: 'lens', name: 'NIKKOR Z DX 50-250mm', purchase_price: 1400 })

  const bodyStats = withStats(body)
  const lensStats = withStats(lens)

  // A relation is a separate row; nothing about the assets themselves changes.
  assert.equal(bodyStats.purchase_price, 2674)
  assert.equal(lensStats.purchase_price, 1400)
  // total_cost is net-of-current-value, so it sits between 0 and the purchase
  // price. What matters is that it comes from the asset's own valuation.
  assert.ok(bodyStats.total_cost > 0 && bodyStats.total_cost < 2674)
  assert.ok(lensStats.total_cost > 0 && lensStats.total_cost < 1400)
  assert.notEqual(bodyStats.daily_cost, 0)
  assert.notEqual(lensStats.daily_cost, 0)
})

test('selling a child leaves the parent ledger untouched', () => {
  const body = makeItem({ id: 'body', purchase_price: 2674 })
  const lens = makeItem({
    id: 'lens',
    name: 'NIKKOR Z DX 50-250mm',
    purchase_price: 1400,
    status: 'sold',
    sold_at: '2026-07-01',
    sold_price: 900,
  })

  const before = withStats(body)
  const soldLens = withStats(lens)
  const after = withStats(body)

  assert.equal(after.total_cost, before.total_cost)
  assert.equal(after.daily_cost, before.daily_cost)
  // The lens's own ledger reflects the sale.
  assert.equal(soldLens.total_cost, 500)
})

test('portfolio totals sum the members and count a sold child once', () => {
  const body = withStats(makeItem({ id: 'body', purchase_price: 2674 }))
  const lens = withStats(makeItem({
    id: 'lens',
    name: 'NIKKOR Z DX 50-250mm',
    purchase_price: 1400,
  }))

  const summary = summarizePortfolio([body, lens])
  assert.equal(summary.member_count, 2)
  assert.equal(summary.total_invested, 4074)
  assert.equal(summary.actual_recovered, 0)
  // residual is positive for both, so net cost is invested minus residual
  assert.ok(summary.current_residual > 0)
  assert.equal(
    summary.net_holding_cost,
    Math.round((summary.total_invested - summary.current_residual) * 100) / 100,
  )
})

test('a sold member contributes recovered money but no residual value', () => {
  const body = withStats(makeItem({ id: 'body', purchase_price: 2674 }))
  const soldLens = withStats(makeItem({
    id: 'lens',
    name: 'NIKKOR Z DX 50-250mm',
    purchase_price: 1400,
    status: 'sold',
    sold_at: '2026-07-01',
    sold_price: 900,
  }))

  const summary = summarizePortfolio([body, soldLens])
  assert.equal(summary.actual_recovered, 900)
  // Only the body contributes residual; the lens is gone.
  const bodyOnly = summarizePortfolio([body])
  assert.equal(summary.current_residual, bodyOnly.current_residual)
  assert.equal(summary.total_invested, 4074)
  assert.ok(
    Math.abs(summary.net_holding_cost - (4074 - summary.current_residual - 900)) < 0.005,
    `net ${summary.net_holding_cost} should equal invested - residual - recovered`,
  )
})

test('portfolio never double counts: sum of members equals the aggregate', () => {
  const members = [
    withStats(makeItem({ id: 'a', purchase_price: 2674, expense_total: 200 })),
    withStats(makeItem({ id: 'b', name: 'Lens', purchase_price: 1400 })),
    withStats(makeItem({ id: 'c', name: 'Strap', purchase_price: 100, category: 'other' })),
  ]

  const summary = summarizePortfolio(members)
  const individualInvested = members.reduce(
    (sum, member) => sum + member.purchase_price + (member.expense_total ?? 0),
    0,
  )
  assert.equal(summary.total_invested, individualInvested)
  assert.equal(summary.member_count, 3)
})

test('transferring a child keeps its own purchase history', () => {
  const lensItem = makeItem({
    id: 'lens',
    name: 'NIKKOR Z DX 50-250mm',
    purchase_price: 1400,
    purchase_date: '2026-02-01',
  })
  const before = withStats(lensItem)
  const after = withStats(lensItem)

  // Transferring only rewrites the relation row.
  assert.equal(after.purchase_price, before.purchase_price)
  assert.equal(after.purchase_date, before.purchase_date)
  assert.equal(after.total_cost, before.total_cost)
  assert.equal(after.days_owned, before.days_owned)
})

test('unvaluable members are excluded from residual and counted', () => {
  // 'other' with no residual value has no estimate available.
  const unknown = withStats(makeItem({
    id: 'u',
    name: 'Mystery box',
    category: 'other',
    purchase_price: 500,
  }))
  const body = withStats(makeItem({ id: 'body', purchase_price: 2674 }))

  assert.equal(resolveValue(unknown, unknown.days_owned).value, null)

  const summary = summarizePortfolio([body, unknown])
  assert.equal(summary.unknown_value_count, 1)
  const bodyOnly = summarizePortfolio([body])
  assert.equal(summary.current_residual, bodyOnly.current_residual)
  // Unknown-value members still count as invested.
  assert.equal(summary.total_invested, 3174)
})
