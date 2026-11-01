import { serve } from '@hono/node-server'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import type { Context } from 'hono'
import type { ExpenseInput, FxConversionInput, ItemInput } from './types.js'
import { mapExpense, mapItem, pool } from './db.js'
import { convertFx, normalizeFxInput } from './fx.js'
import { runMigrations } from './migrations.js'
import { isUploadedImage, parseOrderImage, shutdownOcrWorker, warmOcrWorker } from './ocr.js'
import { computeItemStats, generateCostTrend, todayDateOnly } from './stats.js'
import { getRelationView, setParent, summarizePortfolio } from './relations.js'
import {
  normalizeExpenseInput,
  normalizeItemInput,
  type NormalizedExpenseInput,
  type NormalizedItemInput,
  ValidationError,
} from './validation.js'

const APP_PASSWORD = process.env.APP_PASSWORD
const SESSION_SECRET = process.env.SESSION_SECRET ?? process.env.API_TOKEN
const SESSION_TTL_SECONDS = Number.parseInt(process.env.SESSION_TTL_SECONDS ?? '2592000', 10)
const PORT = Number.parseInt(process.env.PORT ?? '8080', 10)
const DEFAULT_SECRETS = new Set([
  'change-this-token',
  'replace-with-a-long-random-token',
  'replace-with-a-login-password',
])

if (
  !APP_PASSWORD ||
  DEFAULT_SECRETS.has(APP_PASSWORD)
) {
  throw new Error('APP_PASSWORD is required and must not be the default value')
}

if (
  !SESSION_SECRET ||
  DEFAULT_SECRETS.has(SESSION_SECRET)
) {
  throw new Error('SESSION_SECRET or API_TOKEN is required and must not be the default value')
}

if (!Number.isFinite(SESSION_TTL_SECONDS) || SESSION_TTL_SECONDS <= 0) {
  throw new Error('SESSION_TTL_SECONDS must be a positive number')
}

const requiredAppPassword = APP_PASSWORD
const requiredSessionSecret = SESSION_SECRET

const app = new Hono()

app.use(
  '*',
  cors({
    origin: '*',
    allowHeaders: ['Authorization', 'Content-Type'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
)

app.get('/health', async c => {
  const result = await pool.query('SELECT 1 AS ok')
  return c.json({ ok: result.rows[0]?.ok === 1 })
})

app.post('/api/auth/login', async c => {
  const body = await readJson<{ password?: unknown }>(c)
  const password = typeof body.password === 'string' ? body.password : ''

  if (!safeEqual(password, requiredAppPassword)) {
    return c.json({ error: 'Invalid password' }, 401)
  }

  const session = createSessionToken()
  return c.json(session)
})

app.use('/api/*', async (c, next) => {
  const header = c.req.header('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!verifySessionToken(token)) {
    return c.json({ error: 'Unauthorized' }, 401)
  }
  await next()
})

app.get('/api/auth/session', c => {
  return c.json({ ok: true })
})

app.get('/api/items', async c => {
  const status = c.req.query('status')
  const search = c.req.query('search')?.trim()
  const params: unknown[] = []
  let where = 'i.deleted_at IS NULL'

  if (status) {
    params.push(status)
    where += ` AND i.status = $${params.length}`
  }

  if (search) {
    params.push(`%${search}%`)
    where += ` AND i.name ILIKE $${params.length}`
  }

  const result = await pool.query(
    itemSelectSql(where),
    params,
  )

  return c.json(result.rows.map(mapItem))
})

/**
 * Assets that could become children of `for`.
 *
 * Already-claimed assets are filtered out server-side: an asset that has a
 * parent cannot take another, and an asset that already has children cannot
 * become a child itself (one level only).
 */
/**
 * Assets that could become this asset's parent.
 *
 * A parent may already own children (that is the point), but it cannot itself
 * be a child — that would create a second level.
 */
app.get('/api/items/parent-candidates', async c => {
  // `for` is optional: the create form asks for a setup before the asset has
  // an id yet, and at that point there is nothing to exclude.
  const forId = c.req.query('for')?.trim()
  const search = c.req.query('search')?.trim()

  const params: unknown[] = []
  let where = `i.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM asset_relations r
      WHERE r.child_item_id = i.id AND r.detached_at IS NULL
    )`

  if (forId) {
    params.push(forId)
    where += ` AND i.id <> $1`
  }

  if (search) {
    params.push(`%${search}%`)
    where += ` AND i.name ILIKE $${params.length}`
  }

  const result = await pool.query(`${itemSelectSql(where)} LIMIT 50`, params)
  return c.json(result.rows.map(mapItem))
})

app.get('/api/items/linkable', async c => {
  const forId = c.req.query('for')
  const search = c.req.query('search')?.trim()
  if (!forId) throw new ValidationError(['Query parameter "for" is required'])

  const params: unknown[] = [forId]
  let where = `i.deleted_at IS NULL
    AND i.id <> $1
    AND NOT EXISTS (
      SELECT 1 FROM asset_relations r
      WHERE r.child_item_id = i.id AND r.detached_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM asset_relations r
      WHERE r.parent_item_id = i.id AND r.detached_at IS NULL
    )`

  if (search) {
    params.push(`%${search}%`)
    where += ` AND i.name ILIKE $${params.length}`
  }

  const result = await pool.query(`${itemSelectSql(where)} LIMIT 50`, params)
  return c.json(result.rows.map(mapItem))
})

app.get('/api/items/:id', async c => {
  const item = await findItem(c.req.param('id'))
  if (!item) return c.json({ error: 'Item not found' }, 404)
  const expenses = await listExpenses(item.id)
  return c.json(computeItemStats({ ...item, expenses }))
})

app.post('/api/items', async c => {
  const body = await readJson<ItemInput>(c)
  const input = normalizeItemInput(body)
  const item = await insertItem(input)
  return c.json(item, 201)
})

app.put('/api/items/:id', async c => {
  const existing = await findItem(c.req.param('id'))
  if (!existing) return c.json({ error: 'Item not found' }, 404)

  const body = await readJson<ItemInput>(c)
  const input = normalizeItemInput(body, existing)
  const item = await updateItem(existing.id, input)
  return c.json(item)
})

app.delete('/api/items/:id', async c => {
  const result = await pool.query(
    `UPDATE items
     SET deleted_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL`,
    [c.req.param('id')],
  )

  if (result.rowCount === 0) return c.json({ error: 'Item not found' }, 404)
  return c.body(null, 204)
})

app.get('/api/items/:id/expenses', async c => {
  const item = await findItem(c.req.param('id'))
  if (!item) return c.json({ error: 'Item not found' }, 404)
  return c.json(await listExpenses(item.id))
})

app.post('/api/items/:id/expenses', async c => {
  const item = await findItem(c.req.param('id'))
  if (!item) return c.json({ error: 'Item not found' }, 404)

  const body = await readJson<ExpenseInput>(c)
  const input = normalizeExpenseInput(body)
  if (input.expense_date < item.purchase_date) {
    throw new ValidationError(['expense_date cannot be before purchase_date'])
  }
  const expense = await insertExpense(item.id, input)
  return c.json(expense, 201)
})

app.delete('/api/items/:id/expenses/:expenseId', async c => {
  const item = await findItem(c.req.param('id'))
  if (!item) return c.json({ error: 'Item not found' }, 404)

  const result = await pool.query(
    `DELETE FROM item_expenses
     WHERE id = $1 AND item_id = $2`,
    [c.req.param('expenseId'), item.id],
  )

  if (result.rowCount === 0) return c.json({ error: 'Expense not found' }, 404)
  return c.body(null, 204)
})

app.patch('/api/items/:id/retire', async c => {
  const existing = await findItem(c.req.param('id'))
  if (!existing) return c.json({ error: 'Item not found' }, 404)

  const body = await readJson<ItemInput>(c)
  const input = normalizeItemInput(
    {
      ...existing,
      status: 'retired',
      retired_at: body.retired_at ?? todayDateOnly(),
    },
    existing,
  )
  const item = await updateItem(existing.id, input)
  return c.json(item)
})

app.patch('/api/items/:id/sell', async c => {
  const existing = await findItem(c.req.param('id'))
  if (!existing) return c.json({ error: 'Item not found' }, 404)

  const body = await readJson<ItemInput>(c)
  const input = normalizeItemInput(
    {
      ...existing,
      status: 'sold',
      sold_at: body.sold_at ?? todayDateOnly(),
      sold_price: body.sold_price,
    },
    existing,
  )
  const item = await updateItem(existing.id, input)
  return c.json(item)
})

/**
 * Every active parent/child group in one payload, for the dashboard.
 *
 * Returns one entry per parent that still exists, with the setup totals already
 * computed server-side so the client never has to sum member ledgers itself —
 * and can never accidentally add up per-member daily costs.
 *
 * Children of a deleted parent are simply absent here; the client falls back to
 * rendering them as independent cards.
 */
app.get('/api/relations', async c => {
  const relationRows = await pool.query<{ parent_item_id: string; child_item_id: string }>(
    `SELECT parent_item_id, child_item_id
     FROM asset_relations
     WHERE detached_at IS NULL
     ORDER BY created_at ASC`,
  )

  if (relationRows.rows.length === 0) return c.json({ groups: [] })

  // One read of the item table: the dashboard payload is small (tens of rows)
  // and this keeps the aggregate in step with computeItemStats.
  const itemsResult = await pool.query(itemSelectSql('i.deleted_at IS NULL'))
  const statsById = new Map(
    itemsResult.rows.map(row => {
      const mapped = mapItem(row)
      return [mapped.id, computeItemStats(mapped)] as const
    }),
  )

  const childrenByParent = new Map<string, string[]>()
  for (const row of relationRows.rows) {
    const list = childrenByParent.get(row.parent_item_id) ?? []
    list.push(row.child_item_id)
    childrenByParent.set(row.parent_item_id, list)
  }

  const groups = []
  for (const [parentId, childIds] of childrenByParent) {
    const parent = statsById.get(parentId)
    // A deleted parent takes its group with it; the children stay independent.
    if (!parent) continue

    const members = [
      parent,
      ...childIds
        .map(id => statsById.get(id))
        .filter((member): member is NonNullable<typeof member> => Boolean(member)),
    ]

    groups.push({
      parent_id: parentId,
      child_ids: childIds.filter(id => statsById.has(id)),
      summary: summarizePortfolio(members),
    })
  }

  return c.json({ groups })
})

/**
 * The parent, the children, and the whole setup this asset belongs to.
 *
 * `portfolio` is always resolved from the root of the tree, so opening the lens
 * and opening the camera body report the same aggregates. Aggregates are
 * derived from each member's own stats — nothing is stored on the relation.
 */
app.get('/api/items/:id/relations', async c => {
  const item = await findItem(c.req.param('id'))
  if (!item) return c.json({ error: 'Item not found' }, 404)

  const view = await getRelationView(item.id)

  // Walk to the root: if this asset is a child, its setup is the parent's.
  const rootId = view.parent_id ?? item.id
  const root = rootId === item.id ? item : await findItem(rootId)
  if (!root) return c.json({ error: 'Parent asset not found' }, 404)

  const rootView = rootId === item.id ? view : await getRelationView(rootId)
  const memberIds = [root.id, ...rootView.child_ids]
  const memberResult = await pool.query(
    itemSelectSql('i.id = ANY($1::uuid[]) AND i.deleted_at IS NULL'),
    [memberIds],
  )
  const memberById = new Map(memberResult.rows.map(row => {
    const mapped = mapItem(row)
    return [mapped.id, computeItemStats(mapped)] as const
  }))

  const members = memberIds
    .map(id => memberById.get(id))
    .filter((member): member is NonNullable<typeof member> => Boolean(member))

  const children = view.child_ids
    .map(id => memberById.get(id))
    .filter((child): child is NonNullable<typeof child> => Boolean(child))

  const parent = view.parent_id ? memberById.get(view.parent_id) ?? null : null

  return c.json({
    parent,
    children,
    portfolio: {
      root_id: root.id,
      members,
      summary: summarizePortfolio(members),
    },
  })
})

/**
 * Link, transfer or unlink this asset's parent in one atomic operation.
 * Body: { parent_id: string | null }.
 */
app.put('/api/items/:id/parent', async c => {
  const body = await readJson<{ parent_id?: string | null }>(c)
  const parentId = body.parent_id ?? null

  if (parentId !== null && typeof parentId !== 'string') {
    throw new ValidationError(['parent_id must be a string or null'])
  }

  await setParent(c.req.param('id'), parentId)
  return c.body(null, 204)
})

app.get('/api/stats/dashboard', async c => {
  const result = await pool.query(
    itemSelectSql('i.deleted_at IS NULL'),
  )
  const items = result.rows.map(mapItem)
  const withStats = items.map(computeItemStats)
  const active = withStats.filter(item => item.status === 'active')

  return c.json({
    total_items: items.length,
    active_count: active.length,
    retired_count: items.filter(item => item.status === 'retired').length,
    sold_count: items.filter(item => item.status === 'sold').length,
    total_invested: items.reduce(
      (sum, item) => sum + item.purchase_price + (item.expense_total ?? 0),
      0,
    ),
    total_expenses: items.reduce((sum, item) => sum + (item.expense_total ?? 0), 0),
    avg_daily_cost: active.length
      ? active.reduce((sum, item) => sum + item.daily_cost, 0) / active.length
      : 0,
    items: withStats,
  })
})

app.get('/api/stats/cost-trend/:id', async c => {
  const item = await findItem(c.req.param('id'))
  if (!item) return c.json({ error: 'Item not found' }, 404)

  const futureDays = Number.parseInt(c.req.query('future_days') ?? '365', 10)
  const maxPoints = Number.parseInt(c.req.query('max_points') ?? '120', 10)

  return c.json(generateCostTrend(item, futureDays, maxPoints))
})

app.post('/api/ocr/parse', async c => {
  const body = await c.req.parseBody()
  const image = body.image
  if (!isUploadedImage(image)) {
    throw new ValidationError(['Field "image" is required'])
  }

  try {
    return c.json(await parseOrderImage(image))
  } catch (error) {
    if (error instanceof ValidationError) throw error
    console.error(error)
    return c.json({ error: 'OCR failed', detail: errorMessage(error) }, 503)
  }
})

app.post('/api/fx/convert', handleFxConvert)
app.post('/api/fx/mastercard/convert', handleFxConvert)

async function handleFxConvert(c: Context) {
  const body = await readJson<FxConversionInput>(c)
  const input = normalizeFxInput(body)

  try {
    return c.json(await convertFx(input))
  } catch (error) {
    return c.json(
      { error: 'FX conversion failed', detail: errorMessage(error) },
      502,
    )
  }
}

app.onError((error, c) => {
  if (error instanceof ValidationError) {
    return c.json({ error: 'Validation failed', issues: error.issues }, 400)
  }

  if (error instanceof HTTPException) {
    return error.getResponse()
  }

  console.error(error)
  return c.json({ error: 'Internal server error' }, 500)
})

await runMigrations()

void warmOcrWorker()
  .then(() => {
    console.log('OCR worker ready')
  })
  .catch(error => {
    console.error('OCR worker failed to warm up', error)
  })

serve({ fetch: app.fetch, port: PORT }, info => {
  console.log(`Mileage API listening on http://localhost:${info.port}`)
})

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

function shutdown() {
  shutdownOcrWorker()
  process.exit(0)
}

async function readJson<T>(c: Context): Promise<T> {
  try {
    return await c.req.json<T>()
  } catch {
    throw new ValidationError(['Request body must be valid JSON'])
  }
}

function createSessionToken() {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  const payload = Buffer.from(
    JSON.stringify({
      iat: Math.floor(Date.now() / 1000),
      exp: expiresAt,
    }),
  ).toString('base64url')
  const signature = signPayload(payload)

  return {
    token: `${payload}.${signature}`,
    expires_at: new Date(expiresAt * 1000).toISOString(),
  }
}

function verifySessionToken(token: string) {
  const [payload, signature, rest] = token.split('.')
  if (!payload || !signature || rest) return false

  const expectedSignature = signPayload(payload)
  if (!safeEqual(signature, expectedSignature)) return false

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: unknown
    }
    return typeof data.exp === 'number' && data.exp > Math.floor(Date.now() / 1000)
  } catch {
    return false
  }
}

function signPayload(payload: string) {
  return createHmac('sha256', requiredSessionSecret).update(payload).digest('base64url')
}

function safeEqual(a: string, b: string) {
  const aBuffer = Buffer.from(a)
  const bBuffer = Buffer.from(b)
  if (aBuffer.length !== bBuffer.length) return false
  return timingSafeEqual(aBuffer, bBuffer)
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown OCR error'
}

async function findItem(id: string) {
  const result = await pool.query(
    itemSelectSql('i.id = $1 AND i.deleted_at IS NULL'),
    [id],
  )
  return result.rows[0] ? mapItem(result.rows[0]) : null
}

function itemSelectSql(where: string) {
  return `SELECT i.*, COALESCE(expenses.expense_total, 0) AS expense_total
          FROM items i
          LEFT JOIN (
            SELECT item_id, SUM(amount) AS expense_total
            FROM item_expenses
            WHERE counts_in_cost = true
            GROUP BY item_id
          ) expenses ON expenses.item_id = i.id
          WHERE ${where}
          ORDER BY i.purchase_date DESC, i.created_at DESC`
}

async function insertItem(input: NormalizedItemInput) {
  const result = await pool.query(
    `INSERT INTO items (
       name,
       category,
       purchase_price,
       purchase_currency,
       purchase_original_amount,
       fx_rate,
       fx_rate_date,
       fx_bank_fee,
       fx_source,
       purchase_date,
       expected_years,
       residual_value,
       salvage_profile,
       annual_depreciation_rate,
       purchase_channel,
       status,
       retired_at,
       sold_at,
       sold_price,
       notes,
       image_url,
       -- Same rule migration 006 used to backfill existing rows, applied to new
       -- ones. Without this every new asset keeps the column default 'unknown',
       -- which resolveValue() treats as "no estimate" and reports the full
       -- purchase price as lost on day one.
       valuation_mode
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
     RETURNING *`,
    [...inputValues(input), valuationModeFor(input)],
  )
  return mapItem(result.rows[0])
}

async function listExpenses(itemId: string) {
  const result = await pool.query(
    `SELECT *
     FROM item_expenses
     WHERE item_id = $1
     ORDER BY expense_date DESC, created_at DESC`,
    [itemId],
  )
  return result.rows.map(mapExpense)
}

async function insertExpense(itemId: string, input: NormalizedExpenseInput) {
  const result = await pool.query(
    `INSERT INTO item_expenses (
       item_id,
       type,
       amount,
       expense_date,
       description,
       counts_in_cost
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      itemId,
      input.type,
      input.amount,
      input.expense_date,
      input.description,
      input.counts_in_cost,
    ],
  )
  return mapExpense(result.rows[0])
}

async function updateItem(id: string, input: NormalizedItemInput) {
  const result = await pool.query(
    `UPDATE items
     SET
       name = $2,
       category = $3,
       purchase_price = $4,
       purchase_currency = $5,
       purchase_original_amount = $6,
       fx_rate = $7,
       fx_rate_date = $8,
       fx_bank_fee = $9,
       fx_source = $10,
       purchase_date = $11,
       expected_years = $12,
       residual_value = $13,
       salvage_profile = $14,
       annual_depreciation_rate = $15,
       purchase_channel = $16,
       status = $17,
       retired_at = $18,
       sold_at = $19,
       sold_price = $20,
       notes = $21,
       image_url = $22,
       -- Keep the valuation mode in step with the data it describes: an
       -- explicit residual means manual, an electronic item without one falls
       -- back to the depreciation curve.
       valuation_mode = $23
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id, ...inputValues(input), valuationModeFor(input)],
  )
  return mapItem(result.rows[0])
}

/**
 * Which valuation rule applies to an item, mirroring the logic in
 * resolveValue(): an explicit residual means manual, an electronic item with
 * none falls back to the depreciation curve, everything else stays unknown.
 */
function valuationModeFor(input: NormalizedItemInput): string {
  if (input.residual_value != null) return 'manual'
  return input.category === 'electronics' ? 'depreciation' : 'unknown'
}

function inputValues(input: NormalizedItemInput) {
  return [
    input.name,
    input.category,
    input.purchase_price,
    input.purchase_currency,
    input.purchase_original_amount,
    input.fx_rate,
    input.fx_rate_date,
    input.fx_bank_fee,
    input.fx_source,
    input.purchase_date,
    input.expected_years,
    input.residual_value,
    input.salvage_profile,
    input.annual_depreciation_rate,
    input.purchase_channel,
    input.status,
    input.retired_at,
    input.sold_at,
    input.sold_price,
    input.notes,
    input.image_url,
  ]
}
