"""Browser integration for v3: actual DOM + signed-session-shaped HTTP fixture only.
CHROMIUM_EXECUTABLE=/path/to/chromium python tests/miniapp/live_features.py
Does not connect to Telegram, Supabase or a real user's account.
"""
from pathlib import Path
from urllib.parse import urlparse
import json,os,uuid
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2];WEB=ROOT/'web'
BASE='https://iskrik.test/app/';END='https://fixture.supabase.co/functions/v1/miniapp-api'
PAIR='2026'*8
state=dict(paired=True,pair_tag=PAIR,pet_name='Лиса',stage=1,streak=3,best=3,day='2026-03-29',timezone='Europe/Moscow',my_checkin=False,partner_checkin=False,reminders=False,can_restore=False,status='waiting',look=dict(skin='amber',accessory='none',scene='meadow',decor='none',rev=1))
def letter(i,txt=None,mine=False):return dict(id=i,mine=mine,text=txt if txt is not None else 'Письмо '+str(i),at='2026-03-29T10:00:00Z')
rows=[letter(i) for i in range(1,36)];history=[];retry=[];status=[200];chat_sends={};dirty=[True];stale=[False]
def fixture(r):
    u=urlparse(r.request.url)
    if r.request.url.startswith(END):
        headers={'Access-Control-Allow-Origin':'https://iskrik.test','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'}
        if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=headers)
        b=r.request.post_data_json;assert b['initData']=='SYNTHETIC';a=b['action'];history.append(a)
        arg=json.loads(b['arg']) if b.get('arg') else {};code=a;reply={'ok':True,'code':code}
        if a!='state':assert arg['pair_tag']==PAIR
        if a=='dress':
            assert str(uuid.UUID(b['requestId']))==b['requestId']
            if dirty[0]:
                dirty[0]=False;state['look'].update(skin='plum',rev=2);reply.update(ok=False,code='stale_look')
            else:assert arg['rev']==2;state['look'].update(skin=arg['skin'],rev=3);reply['code']='dressed'
            reply['state']=state
        elif a=='state':reply['state']=state
        elif a=='chat_send':
            rid=b['requestId'];assert str(uuid.UUID(rid))==rid;retry.append(rid)
            if rid not in chat_sends:
                rows.append(letter(36,'Весточка партнёра'))
                chat_sends[rid]=letter(37,arg['text'],True);rows.append(chat_sends[rid]);state.update(my_checkin=True)
                # Transaction committed but response was lost. Must retain previous request ID.
                return r.fulfill(status=503,headers=headers,content_type='application/json',body='{}')
            reply.update(code='chat_sent',state=state,messages=[chat_sends[rid]],has_more=False)
        elif a=='chat_read' and stale[0]:
            state.update(paired=False,pair_tag=None);reply.update(ok=False,code='stale_chat')
        elif a=='chat_read':
            assert 'requestId' not in b
            if 'before' in arg:remaining=[m for m in rows if m['id']<arg['before']];page=remaining[-30:]
            elif 'after' in arg:remaining=[m for m in rows if m['id']>arg['after']];page=remaining[:30]
            else:remaining=rows;page=rows[-30:]
            reply.update(messages=page,has_more=len(remaining)>30)
        else:raise AssertionError(a)
        return r.fulfill(status=status[0],headers=headers,content_type='application/json',body=json.dumps(reply))
    if u.netloc=='telegram.org':return r.fulfill(content_type='application/javascript',body='/* test */')
    assert u.netloc=='iskrik.test'
    n=Path(u.path).name if not u.path.endswith('/') else 'index.html'
    if n=='config.js':return r.fulfill(content_type='application/javascript',body='window.ISKRIK_CONFIG={apiUrl:"'+END+'",botUsername:"abbot"}')
    assert n in ['index.html','app.js','wardrobe-catalog.js','art.js','styles.css']
    return r.fulfill(path=WEB/n)
with sync_playwright() as p:
    exe=os.environ.get('CHROMIUM_EXECUTABLE');br=p.chromium.launch(headless=True,**({'executable_path':exe} if exe else {}),args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
    c=br.new_context(viewport={'width':390,'height':844});q=c.new_page();errors=[]
    q.on('pageerror',lambda e: errors.append(str(e)))
    q.add_init_script("window.Telegram={WebApp:{platform:'ios',colorScheme:'light',initData:'SYNTHETIC',ready(){},expand(){}}}")
    q.route('**/*',fixture);q.goto(BASE+'?view=chat');q.wait_for_selector('.letter')
    assert q.locator('#panel-chat').is_visible() and q.locator('.letter').count()==30
    q.locator('#chat-older').click();q.wait_for_function("document.querySelectorAll('.letter').length===35");assert not q.locator('#chat-older').is_visible()
    q.locator('#chat-input').fill('<i>Огонёк</i>');q.locator('#chat-send').click()
    q.wait_for_function("document.querySelector('#chat-status').textContent.includes('ещё раз')")
    assert q.locator('#chat-input').input_value()=='<i>Огонёк</i>'
    q.locator('#chat-send').click();q.wait_for_function("document.querySelector('#chat-input').value===''")
    assert len(retry)==2 and retry[0]==retry[1] and q.locator('.outgoing p').inner_text()=='<i>Огонёк</i>'
    q.locator('#chat-refresh').click();q.wait_for_function("document.querySelectorAll('.letter').length===37")
    assert q.locator('.incoming p').last.inner_text()=='Весточка партнёра'
    assert not q.locator('.letter p i').count()
    q.locator('#tab-home').click();assert not q.locator('.letter').count() and q.locator('#checkin').is_disabled()
    q.locator('#open-look').click();q.locator('#look-skin-moss').click();q.locator('#ward-apply').click()
    q.wait_for_function("document.querySelector('#ward-status').textContent.includes('Облик изменился')")
    assert q.locator('#ward-apply').is_disabled() and q.locator('#look-skin-plum').get_attribute('aria-pressed')=='true'
    q.locator('#look-skin-cream').click();q.locator('#ward-apply').click();q.wait_for_selector('#wardrobe',state='hidden')
    assert '"skin":"cream"' in q.locator('#scene').get_attribute('data-artkey')
    q.locator('#tab-chat').click();q.wait_for_selector('.letter')
    status[0]=401;q.locator('#chat-refresh').click();q.wait_for_selector('#loadscreen')
    assert not q.locator('#board').is_visible() and not q.locator('.letter').count() and 'заново' in q.locator('#loadscreen').inner_text()
    status[0]=200;q.reload();q.wait_for_selector('.letter')
    stale[0]=True;q.locator('#chat-refresh').click();q.wait_for_function("document.querySelector('#loadscreen').textContent.includes('Пока нет пары')")
    assert not q.locator('.letter').count() and not q.locator('#board').is_visible()
    assert not errors,errors
    print('Chromium',br.version,'PASS: deep-link chat, older page, escaped text, send ambiguity+UUID retry, concurrent incoming, canonical spark state, stale dress refresh/reapply, auth expiry and pair breakup erase transcript.');br.close()
