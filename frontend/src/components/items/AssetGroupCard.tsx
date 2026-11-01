import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerDownRight,
  Layers,
} from 'lucide-react'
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
 * Deliberately as compact as a plain ItemCard: the main row is two columns
 * (the parent's own daily cost on the left, setup invested on the right), the
 * setup value lives in the footer, and expanding reveals only the children —
 * the parent is already the title and the hero number.
 *
 * The hero number is never a sum of member daily costs: their holding periods
 * differ, so adding per-day rates together produces a meaningless figure. Only
 * stock amounts (invested, current value) are aggregated.
 */
export function AssetGroupCard({ group, expanded, onToggle }: AssetGroupCardProps) {
  const navigate = useNavigate()
  const { t, categoryLabels } = useLanguage()

  const { parent, children, summary } = group

  return (
    <div
      className={cn(
        'flex w-full flex-col rounded-xl border transition-all duration-150 animate-fade-in',
        'bg-surface-2 hover:bg-surface-3/80',
        parent.is_overdue
          ? 'border-warn-border hover:border-warn'
          : 'border-app-border hover:border-border-strong',
        'p-5',
      )}
    >
      {/* Header */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate(`/item/${parent.id}`)}
            className="block max-w-full text-left"
          >
            <h3 className="truncate font-serif text-base leading-snug text-primary">
              {parent.name}
            </h3>
          </button>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <CategoryBadge category={parent.category} label={categoryLabels[parent.category]} />
            <span className="inline-flex items-center gap-1 rounded-full border border-accent-muted bg-accent-bg px-2 py-0.5 text-2xs font-medium text-accent">
              <Layers className="h-2.5 w-2.5" />
              {t('group.memberCount', { count: children.length })}
            </span>
            {parent.is_overdue && (
              <span className="inline-flex items-center gap-1 rounded-full border border-warn-border bg-warn-bg px-2 py-0.5 text-2xs font-medium text-warn">
                <AlertTriangle className="h-2.5 w-2.5" />
                {t('item.overdue')}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={expanded ? t('group.collapse') : t('group.expand', { count: children.length })}
          className="-m-1 shrink-0 rounded-md p-1 text-muted transition-colors hover:text-primary"
        >
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {/* Main row: parent daily cost | setup invested */}
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xs text-muted">{t('group.parentDailyNote')}</p>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span className="font-mono text-3xl font-bold leading-none text-accent">
              {formatDailyCost(parent.daily_cost)}
            </span>
            <span className="text-sm text-muted">{t('item.perDay')}</span>
          </div>
        </div>

        {summary && (
          <div className="min-w-0 shrink-0 text-right">
            <p className="text-2xs text-muted">{t('group.totalInvested')}</p>
            <p className="mt-0.5 whitespace-nowrap font-mono text-2xl font-bold leading-none text-primary">
              {formatCNY(summary.total_invested, 0)}
            </p>
          </div>
        )}
      </div>

      {/* Expanded children */}
      {expanded && children.length > 0 && (
        <>
          <div className="mb-3 h-px bg-app-border" />
          <ul className="space-y-0.5">
            {children.map(child => (
              <ChildRow
                key={child.id}
                child={child}
                onOpen={() => navigate(`/item/${child.id}`)}
              />
            ))}
          </ul>
          {summary && summary.unknown_value_count > 0 && (
            <p className="mt-2 text-2xs leading-relaxed text-muted">
              {t('relations.unknownValue', { count: summary.unknown_value_count })}
            </p>
          )}
        </>
      )}

      {/* Footer */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-app-border pt-3 text-2xs text-muted">
        <span className="min-w-0 truncate">
          {summary
            ? `${t('group.currentResidual')} ${formatCNY(summary.current_residual, 0)}`
            : t('group.noSummary')}
        </span>
        <button
          type="button"
          onClick={onToggle}
          className="flex shrink-0 items-center gap-1 text-muted transition-colors hover:text-primary"
        >
          {expanded ? t('group.collapse') : t('group.expand', { count: children.length })}
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>
    </div>
  )
}

function ChildRow({ child, onOpen }: { child: ItemWithStats; onOpen: () => void }) {
  const { t } = useLanguage()
  const sold = child.status === 'sold'

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-surface-3"
      >
        <CornerDownRight className="h-3 w-3 shrink-0 text-muted/70" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-secondary">{child.name}</span>
          <span className="mt-0.5 block text-2xs text-muted">
            {sold ? (
              <span className="text-info">
                {t('relations.soldFor', { amount: formatCNY(child.sold_price ?? 0, 0) })}
              </span>
            ) : (
              <>
                {child.status === 'retired' ? t('group.statusRetired') : t('group.statusActive')}
                {' · '}
                <span className="font-mono text-primary">{formatDailyCost(child.daily_cost)}</span>
                {' '}
                {t('detail.perDay')}
              </>
            )}
          </span>
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>
    </li>
  )
}
