import { useState } from 'react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  type TooltipProps,
} from 'recharts'
import { CostTrendPoint } from '@/types'
import { formatCNY } from '@/lib/calculations'
import { useLanguage } from '@/i18n'
import { cn } from '@/lib/utils'

type RangePreset = 'early' | 'current' | 'all'

interface CostTrendChartProps {
  data: CostTrendPoint[]
  todayDay?: number
  compareData?: CostTrendPoint[]
  compareLabel?: string
  /** When set, the curve after this day is drawn dashed as a forecast. */
  forecastFromDay?: number
  referenceBand?: {
    min: number
    max: number
    label: string
  }
}

function CustomTooltip({
  active,
  payload,
  compareLabel,
}: TooltipProps<number, string> & { compareLabel?: string }) {
  const { t } = useLanguage()
  if (!active || !payload?.length) return null
  const main = payload.find(p => p.dataKey === 'actual_cost')
    ?? payload.find(p => p.dataKey === 'forecast_cost')
  const compare = payload.find(p => p.dataKey === 'compare_cost')
  const day = payload[0]?.payload?.day
  const isForecast = main?.dataKey === 'forecast_cost'

  return (
    <div className="rounded-xl border border-app-border bg-surface-2/95 backdrop-blur px-4 py-3 shadow-xl text-sm">
      <p className="text-muted text-xs mb-2">
        {t('chart.dayPrefix')} {day} {t('chart.daySuffix')}
      </p>
      {main && (
        <p className="text-accent font-mono font-semibold">
          {isForecast && (
            <span className="mr-1 rounded bg-surface-3 px-1.5 py-0.5 text-2xs font-normal text-muted">
              {t('chart.forecast')}
            </span>
          )}
          {formatCNY(main.value as number)} {t('chart.perDay')}
        </p>
      )}
      {compare && (
        <p className="text-info font-mono text-xs mt-1">
          {compareLabel ?? t('chart.newDeviceLabel')}: {formatCNY(compare.value as number)} {t('chart.perDay')}
        </p>
      )}
    </div>
  )
}

export function CostTrendChart({
  data,
  todayDay,
  compareData,
  compareLabel,
  forecastFromDay,
  referenceBand,
}: CostTrendChartProps) {
  const { t } = useLanguage()

  const totalDays = data[data.length - 1]?.day ?? 0
  const hasEarlyRange = totalDays > 400
  const defaultPreset: RangePreset = hasEarlyRange ? 'current' : 'all'
  const [preset, setPreset] = useState<RangePreset>(defaultPreset)

  function rangeForPreset(p: RangePreset): [number, number] {
    const today = todayDay ?? Math.round(totalDays * 0.7)
    if (p === 'early') return [1, Math.min(365, totalDays)]
    if (p === 'current') return [Math.max(1, today - 90), Math.min(totalDays, today + 365)]
    return [1, totalDays]
  }

  const [rangeStart, rangeEnd] = rangeForPreset(preset)

  const allMerged = data.map(pt => {
    const cmp = compareData?.find(c => c.day === pt.day)
    const isFuture = forecastFromDay != null && pt.day > forecastFromDay
    const isForecastStart = forecastFromDay != null && pt.day === forecastFromDay
    return {
      ...pt,
      compare_cost: cmp?.daily_cost,
      // actual_cost stops at today, forecast_cost continues from today (so the
      // two lines join without a gap). Both fall back to the plain curve when
      // no forecast split is requested.
      actual_cost: isFuture ? null : pt.daily_cost,
      forecast_cost: isForecastStart || isFuture ? pt.daily_cost : null,
      span_cost: pt.daily_cost,
    }
  })
  const merged = allMerged.filter(pt => pt.day >= rangeStart && pt.day <= rangeEnd)

  const referenceValues = referenceBand ? [referenceBand.min, referenceBand.max] : []
  const compareValues = merged.flatMap(pt => pt.compare_cost != null ? [pt.compare_cost] : [])
  const finiteCosts = merged.map(d => d.span_cost).filter(v => Number.isFinite(v))
  const minCost = Math.min(...finiteCosts, ...compareValues, ...referenceValues)
  const maxCost = Math.max(...finiteCosts, ...compareValues, ...referenceValues)

  // Daily cost follows netCost / day, so on a linear axis the first few days eat
  // all the vertical space and the interesting tail is squashed flat against the
  // x-axis. When the range spans more than an order of magnitude, switch to a log
  // axis — there the decay becomes a clean straight slope.
  const useLogScale = minCost > 0 && maxCost / minCost > 20
  const yDomain: [number, number] = useLogScale
    ? [minCost * 0.9, maxCost * 1.1]
    : [minCost * 0.8, maxCost * 1.05]
  // Recharts' automatic log ticks land on odd steps (4000 / 400 / 40); a plain
  // 1-2-5 ladder is far easier to read.
  const logTicks = useLogScale
    ? [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]
        .filter(tick => tick >= yDomain[0] && tick <= yDomain[1])
    : undefined

  const presets: Array<{ key: RangePreset; label: string; show: boolean }> = [
    { key: 'early', label: t('chart.rangeEarly'), show: hasEarlyRange },
    { key: 'current', label: t('chart.rangeCurrent'), show: hasEarlyRange },
    { key: 'all', label: t('chart.rangeAll'), show: true },
  ]

  return (
    <div className="w-full">
      {presets.some(p => p.show && p.key !== 'all') && (
        <div className="flex items-center gap-1 mb-3 justify-end">
          {presets.filter(p => p.show).map(p => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPreset(p.key)}
              className={cn(
                'px-2.5 py-1 rounded-md text-2xs font-medium transition-colors',
                preset === p.key
                  ? 'bg-surface-3 text-primary'
                  : 'text-muted hover:text-secondary hover:bg-surface-3/50',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={merged} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgb(var(--color-border))"
            strokeWidth={1}
            vertical={false}
          />
          <XAxis
            dataKey="day"
            tick={{ fill: 'rgb(var(--color-muted))', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={v => `${v}${t('chart.dayUnit')}`}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: 'rgb(var(--color-muted))', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={v => (v >= 10 ? `¥${Math.round(v)}` : `¥${Number(v).toFixed(1)}`)}
            scale={useLogScale ? 'log' : 'linear'}
            domain={yDomain}
            ticks={logTicks}
            allowDataOverflow
            width={48}
          />
          <Tooltip content={<CustomTooltip compareLabel={compareLabel} />} />

          {todayDay && (
            <ReferenceLine
              x={todayDay}
              stroke="rgb(var(--color-accent))"
              strokeDasharray="4 3"
              strokeWidth={1}
              label={{ value: t('chart.today'), fill: 'rgb(var(--color-accent))', fontSize: 11, position: 'insideTopRight' }}
            />
          )}

          {referenceBand && (
            <>
              <ReferenceLine
                y={referenceBand.max}
                stroke="rgb(var(--color-warn-muted))"
                strokeDasharray="4 4"
                strokeWidth={1}
                label={{
                  value: referenceBand.label,
                  fill: 'rgb(var(--color-warn))',
                  fontSize: 10,
                  position: 'insideTopLeft',
                }}
              />
              <ReferenceLine
                y={referenceBand.min}
                stroke="rgb(var(--color-warn-muted))"
                strokeDasharray="2 4"
                strokeWidth={1}
              />
            </>
          )}

          <Line
            type="monotone"
            dataKey="actual_cost"
            stroke="rgb(var(--color-accent))"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, fill: 'rgb(var(--color-accent))', strokeWidth: 0 }}
            connectNulls={false}
          />

          {forecastFromDay != null && (
            <Line
              type="monotone"
              dataKey="forecast_cost"
              stroke="rgb(var(--color-accent))"
              strokeWidth={2}
              strokeDasharray="5 4"
              strokeOpacity={0.5}
              dot={false}
              activeDot={{ r: 4, fill: 'rgb(var(--color-accent))', strokeWidth: 0 }}
              connectNulls={false}
            />
          )}

          {compareData && (
            <Line
              type="monotone"
              dataKey="compare_cost"
              stroke="rgb(var(--color-info))"
              strokeWidth={1.5}
              strokeDasharray="5 3"
              dot={false}
              name={compareLabel}
              activeDot={{ r: 3, fill: 'rgb(var(--color-info))', strokeWidth: 0 }}
            />
          )}
        </LineChart>
      </ResponsiveContainer>

      {compareData && (
        <div className="flex items-center gap-4 mt-2 text-xs text-muted justify-end">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 bg-accent rounded" />
            {t('chart.currentDevice')}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block w-4 h-0.5 bg-info rounded opacity-70"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to right, rgb(var(--color-info)) 0, rgb(var(--color-info)) 5px, transparent 5px, transparent 8px)',
              }}
            />
            {compareLabel}
          </span>
        </div>
      )}
    </div>
  )
}
