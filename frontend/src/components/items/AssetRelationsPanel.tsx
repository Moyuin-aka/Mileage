import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Link2, Plus, Unlink } from 'lucide-react'
import { AssetPicker } from '@/components/items/AssetPicker'
import { api } from '@/lib/api'
import { formatCNY, formatDailyCost } from '@/lib/calculations'
import { useLanguage } from '@/i18n'
import { cn } from '@/lib/utils'
import type { Item, ItemRelations, ItemWithStats } from '@/types'

interface AssetRelationsPanelProps {
  item: ItemWithStats
  /** Refresh the owning detail page after a link changes. */
  onChanged?: () => void
}

/**
 * Parent/child links for one asset.
 *
 * Deliberately read-mostly: the panel shows which assets form this setup and
 * what the setup cost in total, but every number comes from the members' own
 * ledgers. Linking never moves money between assets.
 */
export function AssetRelationsPanel({ item, onChanged }: AssetRelationsPanelProps) {
  const { t } = useLanguage()
  const navigate = useNavigate()

  const [relations, setRelations] = useState<ItemRelations | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerMode, setPickerMode] = useState<'child' | 'parent'>('child')
  const [query, setQuery] = useState('')
  const [candidates, setCandidates] = useState<Item[]>([])
  const [searching, setSearching] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRelations(await api.getRelations(item.id))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load relations')
    } finally {
      setLoading(false)
    }
  }, [item.id])

  useEffect(() => { void load() }, [load])

  const children = relations?.children ?? []
  const parent = relations?.parent ?? null
  const summary = relations?.portfolio.summary ?? null

  // Only show the section once we know whether anything is linked — an empty
  // panel on every asset would be noise. The add button appears when the asset
  // could still take part in a setup.
  const canLinkChild = !parent
  const canMoveToParent = children.length === 0

  const searchCandidates = useCallback(async (mode: 'child' | 'parent', text: string) => {
    setSearching(true)
    try {
      const list = mode === 'child'
        ? await api.listLinkable(item.id, text)
        : await api.listParentCandidates(item.id, text)
      setCandidates(list)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed')
      setCandidates([])
    } finally {
      setSearching(false)
    }
  }, [item.id])

  function openPicker(mode: 'child' | 'parent') {
    setPickerMode(mode)
    setPickerOpen(true)
    setQuery('')
    void searchCandidates(mode, '')
  }

  useEffect(() => {
    if (!pickerOpen) return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => { void searchCandidates(pickerMode, query) }, 250)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, pickerOpen, pickerMode, searchCandidates])

  async function linkChild(candidate: Item) {
    setBusy(true)
    try {
      await api.setParent(candidate.id, item.id)
      setPickerOpen(false)
      await load()
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to link')
    } finally {
      setBusy(false)
    }
  }

  async function moveToParent(candidate: Item) {
    setBusy(true)
    try {
      await api.setParent(item.id, candidate.id)
      setPickerOpen(false)
      await load()
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to move')
    } finally {
      setBusy(false)
    }
  }

  async function unlinkChild(childId: string) {
    setBusy(true)
    try {
      await api.setParent(childId, null)
      await load()
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to unlink')
    } finally {
      setBusy(false)
    }
  }

  async function detachFromParent() {
    setBusy(true)
    try {
      await api.setParent(item.id, null)
      await load()
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to unlink')
    } finally {
      setBusy(false)
    }
  }

  const hasRelations = Boolean(parent) || children.length > 0
  const picker = pickerOpen && (
    <AssetPicker
      title={pickerMode === 'child' ? t('relations.pickerChildTitle') : t('relations.pickerParentTitle')}
      hint={pickerMode === 'child' ? t('relations.pickerChildHint') : t('relations.pickerParentHint')}
      query={query}
      candidates={candidates}
      searching={searching}
      busy={busy}
      onQueryChange={setQuery}
      onPick={candidate => (pickerMode === 'child' ? void linkChild(candidate) : void moveToParent(candidate))}
      onClose={() => setPickerOpen(false)}
    />
  )
  if (!loading && !hasRelations) {
    return (
      <section className="rounded-xl border border-app-border bg-surface-2 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-2xs font-semibold uppercase tracking-widest text-muted">
              {t('relations.kicker')}
            </p>
            <h2 className="mt-1 font-serif text-sm text-primary">{t('relations.title')}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">{t('relations.emptyHint')}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openPicker('child')}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-app-border bg-surface-3/60 px-2.5 py-1.5 text-xs text-secondary transition-colors hover:bg-surface-3 hover:text-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('relations.link')}
            </button>
            <button
              type="button"
              onClick={() => openPicker('parent')}
              className="inline-flex items-center gap-1 rounded-md border border-app-border px-2.5 py-1.5 text-xs text-secondary"
            >
              <Link2 className="h-3.5 w-3.5" />
              {t('relations.joinSetup')}
            </button>
          </div>
        </div>
        {error && <ErrorNote message={error} />}
        {picker}
      </section>
    )
  }

  return (
    <section className="rounded-xl border border-app-border bg-surface-2 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xs font-semibold uppercase tracking-widest text-muted">
            {t('relations.kicker')}
          </p>
          <h2 className="mt-1 font-serif text-sm text-primary">
            {t('relations.title')}
            {summary && (
              <span className="ml-2 font-sans text-2xs font-normal text-muted">
                {t('relations.memberCount', { count: summary.member_count })}
              </span>
            )}
          </h2>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canLinkChild && (
            <button
              type="button"
              onClick={() => openPicker('child')}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md border border-app-border bg-surface-3/60 px-2.5 py-1.5 text-xs text-secondary transition-colors hover:bg-surface-3 hover:text-primary disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('relations.link')}
            </button>
          )}
          {canMoveToParent && (
            <button
              type="button"
              onClick={() => openPicker('parent')}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md border border-app-border bg-surface-3/60 px-2.5 py-1.5 text-xs text-secondary transition-colors hover:bg-surface-3 hover:text-primary disabled:opacity-50"
            >
              <Link2 className="h-3.5 w-3.5" />
              {t('relations.joinSetup')}
            </button>
          )}
        </div>
      </div>

      {error && <ErrorNote message={error} />}

      {parent && (
        <div className="mt-4 rounded-lg border border-app-border bg-surface/50 px-3 py-2.5">
          <p className="text-2xs uppercase tracking-widest text-muted">{t('relations.belongsTo')}</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate(`/item/${parent.id}`)}
              className="flex min-w-0 items-center gap-1.5 text-sm text-secondary transition-colors hover:text-primary"
            >
              <span className="truncate">{parent.name}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => openPicker('parent')}
                disabled={busy}
                className="text-2xs text-muted transition-colors hover:text-secondary disabled:opacity-50"
              >
                {t('relations.change')}
              </button>
              <button
                type="button"
                onClick={() => void detachFromParent()}
                disabled={busy}
                className="inline-flex items-center gap-1 text-2xs text-muted transition-colors hover:text-warn disabled:opacity-50"
              >
                <Unlink className="h-3 w-3" />
                {t('relations.unlink')}
              </button>
            </div>
          </div>
        </div>
      )}

      {children.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {children.map(child => (
            <RelationRow
              key={child.id}
              child={child}
              busy={busy}
              onOpen={() => navigate(`/item/${child.id}`)}
              onUnlink={() => void unlinkChild(child.id)}
            />
          ))}
        </ul>
      )}

      {summary && summary.member_count > 1 && (
        <PortfolioSummaryGrid summary={summary} rootId={relations?.portfolio.root_id} currentId={item.id} />
      )}

      {picker}
    </section>
  )
}

function RelationRow({
  child,
  busy,
  onOpen,
  onUnlink,
}: {
  child: ItemWithStats
  busy: boolean
  onOpen: () => void
  onUnlink: () => void
}) {
  const { t } = useLanguage()
  const sold = child.status === 'sold'

  return (
    <li className="flex items-center justify-between gap-2 rounded-lg border border-app-border bg-surface/40 px-3 py-2">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 flex-col items-start text-left"
      >
        <span className="w-full truncate text-sm text-secondary transition-colors hover:text-primary">
          {child.name}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-2xs text-muted">
          {sold ? (
            <span className="text-info">
              {t('relations.soldFor', { amount: formatCNY(child.sold_price ?? 0, 0) })}
            </span>
          ) : (
            <>
              <span className="font-mono text-primary">{formatDailyCost(child.daily_cost)}</span>
              <span>{t('detail.perDay')}</span>
              <span>·</span>
              <span>{t('detail.daysOwned')} {child.days_owned}</span>
            </>
          )}
        </span>
      </button>
      <button
        type="button"
        onClick={onUnlink}
        disabled={busy}
        aria-label={t('relations.unlink')}
        className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-surface-3 hover:text-warn disabled:opacity-50"
      >
        <Unlink className="h-3.5 w-3.5" />
      </button>
    </li>
  )
}

function PortfolioSummaryGrid({
  summary,
  rootId,
  currentId,
}: {
  summary: NonNullable<ItemRelations['portfolio']['summary']>
  rootId?: string
  currentId: string
}) {
  const { t } = useLanguage()
  const rows: Array<{ label: string; value: string; tone?: 'primary' | 'muted' }> = useMemo(() => [
    { label: t('relations.totalInvested'), value: formatCNY(summary.total_invested, 0) },
    { label: t('relations.currentResidual'), value: formatCNY(summary.current_residual, 0) },
    { label: t('relations.recovered'), value: formatCNY(summary.actual_recovered, 0), tone: 'muted' },
    { label: t('relations.netCost'), value: formatCNY(summary.net_holding_cost, 0), tone: 'primary' },
  ], [summary, t])

  return (
    <div className="mt-4 border-t border-app-border/60 pt-3">
      <p className="text-2xs uppercase tracking-widest text-muted">
        {t('relations.portfolio')}
        {rootId && rootId !== currentId && (
          <span className="ml-1.5 normal-case tracking-normal text-muted/80">
            {t('relations.portfolioFromRoot')}
          </span>
        )}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {rows.map(row => (
          <div
            key={row.label}
            className="min-w-0 rounded-lg border border-app-border bg-surface/40 px-2.5 py-2"
          >
            <p className="truncate text-2xs text-muted">{row.label}</p>
            <p
              className={cn(
                'mt-0.5 whitespace-nowrap font-mono text-sm font-semibold',
                row.tone === 'muted' ? 'text-secondary' : 'text-primary',
              )}
            >
              {row.value}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-2xs leading-relaxed text-muted">
        {t('relations.portfolioNote')}
        {summary.unknown_value_count > 0 && ` ${t('relations.unknownValue', { count: summary.unknown_value_count })}`}
      </p>
    </div>
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p className="mt-3 break-words rounded-md border border-warn-border bg-warn-bg/40 px-2.5 py-2 text-2xs leading-relaxed text-warn">
      {message}
    </p>
  )
}
