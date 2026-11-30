import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'

// A dedicated database is required. Every test run uses a disposable schema.
test('PostgreSQL link deletion, rollback, legacy repair and concurrency', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  const connectionString = process.env.TEST_DATABASE_URL!
  const admin = new pg.Pool({ connectionString })
  const schema = `mileage_test_${randomUUID().replaceAll('-', '')}`
  await admin.query(`CREATE SCHEMA ${schema}`)
  const scoped = new URL(connectionString)
  scoped.searchParams.set('options', `-c search_path=${schema},public`)
  process.env.DATABASE_URL = scoped.toString()
  const { pool, mapItem } = await import('../src/db.js')
  const { deleteItem, getRelationView, setParent } = await import('../src/relations.js')
  t.after(async () => {
    await pool.end()
    try { await admin.query(`DROP SCHEMA ${schema} CASCADE`) }
    finally { await admin.end() }
  })

  const migrations = new URL('../migrations/', import.meta.url)
  for (const file of (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort()) {
    await pool.query(await readFile(new URL(file, migrations), 'utf8'))
  }
  async function asset(name: string) {
    const result = await pool.query(
      `INSERT INTO items (name, category, purchase_price, purchase_date, residual_value)
       VALUES ($1, 'electronics', 1000, '2025-01-01', 100) RETURNING id`, [name],
    )
    return result.rows[0].id as string
  }
  async function ledger(id: string) {
    return (await pool.query(
      'SELECT purchase_price, residual_value, status, sold_price, deleted_at FROM items WHERE id = $1', [id],
    )).rows[0]
  }

  await t.test('calendar dates survive database reads in non-UTC timezones', async () => {
    const previousTimezone = process.env.TZ
    process.env.TZ = 'Asia/Singapore'
    try {
      const id = await asset('date-fixture')
      await pool.query("UPDATE items SET status = 'retired', retired_at = '2026-01-01' WHERE id = $1", [id])
      const row = (await pool.query('SELECT * FROM items WHERE id = $1', [id])).rows[0]
      assert.equal(mapItem(row).purchase_date, '2025-01-01')
      assert.equal(mapItem(row).retired_at, '2026-01-01')
    } finally {
      if (previousTimezone == null) delete process.env.TZ
      else process.env.TZ = previousTimezone
    }
  })

  await t.test('deleting a parent frees its child, keeps its ledger and retains history', async () => {
    const parent = await asset('parent'), child = await asset('child'), next = await asset('next')
    await setParent(child, parent)
    const before = await ledger(child)
    assert.equal(await deleteItem(parent), true)
    assert.deepEqual(await ledger(child), before)
    assert.deepEqual(await getRelationView(child), { parent_id: null, child_ids: [] })
    const history = await pool.query('SELECT detached_at FROM asset_relations WHERE child_item_id = $1', [child])
    assert.equal(history.rowCount, 1)
    assert.ok(history.rows[0].detached_at)
    await setParent(child, next)
    assert.equal((await getRelationView(child)).parent_id, next)
    assert.equal(await deleteItem(parent), false)
    await deleteItem(child)
    assert.deepEqual(await getRelationView(next), { parent_id: null, child_ids: [] })
    assert.equal((await ledger(next)).deleted_at, null)
  })

  await t.test('a failed deletion rolls back the link detachment', async () => {
    const parent = await asset('fail-delete'), child = await asset('rollback-child')
    await setParent(child, parent)
    await pool.query(`CREATE FUNCTION reject_test_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.name = 'fail-delete' AND NEW.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'simulated deletion failure'; END IF; RETURN NEW; END $$`)
    await pool.query(`CREATE TRIGGER reject_test_deletion BEFORE UPDATE ON items
      FOR EACH ROW EXECUTE FUNCTION reject_test_deletion()`)
    await assert.rejects(deleteItem(parent), /simulated deletion failure/)
    assert.equal((await ledger(parent)).deleted_at, null)
    assert.equal((await getRelationView(child)).parent_id, parent)
    await pool.query('DROP TRIGGER reject_test_deletion ON items')
  })

  await t.test('legacy orphan repair is idempotent and relation reads ignore deleted endpoints', async () => {
    const parent = await asset('legacy-parent'), child = await asset('legacy-child')
    await setParent(child, parent)
    await pool.query('UPDATE items SET deleted_at = NOW() WHERE id = $1', [parent])
    assert.deepEqual(await getRelationView(child), { parent_id: null, child_ids: [] })
    const repair = await readFile(new URL('008_detach_deleted_assets.sql', migrations), 'utf8')
    await pool.query(repair)
    const first = await pool.query('SELECT detached_at FROM asset_relations WHERE child_item_id = $1', [child])
    await pool.query(repair)
    const second = await pool.query('SELECT detached_at FROM asset_relations WHERE child_item_id = $1', [child])
    assert.ok(first.rows[0].detached_at)
    assert.deepEqual(second.rows, first.rows)
    assert.equal((await ledger(child)).deleted_at, null)
  })

  await t.test('concurrent linking and deletion leave no active link to a deleted parent', async () => {
    const parent = await asset('concurrent-parent'), child = await asset('concurrent-child')
    const outcomes = await Promise.allSettled([setParent(child, parent), deleteItem(parent)])
    assert.equal(outcomes[1].status, 'fulfilled')
    assert.deepEqual(await getRelationView(child), { parent_id: null, child_ids: [] })
    assert.equal((await pool.query(
      'SELECT id FROM asset_relations WHERE parent_item_id = $1 AND detached_at IS NULL', [parent],
    )).rowCount, 0)
    assert.equal((await ledger(child)).deleted_at, null)
  })
})
