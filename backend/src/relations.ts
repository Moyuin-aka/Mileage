import { HTTPException } from 'hono/http-exception'
import type { PoolClient } from 'pg'
import type { ItemWithStats } from './types.js'
import { pool } from './db.js'
import { resolveValue } from './stats.js'
import { ValidationError } from './validation.js'

/**
 * Parent / child links between assets.
 *
 * A relation says "these belong to one setup". It never carries money: each
 * asset keeps its own purchase price, expenses, residual value, sale record and
 * lifecycle. Linking or unlinking therefore cannot change any financial figure,
 * and every aggregate here is derived from the members' own stats rather than
 * from anything stored on the relation.
 */

/** Why a proposed link would be rejected. */
export type LinkRejection =
  | 'self'
  | 'missing-asset'
  | 'child-has-children'
  | 'parent-is-child'

export interface LinkCandidate {
  childId: string
  parentId: string
  childExists: boolean
  parentExists: boolean
  /** The prospective child already has children of its own. */
  childHasChildren: boolean
  /** The prospective parent is itself a child. */
  parentIsChild: boolean
}

/**
 * Only one level of nesting is allowed, which also rules out cycles: for
 * `parent -> child` to be valid, the parent must be a root and the child must
 * be a leaf. Pure function so the rules can be tested without a database.
 */
export function validateLink(candidate: LinkCandidate): LinkRejection | null {
  if (candidate.childId === candidate.parentId) return 'self'
  if (!candidate.childExists || !candidate.parentExists) return 'missing-asset'
  if (candidate.childHasChildren) return 'child-has-children'
  if (candidate.parentIsChild) return 'parent-is-child'
  return null
}

export interface PortfolioSummary {
  member_count: number
  /** Every member's purchase price plus its cost-bearing expenses. */
  total_invested: number
  /** Residual value of members still owned. Sold members contribute nothing. */
  current_residual: number
  /** What members that were sold actually brought back. */
  actual_recovered: number
  /** total_invested - current_residual - actual_recovered. */
  net_holding_cost: number
  /** Days from the earliest purchase to the latest end date. Reference only. */
  days_span: number
  /** Members whose value is unknown (no way to estimate). Excluded from residual. */
  unknown_value_count: number
}

/**
 * Portfolio totals for a parent plus its children.
 *
 * Deliberately does NOT report a combined "daily cost": members have different
 * holding periods, so dividing a summed cost by any single day count would be
 * arithmetic that means nothing. The components above are all well defined.
 */
export function summarizePortfolio(members: ItemWithStats[]): PortfolioSummary {
  let totalInvested = 0
  let currentResidual = 0
  let actualRecovered = 0
  let unknownValueCount = 0
  let earliest = Number.POSITIVE_INFINITY
  let latest = Number.NEGATIVE_INFINITY

  for (const member of members) {
    totalInvested += member.purchase_price + (member.expense_total ?? 0)

    const purchasedAt = Date.parse(member.purchase_date)
    if (Number.isFinite(purchasedAt)) {
      earliest = Math.min(earliest, purchasedAt)
      latest = Math.max(latest, purchasedAt + member.days_owned * 86_400_000)
    }

    if (member.status === 'sold') {
      // A sold asset's money is already recovered; it must not also claim a
      // residual value, or the portfolio would count it twice.
      actualRecovered += member.sold_price ?? 0
      continue
    }

    const valuation = resolveValue(member, member.days_owned)
    if (valuation.value == null) {
      unknownValueCount += 1
      continue
    }
    currentResidual += valuation.value
  }

  const daysSpan =
    Number.isFinite(earliest) && Number.isFinite(latest)
      ? Math.max(1, Math.round((latest - earliest) / 86_400_000))
      : 0

  return {
    member_count: members.length,
    total_invested: round2(totalInvested),
    current_residual: round2(currentResidual),
    actual_recovered: round2(actualRecovered),
    net_holding_cost: round2(totalInvested - currentResidual - actualRecovered),
    days_span: daysSpan,
    unknown_value_count: unknownValueCount,
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export interface RelationView {
  parent_id: string | null
  child_ids: string[]
}

export async function getRelationView(itemId: string): Promise<RelationView> {
  const [parentResult, childResult] = await Promise.all([
    pool.query<{ parent_item_id: string }>(
      `SELECT r.parent_item_id
       FROM asset_relations r
       JOIN items parent ON parent.id = r.parent_item_id AND parent.deleted_at IS NULL
       JOIN items child ON child.id = r.child_item_id AND child.deleted_at IS NULL
       WHERE r.child_item_id = $1 AND r.detached_at IS NULL`,
      [itemId],
    ),
    pool.query<{ child_item_id: string }>(
      `SELECT r.child_item_id
       FROM asset_relations r
       JOIN items parent ON parent.id = r.parent_item_id AND parent.deleted_at IS NULL
       JOIN items child ON child.id = r.child_item_id AND child.deleted_at IS NULL
       WHERE r.parent_item_id = $1 AND r.detached_at IS NULL
       ORDER BY r.created_at ASC`,
      [itemId],
    ),
  ])

  return {
    parent_id: parentResult.rows[0]?.parent_item_id ?? null,
    child_ids: childResult.rows.map(row => row.child_item_id),
  }
}

/** Close links and soft-delete one asset atomically, without changing any ledger. */
export async function deleteItem(itemId: string): Promise<boolean> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (!await lockItem(client, itemId)) {
      await client.query('ROLLBACK')
      return false
    }
    await client.query(
      `UPDATE asset_relations SET detached_at = NOW()
       WHERE (parent_item_id = $1 OR child_item_id = $1) AND detached_at IS NULL`,
      [itemId],
    )
    await client.query('UPDATE items SET deleted_at = NOW() WHERE id = $1', [itemId])
    await client.query('COMMIT')
    return true
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

/**
 * Point `childId` at `parentId`, or detach it when parentId is null.
 *
 * Transfers and detaches are the same operation, which keeps the move atomic —
 * there is no window where the child has no parent. Concurrent calls are
 * serialised by locking both item rows in a deterministic order, and the
 * partial unique indexes in migration 007 back that up at the storage level.
 */
export async function setParent(childId: string, parentId: string | null): Promise<void> {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const lockOrder = parentId ? [childId, parentId].sort() : [childId]
    const locked = new Map<string, boolean>()
    for (const id of lockOrder) {
      locked.set(id, await lockItem(client, id))
    }

    if (!locked.get(childId)) {
      throw new HTTPException(404, { message: 'Item not found' })
    }
    if (parentId && !locked.get(parentId)) {
      throw new HTTPException(404, { message: 'Parent asset not found' })
    }

    if (parentId) {
      const rejection = validateLink({
        childId,
        parentId,
        childExists: true,
        parentExists: true,
        childHasChildren: await hasActiveChildren(client, childId),
        parentIsChild: await hasActiveParent(client, parentId),
      })

      if (rejection === 'self') {
        throw new ValidationError(['An asset cannot be linked to itself'])
      }
      if (rejection === 'child-has-children') {
        throw new ValidationError([
          'This asset already has child assets; only one level of nesting is supported',
        ])
      }
      if (rejection === 'parent-is-child') {
        throw new ValidationError([
          'The selected parent is itself a child asset; only one level of nesting is supported',
        ])
      }
    }

    // Already in the requested shape: no-op, so repeating a link is harmless
    // and does not pile up detached history rows.
    const currentParent = await getActiveParentId(client, childId)
    if (currentParent === parentId) {
      await client.query('COMMIT')
      return
    }

    await client.query(
      `UPDATE asset_relations
       SET detached_at = NOW()
       WHERE child_item_id = $1 AND detached_at IS NULL`,
      [childId],
    )

    if (parentId) {
      await client.query(
        `INSERT INTO asset_relations (parent_item_id, child_item_id)
         VALUES ($1, $2)`,
        [parentId, childId],
      )
    }

    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

async function lockItem(client: PoolClient, id: string): Promise<boolean> {
  const result = await client.query(
    // FOR UPDATE holds the row until commit, so two concurrent link attempts
    // cannot both pass the one-level checks.
    `SELECT id FROM items WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [id],
  )
  return (result.rowCount ?? 0) > 0
}

async function getActiveParentId(
  client: PoolClient,
  childId: string,
): Promise<string | null> {
  const result = await client.query<{ parent_item_id: string }>(
    `SELECT parent_item_id
     FROM asset_relations
     WHERE child_item_id = $1 AND detached_at IS NULL`,
    [childId],
  )
  return result.rows[0]?.parent_item_id ?? null
}

async function hasActiveChildren(client: PoolClient, itemId: string): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM asset_relations
     WHERE parent_item_id = $1 AND detached_at IS NULL
     LIMIT 1`,
    [itemId],
  )
  return (result.rowCount ?? 0) > 0
}

async function hasActiveParent(client: PoolClient, itemId: string): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM asset_relations
     WHERE child_item_id = $1 AND detached_at IS NULL
     LIMIT 1`,
    [itemId],
  )
  return (result.rowCount ?? 0) > 0
}
