import { useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowRight, ChevronDown, Layers } from 'lucide-react'
import type { ItemWithStats } from '@/types'
import type { AssetGroup } from '@/lib/assetGroups'
import { formatCNY, formatDailyCost } from '@/lib/calculations'
import { CategoryBadge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { useLanguage } from '@/i18n'

interface AssetGroupCardProps {
  group: AssetGroup
  expanded: boolean
  onToggle: () => void
}

/**
 * A parent asset plus its children, shown as one card on the dashboard.
 *
 * The hero number is the *parent's* daily cost, never a sum of members: their
 * holding periods differ, so adding per-day costs together would produce a
 * figure that means nothing. Setup totals (invested / current value) come from
 * the API and are safe to add because they are stock amounts, not rates.
 */
export function AssetGroupCard({ group, expanded, onToggle }: AssetGroupCardProps) {
  const navigate = useNavigate()
  const { t, categoryLabels } = useLanguage()

  const { parent, members, summary } = group
  const memberCount = members.length

  return (
    <div
      className={cn(
        'w-full rounded-xl border transition-all duration-150 animate-fade-in',
        'bg-surface-2 hover:bg-surface-3/80',
        parent.is_overdue
          ? 'border-warn-border hover:border-warn'
          : 'border-app-border hover:border-border-strong',
        'p-5',
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate(`/item/${parent.id}`)}
            className="block max-w-full text-left"
          >
            <h3 className="font-serif text-primary text-base leading-snug truncate">
              {parent.name}
            </h3>
          </button>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <CategoryBadge category={parent.category} label={categoryLabels[parent.category]} />
            <span className="inline-flex items-center gap-1 rounded-full border border-accent-muted bg-accent-bg px-2 py-0.5 text-2xs font-medium text-accent">
              <Layers className="h-2.5 w-2.5" />
              {t('group.badge')} · {t('group.memberCount', { count: memberCount })}
            </span>
          </div>
        </div>

        {parent.is_overdue && (
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-warn-border bg-warn-bg px-2 py-1 text-2xs font-medium text-warn">
            <AlertTriangle className="h-2.5 w-2.5" />
            {t('item.overdue')}
          </span>
        )}
      </div>

      {/* Hero: the parent's own daily cost */}
      <div className="mb-4">
        <p className="mb-1 text-2xs uppercase tracking-widest text-muted">{t('item.dailyCost')}</p>
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-3xl font-bold leading-none text-accent">
            {formatDailyCost(parent.daily_cost)}
          </span>
          <span className="text-sm text-muted">{t('item.perDay')}</span>
        </div>
        <p className="mt-1 text-2xs text-muted">{t('group.parentDailyNote')}</p>
      </div>

      {/* Setup totals — stock amounts, safe to sum */}
      {summary && (
        <div className="mb-3 grid grid-cols-2 gap-1.5">
          <div className="min-w-0 rounded-lg border border-app-border bg-surface/40 px-2 py-1.5">
            <p className="truncate text-2xs text-muted">{t('group.totalInvested')}</p>
            <p className="mt-0.5 whitespace-nowrap font-mono text-sm font-semibold text-primary">
              {formatCNY(summary.total_invested, 0)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-app-border bg-surface/40 px-2 py-1.5">
            <p className="truncate text-2xs text-muted">{t('group.currentResidual')}</p>
            <p className="mt-0.5 whitespace-nowrap font-mono text-sm font-semibold text-primary">
              {formatCNY(summary.current_residual, 0)}
            </p>
          </div>
        </div>
      )}

      {/* Footer stats */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <div className="text-muted">
          {t('item.usedDays')}{' '}
          <span className="font-medium tabular-nums text-secondary">{parent.days_owned}</span>{' '}
          {t('item.days')}
        </div>
        <div className="text-muted">
          {t('item.purchased')}{' '}
          <span className="tabular-nums text-muted">{formatCNY(parent.purchase_price, 0)}</span>
        </div>
      </div>

      {/* Expand toggle */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-app-border bg-surface/40 px-3 py-2 text-xs text-secondary transition-colors hover:bg-surface-3 hover:text-primary"
      >
        <span className="min-w-0 truncate">
          {expanded
            ? t('group.collapse')
            : t('group.expand', { count: memberCount })}
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 transition-transform',
            expanded && 'rotate-180',
          )}
        />
      </button>

      {/* Members */}
      {expanded && (
        <ul className="mt-2 space-y-1.5">
          {members.map(member => (
            <MemberRow
              key={member.id}
              member={member}
              isParent={member.id === parent.id}
              onOpen={() => navigate(`/item/${member.id}`)}
            />
          ))}
        </ul>
      )}

      {expanded && summary && summary.unknown_value_count > 0 && (
        <p className="mt-2 text-2xs leading-relaxed text-muted">
          {t('relations.unknownValue', { count: summary.unknown_value_count })}
        </p>
      )}
    </div>
  )
}

function MemberRow({
  member,
  isParent,
  onOpen,
}: {
  member: ItemWithStats
  isParent: boolean
  onOpen: () => void
}) {
  const { t } = useLanguage()
  const sold = member.status === 'sold'

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-app-border bg-surface/40 px-3 py-2 text-left transition-colors hover:bg-surface-3"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="shrink-0 rounded bg-surface-3 px-1.5 py-0.5 text-2xs text-muted">
              {isParent ? t('group.roleParent') : t('group.roleChild')}
            </span>
            <span className="truncate text-sm text-secondary">{member.name}</span>
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-2xs text-muted">
            {sold ? (
              <span className="text-info">{t('relations.soldFor', { amount: formatCNY(member.sold_price ?? 0, 0) })}</span>
            ) : (
              <>
                <span>{member.status === 'retired' ? t('group.statusRetired') : t('group.statusActive')}</span>
                <span>·</span>
                <span className="font-mono text-primary">{formatDailyCost(member.daily_cost)}</span>
                <span>{t('detail.perDay')}</span>
              </>
            )}
          </span>
        </span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>
    </li>
  )
}
