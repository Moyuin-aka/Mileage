# Frontend restoration regressions

Production must retain the **main** feature baseline, not just pass the narrow
mobile or OCR checks. The old production branch lacked `AssetGroupCard`, the
bulk relations call, relations detail/picker, themes and multi-currency forms.
This restoration builds on the main-compatible mobile fix, preserves those
features, and ports OCR/PWA hotfixes without replacing the runtime API base.

## Automated checks

```sh
npm ci
node --test tests/*.test.mjs
npx tsc --noEmit
VITE_USE_MOCK=false npm run build
npm run preview -- --host 127.0.0.1 --port 4183
# separate terminal; install real engines once if necessary
uv run --with playwright==1.65.2 python -m playwright install webkit chromium
uv run --with playwright==1.65.2 python tests/linked-assets.py
uv run --with playwright==1.65.2 python tests/mobile-form-layout.py --url http://127.0.0.1:4183 --theme dark
uv run --with playwright==1.65.2 python tests/mobile-form-layout.py --url http://127.0.0.1:4183 --theme light
uv run --with playwright==1.65.2 python tests/pwa-update.py --url http://127.0.0.1:4183
cd ../backend && npm ci && npm test && npm run typecheck
```

`linked-assets.py` uses browser-only sample responses and blocks every API write.
It checks group folding/expansion, canonical parent hero and API stock totals,
sold-child recovery, child search, relations detail and picker at 320/375/390/
430/1024px, Chinese/English and light/dark in WebKit and Chromium. Run with
`--url https://mileage.moyuin.top --quick` for a deployed fixture smoke test.
Its screenshots are sample assets, stored outside Git by default. The mobile
form test covers create/edit, native date, multi-currency prefix, OCR review
and apply, and login. `backend/test/dashboard-groups.test.ts` covers category,
parent sorting, sold/deleted parent fallback and exactly-once grouping.

The old deployment failed the group-toggle test (zero toggles) and did not
request `/api/relations`. Before the port, six OCR/PWA tests failed. The restored
picker also exposed its own 14px autofocus input; the browser test caught this
and now checks the corrected 16px mobile text.

## Separate production acceptance (read-only)

Fixtures do **not** prove production relationships or real OCR. Read the applied
migration ledger and relation counts without dumping asset rows. Compare
`GET /api/relations` summaries with each root's
`GET /api/items/:id/relations` **`portfolio.summary`**. Use a short-lived session
in memory to verify real group cards, child expansion and detail against those
responses, without recording private asset names/amounts or performing writes.
Exercise a valid >1MiB image through real public OCR, plus the 8MiB client/backend
boundary and 9MiB proxy JSON error. Verify activated SW scriptURL and entry
JS/CSS caches with service workers enabled separately from fixture tests.

Back up deployed source/dist and image, compare static manifests (including
icons), then replace **only** frontend with `--no-deps`. Read back API/DB
container IDs unchanged, public/private entry hashes, and exact pushed Forgejo
branch SHA. Do not merge, tag or modify production relations for verification.
Desktop WebKit coverage is not physical iPhone verification.
