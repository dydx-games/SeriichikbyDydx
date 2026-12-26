// Complete edge handler → local PostgreSQL v3 acceptance; synthetic identities,
// isolated cluster and transport. No outgoing notifications, real users or tokens.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
export async function customFlow({pool,passed,wh,mini,state,update,readLog}) {
 const A=830001,B=830002,C=830003,D=830004;
 const start=async(a,b)=>{
   const u=await wh(update(a,"/invite"));const tok=u.text.match(/pet_([a-f0-9]{32})/)[1];
   await wh(update(b,"join:"+tok,{callback:true}));const s=await state(a);assert.ok(s.paired);return s.pair_tag;
 };
 const r=await start(A,B),other=await start(C,D), keys=x=>x.reply_markup?.inline_keyboard?.flat().map(i=>i.callback_data)??[];
 const initial={skin:"amber",accessory:"none",scene:"meadow",decor:"none",rev:0};
 assert.deepEqual((await state(A)).look,initial);assert.deepEqual((await state(B)).look,initial);
 const style=await wh(update(A,"/style"));assert.ok(keys(style).includes("rack:a"));const rack=await wh(update(A,"rack:a",{callback:true}));
 const item=keys(rack).find(x=>x.startsWith("try:")&&x.endsWith("_scarf"));assert.ok(item);
 const sample=await wh(update(A,item,{callback:true})), wear=keys(sample).find(x=>x.startsWith("wear:"));
 assert.ok(wear);assert.deepEqual((await state(B)).look,initial);
 const crown=keys(rack).find(x=>x.endsWith("_crown"));assert.ok(crown);assert.ok(!keys(await wh(update(A,crown,{callback:true}))).some(x=>x.startsWith("wear:")));
 await wh(update(A,"style",{callback:true}));assert.deepEqual((await state(A)).look,initial);
 const apply=update(A,wear,{callback:true});await wh(apply);await wh(apply);assert.deepEqual((await state(B)).look,{...initial,accessory:"scarf",rev:1});
 passed("private wardrobe: preview/cancel never save; locked preview has no apply; one applied bot callback is visible to both and replay-safe");
 const dress=(a,data,opts)=>mini(a,"dress",JSON.stringify(data),opts);const changed=await Promise.all([dress(A,{pair_tag:r,rev:1,skin:"cream"}),dress(B,{pair_tag:r,rev:1,scene:"attic"})]);
 assert.deepEqual(changed.map(x=>x.body.code).sort(),["dressed","stale_look"]);
 assert.deepEqual((await state(A)).look,(await state(B)).look);
 assert.equal((await dress(A,{pair_tag:r,rev:2,accessory:"crown"})).body.code,"look_locked");
 assert.equal((await dress(C,{pair_tag:r,rev:2,skin:"moss"})).body.ok,false);assert.equal((await state(C)).look.rev,0);
 const forged=await dress(A,{pair_tag:r,rev:2,skin:"unknown"});assert.equal(forged.status,400);
 assert.deepEqual(await wh(update(A,"обычное сообщение вне мини-приложения",{group:true})),{ok:true});assert.equal((await state(A)).my_checkin,false);
 passed("independent wardrobe sessions: one stale concurrent writer, same look across devices, locked/other pair/unknown item rejected; no chat/group scraping");
 const jr=(a,tag=r,extra={})=>mini(a,"chat_read",JSON.stringify({pair_tag:tag,...extra}));
 const js=(a,text,tag=r,opt)=>mini(a,"chat_send",JSON.stringify({pair_tag:tag,text}),opt);
 assert.equal((await mini(A,"chat_read",JSON.stringify({pair_tag:r}),{initData:""})).status,401);
 const startChat=await jr(A);assert.equal(startChat.status,200);assert.equal(startChat.body.ok,true);assert.deepEqual(startChat.body.messages,[]);
 assert.equal((await jr(C)).body.ok,false);assert.equal((await js(C,"other pair")).body.ok,false);
 const first="Синтетическое письмо: <b>текст</b> 🐾";const receipt=randomUUID();
 const sends=await Promise.all([js(A,first,r,{requestId:receipt}),js(A,first,r,{requestId:receipt})]);assert.ok(sends.every(i=>i.body.ok));assert.ok(sends.every(x=>x.body.state.look.rev===2));
 assert.equal((await js(A,"альтернативное содержимое",r,{requestId:receipt})).body.ok,false);
 const mine=(await jr(A)).body.messages,theirs=(await jr(B)).body.messages;
 assert.equal(mine.length,1);assert.equal(theirs.length,1);assert.equal(mine[0].mine,true);assert.equal(theirs[0].mine,false);
 assert.equal(mine[0].text,first);assert.equal(theirs[0].text,first);assert.ok(Number.isInteger(mine[0].id)&&Number.isFinite(Date.parse(mine[0].at)));
 assert.equal((await state(A)).my_checkin,true);assert.equal((await state(A)).partner_checkin,false);assert.equal((await jr(C,other)).body.messages.length,0);
 passed("authenticated isolated pair conversation: retry creates one plain-text message, server-projected author per reader, no cross-pair visibility, sender spark only");
 const inline=await wh({update_id:880001,inline_query:{id:"local-qa-query",from:{id:B,is_bot:false,first_name:"Local"},query:"",offset:""}});
 const inlineHit={update_id:880002,callback_query:{id:"local-qa-pressed",from:{id:B,is_bot:false,first_name:"Local"},inline_message_id:"qa-inline",chat_instance:"qa",data:inline.results[0].reply_markup.inline_keyboard.flat()[0].callback_data}};
 await Promise.all([js(B,"Синтетический ответ"),wh(update(B,"/spark")),wh(inlineHit)]);
 const complete=await state(A);assert.ok(complete.my_checkin&&complete.partner_checkin);assert.equal(complete.streak,1);
 assert.equal((await pool.query("select count(*)::int n from iskrik_private.days where nest=$1 and day=$2",[r,complete.day])).rows[0].n,1);
 assert.equal((await jr(A)).body.messages.length,2);assert.equal((await jr(A,r,{after:mine[0].id})).body.messages.length,1);
 assert.ok(!(await js(A," ".repeat(3))).body.ok);assert.ok(!(await js(A,"ы".repeat(1001))).body.ok);assert.ok(!(await js(A,"UUID",r,{requestId:"wrong"})).body.ok);
 assert.ok(!JSON.stringify(inline.results).includes(first));assert.ok(!String(readLog()).includes(first));
 const chrome=await jr(A);assert.ok(chrome.body.messages.every(x=>!Object.keys(x).some(k=>["actor","user_id","raw","initData","pair_tag"].includes(k))));
 for(const [role,allow] of [["anon",false],["authenticated",false],["service_role",true]]) {
   const q=await pool.query("select has_function_privilege($1,'public.iskrik_chat(bigint,text,text,text)','execute') privilege",[role]);assert.equal(q.rows[0].privilege,allow);
 }
 passed("chat/inline/manual convergence: both users earn exactly one shared day; cursors, length limits, identifier checks, private RPC permissions, no message in public card or DB log");
 const both=await Promise.all([js(C,"Привет",other),js(D,"Встречаемся в атласе",other)]);assert.ok(both.every(x=>x.body.ok));assert.equal((await state(C)).streak,1);
 for(let i=0;i<7;i++)assert.ok((await js(C,"Сообщение "+i,other)).body.ok);
 assert.equal((await js(C,"Ещё",other)).body.code,"throttled");
 // Volume and age boundaries are seeded directly into *this isolated cluster*;
 // one real HTTP mutation then invokes the normal retention path. No clock changes.
 await pool.query("insert into iskrik_private.chat_lines(nest,seq,seat,request_id,body) select $1,n,1,'qa:range:'||n,'Номер '||n from generate_series(10,260)n",[other]);
 await pool.query("update iskrik_private.chat_threads set last_seq=260 where nest=$1",[other]);
 await pool.query("update iskrik_private.chat_lines set created_at=statement_timestamp()-interval '8 days' where nest=$1 and seq in (259,260)",[other]);
 const top=(await jr(C,other)).body;assert.equal(top.messages.length,30);assert.equal(top.has_more,true);
 assert.equal(top.messages.at(-1).id,258);assert.deepEqual(top.messages.map(e=>e.id),Array.from({length:30},(_,i)=>229+i));
 const prev=(await jr(D,other,{before:top.messages[0].id})).body;assert.equal(prev.messages.at(-1).id,228);
 assert.ok((await js(D,"Новое сообщение",other)).body.ok);
 const count=async(tag,table="chat_lines")=>(await pool.query("select count(*)::int n from iskrik_private."+table+" where nest=$1",[tag])).rows[0].n;
 assert.ok((await count(other))<=240);assert.equal((await pool.query("select count(*)::int n from iskrik_private.chat_lines where nest=$1 and created_at<statement_timestamp()-interval '7 days'",[other])).rows[0].n,0);
 assert.equal((await pool.query("select count(*)::int n from iskrik_private.receipts where actor=$1 and to_jsonb(receipts)::text like $2",[A,"%"+first+"%"])).rows[0].n,0);
 await pool.query("update iskrik_private.chat_lines set created_at=statement_timestamp()-interval '8 days' where nest=$1 and seq=258",[other]);
 const pc=await pool.connect();try{await pc.query("begin");await pc.query("set local role service_role");assert.ok((await pc.query("select public.iskrik_chat_purge() n")).rows[0].n>=1);await pc.query("commit")}finally{pc.release()}
 assert.ok(!(await jr(D,other)).body.messages.some(m=>m.id===258));
 passed("chat-only pair messages complete one day; rate burst enforced, latest/older pages chronological, seven-day visibility + purge and 240-line cap; receipts do not contain text");
 const quit=update(A,"leaveyes:"+r,{callback:true});await wh(quit);assert.equal(await count(r),0);assert.equal(await count(r,"chat_threads"),0);assert.ok(!(await jr(B)).body.ok);assert.ok(!(await js(A,"stale")).body.ok);
 const r2=await start(A,B);assert.notEqual(r2,r);assert.deepEqual((await jr(A,r2)).body.messages,[]);
 assert.ok(!(await js(A,first,r,{requestId:receipt})).body.ok);assert.equal((await state(A)).my_checkin,false);
 assert.ok((await js(B,"QA temporary",r2)).body.ok);await wh(update(B,"forgetyes:"+r2,{callback:true}));assert.equal(await count(r2),0);assert.equal(await count(r2,"chat_threads"),0);assert.ok(!(await jr(A,r2)).body.ok);
 passed("departure and deletion: former members cannot read/send; re-pair starts with empty conversation; old retries cannot light a new day");
}
