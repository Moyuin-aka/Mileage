import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const storage = new Map()
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, removeItem: k => storage.delete(k) }
let logouts = 0
globalThis.window = { dispatchEvent: () => { logouts++ } }
const bundled = await build({ entryPoints: ['src/lib/api.ts'], bundle: true, write: false, format: 'esm', define: { 'import.meta.env': '{}' } })
const { api } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)
const file = size => new File([new Uint8Array(size)], 'test.png', { type: 'image/png' })
let calls = 0
function response(status, body, type = 'text/html') {
  globalThis.fetch = async () => { calls++; return new Response(body, { status, headers: { 'Content-Type': type } }) }
}

test('HTML 413 becomes actionable Chinese text, never HTML or Cloudflare script', async () => {
  response(413, '<html><h1>413 Request Entity Too Large</h1><script>cloudflare-secret</script></html>')
  await assert.rejects(api.parseOcr(file(1)), e => /8\s*MiB/.test(e.message) && !/html|script|cloudflare/i.test(e.message))
})
test('JSON validation issues remain useful', async () => {
  response(400, JSON.stringify({ error: 'Validation failed', issues: ['Field image is required'] }), 'application/json')
  await assert.rejects(api.parseOcr(file(1)), /Field image is required/)
})
test('empty 502 has a friendly fallback', async () => {
  response(502, '')
  await assert.rejects(api.parseOcr(file(1)), e => e.message.length > 10 && !/html/i.test(e.message))
})
test('HTML 500 is never displayed', async () => {
  response(500, '<html><script>private-stack</script></html>')
  await assert.rejects(api.parseOcr(file(1)), e => !/html|script|private-stack/i.test(e.message))
})
test('401 still clears the session and emits logout', async () => {
  storage.set('mileage.session_token', 'test-token'); const before = logouts
  response(401, JSON.stringify({ error: 'Unauthorized' }), 'application/json')
  await assert.rejects(api.getSession(), /401/)
  assert.equal(storage.has('mileage.session_token'), false); assert.equal(logouts, before + 1)
})
test('8 MiB is accepted and multipart Content-Type is left to the browser', async () => {
  globalThis.fetch = async (_url, init) => {
    assert.equal(init.body.get('image').size, 8388608)
    assert.equal(init.headers['Content-Type'], undefined)
    return Response.json({ fields: {} })
  }
  assert.deepEqual(await api.parseOcr(file(8388608)), { fields: {} })
})
test('8 MiB plus one byte is rejected before fetching, in both languages', async () => {
  for (const lang of ['zh', 'en']) {
    storage.set('mileage_lang', lang); response(200, '{}', 'application/json'); const before = calls
    await assert.rejects(api.parseOcr(file(8388609)), /8\s*MiB/)
    assert.equal(calls, before)
  }
  storage.delete('mileage_lang')
})
test('proxy has finite multipart headroom and JSON 413', async () => {
  const config = await readFile('nginx.conf', 'utf8')
  assert.match(config, /client_max_body_size\s+9m;/)
  assert.match(config, /error_page\s+413/)
  assert.match(config, /application\/json/)
})
