# Main-compatible mobile form fix

This branch starts from main v0.5.3 (`1ec4034`) and ports only the shared form
geometry fix. It does **not** replace main's UI with the older deployed frontend,
change OCR upload handling, touch backend/database/CI, or deploy main.
Production's separately preserved source is on `fix/mobile-form-layout-20261116`.

Changes: bounded border-box widths, 44px/16px mobile single-line controls,
40px/14px desktop controls, explicit native-date/WebKit containment, wrapped OCR
text and bounded fields. Main's dynamic multi-currency prefix padding and
light/dark color tokens are retained.

## Verified

- `npm ci && npm run build` passes (TypeScript + Vite).
- Playwright 1.65.2, WebKit 27.2 and Chromium 159.0.8154.6.
- 320/375/390/430/1024 x 844, Chinese and English, light and dark.
- 300 scenario checks per theme / 600 total. Add, OCR, long OCR values,
  OCR application, edit active/sold/retired, login, and seven foreign-currency
  input layouts (USD/HKD/JPY/EUR/GBP/TWD/MOP). Prefixes and fee suffixes fit;
  no horizontal overflow, native date editing remains functional.
- Baseline main fails 296 of the same 300 dark-theme checks before the fix.
- Browser-only API fixtures; no real purchases or OCR requests are created.
- This checks desktop-hosted WebKit, not a physical iPhone Safari picker.
  Production branch separately covers its expense/retire/sell dialogs.

```
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 4181
uv run --with playwright==1.65.2 python -m playwright install webkit chromium
uv run --with playwright==1.65.2 python tests/mobile-form-layout.py --theme dark
uv run --with playwright==1.65.2 python tests/mobile-form-layout.py --theme light
```

Screenshots and measurements default outside Git. Existing dependency advisories
and the bundle-size/Browserslist warnings are not changed by this fix.
