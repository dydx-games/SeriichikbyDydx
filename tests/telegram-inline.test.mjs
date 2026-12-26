import test from "node:test";
import assert from "node:assert/strict";
import {createTelegramHandler} from "../supabase/functions/telegram-webhook/handler.mjs";
import {readJson,constantEqual} from "../supabase/functions/_shared/server.mjs";

const owner=7212345678901,partner=7212345678902,outsider=7212345678903;
const tokens={warm:"1".repeat(32),feed:"2".repeat(32),play:"3".repeat(32)};
const actor=id=>({id,is_bot:false,first_name:"PERSON_NAME_NEVER_PUBLIC"});
const iq=(id=owner,query="",offset="")=>({update_id:3001,inline_query:{id:"query_1",from:actor(id),query,offset,chat_type:"group",location:{latitude:0,longitude:0}}});
const tap=(id,data,update_id=3002)=>({update_id,callback_query:{id:"callback_1",from:actor(id),chat_instance:"CHAT_INSTANCE_NEVER_STORE",inline_message_id:"INLINE_MSG_NEVER_STORE",data}});
const message=(text,id=owner)=>({update_id:3003,message:{text,from:actor(id),chat:{id,type:"private"}}});
const paired={paired:true,pet_name:"PRIVATE_PET_NAME",pair_tag:"PRIVATE_PAIR_TAG",partner_id:partner,my_checkin:false,partner_checkin:false,reminders:false,streak:291,best:639,stage:4};
function harness(overrides={}){
 const calls=[], marked=new Set();let pair=true;
 const impl=async(name,p)=>{
   calls.push([name,p]);
   if(overrides.rpc)return overrides.rpc(name,p);
   const id=Number(p.p_actor),member=pair&&[owner,partner].includes(id);
   if(name==="iskrik_inline_card")return member?{ok:true,code:"inline_card",token:tokens[p.p_mode],state:paired}:{ok:false,code:"not_paired"};
   if(name==="iskrik_inline_spark"){
     if(!member||!Object.values(tokens).includes(p.p_token))return {ok:false,code:"inline_unavailable"};
     if(marked.has(id))return {ok:true,code:"already_checked"};
     marked.add(id);return {ok:true,code:marked.size===2?"day_complete":"checked_in",state:paired};
   }
   if(name==="iskrik_action"){
     return {ok:true,code:p.p_action==="care"?"checked_in":"state",state:member?paired:{paired:false}};
   }
   throw Error("unexpected rpc");
 };
 const cfg={BOT_TOKEN:"fake_for_fixture_only",TELEGRAM_WEBHOOK_SECRET:"fake_header_only",BOT_USERNAME:"TestPairBot"};
 const handler=createTelegramHandler({env:k=>cfg[k]||"",rpc:impl,readJson,constantEqual,fetchImpl:async()=>new Response('{"ok":true}')});
 return {
   calls,marked,breakPair:()=>{pair=false;},
   fire:async(update,secret="fake_header_only")=>{
     const h={"content-type":"application/json","x-telegram-bot-api-secret-token":secret};
     const r=await handler(new Request("https://example.test/functions/v1/telegram-webhook",{method:"POST",headers:h,body:JSON.stringify(update)}));
     return {...await r.json(),http:r.status};
   },
 };
}
test("empty @query returns three Telegram articles, never a spark; forwarding card reveals no private state",async()=>{
 const h=harness(), r=await h.fire(iq());
 assert.equal(r.method,"answerInlineQuery");assert.equal(r.is_personal,true);assert.equal(r.cache_time,0);assert.equal(r.next_offset,"");
 assert.deepEqual(r.results.map(v=>v.type),["article","article","article"]);assert.equal(new Set(r.results.map(v=>v.id)).size,3);
 assert.deepEqual(r.results.map(v=>v.reply_markup.inline_keyboard[0][0].callback_data),Object.values(tokens).map(t=>"i2:"+t));
 for(const card of r.results){
   assert.match(card.title,/Бублека/);assert.match(card.input_message_content.message_text,/Бублек/);
   assert.ok(Buffer.byteLength(card.id)<=64);assert.ok(Buffer.byteLength(card.reply_markup.inline_keyboard[0][0].callback_data)<=64);
   for(const secret of ["PERSON_NAME",String(owner),String(partner),"PRIVATE_PAIR","PRIVATE_PET","291","639"])assert.ok(!JSON.stringify(card).includes(secret));
 }
 assert.deepEqual(h.calls.map(([n])=>n),Array(3).fill("iskrik_inline_card"));assert.equal(h.marked.size,0);
 const chosen=await h.fire({update_id:3100,chosen_inline_result:{result_id:r.results[0].id,from:actor(owner),inline_message_id:"x",query:"secret"}});
 assert.equal(chosen.ok,true);assert.equal(h.calls.length,3);assert.equal(h.marked.size,0);
});
test("typing a ritual filters locally; arbitrary query/remote location/offset is not stored",async()=>{
 const h=harness(), play=await h.fire(iq(owner,"ИгРаТь "));assert.equal(play.results.length,1);assert.equal(play.results[0].reply_markup.inline_keyboard[0][0].callback_data,"i2:"+tokens.play);
 await h.fire(iq(owner,"VERY_PRIVATE_SEARCH"));
 const q=await h.fire(iq(owner,"","next"));assert.deepEqual(q.results,[]);assert.equal(h.calls.length,4);
 for(const [,v] of h.calls){assert.deepEqual(Object.keys(v).sort(),["p_actor","p_mode"]);assert.ok(["warm","feed","play"].includes(v.p_mode));}
});
test("unpaired @query switches privately to onboarding; deep link cannot autojoin",async()=>{
 const h=harness(), r=await h.fire(iq(outsider));assert.equal(h.calls.length,1);assert.equal(r.method,"answerInlineQuery");assert.deepEqual(r.results,[]);assert.equal(r.button.start_parameter,"inline");
 const welcome=await h.fire(message("/start "+r.button.start_parameter,outsider));assert.equal(welcome.method,"sendMessage");assert.match(welcome.text,/сначала пригласи напарника/);assert.equal(h.calls[1][1].p_action,"state");
 const help=await h.fire(message("/inline"));assert.match(help.text,/@TestPairBot/);assert.equal(help.reply_markup.inline_keyboard[0][0].switch_inline_query,"");
});
test("two actors tap the same inline message; private toasts, no chat_id needed or public edit",async()=>{
 const h=harness(), key=(await h.fire(iq(owner,"корм"))).results[0].reply_markup.inline_keyboard[0][0].callback_data;
 const responses=[await h.fire(tap(owner,key,3500)),await h.fire(tap(partner,key,3501)),await h.fire(tap(owner,key,3500))];
 for(const r of responses){
   assert.equal(r.method,"answerCallbackQuery");assert.equal(r.callback_query_id,"callback_1");assert.ok([...r.text].length<=200);assert.equal(r.cache_time,0);assert.ok(!("chat_id" in r));assert.ok(!("inline_message_id" in r));assert.ok(!("reply_markup" in r));assert.ok(!JSON.stringify(r).includes("PRIVATE_PET"));
 }
 assert.match(responses[0].text,/зажжена/);assert.match(responses[1].text,/Общий день/);assert.match(responses[2].text,/уже учтена/);
 assert.equal(h.marked.size,2);assert.deepEqual(h.calls[1],["iskrik_inline_spark",{p_actor:String(owner),p_token:tokens.feed,p_request_id:"tg:3500"}]);
 assert.deepEqual(h.calls[1],h.calls[3]);
});
test("outsider, expired or unpaired-again card get the same acknowledgement and no check-in",async()=>{
 const h=harness(), key="i2:"+tokens.warm;
 const stranger=await h.fire(tap(outsider,key));
 const invalid=await h.fire(tap(owner,"i2:"+"f".repeat(32)));
 h.breakPair();const stale=await h.fire(tap(owner,key));assert.deepEqual(stranger,invalid);assert.deepEqual(stale,invalid);assert.equal(h.marked.size,0);
});
test("handler never runs personal/destructive commands through inline callbacks or accepts missing inline id",async()=>{
 const h=harness();
 for(const data of ["forgetyes:solo","leaveyes:"+"a".repeat(32),"spark","i2:short","i2:"+"a".repeat(33),"i2:"+"🪁".repeat(31)]){
   assert.equal((await h.fire(tap(owner,data))).method,"answerCallbackQuery");
 }
 const wrong=tap(owner,"i2:"+tokens.warm);wrong.callback_query.message={chat:{id:owner,type:"private"}};await h.fire(wrong);
 const bot=tap(owner,"i2:"+tokens.warm);bot.callback_query.from.is_bot=true;await h.fire(bot);
 const blank=tap(owner,"i2:"+tokens.warm);blank.callback_query.inline_message_id="";await h.fire(blank);
 const stale=tap(owner,"i2:"+tokens.warm);delete stale.callback_query.inline_message_id;await h.fire(stale);
 assert.equal(h.calls.length,0);
});
test("regular care chooses one ritual; /care by itself is a menu, private share button available",async()=>{
 const h=harness();const m=await h.fire(message("/care"));assert.deepEqual(m.reply_markup.inline_keyboard.slice(0,3).map(r=>r[0].callback_data),["care:warm","care:feed","care:play"]);
 for(const [cmd,mode] of [["/care play","play"],["/care Покормить","feed"]]){
  await h.fire(message(cmd));const [,p]=h.calls.at(-1);assert.equal(p.p_action,"care");assert.equal(p.p_arg,mode);
 }
 const state=await h.fire(message("/pet"));assert.ok(state.reply_markup.inline_keyboard.flat().some(b=>b.switch_inline_query===""));
 const bad=await h.fire(message("/care nonsense"));assert.ok(bad.text.includes("/care"));
});
test("inline errors fail closed and remain non-identifying; invalid secret never reaches SQL",async()=>{
 const bad=harness({rpc:async()=>{throw Error("DO_NOT_ECHO_BACKEND_SECRET");}}), req=tap(owner,"i2:"+tokens.warm);
 const query=await bad.fire(iq());assert.deepEqual(query.results,[]);assert.equal(query.button.start_parameter,"inline");assert.ok(!JSON.stringify(query).includes("DO_NOT_ECHO"));
 const cb=await bad.fire(req);assert.equal(cb.method,"answerCallbackQuery");assert.match(cb.text,/Не удалось подтвердить/);assert.ok(!JSON.stringify(cb).includes("DO_NOT_ECHO"));
 const n=bad.calls.length;assert.equal((await bad.fire(req,"wrong")).http,403);assert.equal((await bad.fire(iq(),"wrong")).http,403);assert.equal(bad.calls.length,n);
});
test("seven-day calendar is a real private read-only view; same group command reveals nothing",async()=>{
 const week=[{day:"2026-02-01",mine:true,partner:true},{day:"2026-02-02",mine:true,partner:false},{day:"2026-02-03",mine:false,partner:false}];
 const h=harness({rpc:async()=>({ok:true,code:"state",state:{...paired,day:"2026-02-03",week}})});
 const view=await h.fire(message("/week"));assert.equal(view.method,"sendMessage");assert.match(view.text,/1 из 3 вместе/);assert.match(view.text,/✦  \|  ·/);assert.match(view.text,/Сегодня/);assert.equal(h.calls[0][1].p_action,"state");
 const g=message("/week@TestPairBot");g.message.chat={id:-123,type:"group"};assert.equal((await h.fire(g)).ok,true);assert.equal(h.calls.length,1);
});
