import json
import os
import re
import tempfile
from pathlib import Path
from datetime import datetime, timezone, timedelta
from urllib.request import Request, urlopen
from playwright.sync_api import sync_playwright, expect
# Run against an isolated test deployment; this script creates and removes its own fixtures.
API=os.environ.get('MILEAGE_API_URL','http://127.0.0.1:18082').rstrip('/')
WEB=os.environ.get('MILEAGE_WEB_URL','http://127.0.0.1:5178').rstrip('/')
PASSWORD=os.environ.get('MILEAGE_TEST_PASSWORD','mileage-browser-test')
token=''
created=[]
def api(path, data=None, method=None):
    headers={'Content-Type':'application/json'}
    if token: headers['Authorization']='Bearer '+token
    with urlopen(Request(API+path,data=json.dumps(data).encode() if data is not None else None,headers=headers,method=method)) as response:
        body=response.read()
        return json.loads(body) if body else None

token=api('/api/auth/login', {'password':PASSWORD})['token']
today=datetime.now(timezone.utc).date()
base={'category':'electronics','purchase_price':10000,'purchase_currency':'CNY',
      'purchase_date':str(today-timedelta(days=365)),'residual_value':1000,'status':'active'}
def asset(name, **overrides):
    item=api('/api/items',{**base,'name':name,**overrides})
    created.append(item['id'])
    return item

def fail(route):
    route.fulfill(status=500,content_type='application/json',body='{"error":"simulated failure"}')

try:
    fixtures={
        'manual':asset('Regression manual device'),
        'child':asset('Regression cheap child',purchase_price=99,residual_value=None,notes='没有双击，滚轮正常'),
        'retired':asset('Regression retired device',status='retired',retired_at=str(today)),
        'fresh':asset('Regression fresh device',purchase_date=str(today-timedelta(days=30)),residual_value=None),
    }
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path=os.environ.get('MILEAGE_CHROMIUM_PATH'))
        context=browser.new_context(viewport={'width':1200,'height':1000})
        context.add_init_script('localStorage.setItem("mileage.session_token", '+json.dumps(token)+');localStorage.setItem("mileage_lang","zh");')
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        def visit(item):
            page.goto(WEB+'/item/'+item['id'])
            page.wait_for_load_state('networkidle')
            expect(page.get_by_role('heading',name=item['name'],exact=True)).to_be_visible()

        manual=fixtures['manual']; child=fixtures['child']; retired=fixtures['retired']; fresh=fixtures['fresh']
        visit(manual)
        expect(page.get_by_text('¥9,000',exact=True)).to_be_visible()
        expect(page.get_by_text('当前 ¥1,000',exact=True)).to_be_visible()
        expect(page.get_by_text('24.7',exact=True)).to_be_visible()
        print('PASS manual valuation and headline cost agree')

        # First association from the empty state; this previously never mounted the picker.
        page.get_by_role('button',name='关联资产',exact=True).click()
        expect(page.get_by_placeholder('搜索资产名称')).to_be_visible()
        page.get_by_placeholder('搜索资产名称').fill(child['name'])
        page.get_by_role('button').filter(has_text=child['name']).last.click()
        expect(page.get_by_role('button',name='解除关联',exact=True)).to_be_visible()
        assert api('/api/items/'+child['id']+'/relations')['parent']['id']==manual['id']
        page.get_by_role('button',name='解除关联',exact=True).click()
        expect(page.get_by_role('button',name='关联资产',exact=True)).to_be_visible()
        page.get_by_role('button',name='关联资产',exact=True).click()
        expect(page.get_by_placeholder('搜索资产名称')).to_be_visible()
        page.get_by_role('button',name='取消',exact=True).click()
        print('PASS first association, detach, and reopening empty-state picker')

        # Edit errors preserve the form; a successful retry consumes the explicit result.
        page.goto(WEB+'/edit/'+child['id'])
        page.wait_for_load_state('networkidle')
        name_input=page.get_by_placeholder('例如：MacBook Pro 16" M3 Max')
        name_input.fill('Regression edited child')
        update_url=API+'/api/items/'+child['id']
        def fail_update(route):
            if route.request.method=='PUT': fail(route)
            else: route.continue_()
        page.route(update_url,fail_update)
        page.get_by_role('button',name='保存更改',exact=True).click()
        expect(page.get_by_text('API 500:',exact=False)).to_be_visible()
        expect(name_input).to_have_value('Regression edited child')
        page.unroute(update_url,fail_update)
        page.get_by_role('button',name='保存更改',exact=True).click()
        expect(page).to_have_url(WEB+'/item/'+child['id'])
        child['name']='Regression edited child'
        print('PASS edit failure preserves the form; retry saves successfully')

        # Creation succeeds even if the requested relation fails, with a visible recovery path.
        page.goto(WEB+'/add')
        page.wait_for_load_state('networkidle')
        page.get_by_placeholder('例如：MacBook Pro 16" M3 Max').fill('Regression partial creation')
        page.locator('input[type="number"]').first.fill('3500')
        page.get_by_role('button',name='选择已有的组合主体',exact=True).click()
        page.get_by_placeholder('搜索资产名称').fill(child['name'])
        page.get_by_role('button').filter(has_text=child['name']).last.click()
        parent_urls=re.compile(re.escape(API)+r'/api/items/[^/]+/parent$')
        page.route(parent_urls,fail)
        page.get_by_role('button',name='添加物品',exact=True).last.click()
        expect(page.get_by_role('heading',name='Regression partial creation',exact=True)).to_be_visible()
        expect(page.get_by_role('alert')).to_contain_text('资产已保存，但关联失败')
        saved=[item for item in api('/api/items') if item['name']=='Regression partial creation']
        assert len(saved)==1
        assert saved[0]['purchase_price']==3500
        created.append(saved[0]['id'])
        page.unroute(parent_urls,fail)
        page.get_by_role('button',name='并入组合',exact=True).click()
        page.get_by_placeholder('搜索资产名称').fill(child['name'])
        page.get_by_role('button').filter(has_text=child['name']).last.click()
        expect(page.get_by_role('button',name='解除关联',exact=True)).to_be_visible()
        assert api('/api/items/'+saved[0]['id']+'/relations')['parent']['id']==child['id']
        expect(page.get_by_role('alert')).to_have_count(0)
        page.get_by_role('button',name='解除关联',exact=True).click()
        expect(page.get_by_role('button',name='并入组合',exact=True)).to_be_visible()
        print('PASS partial creation reports link failure and can join a setup from the empty state')

        visit(manual)
        page.get_by_role('button',name='换购计算器',exact=False).click()
        page.get_by_label('新设备价格',exact=True).fill('2000')
        expect(page.get_by_text('+¥407两年',exact=True)).to_be_visible()
        page.get_by_label('新设备假设年折旧率（%）',exact=True).fill('')
        expect(page.get_by_text('请填写 0–95% 的假设年折旧率',exact=True)).to_be_visible()
        page.get_by_label('新设备假设年折旧率（%）',exact=True).fill('23')
        expect(page.get_by_text('+¥407两年',exact=True)).to_be_visible()
        print('PASS calculator uses manual current value and requires an explicit valid rate')

        # Failure must keep the modal and input. Successful retry must close it.
        sell_url=API+'/api/items/'+manual['id']+'/sell'
        page.route(sell_url,fail)
        page.get_by_role('button',name='转手',exact=True).click()
        dialog=page.get_by_role('dialog')
        dialog.get_by_label('转手价格').fill('1500')
        dialog.get_by_role('button',name='确认转手',exact=True).click()
        expect(dialog.get_by_role('alert')).to_contain_text('simulated failure')
        expect(dialog.get_by_label('转手价格')).to_have_value('1500')
        assert api('/api/items/'+manual['id'])['status']=='active'
        page.unroute(sell_url,fail)
        dialog.get_by_role('button',name='确认转手',exact=True).click()
        expect(dialog).to_have_count(0)
        expect(page.get_by_text('当前 ¥1,500',exact=True)).to_be_visible()
        print('PASS sale failure preserves input; retry succeeds and refreshes valuation')

        visit(fresh)
        assert '换机窗口' not in page.inner_text('body')
        assert '建议更换' not in page.inner_text('body')
        retire_url=API+'/api/items/'+fresh['id']+'/retire'
        page.route(retire_url,fail)
        page.get_by_role('button',name='退役',exact=True).click()
        dialog=page.get_by_role('dialog')
        dialog.get_by_role('button',name='确认退役',exact=True).click()
        expect(dialog.get_by_role('alert')).to_contain_text('simulated failure')
        page.unroute(retire_url,fail)
        dialog.get_by_role('button',name='确认退役',exact=True).click()
        expect(dialog).to_have_count(0)
        print('PASS fresh device has no automatic recommendation; retire failure and retry')

        visit(retired)
        delete_url=API+'/api/items/'+retired['id']
        def fail_delete(route):
            if route.request.method=='DELETE': fail(route)
            else: route.continue_()
        page.route(delete_url,fail_delete)
        # This is the only destructive action offered on a retired asset.
        page.get_by_role('button',name='删除',exact=True).click()
        dialog=page.get_by_role('dialog')
        dialog.get_by_role('button',name='删除',exact=True).click()
        expect(dialog.get_by_role('alert')).to_contain_text('simulated failure')
        assert page.url.endswith(retired['id'])
        page.unroute(delete_url,fail_delete)
        dialog.get_by_role('button',name='删除',exact=True).click()
        expect(page).to_have_url(WEB+'/')
        print('PASS deletion failure stays on item; successful retry navigates')

        visit(child)
        assert api('/api/items/'+child['id'])['daily_cost']>0
        assert '建议更换' not in page.inner_text('body')
        assert '微动双击' not in page.inner_text('body')
        page.set_viewport_size({'width':390,'height':844})
        page.screenshot(path=str(Path(tempfile.gettempdir())/'mileage-mobile-fixed.png'),full_page=True)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        print('PASS cheap asset depreciates; note keywords produce no fault verdict; mobile has no overflow')
        assert not errors, errors
        browser.close()
finally:
    for item_id in created:
        try:
            api('/api/items/'+item_id,method='DELETE')
        except Exception as error:
            # One scenario deliberately deletes a fixture before cleanup.
            if getattr(error,'code',None)!=404:
                print('Fixture cleanup failed:',item_id,error)
