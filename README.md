<div align="center">
  <img src="frontend/public/favicon.svg" alt="Mileage icon" width="84" height="84">
  <h1>Mileage</h1>
  <p><strong>Self-hosted asset cost tracker for real daily ownership cost.</strong></p>

  <p>
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg"></a>
    <img alt="Version" src="https://img.shields.io/badge/version-0.5.3-44cc7a.svg">
    <img alt="Docker" src="https://img.shields.io/badge/docker-GHCR-2496ED.svg?logo=docker&logoColor=white">
    <img alt="Self hosted" src="https://img.shields.io/badge/self--hosted-Docker%20Compose-111827.svg">
  </p>
  <p>
    <img alt="React" src="https://img.shields.io/badge/React-20232A.svg?logo=react&logoColor=61DAFB">
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6.svg?logo=typescript&logoColor=white">
    <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF.svg?logo=vite&logoColor=white">
    <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4.svg?logo=tailwindcss&logoColor=white">
    <img alt="Hono" src="https://img.shields.io/badge/Hono-E36002.svg?logo=hono&logoColor=white">
    <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1.svg?logo=postgresql&logoColor=white">
    <img alt="Tauri" src="https://img.shields.io/badge/Tauri-24C8DB.svg?logo=tauri&logoColor=white">
  </p>

  <img src="docs/page.png" alt="Mileage dashboard" width="100%">
</div>

[中文文档](README.zh.md)

## Deploy First

Mileage is distributed as pre-built Docker images and a release Compose file.
It is meant to run on your own server, NAS, VPS, or homelab box.

Requirements:

- Docker
- Docker Compose
- A stable URL or IP address you can open from your browser or client app

Create a directory and download the release files:

```bash
mkdir mileage && cd mileage
curl -fsSLO https://raw.githubusercontent.com/Moyuin-aka/Mileage/main/compose.release.yml
curl -fsSLO https://raw.githubusercontent.com/Moyuin-aka/Mileage/main/.env.example
cp .env.example .env
```

Edit `.env`:

```bash
APP_PASSWORD=your-login-password
API_TOKEN=a-long-random-secret
POSTGRES_PASSWORD=a-long-random-db-password
FRONTEND_PORT=8088
```

Generate secrets when needed:

```bash
openssl rand -hex 32
```

Start Mileage:

```bash
docker compose -f compose.release.yml up -d
```

`compose.release.yml` uses the GHCR images above by default. If the images are
not present locally, Docker Compose pulls them automatically. No local image
build is required.

The release compose file uses:

```text
ghcr.io/moyuin-aka/mileage-api
ghcr.io/moyuin-aka/mileage-frontend
```

Open:

```text
http://localhost:8088
```

On a remote machine, replace `localhost` with your server domain or IP, for example:

```text
https://mileage.example.com
http://192.168.1.10:8088
```

## Update

```bash
docker compose -f compose.release.yml pull && docker compose -f compose.release.yml up -d
```

Migrations run automatically when the API starts. Data lives in the `pgdata` Docker volume; back it up before upgrading.

Pin a release image if you do not want `latest`:

```bash
MILEAGE_API_IMAGE=ghcr.io/moyuin-aka/mileage-api:0.4.0
MILEAGE_FRONTEND_IMAGE=ghcr.io/moyuin-aka/mileage-frontend:0.4.0
```

Backup:

```bash
docker compose -f compose.release.yml exec db pg_dump -U mileage mileage > mileage-backup.sql
```

## Client Apps

The web app is the main interface. Release builds may also include macOS, Windows, and Android APK client packages.

Client apps do not contain a separate database. On the login screen, enter:

- Service URL: the Mileage web address you deployed, such as `https://mileage.example.com`
- Access password: the `APP_PASSWORD` from your `.env`

## How To Use

1. Add an item with purchase price, date, category, channel, notes, and optional residual value.
2. For foreign-currency purchases, use the built-in reference FX converter and bank-fee field.
3. Add later expenses such as repairs, batteries, accessories, warranty work, or maintenance.
4. Choose whether each expense counts toward total ownership cost.
5. Review daily cost, dynamic residual value, reference lines, and the cost curve.
6. Use the replacement calculator when considering an upgrade.
7. Retire or sell the item when it leaves active use.

## Features

- Asset tracking for electronics, appliances, furniture, vehicles, and other durable goods
- Daily cost, annualized cost, total investment, archive stats, and cost curves
- Later-expense tracking with per-expense cost inclusion
- Sold / retired / active lifecycle states
- OCR-assisted entry from order screenshots, receipts, or payment pages
- Reference FX conversion powered by Frankfurter
- Dynamic salvage value model with selectable depreciation profiles
- Two-year replacement cost comparison with explicit depreciation assumptions
- Old-device handling: sell for recovery, or keep as spare and include its future value loss
- Light / dark mode and English / Chinese UI
- Single-password self-hosted login
- Tauri client MVP for connecting to a remote Mileage service
- Linked assets: a camera body and its lens stay separate assets with separate ledgers, joined by a one-level parent/child link, with setup totals that never double count

## Linked Assets

Some purchases are one setup made of several sellable things: a camera body and a
lens, a desktop and its monitor. Recording the lens as an expense of the body
breaks down the moment you sell the lens — there is nowhere to put the money, and
the body's history gets rewritten.

Mileage models them as two assets joined by a link instead:

- Every asset keeps its own purchase price, expenses, residual value, sale record
  and lifecycle. Linking changes no financial figure on either side.
- The link is one level deep only: an asset with a parent cannot take children,
  and an asset with children cannot become one. Cycles are impossible.
- A child has at most one parent. Re-linking, unlinking and moving to another
  setup are one atomic operation, and detached links are kept as history.
- Selling, retiring or deleting the parent never touches its children. Selling a
  child records the proceeds on the child and leaves the parent untouched.
- Setup totals (invested, current value, recovered, net holding cost) are derived
  from each member's own ledger. Money from a sold member counts as recovered, not
  as current value. A combined daily cost is deliberately not shown — members have
  different holding periods, so dividing a summed cost by a single day count would
  mean nothing.

Existing "accessory" expenses are left exactly as they are; migrating them into
assets would risk double counting, so that stays a manual decision.


## Replacement Logic

Mileage separates three related ideas:

1. Historical daily cost

```text
Daily Cost = (Purchase Price + Included Expenses - Recovery Amount) / Days Owned
```

Sold items use the actual sale price as recovery. Unsold items use the residual value; if residual value is left blank, electronic devices can use the dynamic salvage model.

2. Dynamic salvage value

```text
V(t) = P * (1 - r) ^ (t / 365)
```

`P` is purchase price, `r` is annual depreciation rate, and `t` is days used. Profiles use 12%, 23%, or 38% annual depreciation, with 23% as the default. Profiles and custom rates are explicit choices; names and notes do not select them. There is no fixed currency floor. Manual residual values, including zero, take priority over estimates; sold assets use actual sale proceeds.

3. Replacement scenarios

The calculator compares value loss over the next two years for keeping or replacing a device. The old device depreciates from its current valuation; the new device has its own editable assumed annual depreciation rate. Keeping the old device as a spare includes its future value loss in the replacement scenario. Future repairs and other new expenses are excluded.

The daily-cost curve holds today's net cost constant to show amortization. It is neither a history of past valuations nor a forecast of future depreciation. Sold and retired assets stop accumulating holding days and their curves end at closure.

Replacement depends on actual needs and current condition. Mileage does not infer faults from note keywords or recommend replacement based on ownership duration, historical repair bills, or a flattening cost curve.

## Local Development

```bash
cp .env.example .env
cd frontend && npm install && npm run build && cd ..
docker compose up --build
```

Cost rules live in `backend/src/costs.ts`, a pure module shared directly by the API and frontend. Frontend builds require the full repository. Existing migrations are preserved; migration 008 only closes links to soft-deleted assets, retaining ledgers and relation history.

For local verification, run `npm run typecheck` and `npm test` in `backend`. Set `TEST_DATABASE_URL` to a dedicated test database to exercise PostgreSQL dates, deletion, rollback, legacy link repair, and concurrency in a disposable schema. CI includes these checks.

The browser regression script is `frontend/test/regression.py`; it creates and cleans up its own fixtures. Start an isolated API on port 18082 with test password `mileage-browser-test`, and the frontend with `VITE_API_BASE_URL=http://127.0.0.1:18082 npm run dev -- --port 5178`, then run from the repository root:

```bash
python3 -m venv /tmp/mileage-e2e
/tmp/mileage-e2e/bin/pip install -r frontend/test/requirements.txt
/tmp/mileage-e2e/bin/python -m playwright install chromium
/tmp/mileage-e2e/bin/python frontend/test/regression.py
```

Override test connections with `MILEAGE_WEB_URL`, `MILEAGE_API_URL`, and `MILEAGE_TEST_PASSWORD`. `MILEAGE_CHROMIUM_PATH` can point to an existing Chromium executable.

## License

Mileage is licensed under the [GNU Affero General Public License v3.0](LICENSE).
