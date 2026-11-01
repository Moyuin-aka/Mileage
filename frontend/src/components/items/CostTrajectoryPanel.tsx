import { useMemo } from 'react'
import { Flag, Sparkles, TrendingDown } from 'lucide-react'
import { addDays, format } from 'date-fns'
import { CostTrendChart } from '@/components/items/CostTrendChart'
import { formatCNY, generateCostTrend } from '@/lib/calculations'
import { useLanguage } from '@/i18n'
import { cn } from '@/lib/utils'
import type { ItemWithStats } from '@/types'

/** How far into the future the dashed forecast line runs. */
const FORECAST_DAYS = 365
/** Horizon used for the "hold N more days" insight chip. */
const NEXT_STEP_DAYS = 90
/** Milestones further out than this are not worth showing. */
const MAX_MILESTONE_DAYS = 365 * 4

/**
 * Milestone filters are built from a 1-2-5 ladder scaled to the item's own cost
 * magnitude. A fixed ¥10/¥5/¥1 list is meaningless for a ¥181 speaker whose
 * daily cost is ¥0.13, and equally meaningless for a ¥25000 laptop at ¥15/day.
 */
const LADDER = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20]

interface Milestone {
  threshold: number
  day: number
  date: Date
  reached: boolean
}

/**
 * Average daily cost falls as 1/days, so the day it crosses a threshold is
 * simply ceil(netCost / threshold). No curve sampling needed.
 */
function buildMilestones(
  netCost: number,
  purchaseDate: Date,
  daysOwned: number,
  currentDaily: number,
): Milestone[] {
  if (!Number.isFinite(netCost) || netCost <= 0) return []

  const magnitude = 10 ** Math.floor(Math.log10(Math.max(currentDaily, 0.01)))
  const thresholds = [...new Set(LADDER.map(step => Number((step * magnitude).toPrecision(2))))]
    .filter(threshold => threshold > 0)
    .sort((a, b) => b - a)

  return thresholds.map(threshold => {
    const day = Math.ceil(netCost / threshold)
    return {
      threshold,
      day,
      date: addDays(purchaseDate, day),
      reached: day <= daysOwned,
    }
  }).filter(milestone => milestone.day <= daysOwned + MAX_MILESTONE_DAYS)
}

interface CostTrajectoryPanelProps {
  item: ItemWithStats
}

/**
 * The identity of Mileage, made visible: the daily cost curve falling over
 * time, with the milestones it has already crossed and the ones still ahead.
 * Read-only, purely derived from existing stats — no new data needed.
 */
export function CostTrajectoryPanel({ item }: CostTrajectoryPanelProps) {
  const { t, lang } = useLanguage()

  const isActive = item.status === 'active'
  const daysOwned = item.days_owned
  const dailyCost = item.daily_cost
  const netCost = item.total_cost
  const purchaseDate = useMemo(() => new Date(item.purchase_date), [item.purchase_date])

  // A closed item's curve must stop at the day it was sold/retired, not run on
  // to today — otherwise the plot disagrees with the frozen final daily cost.
  const asOf = useMemo(
    () => (isActive ? new Date() : addDays(purchaseDate, daysOwned)),
    [isActive, purchaseDate, daysOwned],
  )
  const futureDays = isActive ? FORECAST_DAYS : 0
  const data = useMemo(
    () => generateCostTrend(item, futureDays, 160, asOf),
    [item, futureDays, asOf],
  )

  const milestones = useMemo(
    () => buildMilestones(netCost, purchaseDate, daysOwned, dailyCost),
    [netCost, purchaseDate, daysOwned, dailyCost],
  )

  // Already crossed: the lowest bar we've cleared (closest to today).
  const reached = milestones.filter(m => m.reached).slice(-1)
  // Still ahead: the next few bars, nearest first. Only meaningful while the
  // item is still in use — a sold item will never reach them.
  const upcoming = isActive
    ? milestones
        .filter(m => !m.reached && m.day <= daysOwned + MAX_MILESTONE_DAYS)
        .slice(0, 3)
    : []
  const shown = [...reached, ...upcoming]

  const nextStepCost = isActive && netCost > 0
    ? netCost / (daysOwned + NEXT_STEP_DAYS)
    : null
  const dropRatio = dailyCost > 0 && nextStepCost != null
    ? 1 - nextStepCost / dailyCost
    : 0

  function formatMilestoneDate(date: Date): string {
    if (lang === 'zh') return format(date, 'yyyy年M月')
    return format(date, 'MMM yyyy')
  }

  return (
    <section className="rounded-xl border border-app-border bg-surface-2 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-widest text-muted">
            {t('trajectory.kicker')}
          </p>
          <h2 className="mt-1 font-serif text-sm text-primary">{t('trajectory.title')}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-app-border bg-surface-3/60 px-2.5 py-1 text-2xs text-muted">
            {t('trajectory.held', { days: daysOwned })}
          </span>
          {nextStepCost != null && dropRatio > 0.005 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-2xs font-medium text-success">
              <TrendingDown className="h-3 w-3" />
              {t('trajectory.next', {
                days: NEXT_STEP_DAYS,
                cost: formatCNY(nextStepCost),
              })}
            </span>
          )}
        </div>
      </div>

      {netCost <= 0 ? (
        <p className="mt-4 flex items-center gap-1.5 text-xs text-success">
          <Sparkles className="h-3.5 w-3.5" />
          {t('trajectory.settled')}
        </p>
      ) : (
        <>
          <div className="mt-4">
            <CostTrendChart
              data={data}
              todayDay={isActive ? daysOwned : undefined}
              forecastFromDay={isActive && futureDays > 0 ? daysOwned : undefined}
            />
          </div>

          {shown.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-app-border/60 pt-3">
              <span className="mr-0.5 flex items-center gap-1 text-2xs text-muted">
                <Flag className="h-3 w-3" />
                {t('trajectory.milestones')}
              </span>
              {shown.map(milestone => (
                <span
                  key={milestone.threshold}
                  className={cn(
                    'inline-flex items-baseline gap-1 rounded-md border px-2 py-0.5 text-2xs',
                    milestone.reached
                      ? 'border-app-border bg-surface-3/50 text-muted'
                      : 'border-accent/25 bg-accent/5 text-secondary',
                  )}
                >
                  <span className="font-mono font-semibold text-primary">
                    {formatCNY(milestone.threshold, milestone.threshold < 1 ? 1 : 0)}
                  </span>
                  <span className="text-muted">·</span>
                  <span>
                    {milestone.reached
                      ? formatMilestoneDate(milestone.date)
                      : t('trajectory.eta', { date: formatMilestoneDate(milestone.date) })}
                  </span>
                </span>
              ))}
            </div>
          )}

          {isActive && (
            <p className="mt-2 text-2xs leading-relaxed text-muted">
              {t('trajectory.note')}
            </p>
          )}
        </>
      )}
    </section>
  )
}
