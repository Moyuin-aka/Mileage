"""Verify a real SW install and its cached current CSS/JS (no API fixtures)."""
import argparse
import json
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:4179')
args = parser.parse_args()
with sync_playwright() as p:
    for engine in ['webkit', 'chromium']:
        browser = getattr(p, engine).launch()
        context = browser.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
        # A browser-only third-party module fixture models CDN-injected analytics.
        # It must not enter the application's release key or precache assertions.
        context.route('https://cdn.example.test/**', lambda route: route.fulfill(content_type='application/javascript', body=''))
        context.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('script');s.type='module';s.src='https://cdn.example.test/layout-verification.js';document.head.appendChild(s)},{once:true})")
        page = context.new_page()
        page.goto(args.url)
        page.locator('input[type=password]').wait_for()
        page.wait_for_function("navigator.serviceWorker?.controller || navigator.serviceWorker?.getRegistration().then(r => !!r?.active)")
        result = page.evaluate("""async () => {
          const r=await navigator.serviceWorker.ready;
          const assets=[...document.querySelectorAll('script[type=module][src],link[rel=stylesheet][href]')].map(e=>e.src||e.href).filter(u=>new URL(u).origin===location.origin && new URL(u).pathname.startsWith('/assets/'));
          const cache=await caches.open((await caches.keys()).find(k=>k.includes('precache')));
          return {worker:r.active.scriptURL,assets,cached:await Promise.all(assets.map(async u=>!!await cache.match(u))),height:document.querySelector('input[type=password]').getBoundingClientRect().height};
        }""")
        print(engine,json.dumps(result),flush=True)
        assert 'assets' in parse_qs(urlsplit(result['worker']).query), 'SW URL must vary with the actual hashed entry assets'
        assert parse_qs(urlsplit(result['worker']).query)['assets']==['|'.join(sorted(result['assets']))], 'third-party injected scripts must not influence app worker revisions'
        assert all(result['cached']), 'current entry CSS/JS missing from actual precache'
        assert result['height']==44, 'freshly installed PWA did not render the mobile form fix'
        page.reload()
        page.locator('input[type=password]').wait_for()
        assert page.locator('input[type=password]').evaluate('e=>e.getBoundingClientRect().height')==44
        context.close()
        browser.close()
