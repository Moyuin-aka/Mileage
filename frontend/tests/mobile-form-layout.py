"""Real-engine layout regression; browser-only fixtures, never production writes.
Run a Vite dev/preview server, then:
  uv run --with playwright==1.65.2 python tests/mobile-form-layout.py
  (install engines first: uv run --with playwright==1.65.2 python -m playwright install webkit chromium)
Artifacts default outside the repository. This tests WebKit, not physical iOS Safari.
"""
import argparse
import base64
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:4181')
parser.add_argument('--theme', choices=['light', 'dark'], default='dark')
parser.add_argument('--out', default=str(Path.home() / '.hermes/cache/scratch/mileage-mobile-20261116/main-evidence'))
args = parser.parse_args()
output = Path(args.out)
output.mkdir(parents=True, exist_ok=True)
ITEM = dict(id='layout-fixture', name='UI fixture / 示例商品', category='electronics',
            purchase_price=1234.56, purchase_date='2026-01-11', residual_value=100,
            expected_years=3, purchase_channel='Example store / 示例商店', status='active',
            notes='UI fixture only — not a purchase', expenses=[], expense_total=0,
            created_at='2026-01-11', updated_at='2026-01-11')
FIELDS = dict(name='UI fixture 示例商品', category='other', purchase_price=1234.56,
              purchase_date='2026-01-11', purchase_channel='Example store 示例商店')
OCR = dict(fields=FIELDS, candidates={k: [dict(value=v, confidence=.99, source='UI fixture')]
           for k, v in FIELDS.items() if k != 'category'},
           raw_text='UI fixture only', lines=[dict(text='UI fixture ' + 'X' * 200, score=.99)])
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9WQAAAAASUVORK5CYII=')
MEASURE = """root => {
 const controls = [...root.querySelectorAll('input:not([type=file]):not([type=checkbox]),button[role=combobox],textarea')]
   .filter(e => e.getBoundingClientRect().width > 0);
 return {pageWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
 rootWidth: root.clientWidth, rootScroll: root.scrollWidth,
 controls: controls.map(e => {
   const r=e.getBoundingClientRect(), p=e.parentElement.getBoundingClientRect(), s=getComputedStyle(e);
   return {type:e.type||e.tagName, id:e.id, x:r.x, right:r.right, width:r.width, height:r.height,
     parentX:p.x,parentRight:p.right,parentWidth:p.width, box:s.boxSizing,minWidth:s.minWidth,
     paddingLeft:parseFloat(s.paddingLeft),paddingRight:parseFloat(s.paddingRight),fontSize:s.fontSize,
     appearance:s.appearance,maxWidth:s.maxWidth,hasPrefix:!!e.parentElement.querySelector('span.absolute.left-3')};
 })};
}"""
records = []
failures = []
requests = []

def check(page, name, engine, width, lang):
    page.wait_for_timeout(320)
    root = page.locator('[role=dialog]') if page.locator('[role=dialog]').count() else page.locator('body')
    root.evaluate("async root => { await Promise.all(root.getAnimations({subtree:true}).filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }")
    data = root.evaluate(MEASURE)
    row = dict(engine=engine,width=width,lang=lang,theme=args.theme,scenario=name,**data)
    records.append(row)
    errors=[]
    if data['scrollWidth'] > data['pageWidth'] + 1: errors.append('page horizontal overflow')
    if data['rootScroll'] > data['rootWidth'] + 1: errors.append('dialog/body horizontal overflow')
    for c in data['controls']:
        if c['right'] > width + 1 or c['x'] < -1: errors.append(f"{c['type']} outside viewport")
        if abs(c['width']-c['parentWidth']) > 2: errors.append(f"{c['type']} does not fit its field: {c['width']}/{c['parentWidth']}")
        expected_height = 40 if width >= 640 else 44
        if c['type'] != 'textarea' and abs(c['height']-expected_height)>1: errors.append(f"{c['type']} height {c['height']} != {expected_height}")
        if c['box'] != 'border-box': errors.append(f"{c['type']} not border-box")
        if c['type']=='date' and (c['appearance']!='none' or c['minWidth']!='0px' or c['maxWidth']!='100%'):
            errors.append('native date lacks explicit intrinsic-size containment')
        if c['hasPrefix'] and c['paddingLeft'] < 28: errors.append('currency prefix overlaps input text')
    if errors: failures.append(dict(engine=engine,width=width,lang=lang,scenario=name,errors=errors))
    if engine=='webkit' and width==390 and lang=='zh' and name in ['add','ocr','expense']:
        page.screenshot(path=str(output / f'{engine}-{width}-{name}.png'), full_page=True)
    return data

with sync_playwright() as p:
    for engine in ['webkit','chromium']:
        browser=getattr(p,engine).launch()
        print(engine, browser.version, flush=True)
        for width in [320,375,390,430,1024]:
            for lang in ['zh','en']:
                context=browser.new_context(viewport=dict(width=width,height=844), is_mobile=True,
                                            has_touch=True, device_scale_factor=2, locale='en-US', color_scheme=args.theme, service_workers='block')
                page=context.new_page()
                context.add_init_script(f"localStorage.setItem('mileage.session_token','browser-only-layout-fixture');localStorage.setItem('mileage_lang','{lang}');localStorage.setItem('mileage_theme','{args.theme}')")
                status=['active']
                def route_api(route):
                    req=route.request;path=urlsplit(req.url).path
                    requests.append(dict(engine=engine,width=width,method=req.method,path=path))
                    if path=='/api/ocr/parse' and req.method=='POST': route.fulfill(json=OCR)
                    elif path.startswith('/api/items/') and req.method=='GET': route.fulfill(json={**ITEM,'status':status[0]})
                    elif path=='/api/auth/session': route.fulfill(json={'ok':True})
                    else:
                        failures.append(dict(scenario='unexpected API call',method=req.method,path=path))
                        route.fulfill(status=500,json={'error':'Unexpected browser fixture request'})
                context.route('**/api/**',route_api)
                page.goto(args.url+'/add');page.locator('input[type=date]').first.wait_for()
                check(page,'add',engine,width,lang)
                page.locator('input[type=date]').fill('2026-02-12')
                assert page.locator('input[type=date]').input_value()=='2026-02-12'
                # Native date remains type=date and keyboard/picker interaction stays native.
                page.locator('input[type=date]').click()
                page.keyboard.press('Escape')
                for currency in ['USD','HKD','JPY','EUR','GBP','TWD','MOP']:
                    page.locator('main button[role=combobox]').nth(1).click()
                    page.get_by_role('option',name=currency,exact=True).click()
                    page.locator('#purchase-original-amount').fill('1234.56')
                    check(page,'fx-'+currency,engine,width,lang)
                page.locator('input[type=file]').set_input_files(dict(name='ui-fixture.png',mimeType='image/png',buffer=PNG))
                page.locator('[role=dialog] input[type=date]').wait_for()
                d=check(page,'ocr',engine,width,lang)
                page.locator('[role=dialog] button[role=combobox]').click()
                page.get_by_role('option').nth(3).click()
                page.locator('[role=dialog] input').first.fill('UI fixture 示例商品 ' + 'X' * 100)
                check(page,'ocr-long-values',engine,width,lang)
                # Candidate buttons remain small; multiline OCR text may wrap independently.
                assert page.locator('[role=dialog] input[type=date]').input_value()=='2026-01-11'
                dialog=page.locator('[role=dialog]')
                dialog.locator('button').filter(has_text='1234.56').click()
                dialog.locator('button').filter(has_text='应用' if lang=='zh' else 'Apply').click()
                assert page.locator('input[type=date]').input_value()=='2026-01-11'
                check(page,'ocr-applied',engine,width,lang)
                for state in ['active','sold','retired']:
                    status[0]=state
                    page.goto(args.url+'/edit/layout-fixture')
                    page.locator('input[type=date]').first.wait_for()
                    page.wait_for_function("document.querySelector('input')?.value.includes('UI fixture')")
                    check(page,'edit-'+state,engine,width,lang)
                # This main-based port tests its newer item/FX forms; production
                # branch independently covers detail expense/sell/retire dialogs.
                page.evaluate("localStorage.removeItem('mileage.session_token')")
                # add_init_script would restore the fixture on navigation; change it in the current document and trigger logout event.
                page.evaluate("window.dispatchEvent(new Event('mileage-auth:logout'))")
                page.locator('input[type=password]').wait_for()
                check(page,'login',engine,width,lang)
                context.close()
        browser.close()
(output/'measurements.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
(output/'requests.json').write_text(json.dumps(requests,indent=2))
(output/'failures.json').write_text(json.dumps(failures,ensure_ascii=False,indent=2))
print(json.dumps(dict(scenarios=len(records),failures=len(failures),evidence=str(output))))
for f in failures[:12]: print(json.dumps(f,ensure_ascii=False))
assert not failures, f'{len(failures)} layout failures; see {output}/failures.json'
