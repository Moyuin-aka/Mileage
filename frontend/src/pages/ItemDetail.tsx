import { useState } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import {
  ArrowLeft, Edit3, Trash2, Archive, DollarSign,
  AlertTriangle, FileText,
  PlusCircle, Wrench, Battery, ShieldCheck, Package,
} from 'lucide-react'
import {
  ExpenseType,
  ItemExpense,
  ItemWithStats,
} from '@/types'
import { useItem, useItemMutations } from '@/hooks/useItems'
import {
  formatCNY,
  formatDailyCost,
  resolveValue,
  calculateDynamicSalvageValue,
  getAnnualDepreciationRate,
} from '@/lib/calculations'
import { formatDate } from '@/lib/utils'
import { formatCurrencyAmount } from '@/lib/currency'
import { ComparisonCalculator } from '@/components/items/ComparisonCalculator'
import { CostTrajectoryPanel } from '@/components/items/CostTrajectoryPanel'
import { AssetRelationsPanel } from '@/components/items/AssetRelationsPanel'
import { CollapsibleSection } from '@/components/items/CollapsibleSection'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogBody, DialogFooter, DialogClose,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useLanguage } from '@/i18n'

const EXPENSE_TYPES: ExpenseType[] = [
  'repair', 'battery', 'maintenance', 'accessory', 'warranty', 'other',
]

export function ItemDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { t, lang, categoryLabels, statusLabels, expenseTypeLabels } = useLanguage()
  const { item, loading, error, reload } = useItem(id!)
  const mutations = useItemMutations(reload)

  const [retireOpen, setRetireOpen] = useState(false)
  const [sellOpen, setSellOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [expenseOpen, setExpenseOpen] = useState(false)
  const [retireDate, setRetireDate] = useState(new Date().toISOString().slice(0, 10))
  const [soldPrice, setSoldPrice] = useState('')
  const [expenseType, setExpenseType] = useState<ExpenseType>('repair')
  const [expenseAmount, setExpenseAmount] = useState('')
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10))
  const [expenseDescription, setExpenseDescription] = useState('')
  const [countsInCost, setCountsInCost] = useState(true)
  if (loading) return <LoadingSkeleton />
  if (error || !item) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="font-serif text-secondary text-lg mb-2">{t('detail.notFound')}</p>
        <p className="text-muted text-sm mb-6">{error}</p>
        <Button variant="outline" onClick={() => navigate('/')}>{t('detail.backHome')}</Button>
      </div>
    )
  }

  const expenses = item.expenses ?? []
  const expenseTotal = item.expense_total ?? 0

  const valuation = resolveValue(item, item.days_owned)
  const currentValue = valuation.value ?? 0
  const remainingValueRatio = item.purchase_price > 0
    ? Math.min(1, Math.max(0, currentValue / item.purchase_price))
    : 0
  const spentToDate = item.total_cost
  const canForecast = item.status === 'active' && item.category === 'electronics' && valuation.value != null
  const annualRate = getAnnualDepreciationRate(item)
  const futureValue = canForecast
    ? calculateDynamicSalvageValue(currentValue, 365, annualRate)
    : null
  const mutationError = mutations.error && (
    <p role="alert" className="rounded-lg border border-warn-border bg-warn-bg p-3 text-sm text-warn">
      {mutations.error}
    </p>
  )
  const notice = typeof location.state?.notice === 'string' ? location.state.notice : null
  const purchaseSummary = purchaseInfoSummary(item, expenseTotal, lang)

  // Collapsed summaries
  const expenseSummary = expenses.length === 0
    ? t('detail.noExpenses')
    : expenseTotal > 0
    ? `${expenses.length} 条 · ${t('detail.expenseImpactPrefix')} ${formatDailyCost(item.daily_cost - item.base_daily_cost)}${t('detail.perDay')}`
    : `${expenses.length} 条 · ${t('detail.recordOnly')}`

  async function handleRetire() {
    const result = await mutations.retireItem(item!.id, retireDate)
    if (result.ok) setRetireOpen(false)
  }

  async function handleSell() {
    const price = parseFloat(soldPrice)
    if (Number.isFinite(price) && price >= 0) {
      const result = await mutations.sellItem(item!.id, price)
      if (result.ok) setSellOpen(false)
    }
  }

  async function handleDelete() {
    const result = await mutations.deleteItem(item!.id)
    if (result.ok) navigate('/', { replace: true })
  }

  async function handleCreateExpense() {
    const amount = parseFloat(expenseAmount)
    if (isNaN(amount) || amount < 0) return

    const result = await mutations.createExpense(item!.id, {
      type: expenseType,
      amount,
      expense_date: expenseDate,
      description: expenseDescription.trim() || undefined,
      counts_in_cost: countsInCost,
    })

    if (result.ok) {
      setExpenseOpen(false)
      setExpenseType('repair')
      setExpenseAmount('')
      setExpenseDate(new Date().toISOString().slice(0, 10))
      setExpenseDescription('')
      setCountsInCost(true)
    }
  }

  async function handleDeleteExpense(expenseId: string) {
    await mutations.deleteExpense(item!.id, expenseId)
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {notice && <p role="alert" className="rounded-lg border border-warn-border p-3 text-sm text-warn">{notice}</p>}
      {!retireOpen && !sellOpen && !deleteOpen && !expenseOpen && mutationError}
      {/* Back + actions */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-muted hover:text-secondary transition-colors text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('detail.back')}
        </button>

        {item.status === 'active' && (
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('detail.edit')}
              onClick={() => navigate(`/edit/${item.id}`)}
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('detail.edit')}</span>
            </Button>
            <Button variant="outline" size="sm" aria-label={t('detail.retire')} onClick={() => { mutations.clearError(); setRetireOpen(true) }}>
              <Archive className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('detail.retire')}</span>
            </Button>
            <Button variant="outline" size="sm" aria-label={t('detail.sell')} onClick={() => { mutations.clearError(); setSellOpen(true) }}>
              <DollarSign className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('detail.sell')}</span>
            </Button>
          </div>
        )}
        {item.status !== 'active' && (
          <Button variant="destructive" size="sm" aria-label={t('deleteDialog.submit')} onClick={() => { mutations.clearError(); setDeleteOpen(true) }}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <section className="rounded-xl border border-app-border bg-surface-2 p-5">
        <div className="grid gap-5 sm:grid-cols-[1fr_auto] sm:items-start">
          <div className="min-w-0">
            <h1 className="font-serif text-2xl leading-tight text-primary">
              {item.name}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {categoryLabels[item.category]}
              {' · '}
              {statusLabels[item.status]}
              {' · '}
              {item.days_owned} {t('detail.days')}
              {item.purchase_channel ? ` · ${item.purchase_channel}` : ''}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-app-border px-2 py-1 text-2xs text-secondary">
                {statusLabels[item.status]}
              </span>
              {item.is_overdue && (
                <span className="inline-flex items-center gap-1 rounded-full border border-warn-border px-2 py-1 text-2xs font-medium text-warn">
                  <AlertTriangle className="h-3 w-3" />
                  {t('detail.overdue')}
                </span>
              )}
            </div>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-secondary">
              {copy(lang, '日均成本用于记录花费；是否更换取决于实际使用需要和当前状况。', 'Daily cost tracks spend. Replacement depends on your needs and the item’s current condition.')}
            </p>
          </div>

          <div className="sm:text-right">
            <p className="text-2xs uppercase tracking-widest text-muted">
              {lang === 'zh' ? '平均每天' : 'Per day'}
            </p>
            <div className="mt-1 flex items-baseline gap-1 sm:justify-end">
              <span className="font-mono text-4xl font-bold leading-none text-primary">
                {formatDailyCost(item.daily_cost)}
              </span>
              <span className="text-sm text-muted">{t('detail.perDay')}</span>
            </div>
            {expenseTotal > 0 && (
              <p className="mt-1 text-2xs text-muted">
                {lang === 'zh' ? '纯购入成本' : 'Base (no extra expenses)'}{' '}
                <span className="font-mono text-secondary">
                  {formatDailyCost(item.base_daily_cost)} {t('detail.perDay')}
                </span>
              </p>
            )}
          </div>
        </div>

        <div
          className="mt-5 w-full"
          style={{ maxWidth: 'calc(100vw - 4rem)' }}
        >
          <div className="relative h-2 rounded-full bg-surface-3">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-success/70"
              style={{ width: `${remainingValueRatio * 100}%` }}
            />
            <div
              className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
              style={{ left: `${remainingValueRatio * 100}%` }}
            />
          </div>
          {/*
            Absolute positioning put the "now" label on top of the purchase-price
            label whenever the current value sat near the right edge (a device
            bought yesterday is worth almost its purchase price). A flex row
            cannot collide at any ratio, and truncate keeps long amounts inside
            the viewport on narrow screens.
          */}
          <div className="mt-2 flex items-baseline justify-between gap-2 text-2xs text-muted">
            <span className="shrink-0">¥0</span>
            <span className="min-w-0 truncate text-center text-secondary">
              {lang === 'zh' ? '当前' : 'Now'} {valuation.value == null ? '—' : formatCNY(currentValue, 0)}
            </span>
            <span className="shrink-0 text-right">{formatCNY(item.purchase_price, 0)}</span>
          </div>
        </div>
      </section>

      <CostTrajectoryPanel item={item} />

      <section className="grid gap-2 sm:grid-cols-3">
        <KeyMetric
          label={lang === 'zh' ? '当前估值' : 'Current value'}
          value={valuation.value == null ? '—' : formatCNY(currentValue, 0)}
          helper={valuation.source === 'sale'
            ? copy(lang, '实际转手价格', 'Actual sale price')
            : valuation.source === 'manual'
            ? copy(lang, '手动填写的估值', 'Manual estimate')
            : valuation.source === 'depreciation'
            ? copy(lang, '折旧模型估值', 'Depreciation estimate')
            : copy(lang, '暂无估值，成本暂按残值为 0 计算', 'Value unknown; costs currently assume zero residual')}
        />
        <KeyMetric
          label={lang === 'zh' ? '已花费' : 'Spent so far'}
          value={formatCNY(spentToDate, 0)}
          helper={spentHelperText(expenseTotal, lang)}
        />
        <KeyMetric
          label={futureValue != null ? copy(lang, '一年后估值', 'Value in one year') : copy(lang, '已使用', 'Used for')}
          value={futureValue != null ? formatCNY(futureValue, 0) : `${item.days_owned} ${t('detail.days')}`}
          helper={futureValue != null
            ? copy(lang, `以当前估值为起点，假设年折旧 ${(annualRate * 100).toFixed(0)}%`, `From today's value, assuming ${(annualRate * 100).toFixed(0)}% annual depreciation`)
            : copy(lang, '按资产生命周期记录', 'Tracked over the asset lifecycle')}
        />
      </section>

      <AssetRelationsPanel item={item} onChanged={() => {
        if (notice) navigate(location.pathname, { replace: true, state: null })
        void reload()
      }} />

      {item.status === 'active' && item.category === 'electronics' && (
        <CollapsibleSection
          title={lang === 'zh' ? '换购计算器' : 'Upgrade calculator'}
          summary={lang === 'zh' ? '值不值得现在换？' : 'Is replacing it worth it now?'}
          defaultOpen={false}
        >
          <ComparisonCalculator item={item} />
        </CollapsibleSection>
      )}

      <CollapsibleSection
        title={lang === 'zh' ? '购入信息' : 'Purchase info'}
        summary={purchaseSummary}
        defaultOpen={false}
        headerAction={
          item.status === 'active' ? (
            <Button variant="ghost" size="sm" onClick={() => { mutations.clearError(); setExpenseOpen(true) }}>
              <PlusCircle className="h-3.5 w-3.5" />
              {t('detail.addExpense')}
            </Button>
          ) : undefined
        }
      >
        <PurchaseInfoPanel
          item={item}
          expenses={expenses}
          expenseTotal={expenseTotal}
          expenseSummary={expenseSummary}
          expenseTypeLabels={expenseTypeLabels}
          onDeleteExpense={handleDeleteExpense}
          deletingExpense={mutations.saving}
          lang={lang}
          t={t}
        />
      </CollapsibleSection>

      {/* Retire dialog */}
      <Dialog open={retireOpen} onOpenChange={setRetireOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('retire.title')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <p className="text-sm text-muted">
              {t('retire.bodyPrefix')}{item.name}{t('retire.bodyMid')}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="retire-date">{t('retire.date')}</Label>
              <Input
                id="retire-date"
                type="date"
                value={retireDate}
                max={new Date().toISOString().slice(0, 10)}
                onChange={e => setRetireDate(e.target.value)}
              />
            </div>
            {mutationError}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="sm">{t('dialog.cancel')}</Button>
            </DialogClose>
            <Button variant="outline" size="sm" onClick={handleRetire} disabled={mutations.saving}>
              {t('retire.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sell dialog */}
      <Dialog open={sellOpen} onOpenChange={setSellOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sell.title')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <p className="text-sm text-muted">
              {t('sell.bodyPrefix')}{item.name}{t('sell.bodyMid')}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="sold-price">{t('sell.price')}</Label>
              <Input
                id="sold-price"
                type="number"
                placeholder="0"
                prefix="¥"
                value={soldPrice}
                onChange={e => setSoldPrice(e.target.value)}
              />
            </div>
            {soldPrice && !isNaN(parseFloat(soldPrice)) && (
              <div className="rounded-lg bg-surface border border-app-border p-3">
                <p className="text-xs text-muted">
                  {t('detail.sellNetLoss')}{' '}
                  <span className="text-secondary font-mono font-medium">
                    {formatCNY(item.purchase_price + expenseTotal - parseFloat(soldPrice))}
                  </span>
                  {' · '}
                  {t('detail.sellHeld')} {item.days_owned} {t('detail.sellActualDaily')}{' '}
                  <span className="font-mono text-accent font-semibold">
                    {formatDailyCost(
                      Math.max(0, item.purchase_price + expenseTotal - parseFloat(soldPrice)) /
                        item.days_owned,
                    )}{' '}
                    {t('detail.perDay')}
                  </span>
                </p>
              </div>
            )}
            {mutationError}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="sm">{t('dialog.cancel')}</Button>
            </DialogClose>
            <Button
              variant="accent"
              size="sm"
              onClick={handleSell}
              disabled={mutations.saving || !soldPrice}
            >
              {t('sell.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Expense dialog */}
      <Dialog open={expenseOpen} onOpenChange={setExpenseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('expenseDialog.title')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('expenseDialog.type')}</Label>
                <Select value={expenseType} onValueChange={v => setExpenseType(v as ExpenseType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPENSE_TYPES.map(type => (
                      <SelectItem key={type} value={type}>
                        {expenseTypeLabels[type]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {expenseType === 'accessory' && (
                  <p className="mt-1.5 rounded-md border border-info-border bg-info-bg/40 px-2.5 py-2 text-2xs leading-relaxed text-muted">
                    {t('detail.accessoryAssetHint')}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-amount">{t('expenseDialog.amount')}</Label>
                <Input
                  id="expense-amount"
                  type="number"
                  min={0}
                  step={0.01}
                  placeholder="0"
                  prefix="¥"
                  value={expenseAmount}
                  onChange={e => setExpenseAmount(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-date">{t('expenseDialog.date')}</Label>
              <Input
                id="expense-date"
                type="date"
                value={expenseDate}
                min={item.purchase_date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={e => setExpenseDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-description">{t('expenseDialog.description')}</Label>
              <Input
                id="expense-description"
                placeholder={t('expenseDialog.descPlaceholder')}
                value={expenseDescription}
                onChange={e => setExpenseDescription(e.target.value)}
              />
            </div>
            <label className="flex items-start gap-3 rounded-lg border border-app-border bg-surface/60 p-3">
              <input
                type="checkbox"
                checked={countsInCost}
                onChange={e => setCountsInCost(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border-strong bg-surface-2 accent-accent"
              />
              <span>
                <span className="block text-sm text-secondary">{t('expenseDialog.countInCost')}</span>
                <span className="block text-xs text-muted mt-0.5">
                  {t('expenseDialog.countInCostHint')}
                </span>
              </span>
            </label>
            {mutationError}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="sm">{t('dialog.cancel')}</Button>
            </DialogClose>
            <Button
              variant="accent"
              size="sm"
              onClick={handleCreateExpense}
              disabled={mutations.saving || !expenseAmount}
            >
              {t('expenseDialog.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete dialog */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('deleteDialog.title')}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm text-muted">
              {t('deleteDialog.bodyPrefix')}{item.name}{t('deleteDialog.bodyMid')}
            </p>
            {mutationError}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" size="sm">{t('dialog.cancel')}</Button>
            </DialogClose>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDelete}
              disabled={mutations.saving}
            >
              {t('deleteDialog.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ─── Helper sub-components ──────────────────────────────────────────────────

type Translate = ReturnType<typeof useLanguage>['t']
type LangCode = ReturnType<typeof useLanguage>['lang']
function copy(lang: LangCode, zh: string, en: string) {
  return lang === 'zh' ? zh : en
}

function spentHelperText(expenseTotal: number, lang: LangCode) {
  return expenseTotal > 0
    ? copy(lang, '购入价 + 计入成本的后续支出 − 当前估值', 'Purchase + included expenses − current value')
    : copy(lang, '购入价 − 当前估值', 'Purchase price − current value')
}

function purchaseInfoSummary(item: ItemWithStats, expenseTotal: number, lang: LangCode) {
  const channel = item.purchase_channel || copy(lang, '未记录渠道', 'No channel')
  const expenseText = expenseTotal > 0
    ? copy(lang, `后续支出 ${formatCNY(expenseTotal, 0)}`, `${formatCNY(expenseTotal, 0)} later expenses`)
    : copy(lang, '无后续支出', 'No later expenses')
  return `${channel} · ${formatDate(item.purchase_date)} · ${expenseText}`
}

function KeyMetric({
  label,
  value,
  helper,
}: {
  label: string
  value: string
  helper: string
}) {
  return (
    <div className="rounded-lg border border-app-border bg-surface-2 px-4 py-3">
      <p className="text-2xs uppercase tracking-widest text-muted">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold leading-none text-primary">{value}</p>
      <p className="mt-1 text-2xs leading-snug text-muted">{helper}</p>
    </div>
  )
}

function InsightBlock({
  label,
  conclusion,
  explanation,
  tone,
}: {
  label: string
  conclusion: string
  explanation: string
  tone: 'green' | 'yellow' | 'red' | 'neutral'
}) {
  return (
    <div className={cn(
      'rounded-lg border bg-surface/50 px-4 py-3',
      tone === 'green' && 'border-success-border',
      tone === 'yellow' && 'border-warn-border',
      tone === 'red' && 'border-danger-border',
      tone === 'neutral' && 'border-app-border',
    )}>
      <p className={cn(
        'text-2xs uppercase tracking-widest',
        tone === 'green' && 'text-success',
        tone === 'yellow' && 'text-warn',
        tone === 'red' && 'text-danger',
        tone === 'neutral' && 'text-muted',
      )}>
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold leading-snug text-primary">{conclusion}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{explanation}</p>
    </div>
  )
}

function PurchaseInfoPanel({
  item,
  expenses,
  expenseTotal,
  expenseSummary,
  expenseTypeLabels,
  onDeleteExpense,
  deletingExpense,
  lang,
  t,
}: {
  item: ItemWithStats
  expenses: ItemExpense[]
  expenseTotal: number
  expenseSummary: string
  expenseTypeLabels: Record<ExpenseType, string>
  onDeleteExpense: (expenseId: string) => void
  deletingExpense: boolean
  lang: LangCode
  t: Translate
}) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <InsightBlock
          label={copy(lang, '购入信息', 'Purchase info')}
          conclusion={`${item.purchase_channel || copy(lang, '未录入渠道', 'Channel not set')} · ${formatDate(item.purchase_date)}`}
          explanation={purchaseDetailText(item, lang)}
          tone="neutral"
        />
        <InsightBlock
          label={copy(lang, '后续支出', 'Follow-up expenses')}
          conclusion={expenses.length > 0
            ? `${expenses.length} ${copy(lang, '条', 'entries')} · ${formatCNY(expenseTotal, 0)}`
            : copy(lang, '暂无后续支出', 'None recorded')}
          explanation={expenseSummary}
          tone={expenseTotal > 0 ? 'yellow' : 'neutral'}
        />
      </div>

      {item.notes && (
        <div className="flex items-start gap-2 rounded-lg border border-app-border bg-surface/40 px-3 py-2">
          <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
          <p className="text-xs leading-relaxed text-muted">{item.notes}</p>
        </div>
      )}

      {item.purchase_currency !== 'CNY' &&
        item.purchase_original_amount != null &&
        item.fx_rate != null && (
          <div className="rounded-lg border border-app-border bg-surface/40 px-3 py-2">
            <p className="text-xs leading-relaxed text-muted">
              {formatCurrencyAmount(item.purchase_original_amount, item.purchase_currency)}
              {' · '}1 {item.purchase_currency} = {item.fx_rate.toFixed(4)} CNY
              {item.fx_rate_date ? ` · ${item.fx_rate_date}` : ''}
              {item.fx_bank_fee ? ` · 手续费 ${item.fx_bank_fee}%` : ''}
            </p>
          </div>
        )}

      {expenses.length > 0 && (
        <div className="space-y-2">
          {expenses.map(expense => (
            <ExpenseRow
              key={expense.id}
              expense={expense}
              expenseTypeLabel={expenseTypeLabels[expense.type]}
              onDelete={() => onDeleteExpense(expense.id)}
              deleting={deletingExpense}
            />
          ))}
        </div>
      )}

      {expenses.length === 0 && (
        <div className="rounded-lg border border-dashed border-app-border bg-surface/30 p-4 text-sm text-muted">
          {t('detail.noExpenses')}
        </div>
      )}
    </div>
  )
}

function purchaseDetailText(item: ItemWithStats, lang: LangCode) {
  const parts = [
    copy(lang, `购入价 ${formatCNY(item.purchase_price, 0)}`, `Purchased for ${formatCNY(item.purchase_price, 0)}`),
  ]
  if (item.expected_years) {
    parts.push(copy(lang, `原计划使用 ${item.expected_years} 年`, `Planned for ${item.expected_years} years`))
  }
  if (item.retired_at) parts.push(copy(lang, `退役于 ${formatDate(item.retired_at)}`, `Retired on ${formatDate(item.retired_at)}`))
  if (item.sold_price != null) parts.push(copy(lang, `转手价 ${formatCNY(item.sold_price, 0)}`, `Sold for ${formatCNY(item.sold_price, 0)}`))
  return parts.join(lang === 'zh' ? '。' : '. ')
}

function ExpenseRow({
  expense,
  expenseTypeLabel,
  onDelete,
  deleting,
}: {
  expense: ItemExpense
  expenseTypeLabel: string
  onDelete: () => void
  deleting: boolean
}) {
  const { t } = useLanguage()
  const Icon = expenseIcon(expense.type)

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-app-border bg-surface/50 px-3 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-surface-2">
          <Icon className="h-4 w-4 text-muted" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-secondary">{expenseTypeLabel}</span>
            {!expense.counts_in_cost && (
              <span className="rounded-full border border-app-border px-2 py-0.5 text-2xs text-muted">
                {t('detail.recordOnly')}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {formatDate(expense.expense_date)}
            {expense.description ? ` · ${expense.description}` : ''}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className={cn(
          'font-mono text-sm font-semibold',
          expense.counts_in_cost ? 'text-primary' : 'text-muted',
        )}>
          {formatCNY(expense.amount, 0)}
        </span>
        <Button
          variant="ghost"
          size="icon"
          onClick={onDelete}
          disabled={deleting}
          aria-label={t('detail.expenseAriaDelete')}
          className="h-8 w-8"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  )
}

function expenseIcon(type: ExpenseType) {
  if (type === 'battery') return Battery
  if (type === 'warranty') return ShieldCheck
  if (type === 'accessory') return Package
  return Wrench
}

function LoadingSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-4 w-16 bg-surface-3 rounded" />
      <div className="space-y-2">
        <div className="h-7 w-2/3 bg-surface-3 rounded" />
        <div className="h-4 w-1/4 bg-surface-3 rounded" />
      </div>
      <div className="space-y-1.5">
        <div className="h-20 bg-surface-2 rounded-xl border border-app-border" />
        <div className="grid grid-cols-4 gap-1">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-12 bg-surface-2 rounded-lg border border-app-border" />
          ))}
        </div>
      </div>
      <div className="h-64 bg-surface-2 rounded-xl border border-app-border" />
    </div>
  )
}
