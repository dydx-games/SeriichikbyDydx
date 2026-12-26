"""Real Chromium, local mocked host and Telegram SDK/API. No external traffic or credentials.
Optional: pip install playwright; python -m playwright install chromium; python tests/miniapp/visual_smoke.py
Set CHROMIUM_EXECUTABLE for an existing browser. Writes visual examples to docs/previews/.
"""
from pathlib import Path
import os,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2];WEB=ROOT/'web';OUT=ROOT/'docs/previews';OUT.mkdir(exist_ok=True,parents=True)
BASE='https://iskrik.test/project/'; END='https://fixture.supabase.co/functions/v1/miniapp-api'
STATE=dict(paired=True,pet_name='Тест',stage=1,streak=3,best=3,day='2026-03-29',timezone='Europe/Moscow',my_checkin=False,partner_checkin=True,reminders=False,can_restore=False,status='waiting')
PROFILES=[('mobile',390,844,'light'),('compact-dark',320,640,'dark'),('tablet',768,1024,'light'),('desktop',1060,760,'light'),('wide-dark',1440,900,'dark')]
with sync_playwright() as p:
    exe=os.environ.get('CHROMIUM_EXECUTABLE')
    browser=p.chromium.launch(headless=True, **({'executable_path':exe} if exe else {}), args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote'])
    print('Chromium', browser.version)
    for name,w,h,scheme in PROFILES:
        c=browser.new_context(viewport={'width':w,'height':h},device_scale_factor=1,color_scheme=scheme,reduced_motion='reduce')
        page=c.new_page(); remote=[];errors=[]
        def local(r):
            u=urlparse(r.request.url)
            if u.netloc=='telegram.org':return r.fulfill(body='/* offline fixture */',content_type='application/javascript')
            if u.netloc!='iskrik.test':remote.append(u.netloc);return r.abort()
            n=Path(u.path).name if not u.path.endswith('/') else 'index.html'
            if n not in ['index.html','app.js','config.js','styles.css','wardrobe-catalog.js','art.js']:return r.fulfill(status=404)
            return r.fulfill(path=WEB/n)
        page.route('**/*',local);page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(BASE);page.wait_for_selector('#board')
        assert page.locator('#mode').text_content()=='Демо' and not page.locator('#mode').evaluate("e=>e.classList.contains('live')")
        assert page.locator('html').get_attribute('data-theme')==scheme
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert page.locator('#panel-home').evaluate("e=>getComputedStyle(e).animationName")=='none'
        assert page.locator('#scene > svg').is_visible()
        if name in ['desktop','mobile','compact-dark']:page.screenshot(path=OUT/('bublek-'+name+'.png'),full_page=False,animations='disabled')
        # Four-slot wardrobe: previews do not mutate the applied look, historical best unlocks.
        base_art=page.locator('#scene').get_attribute('data-artkey')
        page.locator('#open-look').click();page.locator('#look-skin-ink').click()
        assert page.locator('#ward-apply').is_disabled() and '14' in page.locator('#ward-status').inner_text()
        assert page.locator('#scene').get_attribute('data-artkey')==base_art
        page.locator('#look-skin-moss').click();page.locator('#ward-group-accessory').click();page.locator('#look-accessory-beret').click()
        page.locator('#ward-group-scene').click();page.locator('#look-scene-attic').click()
        page.locator('#ward-group-decor').click();page.locator('#look-decor-books').click()
        if name=='mobile':page.screenshot(path=OUT/'bublek-wardrobe.png',animations='disabled')
        page.locator('#ward-apply').click();assert not page.locator('#wardrobe').is_visible()
        assert all(x in page.locator('#scene').get_attribute('data-artkey') for x in ['moss','beret','attic','books'])
        assert page.evaluate("document.activeElement.id")== 'open-look'
        page.locator('#open-look').click();page.locator('#look-skin-cream').click();page.keyboard.press('Escape')
        assert 'moss' in page.locator('#scene').get_attribute('data-artkey')
        # Branches are part of the actual app, not an image or hardcoded presentation.
        page.locator('#tab-rhythm').click();assert page.locator('#panel-rhythm').is_visible()
        assert page.locator('.daycell').count()==7 and page.locator('#rh-both').inner_text()=='6 / 7'
        page.locator('.daycell').first.click();assert page.locator('.daycell').first.get_attribute('aria-pressed')=='true'
        if name=='mobile':page.screenshot(path=OUT/'bublek-rhythm.png',animations='disabled')
        page.locator('#tab-care').click();assert page.locator('#panel-care').is_visible()
        if name=='mobile':page.screenshot(path=OUT/'bublek-rituals.png',animations='disabled')
        page.locator('#care-feed').click();assert page.locator('#care-feed').is_disabled() and page.locator('#mood-label').inner_text()=='Сытый'
        page.locator('#tab-home').click();page.wait_for_function("document.querySelector('#stage').textContent==='Кунжутный'")
        assert page.locator('#checkin').is_disabled()
        page.locator('#settings').click();page.get_by_role('switch').click();assert page.get_by_role('switch').get_attribute('aria-checked')=='true'
        page.locator('#pet-input').fill('Лисёнок');page.locator('#save-name').click()
        vectors=[]
        for i in range(5):
            page.locator('#stage-demo').select_option(str(i));assert page.locator('#scene').get_attribute('data-stage')==str(i)
            vectors.append(page.locator('#scene svg').evaluate('e=>e.outerHTML'))
        assert len(set(vectors))==5
        page.locator('#demo-next').click();page.locator('#demo-other').click();page.keyboard.press('Escape');assert not page.locator('#prefs').is_visible()
        page.locator('#share-inline').click();assert page.locator('#share-dialog').is_visible()
        page.locator('#share-sim').click();assert 'учтена' in page.locator('#share-status').inner_text()
        assert page.locator('#share-sim').is_disabled();page.locator('#share-close').click()
        page.locator('#settings').click();page.locator('#demo-other').click();page.keyboard.press('Escape')
        page.locator('#tab-care').click();page.locator('#care-play').click();assert page.locator('#mood-label').inner_text()=='Вместе веселее'
        page.locator('#tab-rhythm').click();assert 'Вашa' not in page.locator('#week-detail').inner_text()
        assert 'Ваша искра горит' in page.locator('#week-detail').inner_text() and 'Искра напарника горит' in page.locator('#week-detail').inner_text()
        assert page.locator('#petname').inner_text()=='Лисёнок'
        page.locator('#settings').click();page.locator('#demo-reset').click();page.locator('#demo-next').click();page.keyboard.press('Escape')
        page.locator('#tab-chat').click();page.locator('#chat-input').fill('Доехал? Я нашла тебе берет.');page.locator('#chat-send').click()
        assert page.locator('.letter.outgoing').count()==1 and page.locator('#me').inner_text()=='Искра горит'
        page.locator('#chat-demo-other').click();assert page.locator('.letter.incoming').count()==1
        page.locator('#chat-input').fill('Доехал! Сейчас примерю.');page.locator('#chat-send').click()
        assert page.locator('.letter.outgoing').count()==1 and page.locator('#them').inner_text()=='Искра горит'
        if name=='mobile':page.screenshot(path=OUT/'bublek-chat.png',animations='disabled')
        # No markup injection; draft and letters do not touch localStorage.
        page.locator('#chat-input').fill('<b>literal</b>');page.locator('#chat-send').click()
        assert page.locator('.letter p').last.inner_text()=='<b>literal</b>' and not page.locator('.letter p b').count()
        page.locator('#tab-home').click();assert not page.locator('.letter').count()
        page.locator('#tab-chat').click();assert page.locator('.letter').count()==3
        assert 'literal' not in page.evaluate('JSON.stringify(localStorage)')
        page.locator('#settings').click();page.locator('#color-pref').select_option('dark');page.locator('#glass-pref').select_option('opaque')
        assert page.locator('.mast').evaluate("e=>getComputedStyle(e).backdropFilter")=='none'
        page.reload();page.wait_for_selector('#board')
        assert page.locator('html').get_attribute('data-glass')=='opaque' and page.locator('html').get_attribute('data-theme')=='dark'
        assert not remote and not errors,(remote,errors)
        print(name,'passed (fit, theme, 5 pet stages, ritual lock/mood, 7 server dates, offline inline simulation, demo players/day switch, keyboard, no outside requests)');c.close()
    # Browser session with mocked Telegram initData + cross-origin Edge calls; no production requests.
    c=browser.new_context(viewport={'width':390,'height':844});page=c.new_page();seen=[];status=[200]
    page.add_init_script("window.Telegram={WebApp:{platform:'ios',colorScheme:'dark',initData:'SYNTHETIC_TEST_ONLY',isVersionAtLeast(){return true},switchInlineQuery(q,types){window.__switch=[q,types]},ready(){},expand(){}}}")
    def api_route(r):
        if r.request.url.startswith(END):
            if r.request.method=='OPTIONS':return r.fulfill(status=204,headers={'Access-Control-Allow-Origin':'https://iskrik.test','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'})
            body=r.request.post_data_json;seen.append(body)
            assert body['initData']=='SYNTHETIC_TEST_ONLY'
            if body['action']=='checkin':STATE.update(my_checkin=True,streak=4,best=4,status='complete')
            return r.fulfill(status=status[0],headers={'Access-Control-Allow-Origin':'https://iskrik.test'},content_type='application/json',body=json.dumps({'ok':status[0]==200,'code':'day_complete' if body['action']=='checkin' else 'state','state':STATE}))
        if r.request.url.startswith(BASE) and r.request.url.endswith('config.js'):return r.fulfill(content_type='application/javascript',body='window.ISKRIK_CONFIG={apiUrl:"'+END+'",botUsername:"abbot"};')
        return local(r)
    page.route('**/*',api_route);page.goto(BASE);page.wait_for_selector('#board')
    assert page.locator('#mode').text_content()=='Telegram' and page.locator('#petname').inner_text()=='Тест'
    page.locator('#share-inline').click();assert page.evaluate("window.__switch")==['',['users','groups']] and len(seen)==1
    assert not page.locator('#share-sim').is_visible();page.locator('#share-close').click()
    page.locator('#checkin').click();page.wait_for_function("document.querySelector('#streak').textContent==='4'");assert len(seen[-1]['requestId'])==36
    status[0]=401;page.locator('#refresh').click();page.wait_for_selector('#loadscreen');assert 'заново' in page.locator('#loadscreen').inner_text() and not page.locator('#board').is_visible()
    print('mocked Telegram live API: initData-only identity, server state update, UUID, unauthorized fail-closed passed.');c.close()
    c=browser.new_context(offline=True);page=c.new_page();page.goto((OUT/'Bublek-3.1-demo.html').as_uri());page.wait_for_selector('#board');page.locator('#checkin').click();assert page.locator('#checkin').is_disabled();print('Single-file demo works entirely offline via file://');c.close()
    browser.close()
