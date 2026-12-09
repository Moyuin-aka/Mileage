import { ArrowRight, Loader2, Search, X } from 'lucide-react'
import { formatCNY } from '@/lib/calculations'
import { useLanguage } from '@/i18n'
import type { Item } from '@/types'

interface AssetPickerProps {
  title: string
  hint: string
  query: string
  candidates: Item[]
  searching: boolean
  busy?: boolean
  onQueryChange: (value: string) => void
  onPick: (candidate: Item) => void
  onClose: () => void
}

/**
 * Bottom-sheet / dialog asset picker. Used both by the relations panel (link a
 * child, move to another setup) and by the create form (join a setup), so it
 * stays deliberately dumb: the caller owns the search and the selection.
 */
export function AssetPicker({
  title,
  hint,
  query,
  candidates,
  searching,
  busy,
  onQueryChange,
  onPick,
  onClose,
}: AssetPickerProps) {
  const { t } = useLanguage()

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[85vh] w-full flex-col rounded-t-2xl border border-app-border bg-surface-2 sm:max-w-md sm:rounded-xl">
        <div className="flex items-center justify-between gap-3 border-b border-app-border px-4 py-3">
          <p className="min-w-0 truncate font-serif text-sm text-primary">{title}</p>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md p-1 text-muted hover:bg-surface-3 hover:text-primary"
            aria-label={t('relations.cancel')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-app-border px-4 py-2.5">
          <div className="box-border flex h-11 min-w-0 max-w-full items-center gap-2 rounded-md border border-app-border bg-surface px-2.5 sm:h-10">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
            <input
              autoFocus
              value={query}
              onChange={e => onQueryChange(e.target.value)}
              placeholder={t('relations.searchPlaceholder')}
              className="box-border h-full min-w-0 max-w-full flex-1 bg-transparent text-base text-primary outline-none placeholder:text-muted md:text-sm"
            />
            {searching && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" />}
          </div>
          <p className="mt-1.5 text-2xs leading-relaxed text-muted">{hint}</p>
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {candidates.length === 0 && !searching && (
            <li className="px-2 py-6 text-center text-xs text-muted">
              {t('relations.noCandidates')}
            </li>
          )}
          {candidates.map(candidate => (
            <li key={candidate.id}>
              <button
                type="button"
                onClick={() => onPick(candidate)}
                disabled={busy}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-surface-3 disabled:opacity-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-secondary">{candidate.name}</span>
                  <span className="mt-0.5 block truncate text-2xs text-muted">
                    {formatCNY(candidate.purchase_price, 0)} · {candidate.purchase_date}
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
