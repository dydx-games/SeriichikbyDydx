import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {verifyInitData,constantEqual,readJson} from "../supabase/functions/_shared/server.mjs";
import {createMiniHandler} from "../supabase/functions/miniapp-api/handler.mjs";
import {createReminderHandler} from "../supabase/functions/reminders/handler.mjs";
import {setup} from "../scripts/setup-telegram.mjs";
import {publicConfig} from "../scripts/prepare-pages.mjs";
const now=1950000000000, token="12345:LOCAL_TEST_PLACEHOLDER_ONLY", origin="https://example.test";
const dateStr=String(Math.floor(now/1000));
function signed(when=dateStr,user={id:123456789123,first_name:"Искра + & 🔥"},other={}) {
  const values={auth_date:when,user:JSON.stringify(user),query_id:"fake-one",...other};
  const source=Object.keys(values).sort().map(k=>k+"="+values[k]).join("\n");
  const key=createHmac("sha256","WebAppData").update(token).digest();
  return new URLSearchParams({...values,hash:createHmac("sha256",key).update(source).digest("hex")}).toString();
}
const uuid="50a7c7a6-2121-443d-bbeb-e001813c4e60";
const env=k=>({BOT_TOKEN:token,MINI_APP_URL:origin+"/app/",REMINDER_SECRET:"test-only-credential"}[k]||"");
test("Telegram signed fields: UTF-8/escaped values, sorted keys, includes recent signature field",async()=>{
  assert.equal(await verifyInitData(signed(undefined,undefined,{signature:"with_plus/+=="}),token,now),"123456789123");
});
test("initData rejects expired/future/malformed values, duplicate keys and unknown signing token",async()=>{
  const past=signed(String(+dateStr-3601)), future=signed(String(+dateStr+31));
  for (const x of [past,future,signed()+"&user=x",signed().replace("fake-one","fake-two"),"user=foo&hash=no",signed(undefined,{id:-1}),signed(undefined,{id:1,is_bot:true})])assert.equal(await verifyInitData(x,token,now),null);
  assert.equal(await verifyInitData(signed(),"another",now),null);
  assert.equal(await constantEqual("",""),false);
});
test("API authenticates actual actor; does not trust body identity; idempotency key namespaced",async()=>{
  const calls=[];const handle=createMiniHandler({getEnv:env,now:()=>now,callRpc:async(n,p)=>{calls.push([n,p]);return {ok:true,code:"checked_in",state:{paired:true}};}});
  const body={initData:signed(),action:"checkin",requestId:uuid,userId:7};
  const r=await handle(new Request(origin,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)}));
  assert.equal(r.status,200);assert.equal(r.headers.get("Access-Control-Allow-Origin"),origin);assert.equal(calls[0][1].p_actor,"123456789123");assert.equal(calls[0][1].p_request_id,"web:"+uuid);
});
test("API rejects missing origin, post from different origin, missing proof, invalid actions/arguments and unkeyed mutation",async()=>{
  const h=createMiniHandler({getEnv:env,now:()=>now,callRpc:()=>assert.fail()});
  const req=(b,o=origin)=>new Request(origin,{method:"POST",headers:{origin:o,"Content-Type":"application/json"},body:JSON.stringify(b)});
  for(const [b,o,code] of [[{},origin,401],[{},"https://other.invalid",403],[{initData:signed(),action:"forget"},origin,400],[{initData:signed(),action:"checkin"},origin,400],[{initData:signed(),action:"rename",arg:"\nA",requestId:uuid},origin,400]]) assert.equal((await h(req(b,o))).status,code);
  assert.equal((await h(new Request(origin,{method:"OPTIONS",headers:{origin}}))).status,204);
  await assert.rejects(readJson(req({x:"x".repeat(200)}),32));
});
test("reminders fail closed; claim once and report delivery failures without leaking recipient",async()=>{
  let called=0; const h=createReminderHandler({getEnv:env,callRpc:async (n,p)=>{called++;assert.equal(n,"iskrik_claim_reminders");return [{chat_id:12},{chat_id:13}];},send:async x=>x==="12"});
  assert.equal((await h(new Request(origin,{method:"POST"}))).status,401);assert.equal(called,0);
  const x=await h(new Request(origin,{method:"POST",headers:{"x-reminder-secret":"test-only-credential"}}));assert.equal(x.status,207);assert.deepEqual(await x.json(),{ok:false,claimed:2,sent:1,failed:1});
});
test("setup verifies username before changing remote config; webhook registered with header secret and queue intact",async()=>{
  const args={username:"example_test_bot",secret:"a".repeat(40),webhook:"https://site.test/functions/v1/telegram-webhook",mini:""};
  const calls=[];const f=async(m,b)=>{calls.push([m,b]);if(m==="getMe")return {id:123, username:args.username,is_bot:true,supports_inline_queries:true};if(m==="getWebhookInfo")return {url:args.webhook,allowed_updates:["message","callback_query","inline_query"]};return true;};
  await setup(args,f); const wh=calls.find(c=>c[0]==="setWebhook")[1];assert.equal(wh.secret_token,args.secret);assert.equal(wh.drop_pending_updates,false);assert.deepEqual(wh.allowed_updates,["message","callback_query","inline_query"]);
  let count=0;await assert.rejects(setup(args,async()=>{count++;return {username:"wrong",is_bot:true};}));assert.equal(count,1);
});
test("Pages gets only two public values, never credentials",()=>{
  assert.deepEqual(publicConfig("https://site.test/functions/v1/miniapp-api","@example_bot"),{apiUrl:"https://site.test/functions/v1/miniapp-api",botUsername:"example_bot"});
  assert.throws(()=>publicConfig("https://x:y@z.example/functions/v1/miniapp-api",""));
});

test('v2 Mini App care validates one of three rituals and always uses authenticated actor',async()=>{
 const calls=[];const handle=createMiniHandler({getEnv:env,now:()=>now,callRpc:async(n,p)=>{calls.push(p);return {ok:true,code:'ok'};}});
 for(const mode of ['warm','feed','play','extra',null]){
  const req=new Request(origin,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({initData:signed(),action:'care',arg:mode,requestId:uuid,actor:42})});
  assert.equal((await handle(req)).status,['warm','feed','play'].includes(mode)?200:400);
 }
 assert.equal(calls.length,3); assert.ok(calls.every(p=>p.p_actor==='123456789123' && p.p_action==='care'));
});
test('setup requires inline; can configure it explicitly without weakening group privacy',async()=>{
 const args={username:'example_test_bot',secret:'b'.repeat(40),webhook:'https://site.test/functions/v1/telegram-webhook'};let enabled=false;const calls=[];
 const fake=async(m,b)=>{calls.push([m,b]);if(m==='getMe')return {id:123,is_bot:true,username:args.username,supports_inline_queries:enabled};
 if(m==='setMySettings'){enabled=true;return true} if(m==='getWebhookInfo')return {url:args.webhook,allowed_updates:['message','inline_query','callback_query']};return true;};
 await assert.rejects(setup(args,fake),/setinline/);assert.deepEqual(calls.map(x=>x[0]),['getMe']);calls.length=0;
 const r=await setup({...args,enableInline:true},fake);assert.equal(r.inline,true);
 assert.deepEqual(Object.keys(calls.find(x=>x[0]==='setMySettings')[1]).sort(),['inline_query_placeholder','supports_inline_queries']);
 assert.equal(calls.find(x=>x[0]==='setWebhook')[1].drop_pending_updates,false);
});
