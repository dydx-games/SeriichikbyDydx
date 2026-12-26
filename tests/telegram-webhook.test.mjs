import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramHandler} from '../supabase/functions/telegram-webhook/handler.mjs';
import {constantEqual,readJson} from '../supabase/functions/_shared/server.mjs';

const NOW=Date.UTC(2026,1,1,12), stamp=Math.floor(NOW/1000);
const ID=321123456789, TAG='ab'.repeat(16);
const solo={paired:false,pair_tag:'solo',stage:0,streak:0,best:0,day:'2026-02-01',timezone:'Europe/Moscow',my_checkin:false,partner_checkin:false,reminders:false,can_restore:false,status:'solo'};
const pair={...solo,paired:true,pair_tag:TAG,pet_name:'Роса',stage:1,streak:4,best:5,status:'active'};
const ok=(code,state=pair)=>({ok:true,code,state});
const msg=(text,extra={})=>({update_id:100,message:{message_id:4,text,from:{id:ID,is_bot:false},chat:{id:ID,type:'private'},date:stamp,...extra}});
const button=(data,extra={})=>({update_id:101,callback_query:{id:'query-id',data,from:{id:ID,is_bot:false},message:{date:stamp,message_id:7,chat:{id:ID,type:'private'},...extra}}});
const gp={chat:{id:-43210,type:'supergroup'}};
const goodEnv={TELEGRAM_WEBHOOK_SECRET:'memtest-only',BOT_TOKEN:'fake-not-a-live-token',BOT_USERNAME:'IskrikTestBot',MINI_APP_URL:'https://example.test/iskrik/'};
function fixture(db=()=>ok('state'), config=goodEnv, ackFails=false){
 const calls=[],acks=[];
 const handler=createTelegramHandler({env:k=>config[k]||'',rpc:async(n,p)=>{calls.push([n,p]);return await db(p);},constantEqual,readJson,fetchImpl:async(url,opts)=>{acks.push({url,opts});if(ackFails)throw Error('offline');return new Response('{"ok":true}');},now:()=>NOW});
 const fire=async(u,opts={})=>{
   const h={ 'content-type':'application/json','x-telegram-bot-api-secret-token':'memtest-only',...opts.headers };
   const method=opts.method||'POST'; const res=await handler(new Request('https://unit.test/functions/v1/telegram-webhook',{method,headers:h,...(method==='POST'?{body:opts.raw??JSON.stringify(u)}:{})}));
   return {status:res.status,...await res.json()};
 };
 return {fire,calls,acks};
}
const dispatched=(f,i=0)=>f.calls[i][1];
test('requires POST and authenticated secret, rejects malformed or oversized input before RPC',async()=>{
 const f=fixture();assert.equal((await f.fire({}, {method:'GET'})).status,405);assert.equal((await f.fire(msg('/start'),{headers:{'x-telegram-bot-api-secret-token':''}})).status,403);
 assert.equal((await f.fire({}, {raw:'{unclosed'})).status,400);assert.equal((await f.fire({}, {raw:JSON.stringify({update_id:5,body:'a'.repeat(68000)})})).status,400);
 assert.equal((await f.fire({}, {headers:{'content-type':'text/plain'}})).status,400);assert.equal((await f.fire({update_id:-1})).status,400);
 assert.equal(f.calls.length,0);
});
test('unconfigured token/username/secret never enables anonymous webhook',async()=>{
 for(const key of ['BOT_TOKEN','BOT_USERNAME','TELEGRAM_WEBHOOK_SECRET']){const f=fixture(undefined,{...goodEnv,[key]:''});assert.equal((await f.fire(msg('/start'))).status,503);assert.equal(f.calls.length,0);}
});
test('welcome is an actual Telegram sendMessage incl. stateful action and optional secure web_app',async()=>{
 const f=fixture(()=>ok('state',solo));const r=await f.fire(msg('/start'));assert.equal(r.method,'sendMessage');assert.equal(r.chat_id,ID);assert.match(r.text,/Бублек.+питомец на двоих/);assert.match(r.text,/Крошка/);assert.equal(r.reply_markup.inline_keyboard.at(-1)[0].web_app.url,'https://example.test/iskrik/');
 assert.deepEqual(dispatched(f),{p_actor:String(ID),p_action:'state',p_arg:'',p_request_id:''});
 for (const url of ['', 'http://example.test', 'https://x:y@example.test']) {const x=await fixture(()=>ok('state',solo),{...goodEnv,MINI_APP_URL:url}).fire(msg('/start'));assert.equal(JSON.stringify(x).includes('web_app'),false);}
});
test('deterministic private invite safely fits Telegram deep link and callback limits',async()=>{
 const f=fixture(p=>({...ok('invite_created',solo),invite_token:p.p_arg}));const a=await f.fire(msg('/invite'));const b=await f.fire(msg('/invite'));const c=await f.fire({...msg('/invite'),update_id:101});
 assert.equal(a.text,b.text);assert.notEqual(b.text,c.text);const token=dispatched(f).p_arg;assert.match(token,/^[a-f0-9]{32}$/);assert.match(a.text,new RegExp('https://t.me/IskrikTestBot\\?start=pet_'+token));assert.equal(dispatched(f).p_request_id,'tg:100');
 const start=await f.fire(msg('/start pet_'+token));assert.match(start.text,/принять приглашение/i);assert.equal(start.reply_markup.inline_keyboard[0][0].callback_data,'join:'+token);assert.ok(Buffer.byteLength('join:'+token)<65);assert.equal(f.calls.length,3);
});
test('invalid/deprecated payload does not autojoin or expose another user',async()=>{
 const f=fixture();const r=await f.fire(msg('/start pet_short'));assert.match(r.text,/ссылку/);assert.equal(f.calls.length,0);
 for(const cmd of ['/join '+TAG,'/forgetyes solo','/leaveyes '+TAG])assert.equal((await f.fire(msg(cmd))).ok,true);
 assert.equal(f.calls.length,0);
});
test('join requires button in user’s own private chat and explicit acknowledgement',async()=>{
 const f=fixture(p=>ok('joined'));const r=await f.fire(button('join:'+TAG));assert.equal(r.method,'editMessageText');assert.equal(r.message_id,7);assert.equal(r.chat_id,ID);assert.equal(dispatched(f).p_action,'join');assert.equal(dispatched(f).p_arg,TAG);
 assert.equal(f.acks.length,1);assert.deepEqual(JSON.parse(f.acks[0].opts.body),{callback_query_id:'query-id'});
 await f.fire(button('join:'+TAG,{chat:{id:ID+1,type:'private'}}));await f.fire(button('join:'+TAG,gp));assert.equal(f.calls.length,1);assert.equal(f.acks.length,1);
});
test('no notifications/commands to outsiders or accidental text processing',async()=>{
 const f=fixture();const skipped=[msg('любой текст'),msg('/spark@AnotherBot'),msg('/spark',gp),msg('/pet@IskrikTestBot',gp),msg('/spark@IskrikTestBot',{...gp,forward_origin:{type:'user'}}),msg('/spark@IskrikTestBot anything',gp),msg('/spark',{from:{is_bot:true,id:ID}}),msg('/spark',{chat:{id:ID+1,type:'private'}}),{update_id:100,edited_message:msg('/spark').message},{update_id:100,business_message:msg('/spark').message}];
 for(const u of skipped)assert.equal((await f.fire(u)).ok,true);
 assert.equal(f.calls.length,0);
});
test('group must explicitly address bot; identical public receipt regardless of membership',async()=>{
 const f=fixture(()=>({...ok('not_paired',solo),ok:false}));const p=fixture(()=>ok('day_complete',{...pair,streak:867}));const groupRequest=msg('/SPARK@iskrikTESTbot',gp);const a=await f.fire(groupRequest);const b=await p.fire(groupRequest);assert.deepEqual(a,b);assert.equal(a.chat_id,-43210);assert.ok(!a.reply_markup);assert.ok(!a.text.includes('867'));assert.equal(dispatched(f).p_actor,String(ID));assert.ok(!JSON.stringify(dispatched(f)).includes('-43210'));
});
test('check-in sends stable id for repeated Telegram updates, escaped display without parse_mode',async()=>{
 const st={...pair,pet_name:'<b>Жук</b>\n',my_checkin:true};const f=fixture(()=>ok('checked_in',st));const a=await f.fire(msg('/spark'));await f.fire(msg('/spark'));assert.equal(dispatched(f,0).p_request_id,dispatched(f,1).p_request_id);assert.ok(!('parse_mode' in a));assert.match(a.text,/Твоя искра/);
});
test('signed actor scope: private owner mismatch and inline/inaccessible callback cause no mutation',async()=>{
 const f=fixture();await f.fire(button('forgetyes:solo',{chat:{id:777,type:'private'}}));await f.fire({update_id:5,callback_query:{id:'q',inline_message_id:'x',data:'forgetyes:solo',from:{id:ID,is_bot:false}}});await f.fire(button('forgetyes:solo',{date:0}));assert.equal(f.calls.length,0);
});
test('stale destructive confirmation refuses mutation; database tag also required for actor’s current pair',async()=>{
 const f=fixture();const p=await f.fire(msg('/leave'));assert.equal(dispatched(f).p_action,'state');assert.equal(p.reply_markup.inline_keyboard[0][0].callback_data,'leaveyes:'+TAG);
 const stale=await f.fire(button('leaveyes:'+TAG,{date:stamp-601}));assert.match(stale.text,/устарело/);const forged=await f.fire(button('leaveyes:solo'));assert.equal(forged.ok,true);assert.equal(f.calls.length,1);
 const live=await f.fire(button('leaveyes:'+TAG));assert.match(live.text,/Пара завершена/);assert.equal(dispatched(f,1).p_action,'leave');assert.equal(dispatched(f,1).p_arg,TAG);
});
test('forget on solo requires a second click and never accidentally invokes leave',async()=>{
 const f=fixture(p=>ok(p.p_action==='forget'?'forgotten':'state',solo));const p=await f.fire(msg('/forget'));assert.equal(p.reply_markup.inline_keyboard[0][0].callback_data,'forgetyes:solo');const a=await f.fire(button('forgetyes:solo'));assert.equal(dispatched(f,1).p_action,'forget');assert.match(a.text,/удалён/);
 const n=await f.fire(button('cancel'));assert.match(n.text,/не изменилось/);assert.equal(f.calls.length,2);
});
test('explicit reminders, action not a toggle; no text persistence aside from requested pet name',async()=>{
 const f=fixture();await f.fire(msg('/reminders'));await f.fire(button('pref:on'));await f.fire(msg('/reminders off'));await f.fire(msg('/name Ёжик'));await f.fire(msg('/name '+'X'.repeat(25)));await f.fire(msg('личная переписка не должна уходить в БД'));assert.deepEqual(f.calls.map(x=>[x[1].p_action,x[1].p_arg]),[['state',''],['reminders','on'],['reminders','off'],['rename','Ёжик']]);
});
test('refuses invalid callback data without effect, renders domain errors with no private IDs',async()=>{
 const spy=fixture();assert.equal((await spy.fire(button('wrong?'+TAG))).ok,true);assert.equal(spy.calls.length,0);
 for(const code of ['self_invite','invalid_invite','restore_unavailable','stale_confirmation','throttled']){const f=fixture(()=>({...ok(code),ok:false}));const r=await f.fire(button('restore'));assert.equal(r.status,200);assert.ok(r.text.length);assert.ok(!r.text.includes('Серия восстановлена'));assert.ok(!r.text.includes(String(ID)));}
});
test('callback acknowledgement failure is best effort; server errors remain retryable and do not leak credentials',async()=>{
 const f=fixture(()=>ok('checked_in'),goodEnv,true);assert.equal((await f.fire(button('spark'))).status,200);assert.equal(f.calls.length,1);
 const d=fixture(()=>{throw Error('raw database credentials must never be shown');});const r=await d.fire(msg('/spark'));assert.deepEqual(r,{status:503,ok:false,code:'temporarily_unavailable'});
});
test('shared milestones 3/7/14/30 produce a distinct growth message and next goal',async()=>{
 for(const [streak,stage,key] of [[3,1,/Открыта стадия «Бублик»/],[7,2,/Новый этап: Кунжутный/],[14,3,/Новый этап: Румяный/],[30,4,/Новый этап: Золотой/]]){
   const f=fixture(()=>ok('day_complete',{...pair,streak,stage,my_checkin:true,partner_checkin:true}));const r=await f.fire(msg('/spark'));assert.match(r.text,key);assert.match(r.text,stage===4?/Все этапы роста открыты/:/Следующая стадия/);
 }
});
test('Бублек is the product brand, not a forced rename of an existing pet',async()=>{
 for(const oldName of ['Искрик','Имя друга']){
  const f=fixture(()=>ok('state',{...pair,pet_name:oldName,stage:2}));
  const r=await f.fire(msg('/pet'));assert.ok(r.text.includes('🥯 '+oldName+' · Кунжутный'));
  assert.equal(f.calls[0][1].p_action,'state');assert.equal(f.calls.length,1);
 }
 const f=fixture();assert.match((await f.fire(msg('/help'))).text,/Бублека/);
});
