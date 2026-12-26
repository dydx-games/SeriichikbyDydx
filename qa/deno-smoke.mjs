// Deno loopback smoke: import the actual three production TypeScript entry points.
// Only dependency replaced: a local HTTP stand-in for hosted PostgREST.
// Run in a fresh process with --allow-net=127.0.0.1 --allow-env. No .env file.
import assert from "node:assert/strict";
const serve = Deno.serve.bind(Deno);
const fn={}, servers=[], paramsSeen=[];
const listen=handler=>serve({hostname:"127.0.0.1",port:0,onListen:()=>{}},handler);
const service=listen(async req=>{
  const op=new URL(req.url).pathname.replace("/rest/v1/rpc/","");
  assert.equal(req.method,"POST"); assert.equal(req.headers.get("apikey"),"local-service-test");
  const p=await req.json(); paramsSeen.push({op,p});
  if(op==="iskrik_inline_card")return Response.json({ok:true,code:"card",token:({warm:"a",feed:"b",play:"c"})[p.p_mode].repeat(32)});
  if(op==="iskrik_inline_spark")return Response.json({ok:true,code:"day_complete"});
  if(op==="iskrik_claim_reminders")return Response.json([]);
  assert.equal(op,"iskrik_action"); return Response.json({ok:true,code:"state",state:{paired:false}});
});
servers.push(service);
try{
  for(const [k,v] of Object.entries({BOT_TOKEN:"123:test-only",BOT_USERNAME:"local_example_bot",TELEGRAM_WEBHOOK_SECRET:"local-webhook",REMINDER_SECRET:"local-cron",MINI_APP_URL:"https://pages.example/app",SUPABASE_URL:"http://127.0.0.1:"+service.addr.port,SUPABASE_SECRET_KEYS:JSON.stringify({default:"local-service-test"})}))Deno.env.set(k,v);
  // Only override the bind address/port: the production index still decides
  // which handler and which environment/SQL HTTP adapter it actually uses.
  for(const name of ["telegram-webhook","miniapp-api","reminders"]){
    Deno.serve=handler=>{const s=listen(handler);servers.push(s);fn[name]=s.addr.port;return s;};
    await import("../supabase/functions/"+name+"/index.ts");
  }
  Deno.serve=serve;
  const post=async(name,h,body)=>{
    const r=await fetch("http://127.0.0.1:"+fn[name],{method:"POST",headers:{"content-type":"application/json",...h},body:JSON.stringify(body)});
    return {status:r.status,body:await r.json()};
  };
  const secret={"x-telegram-bot-api-secret-token":"local-webhook"}, actor={is_bot:false,id:510}, wh=(n,v)=>post("telegram-webhook",secret,{update_id:n,...v});
  const w=await wh(1,{message:{message_id:3,from:actor,chat:{id:510,type:"private"},text:"/start"}});
  assert.equal(w.status,200);assert.equal(w.body.method,"sendMessage");assert.ok(w.body.text.includes("Бублек"));
  const off=await post("telegram-webhook",{}, {update_id:2});assert.equal(off.status,403);
  const fields={id:"qatest-inline",from:actor,query:"",offset:""};
  const q=await wh(3,{inline_query:fields});assert.equal(q.status,200);assert.equal(q.body.method,"answerInlineQuery");assert.equal(q.body.results.length,3);assert.equal(q.body.is_personal,true);assert.equal(q.body.cache_time,0);
  assert.deepEqual(paramsSeen.filter(x=>x.op==="iskrik_inline_card").map(x=>Object.keys(x.p).sort()),Array.from({length:3},()=>["p_actor","p_mode"]));
  const cb=await wh(4,{callback_query:{id:"qatest-tap",from:actor,inline_message_id:"qa-inline-message",data:q.body.results[0].reply_markup.inline_keyboard[0][0].callback_data}});
  assert.equal(cb.body.method,"answerCallbackQuery");assert.equal(paramsSeen.at(-1).op,"iskrik_inline_spark");
  const mi=await post("miniapp-api",{origin:"https://pages.example"},{initData:"not-authenticated",action:"state"});assert.equal(mi.status,401);
  const cr=await post("reminders",{"x-reminder-secret":"local-cron"},{});assert.deepEqual(cr.body,{ok:true,claimed:0,sent:0,failed:0});
  console.log("OK: 3 real TS entry points through Deno.serve loopback: /start, webhook secret, inline menu, inline callback, Mini App auth, reminders; production RPC adapter to local HTTP fixture.");
}finally{Deno.serve=serve;await Promise.all(servers.map(s=>s.shutdown()));}
