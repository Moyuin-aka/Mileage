import type { ItemCategory, ItemWithStats, PortfolioSummary, RelationGroup, SortKey } from '@/types'

/** A parent plus its children, ready to render as one card. */
export interface AssetGroup {
  parent: ItemWithStats
  /** Children that still exist, including sold / retired ones. */
  children: ItemWithStats[]
  /** Parent followed by children. Used for search and the expanded list. */
  members: ItemWithStats[]
  /**
   * Setup totals computed by the API. Null when the server could not summarise
   * (should not happen for a group whose parent exists) — the card then simply
   * omits the totals instead of inventing them.
   */
  summary: PortfolioSummary | null
}

export interface GroupedAssets {
  groups: AssetGroup[]
  /** Active items with no group — rendered with the original ItemCard. */
  standalone: ItemWithStats[]
  /** Every item id reachable from a group card. */
  groupedItemIds: Set<string>
}

/**
 * Fold the flat item list into group cards plus standalone cards.
 *
 * Only an *active* parent renders a group. A sold parent, or one that was
 * deleted (so the API no longer returns the group), dissolves the card and its
 * children go back to being independent — no child ever disappears because its
 * parent did.
 */
export function groupAssets(
  items: ItemWithStats[],
  groups: RelationGroup[],
): GroupedAssets {
  const byId = new Map(items.map(item => [item.id, item]))
  const built: AssetGroup[] = []

  for (const group of groups) {
    const parent = byId.get(group.parent_id)
    if (!parent || parent.status !== 'active') continue

    const children = group.child_ids
      .map(id => byId.get(id))
      .filter((child): child is ItemWithStats => Boolean(child))

    built.push({
      parent,
      children,
      members: [parent, ...children],
      summary: group.summary ?? null,
    })
  }

  const groupedItemIds = new Set<string>()
  for (const group of built) {
    groupedItemIds.add(group.parent.id)
    for (const child of group.children) groupedItemIds.add(child.id)
  }

  const standalone = items.filter(
    item => item.status === 'active' && !groupedItemIds.has(item.id),
  )

  return { groups: built, standalone, groupedItemIds }
}

export function matchesQuery(item: ItemWithStats, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return true
  return (
    item.name.toLowerCase().includes(query) ||
    (item.purchase_channel?.toLowerCase().includes(query) ?? false) ||
    (item.notes?.toLowerCase().includes(query) ?? false)
  )
}

export interface AssetFilter {
  query?: string
  category?: ItemCategory | 'all'
}

export function itemMatchesFilter(item: ItemWithStats, filter: AssetFilter): boolean {
  if (filter.category && filter.category !== 'all' && item.category !== filter.category) {
    return false
  }
  return matchesQuery(item, filter.query ?? '')
}

/**
 * A group matches when the parent *or any member* matches. Searching for the
 * lens should surface the camera it belongs to, not hide it.
 */
export function groupMatchesFilter(group: AssetGroup, filter: AssetFilter): boolean {
  return group.members.some(member => itemMatchesFilter(member, filter))
}

/** Sort value for a group, taken from its parent. */
export function groupSortValue(group: AssetGroup, key: SortKey): number {
  return itemSortValue(group.parent, key)
}

export function itemSortValue(item: ItemWithStats, key: SortKey): number {
  if (key === 'daily_cost') return item.daily_cost
  if (key === 'purchase_price') return item.purchase_price
  return new Date(item.purchase_date).getTime()
}

export type DashboardEntry =
  | { kind: 'group'; key: string; sortValue: number; group: AssetGroup }
  | { kind: 'item'; key: string; sortValue: number; item: ItemWithStats }

/**
 * Build the ordered list of cards: filtered groups and standalone items merged
 * into one ranked list so sorting still works across both kinds.
 */
export function buildDashboardEntries(
  grouped: GroupedAssets,
  filter: AssetFilter,
  sortKey: SortKey,
): DashboardEntry[] {
  const entries: DashboardEntry[] = []

  for (const group of grouped.groups) {
    if (!groupMatchesFilter(group, filter)) continue
    entries.push({
      kind: 'group',
      key: `group:${group.parent.id}`,
      sortValue: groupSortValue(group, sortKey),
      group,
    })
  }

  for (const item of grouped.standalone) {
    if (!itemMatchesFilter(item, filter)) continue
    entries.push({
      kind: 'item',
      key: `item:${item.id}`,
      sortValue: itemSortValue(item, sortKey),
      item,
    })
  }

  // Descending, matching the original dashboard ordering.
  return entries.sort((a, b) => b.sortValue - a.sortValue)
}

/**
 * Groups that should start expanded because the search matched a child rather
 * than the parent — otherwise the hit would look like a miss.
 */
export function autoExpandedGroupIds(
  groups: AssetGroup[],
  rawQuery: string,
): string[] {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return []

  return groups
    .filter(group => {
      const parentHits = matchesQuery(group.parent, query)
      if (parentHits) return false
      return group.children.some(child => matchesQuery(child, query))
    })
    .map(group => group.parent.id)
}
