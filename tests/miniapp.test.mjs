import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
const code=fs.readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const good='https://project.supabase.co/functions/v1/miniapp-api';
const base={paired:true,pet_name:'Искрик',stage:1,streak:3,best:3,day:'2026-03-29',timezone:'Europe/Moscow',my_checkin:false,partner_checkin:false,reminders:false,can_restore:false,status:'active'};
class Stub {
 constructor(){this.textContent='';this.value='';this.children=[];this.handlers={};this.hidden=false;this.disabled=false;this.open=false;this.dataset={};this.attrs={};this.classList={toggle:()=>{}}}
 addEventListener(ev,fn){(this.handlers[ev]||=[]).push(fn)} fire(ev='click'){if(this.disabled && ev==='click')return;for(const f of this.handlers[ev]||[]) f({target:this,preventDefault(){}})}
 setAttribute(k,v){this.attrs[k]=v}append(...els){this.children.push(...els)}replaceChildren(){this.children=[]}focus(){}showModal(){this.open=true}close(){this.open=false;this.fire('close')}
}
const wait=()=>new Promise(r=>setTimeout(r,3));
async function start({data, hash='', platform, url=good, handler=()=>Response.json({ok:true,code:'state',state:base}), dark=false}={}){
 const els=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>[x[1],new Stub()]));const requests=[];
 const doc=new Stub();doc.readyState='complete';doc.documentElement=new Stub();doc.getElementById=k=>els[k];doc.createElement=()=>new Stub();doc.querySelector=()=>new Stub();
 const win=new Stub();win.matchMedia=()=>({matches:dark,addEventListener(){}});win.ISKRIK_CONFIG={apiUrl:url,botUsername:'abbot'};
 if(data!==undefined || platform!==undefined)win.Telegram={WebApp:{initData:data||'',platform:platform||'tdesktop',ready(){},expand(){},HapticFeedback:{notificationOccurred(){}}}};
 const fetch=async(u,o)=>{const req={url:String(u),...o,body:JSON.parse(o.body)};requests.push(req);return await handler(req,requests.length)};
 vm.runInNewContext(code,{document:doc,window:win,Intl,Date,URL,URLSearchParams,location:{hash},fetch,crypto:webcrypto,AbortController,setTimeout,clearTimeout,console});await wait();
 return {els,requests,doc,win};
}
test('outside Telegram: explicit interactive in-memory demo and zero backend calls',async()=>{
 const {els,requests}=await start();assert.equal(els.mode.textContent,'Демо');assert.equal(els.streak.textContent,'6');assert.equal(els.scene.dataset.stage,'1');els.checkin.fire();await wait();assert.equal(els.streak.textContent,'7');assert.equal(els.stage.textContent,'Кунжутный');assert.equal(els.checkin.disabled,true);assert.equal(requests.length,0);
 els.settings.fire();assert.equal(els.prefs.open,true);els['pet-input'].value='<b>Люми</b>';els.renameform.fire('submit');await wait();assert.equal(els.petname.textContent,'<b>Люми</b>');els.reminders.fire();await wait();assert.equal(els.reminders.attrs['aria-checked'],'true');assert.equal(requests.length,0);
});
test('live mode: fixed HTTPS endpoint; passes signed initData only and a UUID per mutation',async()=>{
 const {els,requests}=await start({data:'opaque-fixture',hash:'#apiUrl=https://evil.invalid',handler:r=>Response.json({ok:true,code:r.body.action==='state'?'state':'checked_in',state:{...base,my_checkin:r.body.action==='checkin'}})});assert.equal(els.mode.textContent,'Telegram');assert.equal(els.streak.textContent,'3');assert.deepEqual(requests[0].body,{initData:'opaque-fixture',action:'state'});els.checkin.fire();await wait();assert.equal(requests[1].url,good);assert.equal(requests[1].credentials,'omit');assert.equal(requests[1].redirect,'error');assert.equal(requests[1].body.initData,'opaque-fixture');assert.equal(requests[1].body.action,'checkin');assert.equal('userId' in requests[1].body,false);assert.match(requests[1].body.requestId,/^[a-f0-9-]{36}$/);assert.equal(els.checkin.disabled,true);
});
test('auth failure must not show fictional demo or stale paired data',async()=>{
 const {els}=await start({data:'expired-fixture',handler:()=>Response.json({ok:false,code:'unauthorized'},{status:401})});assert.equal(els.mode.textContent,'Telegram');assert.equal(els.board.hidden,true);assert.equal(els.loadscreen.children[1].textContent,'Откройте приложение заново');assert.equal(els.settings.disabled,true);
});
test('hosted Telegram context without signed data or correct URL: fail closed',async()=>{
 const missing=await start({hash:'#tgWebAppData='});assert.equal(missing.requests.length,0);assert.equal(missing.els.mode.textContent,'Telegram');assert.equal(missing.els.board.hidden,true);
 for(const url of ['', 'http://example.test/functions/v1/miniapp-api','https://a:b@x.test/functions/v1/miniapp-api','https://x.test/other']){const result=await start({data:'fixture',url});assert.equal(result.requests.length,0);assert.equal(result.els.board.hidden,true)}
});
test('network uncertainty: retry mutation reuses exactly its previous UUID',async()=>{
 let first=true;const {els,requests}=await start({data:'fixture',handler:async r=>{if(r.body.action==='checkin'&&first){first=false;throw new Error('test network outage')}return Response.json({ok:true,code:'checked_in',state:{...base,my_checkin:r.body.action==='checkin'}})}});els.checkin.fire();await wait();assert.equal(els.checkin.disabled,false);els.checkin.fire();await wait();assert.equal(requests[1].body.requestId,requests[2].body.requestId);assert.equal(els.checkin.disabled,true);
});
test('unpaired receives instructions only, no partner stats or ID',async()=>{
 const {els}=await start({data:'fixture',handler:()=>Response.json({ok:true,code:'state',state:{...base,paired:false}})});assert.equal(els.board.hidden,true);assert.equal(els.loadscreen.children[1].textContent,'Пока нет пары');assert.equal(els.loadscreen.children[3].textContent,'Открыть бота');
});
test('invalid pet name never makes a write; document contains no innerHTML sink',async()=>{
 const {els,requests}=await start({data:'fixture'});els.settings.fire();els['pet-input'].value='x'.repeat(25);els.renameform.fire('submit');await wait();assert.equal(requests.length,1);assert.match(els['modal-status'].textContent,/24/);assert.doesNotMatch(code,/\.innerHTML\s*=/);
});
test('v2 demo: rituals use the same spark; mood and calendar reflect both choices',async()=>{
 const {els,requests}=await start();
 els['tab-care'].fire();assert.equal(els['panel-care'].hidden,false);assert.equal(els['panel-home'].hidden,true);
 els['care-feed'].fire();await wait();assert.equal(els['mood-label'].textContent,'Сытый');assert.equal(els['care-play'].disabled,true);assert.equal(els.checkin.disabled,true);assert.equal(els.streak.textContent,'7');
 els['tab-rhythm'].fire();assert.equal(els['panel-rhythm'].hidden,false);assert.equal(els.week.children.length,7);assert.equal(els['rh-both'].textContent,'7 / 7');assert.match(els['week-detail'].textContent,/Искра напарника горит/);assert.equal(requests.length,0);
});
test('v2 demo inline button is local only; choosing card never checks in',async()=>{
 const {els,requests}=await start();els['share-inline'].fire();assert.equal(els['share-dialog'].open,true);assert.equal(els['share-sim'].hidden,false);assert.equal(els.streak.textContent,'6');assert.equal(els.checkin.disabled,false);
 els['share-sim'].fire();await wait();assert.equal(els.streak.textContent,'7');assert.equal(els['share-sim'].disabled,true);assert.equal(requests.length,0);
});
test('v2 live inline handoff is a user gesture with neutral query and no mutation',async()=>{
 const {els,requests,win}=await start({data:'opaque-fixture'});let picked;
 win.Telegram.WebApp.isVersionAtLeast=v=>v==='6.7';win.Telegram.WebApp.switchInlineQuery=(q,types)=>{picked=[q,...types]};
 els['share-inline'].fire();assert.deepEqual(picked,['','users','groups']);assert.equal(els['share-sim'].hidden,true);assert.equal(els['copy-handle'].hidden,false);assert.equal(requests.length,1);assert.match(els['share-explain'].textContent,/@abbot/);
 win.Telegram.WebApp.switchInlineQuery=()=>{throw new Error('SDK not supported')};els['share-inline'].fire();assert.equal(els['share-dialog'].open,true);assert.equal(requests.length,1);
});
test('v2 live ritual uses server authority and bounded legacy daily state',async()=>{
 const week=Array.from({length:7},(_,i)=>({day:'2026-03-'+String(23+i),mine:false,partner:false}));
 const {els,requests}=await start({data:'fixture',handler:r=>{
 const used=r.body.action==='care';return Response.json({ok:true,code:used?'checked_in':'state',state:{...base,my_checkin:used,ritual:{mine:used?'play':null,partner:null,mood:used?'waiting':'quiet'},week:week.map((d,i)=>({...d,mine:used&&i===6}))}});
 }});
 els['care-play'].fire();await wait();assert.equal(requests[1].body.action,'care');assert.equal(requests[1].body.arg,'play');assert.match(requests[1].body.requestId,/^[a-f0-9-]{36}$/);assert.equal(els['care-mine'].textContent,'игра');assert.equal(els['care-warm'].disabled,true);assert.equal(els.checkin.disabled,true);assert.equal(els.streak.textContent,'3');assert.equal(els['rh-both'].textContent,'0 / 7');
});
