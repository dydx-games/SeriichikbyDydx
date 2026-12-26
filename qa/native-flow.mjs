// Independent acceptance. Synthetic actors only; creates a NEW private PostgreSQL
// cluster on loopback, never connects to a supplied/production database.
// Install PostgreSQL tools and npm pg in a test environment; see REPORT_RU.md.
import assert from "node:assert/strict";
import {createHmac,randomUUID} from "node:crypto";
import {spawn,execFileSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdir,mkdtemp,readFile,readdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,dirname} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {createTelegramHandler} from "../supabase/functions/telegram-webhook/handler.mjs";
import {createMiniHandler} from "../supabase/functions/miniapp-api/handler.mjs";
import {createReminderHandler} from "../supabase/functions/reminders/handler.mjs";
import {constantEqual,readJson} from "../supabase/functions/_shared/server.mjs";
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."), bin=process.env.QA_PG_BIN||"", share=process.env.QA_PG_SHARE||"";
const {Pool}=(await import(process.env.QA_PG_DRIVER?pathToFileURL(resolve(process.env.QA_PG_DRIVER)).href:"pg")).default;
const base=await mkdtemp(join(tmpdir(),"iskrik-qa-")), data=join(base,"db");
const tests=[];let proc,pool,serverLog="";
function passed(title){tests.push(title); console.log("PASS",title);}
async function unusedPort(){const s=createServer();await new Promise((ok,no)=>s.once("error",no).listen(0,"127.0.0.1",ok));const n=s.address().port;await new Promise(r=>s.close(r));return n;}
const tool=n=>bin?join(bin,n):n;
const key="000000000:QA_LOCAL_FAKE_BOT_TOKEN_NOT_A_REAL_CREDENTIAL", settings={BOT_TOKEN:key,BOT_USERNAME:"IskrikTestBot",TELEGRAM_WEBHOOK_SECRET:"local-webhook-credential-for-isolated-tests",REMINDER_SECRET:"local-scheduler-credential-for-isolated-tests",MINI_APP_URL:"https://pages.example/iskrik/"};
const getEnv=k=>settings[k]||"";
const FA=10019, FB=20019, FC=30019, groupId=-900; let uq=1000, rpcCount=0,ackCount=0;const deliveries=[];
const post=(body,headers={})=>new Request("https://example.invalid/functions/v1/test",{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
try{
 const port=await unusedPort();await mkdir(data);
 execFileSync(tool("initdb"),["-D",data,"-U","iskrik_qa","-A","trust","--no-locale","-E","UTF8",...(share?["-L",share]:[])],{stdio:"pipe"});
 proc=spawn(tool("postgres"),["-D",data,"-c","listen_addresses=127.0.0.1","-c","unix_socket_directories=","-c","port="+port,"-c","shared_buffers=16MB","-c","fsync=off","-c","max_connections=30","-c","log_min_messages=error"],{stdio:["ignore","ignore","pipe"]});proc.stderr.on("data",d=>serverLog=(serverLog+d).slice(-6000));
 pool=new Pool({host:"127.0.0.1",port,user:"iskrik_qa",database:"postgres",max:18,connectionTimeoutMillis:1000,statement_timeout:8000});let connected=false;
 for(let n=0;n<100;n++){try{await pool.query("select 1");connected=true;break;}catch{if(proc.exitCode!==null)break;await delay(60)}}
 if(!connected)throw Error("PostgreSQL start failed: "+serverLog);
 const version=(await pool.query("select version() v")).rows[0].v;console.log(version);
 await pool.query("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;");
 const migrations=(await readdir(join(root,"supabase/migrations"))).filter(x=>x.endsWith(".sql")).sort();
 assert.equal(migrations.length,5);
 await pool.query(await readFile(join(root,"supabase/migrations",migrations.shift()),"utf8"));
 // Actual v1 seed state, populated *before* v2 SQL is applied. These synthetic
 // accounts live only inside the temporary cluster created by this script.
 const v1=async(a,verb,arg='',id='')=>(await pool.query("select public.iskrik_action($1::bigint,$2,$3,$4) r",[a,verb,arg,id])).rows[0].r;
 const MA=91001,MB=91002, MC=91003, MD=91004, mt='0123456789abcdef0123456789abcdef', mt2='f123456789abcdef0123456789abcdef';
 const v1Invite=await v1(MA,"invite",mt,"m1"); assert.ok(v1Invite.ok);
 assert.ok((await v1(MB,"join",mt,"m2")).ok);assert.ok((await v1(MA,"rename","Старая Искорка","m3")).ok);
 assert.ok((await v1(MB,"reminders","on","m4")).ok);assert.ok((await v1(MA,"checkin","","m5")).ok);
 assert.ok((await v1(MC,"invite",mt2,"m6")).ok);const old=(await v1(MA,"state")).state;
 for(const path of migrations){
  if(path.includes("bublek.sql")){
    // Seed populated v3.0 data before the *branding-only* upgrade.
    const OA=93001,OB=93002,NA=93003,NB=93004,ot='a123456789abcdef0123456789abcdef',nt='b123456789abcdef0123456789abcdef';
    assert.ok((await v1(OA,"invite",ot,"old-style-invite")).ok);
    assert.ok((await v1(OB,"join",ot,"old-style-join")).ok);
    const oldPair=(await v1(OA,"state")).state;assert.equal(oldPair.pet_name,"Искрик");
    const oldTag=oldPair.pair_tag;
    assert.ok((await v1(OA,"dress",JSON.stringify({pair_tag:oldTag,rev:0,skin:"cream",accessory:"leaf"}),"old-style-dress")).ok);
    const chat=async(a,verb,arg,req="")=>(await pool.query("select public.iskrik_chat($1::bigint,$2,$3,$4) r",[a,verb,JSON.stringify(arg),req])).rows[0].r;
    assert.ok((await chat(OA,"chat_send",{pair_tag:oldTag,text:"Local pre-upgrade receipt"}, "web:"+randomUUID())).ok);
    const bef=(await v1(OA,"state")).state,befChat=await chat(OB,"chat_read",{pair_tag:oldTag});
    await pool.query(await readFile(join(root,"supabase/migrations",path),"utf8"));
    assert.deepEqual((await v1(OA,"state")).state,bef);
    assert.deepEqual(await chat(OB,"chat_read",{pair_tag:oldTag}),befChat);
    assert.equal((await v1(NA,"state")).state.pet_name,"Бублек");
    assert.ok((await v1(NA,"invite",nt,"new-style-invite")).ok);
    assert.ok((await v1(NB,"join",nt,"new-style-join")).ok);
    const fresh=(await v1(NA,"state")).state;assert.equal(fresh.pet_name,"Бублек");
    for(const a of [OA,NA]){const x=(await v1(a,"state")).state;assert.ok((await v1(a,"leave",x.pair_tag,"branding-fixture")).ok);}
    passed("v3.0→v3.1 branding migration: old default/name, outfit, chat and check-in remain; new pair and solo view use new default");
  } else await pool.query(await readFile(join(root,"supabase/migrations",path),"utf8"));
 }
 const migrated=(await v1(MA,"state")).state;
 for(const key of Object.keys(old))assert.deepEqual(migrated[key],old[key],key);
 assert.equal(migrated.ritual.mine,"warm");assert.equal(migrated.week.length,7);assert.equal(migrated.week.at(-1).mine,true);
 assert.equal((await v1(MB,"state")).state.reminders,true);
 assert.ok((await v1(MD,"join",mt2,"m7")).ok);assert.equal((await v1(MA,"checkin","","m5")).code,"checked_in");
 assert.equal((await pool.query("select count(*)::int n from iskrik_private.card_seeds")).rows[0].n,2);
 for(const a of [MA,MC]){const x=(await v1(a,"state")).state;assert.ok((await v1(a,"leave",x.pair_tag,"release-fixture")).ok);}
 passed("forward migration on populated v1: pair, name, opt-in, incomplete day, receipt and invitation survive");
 async function rpc(name,p){const c=await pool.connect();rpcCount++;try{await c.query("BEGIN");await c.query("SET LOCAL ROLE service_role");
 const api={
 iskrik_chat:             ["SELECT public.iskrik_chat($1::bigint,$2,$3,$4) value",[p.p_actor,p.p_action,p.p_arg,p.p_request_id]],
 iskrik_action:           ["SELECT public.iskrik_action($1::bigint,$2,$3,$4) value",[p.p_actor,p.p_action,p.p_arg,p.p_request_id]],
 iskrik_inline_card:      ["SELECT public.iskrik_inline_card($1::bigint,$2) value",[p.p_actor,p.p_mode]],
 iskrik_inline_spark:     ["SELECT public.iskrik_inline_spark($1::bigint,$2,$3) value",[p.p_actor,p.p_token,p.p_request_id]],
 iskrik_claim_reminders:  ["SELECT public.iskrik_claim_reminders($1::integer) value",[p.p_limit]]};
 assert.ok(Object.hasOwn(api,name));const r=await c.query(...api[name]);
 await c.query("COMMIT");return r.rows[0].value;}catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}}
 const privileges=(await pool.query("select r,has_function_privilege(r,'public.iskrik_action(bigint,text,text,text)','execute') api,has_schema_privilege(r,'iskrik_private','usage') tables from unnest(array['anon','authenticated','service_role']) r order by r")).rows;
 assert.deepEqual(privileges.map(p=>[p.r,p.api,p.tables]),[["anon",false,false],["authenticated",false,false],["service_role",true,false]]);
 const tables=(await pool.query("select relrowsecurity from pg_class where relkind='r' and relnamespace='iskrik_private'::regnamespace")).rows;assert.ok(tables.length>=4&&tables.every(r=>r.relrowsecurity));passed("domain RPC grants, private schema and row-security flags");
 const webhook=createTelegramHandler({env:getEnv,rpc,constantEqual,readJson,fetchImpl:async(url,params)=>{assert.ok(url.endsWith("/answerCallbackQuery"));assert.ok(JSON.parse(params.body).callback_query_id);ackCount++;return Response.json({ok:true,result:true})}});
 const web=createMiniHandler({getEnv,callRpc:rpc});
 const reminder=createReminderHandler({getEnv,callRpc:rpc,send:async chat=>{deliveries.push(chat);return true;}});
 function update(actor,text,{group=false,callback=false,id=++uq}={}){const person={id:actor,is_bot:false,first_name:"QA"},message={message_id:id,date:Math.floor(Date.now()/1000),chat:{id:group?groupId:actor,type:group?"group":"private"},from:person,text};return callback?{update_id:id,callback_query:{id:"q"+id,from:person,message,data:text}}:{update_id:id,message};}
 async function wh(u){const r=await webhook(post(u,{"X-Telegram-Bot-Api-Secret-Token":settings.TELEGRAM_WEBHOOK_SECRET}));assert.equal(r.status,200);return await r.json();}
 function init(actor,age=0){const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)-age),query_id:"test.query",user:JSON.stringify({id:actor,is_bot:false,first_name:"QA"})});p.sort();const sk=createHmac("sha256","WebAppData").update(key).digest();const hash=createHmac("sha256",sk).update([...p].map(([a,b])=>a+"="+b).join("\n")).digest("hex");p.set("hash",hash);return p.toString();}
 async function mini(actor,action="state",arg="",opt={}){const resp=await web(post({initData:opt.initData??init(actor),action,arg,...(action==="state"?{}:{requestId:opt.requestId??randomUUID()})},{Origin:opt.origin??"https://pages.example"}));return {status:resp.status,body:await resp.json()};}
 async function state(a){const s=await mini(a);assert.equal(s.status,200);assert.equal(s.body.ok,true);return s.body.state;}
 const before=rpcCount;assert.equal((await webhook(post(update(FA,"/start")))).status,403);assert.equal((await mini(FA,"state","",{initData:""})).status,401);assert.equal((await mini(FA,"state","",{initData:init(FA,3700)})).status,401);assert.equal((await mini(FA,"state","",{origin:"https://other.example"})).status,403);assert.equal((await reminder(post({}))).status,401);assert.equal(rpcCount,before);passed("missing service credentials, expired session and unlisted browser origin do not reach DB");
 const anon=await wh(update(FA,"/start"));assert.match(anon.text,/Бублек.+питомец на двоих/);assert.match(anon.text,/Крошка/);const b0=rpcCount;assert.deepEqual(await wh(update(FA,"привет",{group:true})),{ok:true});assert.deepEqual(await wh(update(FA,"/spark",{group:true})),{ok:true});assert.equal(rpcCount,b0);passed("ordinary and unaddressed group messages ignored before storage");
 const invU=update(FA,"/invite"), inv=await wh(invU), code=inv.text.match(/pet_([a-f0-9]{32})/)[1];
 assert.equal((await wh(invU)).text,inv.text);const opener=await wh(update(FB,"/start pet_"+code));assert.equal((await state(FB)).paired,false);const joinCode=opener.reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.startsWith("join:")).callback_data;
 const self=await wh(update(FA,joinCode,{callback:true}));assert.match(self.text,/твоя ссылка/i);
 await Promise.all([wh(update(FB,joinCode,{callback:true})),wh(update(FC,joinCode,{callback:true}))]);const sb=await state(FB),sc=await state(FC);
 assert.notEqual(sb.paired,sc.paired);const peer=sb.paired?FB:FC, outsider=sb.paired?FC:FB;
 assert.equal((await state(FA)).paired,true);assert.equal((await pool.query("select count(*)::int n from iskrik_private.people where nest is not null")).rows[0].n,2);
 passed("one-use link: owner consent, explicit peer consent, request replay and concurrent join race over separate PostgreSQL connections");
 const tag=(await state(FA)).pair_tag;
 const recentDay=(await state(FA)).day;
 await pool.query("insert into iskrik_private.days(nest,day,seat1,seat2) select id,$1::date - n,true,true from iskrik_private.nests cross join generate_series(1,2)n", [recentDay]);
 const aspark=update(FA,"/spark"), token=randomUUID();
 const checks=await Promise.all([wh(aspark),wh(aspark),...Array.from({length:6},()=>mini(peer,"checkin","",{requestId:token}))]);assert.ok(checks.slice(2).every(x=>x.body.ok));
 const hatch=await state(FA);assert.equal(hatch.streak,3);assert.equal(hatch.stage,1);assert.equal(hatch.my_checkin,true);assert.equal(hatch.partner_checkin,true);
 const todayN=await pool.query("select count(*)::int n from iskrik_private.days where day=$1 and seat1 and seat2",[recentDay]);assert.equal(todayN.rows[0].n,1);
 passed("concurrent explicit bot /spark + Mini App with repeated updates: 3rd shared day unlocks the first growth stage exactly once");
 const nm=await mini(FA,"rename","Солнечный");assert.equal(nm.body.ok,true);assert.equal((await state(peer)).pet_name,"Солнечный");assert.equal((await state(outsider)).paired,false);
 const inside=await wh(update(FA,"/spark@IskrikTestBot",{group:true}));assert.equal(inside.chat_id,groupId);assert.doesNotMatch(inside.text,/Солнечный|напарник|Серия:|рекорд/i);passed("shared rename, per-user view and content-free group acknowledgement");
 await pool.query("delete from iskrik_private.days");await pool.query("insert into iskrik_private.days(nest,day,seat1,seat2) select id,$1::date - n,true,true from iskrik_private.nests cross join generate_series(2,4)n",[recentDay]);
 assert.equal((await state(FA)).can_restore,true);const bridges=await Promise.all([mini(FA,"restore"),mini(peer,"restore")]);
 assert.equal(bridges.filter(r=>r.body.ok).length,1);assert.equal((await state(FA)).streak,3);
 await mini(FA,"checkin");await mini(peer,"checkin");const postBridge=await state(peer);assert.equal(postBridge.streak,4);assert.equal(postBridge.best,4);assert.equal(postBridge.can_restore,false);
 passed("parallel 48-hour restoration repairs one missed day without awarding an unearned day");
 await pool.query("update iskrik_private.nests set timezone=(select name from pg_timezone_names where extract(hour from statement_timestamp() at time zone name)=19 and name not like 'posix/%' order by name limit 1)");
 const dayRem=(await state(FA)).day;await pool.query("delete from iskrik_private.days where day=$1",[dayRem]);
 const cron=async()=>await (await reminder(post({},{"x-reminder-secret":settings.REMINDER_SECRET}))).json();assert.equal((await cron()).sent,0);assert.equal((await mini(FA,"reminders","on")).body.ok,true);await Promise.all([cron(),cron()]);assert.deepEqual(deliveries,[String(FA)]);await mini(FA,"reminders","off");passed("reminders off by default, concurrent scheduler claims at most once to opt-in test actor");
 const quit=await wh(update(FA,"/leave"));const yes=quit.reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.startsWith("leaveyes:")).callback_data;assert.equal((await state(peer)).paired,true);assert.equal(yes,"leaveyes:"+tag);await wh(update(FA,yes,{callback:true}));assert.equal((await state(peer)).paired,false);
 const inv2=(await wh(update(FA,"/invite"))).text.match(/pet_([a-f0-9]{32})/)[1];await wh(update(peer,"join:"+inv2,{callback:true}));await wh(update(FA,yes,{callback:true}));assert.equal((await state(FA)).paired,true);
 await wh(aspark);assert.equal((await state(FA)).my_checkin,false);passed("delayed Telegram retry after ordinary leave and a new pair cannot check in for the new pet");
 const forget=await wh(update(FA,"/forget"));const confirm=forget.reply_markup.inline_keyboard.flat().find(x=>x.callback_data?.startsWith("forgetyes:")).callback_data;await wh(update(FA,confirm,{callback:true}));assert.equal((await state(peer)).paired,false);assert.equal((await pool.query("select count(*)::int n from iskrik_private.people where actor=$1",[FA])).rows[0].n,0);
 passed("two-step departure/deletion, old pair confirmation does not unlink new pair, deleted profile removed");
 await pool.query("insert into iskrik_private.receipts(actor,request_id,action,code,ok,created_at) values(90019,'qa:expired','checkin','checked_in',true,statement_timestamp()-interval '10 days')");
 await wh(update(outsider,"/invite"));assert.equal((await pool.query("select count(*)::int n from iskrik_private.receipts where actor=90019 and request_id='qa:expired'")).rows[0].n,0);
 passed("no-Cron maintenance: an ordinary action purges an expired synthetic receipt");
 await (await import("./inline-flow.mjs")).inlineFlow({pool,passed,wh,mini,state,update,FA:800101,FB:800102,FC:800103});
 await (await import("./custom-flow.mjs")).customFlow({pool,passed,wh,mini,state,update,readLog:()=>serverLog});
 console.log(JSON.stringify({scenariosPassed:tests.length,callbackAcks:ackCount,outboundTelegramRequests:0,tests},null,2));
} catch(e){console.error(e);process.exitCode=1;} finally{
 if(pool)await pool.end();if(proc && proc.exitCode===null){const ex=new Promise(r=>proc.once("exit",r));proc.kill("SIGTERM");await ex;}await rm(base,{recursive:true,force:true});
}
