import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoExpandedGroupIds,
  buildDashboardEntries,
  groupAssets,
  groupMatchesFilter,
  itemMatchesFilter,
} from '../../frontend/src/lib/assetGroups.js'
import { computeItemStats } from '../src/stats.js'
import type { Item, ItemWithStats, RelationGroup } from '../src/types.js'

/**
 * Dashboard grouping rules.
 *
 * The invariants that matter: a child must never render twice, a child must not
 * vanish when its parent does, and the setup totals shown on a group card must
 * come from the API rather than being derived by adding member daily costs.
 */

function raw(overrides: Partial<Item> & { id: string; name: string }): Item {
  return {
    category: 'electronics',
    purchase_price: 1000,
    purchase_currency: 'CNY',
    fx_bank_fee: 0,
    purchase_date: '2026-01-01',
    residual_value: null,
    status: 'active',
    expense_total: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Item
}

function item(overrides: Partial<Item> & { id: string; name: string }): ItemWithStats {
  return computeItemStats(raw(overrides))
}

function group(parentId: string, childIds: string[], invested = 0, residual = 0): RelationGroup {
  return {
    parent_id: parentId,
    child_ids: childIds,
    summary: {
      member_count: childIds.length + 1,
      total_invested: invested,
      current_residual: residual,
      actual_recovered: 0,
      net_holding_cost: invested - residual,
      days_span: 10,
      unknown_value_count: 0,
    },
  }
}

const body = item({ id: 'body', name: 'Nikon Z30', purchase_price: 2674 })
const lens = item({ id: 'lens', name: 'NIKKOR Z DX 50-250mm', purchase_price: 1400 })
const mouse = item({ id: 'mouse', name: 'MX Master 3S', purchase_price: 240 })

test('a child is folded into its parent instead of appearing as its own card', () => {
  const result = groupAssets([body, lens, mouse], [group('body', ['lens'], 4074, 4070)])

  assert.equal(result.groups.length, 1)
  assert.deepEqual(result.groups[0].members.map(m => m.id), ['body', 'lens'])
  assert.deepEqual(result.standalone.map(i => i.id), ['mouse'])
})

test('every item appears exactly once across groups and standalone cards', () => {
  const result = groupAssets([body, lens, mouse], [group('body', ['lens'])])

  const seen: string[] = []
  for (const g of result.groups) seen.push(...g.members.map(m => m.id))
  seen.push(...result.standalone.map(i => i.id))

  assert.equal(seen.length, new Set(seen).size, 'an asset rendered twice would double count')
  assert.equal(seen.length, 3)
})

test('a deleted parent dissolves the group and the child stays visible', () => {
  // The API no longer returns the parent, but a stale group row still points at it.
  const result = groupAssets([lens, mouse], [group('body', ['lens'])])

  assert.equal(result.groups.length, 0)
  assert.deepEqual(result.standalone.map(i => i.id).sort(), ['lens', 'mouse'])
})

test('a sold parent dissolves the group and the child stays visible', () => {
  const soldBody = item({
    id: 'body',
    name: 'Nikon Z30',
    status: 'sold',
    sold_at: '2026-10-01',
    sold_price: 2000,
  })
  const result = groupAssets([soldBody, lens], [group('body', ['lens'])])

  assert.equal(result.groups.length, 0)
  assert.deepEqual(result.standalone.map(i => i.id), ['lens'])
})

test('a sold child stays in the group so its recovery is still shown', () => {
  const soldLens = item({
    id: 'lens',
    name: 'NIKKOR Z DX 50-250mm',
    status: 'sold',
    sold_at: '2026-10-01',
    sold_price: 900,
  })
  const result = groupAssets([body, soldLens], [group('body', ['lens'], 4074, 2671)])

  assert.equal(result.groups.length, 1)
  assert.equal(result.groups[0].children.length, 1)
  assert.equal(result.groups[0].children[0].status, 'sold')
  assert.equal(result.groups[0].summary?.current_residual, 2671)
  // A sold asset is not an active card of its own either.
  assert.equal(result.standalone.length, 0)
})

test('searching a child name matches the setup that contains it', () => {
  const result = groupAssets([body, lens, mouse], [group('body', ['lens'])])

  assert.equal(groupMatchesFilter(result.groups[0], { query: 'nikon' }), true)
  assert.equal(groupMatchesFilter(result.groups[0], { query: '50-250' }), true)
  assert.equal(groupMatchesFilter(result.groups[0], { query: 'keyboard' }), false)
  assert.equal(itemMatchesFilter(result.standalone[0], { query: '50-250' }), false)
})

test('category filter matches when any member matches', () => {
  const result = groupAssets([body, lens], [group('body', ['lens'])])

  assert.equal(groupMatchesFilter(result.groups[0], { category: 'electronics' }), true)
  assert.equal(groupMatchesFilter(result.groups[0], { category: 'furniture' }), false)
})

test('searching a child auto-expands its group', () => {
  const result = groupAssets([body, lens, mouse], [group('body', ['lens'])])

  assert.deepEqual(autoExpandedGroupIds(result.groups, '50-250'), ['body'])
  // A parent hit does not force expansion — the card is already visible.
  assert.deepEqual(autoExpandedGroupIds(result.groups, 'nikon'), [])
  assert.deepEqual(autoExpandedGroupIds(result.groups, ''), [])
})

test('groups and standalone cards merge into one ordered list', () => {
  const result = groupAssets([body, lens, mouse], [group('body', ['lens'])])

  const entries = buildDashboardEntries(result, {}, 'daily_cost')
  assert.equal(entries.length, 2)

  // The group sorts by its parent's daily cost (2674 over 10 days = 267.4),
  // the mouse by its own (240 over 10 days = 24).
  assert.equal(entries[0].kind, 'group')
  assert.equal(entries[1].kind, 'item')
  assert.ok(entries[0].sortValue > entries[1].sortValue)
})

test('filtering keeps the group when only a member matches', () => {
  const result = groupAssets([body, lens, mouse], [group('body', ['lens'])])

  const entries = buildDashboardEntries(result, { query: '50-250' }, 'daily_cost')
  assert.equal(entries.length, 1)
  assert.equal(entries[0].kind, 'group')
})

test('setup totals come from the API payload, not from summed daily costs', () => {
  const rel = group('body', ['lens'], 4074, 4070)
  const result = groupAssets([body, lens], [rel])

  assert.equal(result.groups[0].summary?.total_invested, 4074)
  assert.equal(result.groups[0].summary?.current_residual, 4070)
  // Parent daily cost is reported on its own; the card never adds children to it.
  assert.equal(result.groups[0].parent.daily_cost, body.daily_cost)
})
