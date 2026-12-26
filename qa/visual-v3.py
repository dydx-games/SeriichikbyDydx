"""Independent local Chromium acceptance, no network/credentials.
Run: CHROMIUM_EXECUTABLE=/path/to/chromium python qa/visual-v3.py
Set QA_SHOTS to save screenshots; QA_V2_WEB may point at a previous release web/ (any version).
"""
import os,json
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from PIL import Image,ImageChops
from io import BytesIO

ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['QA_SHOTS']) if 'QA_SHOTS' in os.environ else None
if OUT:OUT.mkdir(parents=True,exist_ok=True)
def save(p,name):
    if OUT:p.screenshot(path=OUT/(name+'.png'),animations='disabled')
def snap(p):return Image.open(BytesIO(p.locator('#fit-art').screenshot(animations='disabled'))).convert('RGB')
def ratio(a,b):
    if a.size!=b.size:
        b=b.resize(a.size,Image.Resampling.BICUBIC)
    d=ImageChops.difference(a,b).convert('L');h=d.histogram();return sum(h[6:])/(a.width*a.height)
def browse(page,web,late=None):
    errs=[];outside=[]
    def route(r):
        u=urlparse(r.request.url)
        if late and late(r,u):return
        if u.netloc=='telegram.org':return r.fulfill(body='/* offline fixture */',content_type='application/javascript')
        if u.netloc!='iskrik.test':outside.append(u.netloc);return r.abort()
        n=Path(u.path).name if not u.path.endswith('/') else 'index.html'
        if n not in {'index.html','styles.css','app.js','art.js','wardrobe-catalog.js','chat.js','config.js'} or not (web/n).is_file():return r.fulfill(status=404)
        return r.fulfill(path=web/n)
    page.route('**/*',route);page.on('pageerror',lambda e:errs.append(str(e)))
    page.goto('https://iskrik.test/project/');page.wait_for_selector('#board',timeout=8000)
    return errs,outside
def expect_fit(p):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    nav=p.locator('#tabs').bounding_box();assert nav['x']>=-1 and nav['x']+nav['width']<=p.viewport_size['width']+1
def glass(p,elem='.mast'):
    return p.locator(elem).evaluate("e => getComputedStyle(e).backdropFilter")
def mascot_geometry(c,p):
    # Observe the real rendered vectors against transparency, not title strings or
    # DOM assertions alone. Each stage must contain a closed transparent region
    # and two visibly distinct connected feet. No generated/reference image used.
    from collections import deque
    surfaces=[]
    for stage in range(5):
        svg=p.evaluate("(i)=>window.IskrikArt.specimen({stage:i,skin:'amber',accessory:'none',mood:'quiet'})",stage)
        q=c.new_page();q.set_content('<style>html,body{background:transparent!important;margin:0}svg{display:block;width:384px;height:432px}</style>'+svg)
        body=q.locator('.bagel-body');legs=q.locator('.bagel-leg-left,.bagel-leg-right')
        assert body.count()==1 and legs.count()==2,(stage,'body/legs missing')
        raw=q.locator('svg').screenshot(omit_background=True,animations='disabled');im=Image.open(BytesIO(raw)).convert('RGBA')
        w,h=im.size;a=im.getchannel('A');pixels=a.load()
        # Transparent area reachable from the perimeter != a genuine hole.
        edge={(x,0) for x in range(w)}|{(x,h-1) for x in range(w)}|{(0,y) for y in range(h)}|{(w-1,y) for y in range(h)}
        queue=deque((x,y) for x,y in edge if pixels[x,y]<12);seen=set(queue)
        while queue:
            x,y=queue.popleft()
            for u,v in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                if 0<=u<w and 0<=v<h and (u,v) not in seen and pixels[u,v]<12:
                    seen.add((u,v));queue.append((u,v))
        inside=sum(pixels[x,y]<12 and (x,y) not in seen for x in range(w) for y in range(h))
        center=(round(w*64/128),round(h*[82,76,73,70,68][stage]/144));assert pixels[center[0],center[1]]<12 and center not in seen,(stage,'hole center is not real interior transparency')
        assert inside/(w*h)>.006,(stage,'hole painted over',inside)
        # Leg bounding boxes must be separated across the ring axis and extend below it.
        bounds=body.bounding_box();l=legs.nth(0).bounding_box();r=legs.nth(1).bounding_box()
        assert (l['x']+l['width']/2-bounds['x']-bounds['width']/2)*(r['x']+r['width']/2-bounds['x']-bounds['width']/2)<0,(stage,'legs do not straddle ring axis')
        assert min(l['y']+l['height'],r['y']+r['height'])>bounds['y']+bounds['height']+2,(stage,'legs absent below ring')
        # Actual rendered full silhouette visible below ring in both foot positions.
        cut=round(bounds['y']+bounds['height']); left=min(l,r,key=lambda a:a['x']);right=max(l,r,key=lambda a:a['x'])
        for foot in (left,right):
            right_x=min(w-1,round(foot['x']+foot['width']));lo=max(0,round(foot['x']));end=min(h,round(foot['y']+foot['height']))
            assert sum(pixels[x,y]>230 for x in range(lo,right_x) for y in range(max(0,cut),end))>30,(stage,'foot is not painted')
        surfaces.append((round(inside/(w*h)*100,2),round(bounds['width']),round(bounds['height'])))
        if OUT:im.save(OUT/('mascot-stage-'+str(stage)+'.png'))
        q.close();p.bring_to_front()
    print('Five rendered stages: hole area % / ring size px:',surfaces)

profiles=[('compact-dark',320,640,'dark','reduce'),('mobile',390,844,'light','no-preference'),('landscape',700,380,'dark','reduce'),('tablet',768,1024,'light','reduce'),('desktop',1060,760,'light','no-preference')]
with sync_playwright() as pw:
    path=os.environ.get('CHROMIUM_EXECUTABLE')
    b=pw.chromium.launch(headless=True,**({'executable_path':path} if path else {}),args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote'])
    print('Chromium',b.version)
    for name,w,h,theme,motion in ([] if os.environ.get("QA_LIVE_ONLY") else profiles):
        if os.environ.get('QA_ONLY_PROFILE') not in (None,name):continue
        opts=dict(viewport=dict(width=w,height=h),color_scheme=theme,reduced_motion=motion,device_scale_factor=1)
        if name in ['mobile','desktop'] and 'QA_V2_WEB' in os.environ:
            c=b.new_context(**opts);p=c.new_page();browse(p,Path(os.environ['QA_V2_WEB']));save(p,'v2-'+name);c.close()
        c=b.new_context(**opts);p=c.new_page();errors,outside=browse(p,ROOT/'web');expect_fit(p);assert not errors,errors
        assert p.locator('html').get_attribute('data-theme')==theme
        assert p.locator('.brand > span').inner_text()=='Бублек'
        assert p.locator('#petname').inner_text()=='Бублек'
        assert 'атлас' not in p.locator('#board').inner_text().lower()
        assert 'blur(' in glass(p)
        save(p,'v3-'+name)
        if name=='mobile':mascot_geometry(c,p)
        p.locator('#open-look').click();expect_fit(p);assert p.locator('#wardrobe').is_visible()
        if motion=='reduce':assert p.locator('#wardrobe').evaluate('e=>getComputedStyle(e).animationName')=='none'
        assert p.locator('#wardrobe').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        p.keyboard.press('Escape');assert not p.locator('#wardrobe').is_visible()
        assert p.locator('#open-look').evaluate('e=>e===document.activeElement')
        p.locator('#open-look').click()
        changes=[]
        for cat,item in [('skin','moss'),('accessory','leaf'),('scene','attic'),('decor','plant')]:
            p.locator('#ward-group-'+cat).click();before=snap(p);source=p.locator('#fit-art svg').inner_html();p.locator('#look-'+cat+'-'+item).click();assert p.locator('#fit-art svg').inner_html()!=source;delta=ratio(before,snap(p));changes.append(round(delta,4));assert delta>0.0007,(cat,delta)
        assert not p.locator('#ward-apply').is_disabled()
        save(p,'v3-wardrobe-'+name)
        p.keyboard.press('Escape')
        before=p.locator('#scene').get_attribute('data-artkey')
        p.locator('#open-look').click();p.locator('#ward-group-accessory').click();p.locator('#look-accessory-crown').click()
        assert p.locator('#ward-apply').is_disabled()
        p.locator('#ward-undo').click();assert p.locator('#ward-apply').is_disabled()
        p.locator('#look-accessory-leaf').click();p.locator('#ward-apply').click();p.wait_for_selector('#wardrobe',state='hidden')
        assert p.locator('#scene').get_attribute('data-artkey')!=before
        p.locator('#settings').click();p.locator('#color-pref').select_option('dark' if theme=='light' else 'light');p.locator('#glass-pref').select_option('opaque')
        assert glass(p)=='none'
        p.keyboard.press('Escape');p.reload();p.wait_for_selector('#board')
        assert p.locator('html').get_attribute('data-theme')!=theme and glass(p)=='none'
        expect_fit(p)
        if p.locator('#tab-chat').count():
            p.locator('#tab-chat').click();expect_fit(p)
            t='<b>Проверка</b> 🐾';p.locator('#chat-input').fill(t);p.locator('#chat-send').click()
            assert t in p.locator('#chat-list').inner_text() and p.locator('#chat-list b').filter(has_text='Проверка').count()==0
            p.locator('#chat-demo-other').click();p.locator('#chat-input').fill('Отвечаю со второй стороны.');p.locator('#chat-send').click()
            assert t in p.locator('#chat-list').inner_text()
            save(p,'v3-chat-'+name)
        assert not errors and not outside,(errors,outside)
        print(name,'passed; visual changed area skin/accessory/scene/decor:',changes);c.close()
    # Actual client, synthetic Telegram context; every request intercepted offline.
    c=b.new_context(viewport=dict(width=390,height=844),color_scheme='light')
    p=c.new_page();p.add_init_script("window.Telegram={WebApp:{platform:'ios',colorScheme:'light',initData:'SYNTHETIC_LOCAL_ONLY',isVersionAtLeast(){return true},ready(){},expand(){}}}")
    seen=[];packets=[];revoked=[False];tag='12121212121212121212121212121212';msg="<b>Текст без форматирования</b>"
    state=dict(paired=True,pair_tag=tag,pet_name='Книга',stage=1,streak=3,best=3,day='2026-03-29',timezone='Europe/Moscow',my_checkin=False,partner_checkin=False,reminders=False,can_restore=False,status='waiting',look=dict(skin='moss',accessory='leaf',scene='attic',decor='mug',rev=2))
    def api(r,u):
        if u.netloc=='iskrik.test' and u.path.endswith('/config.js'):
            r.fulfill(content_type='application/javascript',body='window.ISKRIK_CONFIG={apiUrl:"https://fixture.supabase.co/functions/v1/miniapp-api",botUsername:"FixtureBot"};');return True
        if u.netloc!='fixture.supabase.co':return False
        headers={'Access-Control-Allow-Origin':'https://iskrik.test','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'}
        if r.request.method=='OPTIONS':r.fulfill(status=204,headers=headers);return True
        q=r.request.post_data_json;assert q['initData']=='SYNTHETIC_LOCAL_ONLY'
        if q['action']=='state':
            result=dict(ok=True,code='state',state=state)
        elif q['action']=='chat_read':
            x=json.loads(q['arg']);assert x.get('after',1)>0;seen.append(x)
            result=dict(ok=False,code='stale_chat') if revoked[0] else dict(ok=True,code='chat_read',messages=[m for m in packets if m['id']>x.get('after',0)],has_more=False)
        else:raise AssertionError(q['action'])
        r.fulfill(content_type='application/json',headers=headers,body=json.dumps(result));return True
    errs,outside=browse(p,ROOT/'web',api)
    p.locator('#tab-chat').click();p.wait_for_function("!document.querySelector('#chat-refresh').disabled")
    assert len(seen)==1 and 'after' not in seen[0]
    # Empty-chat polling must not issue an invalid after:0 request.
    packets.append(dict(id=1,mine=False,text=msg,at='2026-03-29T13:00:00Z'))
    p.locator('#chat-refresh').click();p.wait_for_selector('.letter')
    assert p.locator('.letter p').inner_text()==msg and not p.locator('.letter p b').count()
    assert msg not in p.evaluate("JSON.stringify(localStorage)") and msg not in p.evaluate("JSON.stringify(sessionStorage)")
    revoked[0]=True;state.update(paired=False,pair_tag=None)
    p.locator('#chat-refresh').click();p.wait_for_function("!document.querySelector('#chat-list').textContent.trim()",timeout=4000)
    assert not p.locator('.letter').count() and not p.locator('#board').is_visible()
    assert all(x.get('pair_tag')==tag for x in seen)
    assert not errs and not outside,(errs,outside)
    print('mock live client: empty cursor, first incoming literal text, no browser storage, immediate purge after revoked pair');c.close()
    b.close()
