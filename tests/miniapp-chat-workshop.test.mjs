import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createMiniHandler} from '../supabase/functions/miniapp-api/handler.mjs';
const uid=987674328741,now=1793115900000,token='1234:LOCAL_FIXTURE_ONLY',origin='https://pet.example',tag='e1'.repeat(16),id='41ca41d6-8c76-4eff-88c4-b838bfa071da';
function signed(date=now/1000){
 const p={auth_date:String(date),query_id:'test-123',user:JSON.stringify({id:uid,is_bot:false})};const sorted=Object.keys(p).sort().map(k=>k+'='+p[k]).join('\n');
 const key=createHmac('sha256','WebAppData').update(token).digest();return new URLSearchParams({...p,hash:createHmac('sha256',key).update(sorted).digest('hex')}).toString();
}
function bed(db) {
 const calls=[];const h=createMiniHandler({getEnv:k=>({MINI_APP_URL:origin+'/mini/',BOT_TOKEN:token}[k]),now:()=>now,callRpc:async(n,p)=>{calls.push({n,p});return db?db(n,p):{ok:true,code:p.p_action};}});
 const req=(action,arg,more={},o=origin)=>h(new Request('https://edge.example/rpc',{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify({initData:signed(),action,arg:typeof arg==='string'?arg:JSON.stringify(arg),...more})}));
 return {calls,req};
}
test('in-app chat: signed actor, correct dedicated RPC, no spectator fields, read cursors and replay-stable writes',async()=>{
 const text='Удачи завтра!\n🤝🏽';
 const f=bed((_,p)=>({ok:true,code:p.p_action==='chat_send'?'chat_sent':'chat_read',messages:[{id:2,mine:true,at:'2026-01-03T11:15:00Z',text}],has_more:false}));
 for(const arg of [{pair_tag:tag},{pair_tag:tag,after:1},{pair_tag:tag,before:550}]){const r=await f.req('chat_read',arg,{actor:1,partner_id:2});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal((await r.json()).messages[0].text,text);assert.equal(f.calls.at(-1).p.p_request_id,'');}
 for(let i=0;i<2;i++){const r=await f.req('chat_send',{pair_tag:tag,text},{requestId:id,userId:2});assert.equal((await r.json()).code,'chat_sent');}
 assert.ok(f.calls.every(x=>x.n==='iskrik_chat'&&x.p.p_actor===String(uid)));assert.deepEqual(f.calls[3],f.calls[4]);assert.deepEqual(f.calls[3].p,{p_actor:String(uid),p_action:'chat_send',p_arg:JSON.stringify({pair_tag:tag,text}),p_request_id:'web:'+id});
});
test('malformed/cross-scope chat payloads, expired/unverified sender and wrong origins never reach history or mutations',async()=>{
 const f=bed(()=>assert.fail());
 for(const arg of [null,{},[],{pair_tag:tag,after:-1},{pair_tag:tag,before:0},{pair_tag:tag,after:2147483648},{pair_tag:tag,before:-4},{pair_tag:tag,before:'10'},{pair_tag:tag,after:1,before:12},{pair_tag:tag,actor:1},{pair_tag:'invalid'}])assert.equal((await f.req('chat_read',arg)).status,400);
 for(const text of ['', ' \t\n ', '🍐'.repeat(1001),124,null,'a\u0000x','\u202A','x\uDC00'])assert.equal((await f.req('chat_send',{pair_tag:tag,text},{requestId:id})).status,400);
 for(const arg of [{pair_tag:tag,text:'x',other:4},{pair_tag:'solo',text:'x'},'oops'])assert.equal((await f.req('chat_send',arg,{requestId:id})).status,400);
 const a={pair_tag:tag,text:'private'};
 assert.equal((await f.req('chat_send',a)).status,400);
 assert.equal((await f.req('chat_send',a,{requestId:id},'https://unknown.example')).status,403);
 assert.equal((await f.req('chat_read',{pair_tag:tag},{initData:signed(now/1000-3650)})).status,401);
 assert.equal((await f.req('chat_send',a,{requestId:id,initData:'user=untrusted'})).status,401);
 assert.equal(f.calls.length,0);
});
test('chat API propagates stale pair / throttling without converting them into success; temporary errors do not echo private text',async()=>{
 for(const code of ['stale_chat','throttled']){
  const f=bed(()=>({ok:false,code}));const r=await f.req('chat_send',{pair_tag:tag,text:'секрет пары'},{requestId:id});assert.deepEqual(await r.json(),{ok:false,code});
 }
 const f=bed(()=>{throw Error('секрет пары')});const r=await f.req('chat_read',{pair_tag:tag});assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,code:'TEMPORARY'});
});
test('wardrobe Mini API allowlists patch, keeps original version for DB conflict handling and ignores forged actor',async()=>{
 const patch={pair_tag:tag,rev:53,skin:'moss',accessory:'crown',decor:'radio',scene:'tram'};
 const f=bed(()=>({ok:false,code:'look_locked',state:{paired:true}}));const r=await f.req('dress',patch,{requestId:id,actor:7});
 assert.equal(r.status,200);assert.equal((await r.json()).code,'look_locked');
 assert.deepEqual(f.calls[0],{n:'iskrik_action',p:{p_actor:String(uid),p_action:'dress',p_arg:JSON.stringify(patch),p_request_id:'web:'+id}});
 for(const bad of [{...patch,rev:-1},{...patch,rev:'0'},{...patch,coins:42},{...patch,skin:'unknown'},[],{},null,{pair_tag:tag,rev:4}])assert.equal((await f.req('dress',bad,{requestId:id})).status,400);
 assert.equal((await f.req('dress',patch)).status,400);assert.equal(f.calls.length,1);
});
test('multiline and emoji chat keeps actual boundaries; opens empty history with after zero',async()=>{
 const f=bed();
 let r=await f.req('chat_send',{pair_tag:tag,text:' \tпривет\r\n👩🏽‍🚀\rмир \n'},{requestId:id});
 assert.equal(r.status,200);assert.equal(JSON.parse(f.calls.at(-1).p.p_arg).text,'привет\n👩🏽‍🚀\nмир');
 r=await f.req('chat_read',{pair_tag:tag,after:0});assert.equal(r.status,200);
 r=await f.req('chat_send',{pair_tag:tag,text:'🦊'.repeat(1000)},{requestId:id});assert.equal(r.status,200);
});
