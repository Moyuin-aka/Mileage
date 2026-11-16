import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('PWA update entrypoints are revalidated instead of cached for an hour', async () => {
  const config = await readFile('nginx.conf', 'utf8')
  assert.match(config, /location\s+~\s+\^\/\(index\\\.html\|sw\\\.js\|registerSW\\\.js\)\$/)
  assert.match(config, /add_header\s+Cache-Control\s+"no-store, no-cache, must-revalidate"\s+always;/)
})
