"""Browser-only example assets; no production mutations or credentials.
Run with uv run --with playwright==1.65.2 python tests/linked-assets.py --url URL.
"""
import argparse,json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
p=argparse.ArgumentParser();p.add_argument('--url',default='http://127.0.0.1:4183');p.add_argument('--quick',action='store_true');p.add_argument('--out',default=str(Path.home()/'.hermes/cache/scratch/mileage-restore-20261117/groups'));args=p.parse_args()
out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
def item(id,name,**kw):
 return dict(id=id,name=name,category='electronics',purchase_price=6000,purchase_currency='CNY',fx_bank_fee=0,purchase_date='2026-01-01',residual_value=5000,valuation_mode='manual',status='active',expenses=[],expense_total=0,created_at='2026-01-01',updated_at='2026-01-01',days_owned=320,base_daily_cost=3.125,daily_cost=3.125,annual_cost=1140.625,total_cost=1000,is_overdue=False) | kw
P=item('fixture-parent','Example main / 示例主资产');C=item('fixture-child','Example Lens / 示例镜头',**{'category':'other','purchase_price':1400,'residual_value':800,'daily_cost':1.875})
S=item('fixture-sold','Example sold / 示例已售',**{'status':'sold','sold_price':900,'sold_at':'2026-10-01','purchase_price':1200,'residual_value':None})
U=item('fixture-single','Example standalone / 示例独立');X=item('fixture-candidate','Example candidate / 示例候选')
SUMMARY=dict(member_count=3,total_invested=8600,current_residual=5800,actual_recovered=900,net_holding_cost=1900,days_span=320,unknown_value_count=0)
GROUP=dict(parent_id=P['id'],child_ids=[C['id'],S['id']],summary=SUMMARY)
records=[]
def check(page,scenario,engine,width,lang,theme):
 page.locator('body').evaluate("async e=>{await Promise.all(e.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}")
 d=page.evaluate("""()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,controls:[...document.querySelectorAll('input:not([type=file]),textarea,[role=combobox]')].filter(e=>e.getBoundingClientRect().width).map(e=>({font:parseFloat(getComputedStyle(e).fontSize),right:e.getBoundingClientRect().right,left:e.getBoundingClientRect().left}))})""")
 assert d['scroll']<=d['width']+1,(scenario,d)
 for c in d['controls']:
  assert c['left']>=-1 and c['right']<=width+1,(scenario,c)
  if width<768: assert c['font']>=16,(scenario,c)
 records.append(dict(scenario=scenario,engine=engine,width=width,lang=lang,theme=theme))
with sync_playwright() as pw:
 for engine in (['chromium'] if args.quick else ['webkit','chromium']):
  browser=getattr(pw,engine).launch();print(engine,browser.version,flush=True)
  for width in ([390] if args.quick else [320,375,390,430,1024]):
   for lang in (['zh'] if args.quick else ['zh','en']):
    for theme in (['dark'] if args.quick else ['dark','light']):
     ctx=browser.new_context(viewport=dict(width=width,height=844),service_workers='block',color_scheme=theme)
     ctx.add_init_script(f"localStorage.setItem('mileage.session_token','browser-only-fixture');localStorage.setItem('mileage_lang','{lang}');localStorage.setItem('mileage_theme','{theme}')")
     requests=[]
     def api(route):
      req=route.request;path=urlsplit(req.url).path;requests.append(path)
      assert req.method=='GET', 'No browser fixture may write to any API'
      if path=='/api/auth/session':data={'ok':True}
      elif path=='/api/stats/dashboard':data=dict(total_items=4,active_count=3,retired_count=0,sold_count=1,total_invested=14600,total_expenses=0,avg_daily_cost=3.125,items=[P,C,S,U])
      elif path=='/api/relations':data={'groups':[GROUP]}
      elif path.endswith('/relations'):data=dict(parent=None,children=[C,S],portfolio=dict(members=[P,C,S],summary=SUMMARY))
      elif path in ['/api/items/linkable','/api/items/parent-candidates']:data=[X]
      elif path.startswith('/api/stats/cost-trend/'):data=[]
      elif path.startswith('/api/items/'):data=P
      else:raise AssertionError(path)
      route.fulfill(json=data)
     ctx.route('**/api/**',api);page=ctx.new_page();page.goto(args.url)
     page.get_by_text('Example main / 示例主资产',exact=True).wait_for()
     # Exact seam: old production never requests the bulk endpoint or renders this card.
     expect(page.locator('main button[aria-expanded]')).to_have_count(1,timeout=5000)
     assert '/api/relations' in requests
     card=page.locator('main button[aria-expanded]').locator('..').locator('..')
     expect(card).to_contain_text('3.13');expect(card).to_contain_text('8,600');expect(card).to_contain_text('5,800')
     assert page.get_by_text(C['name'],exact=True).count()==0
     check(page,'group-collapsed',engine,width,lang,theme)
     if engine=='webkit' and width==390 and lang=='zh':page.screenshot(path=str(out/f'{theme}-collapsed.png'),full_page=True)
     page.locator('main button[aria-expanded]').click();expect(card).to_contain_text(C['name']);expect(card).to_contain_text('900')
     assert page.get_by_text(C['name'],exact=True).count()==1
     assert '¥¥' not in card.inner_text(), 'Recovered amount must carry exactly one currency symbol'
     check(page,'group-expanded',engine,width,lang,theme)
     if engine=='webkit' and width==390 and lang=='zh':page.screenshot(path=str(out/f'{theme}-expanded.png'),full_page=True)
     page.locator('main input').fill('Lens');expect(page.get_by_text(C['name'],exact=True)).to_be_visible();expect(page.get_by_text(U['name'],exact=True)).to_have_count(0)
     check(page,'child-search',engine,width,lang,theme)
     page.locator('main input').fill('');page.get_by_text(P['name'],exact=True).click()
     page.wait_for_url('**/item/fixture-parent');page.get_by_text(C['name'],exact=True).wait_for()
     check(page,'relations-detail',engine,width,lang,theme)
     page.get_by_role('button',name='关联资产' if lang=='zh' else 'Link asset',exact=True).click()
     expect(page.get_by_text(X['name'],exact=False)).to_be_visible()
     check(page,'relations-picker',engine,width,lang,theme)
     if engine=='webkit' and width==390 and lang=='zh':page.screenshot(path=str(out/f'{theme}-picker.png'),full_page=True)
     ctx.close()
  browser.close()
(out/'results.json').write_text(json.dumps(records,ensure_ascii=False,indent=2));print(json.dumps({'scenarios':len(records),'failures':0,'out':str(out)}))
