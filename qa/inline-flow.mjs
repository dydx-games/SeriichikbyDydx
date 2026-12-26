// Independent local acceptance for v2. wh() calls the real webhook; mini()
// calls the real authenticated Mini App handler; both reach the same local
// PostgreSQL through independent native connections. No URLs, chat text,
// callback tokens or private account data are printed.
import assert from "node:assert/strict";
export async function inlineFlow({pool,passed,wh,mini,state,update,FA,FB,FC}){
 let id=700000;const next=()=>++id, from=i=>({id:i,is_bot:false,first_name:"Local synthetic"});
 const question=(a,query="")=>({update_id:next(),inline_query:{id:"query"+id,from:from(a),query,offset:""}});
 const pressed=(a,data)=>({update_id:next(),callback_query:{id:"pressed"+id,from:from(a),inline_message_id:"synthetic-inline-1",chat_instance:"synthetic-instance",data}});
 const cardData=r=>r.reply_markup.inline_keyboard.flat()[0].callback_data;
 const clicks=async(a,r)=>wh(pressed(a,cardData(r)));
 const invite=async(a,b)=>{const u=await wh(update(a,"/invite"));const tok=u.text.match(/pet_([a-f0-9]{32})/)[1];
 await wh(update(b,"join:"+tok,{callback:true}));assert.equal((await state(a)).paired,true)};
 const alone=await wh(question(FA));assert.equal(alone.method,"answerInlineQuery");assert.equal(alone.results.length,0);assert.equal(alone.button.start_parameter,"inline");
 const privateStart=await wh(update(FA,"/start inline"));assert.match(privateStart.text,/пару|друг|напарник/i);
 passed("new inline user can enter private onboarding without creating a pair or check-in");
 await invite(FA,FB);assert.ok((await mini(FA,"rename","ЧастноеИмя")).body.ok);
 const q=question(FA,"QA_LOCAL_ONLY_QUERY");const resp=await wh(q),second=await wh(q);
 assert.equal(resp.method,"answerInlineQuery");assert.equal(resp.is_personal,true);assert.equal(resp.cache_time,0);assert.equal(resp.results.length,3);
 assert.deepEqual(resp,second);const cardBytes=new Set();
 for(const r of resp.results){assert.equal(r.type,"article");const token=cardData(r);assert.ok(Buffer.byteLength(token)>=1&&Buffer.byteLength(token)<=64);
 assert.ok(Buffer.byteLength(r.id)>=1&&Buffer.byteLength(r.id)<=64);cardBytes.add(token);
 assert.doesNotMatch(JSON.stringify(r),new RegExp("ЧастноеИмя|QA_LOCAL_ONLY_QUERY|"+[FA,FB].join("|")));assert.ok(!r.input_message_content.parse_mode)}
 assert.equal(cardBytes.size,3);assert.equal((await state(FA)).my_checkin,false);
 await wh({update_id:next(),chosen_inline_result:{result_id:resp.results[0].id,from:from(FA),query:""}});
 assert.equal((await state(FA)).my_checkin,false);assert.equal((await state(FB)).my_checkin,false);
 passed("three private zero-cache results, no disclosed personal data, neither typing nor choosing checks in");
 for(const [role,ok] of [["anon",false],["authenticated",false],["service_role",true]]){
  const px=(await pool.query("select has_function_privilege($1,'public.iskrik_inline_card(bigint,text)','execute') c,has_function_privilege($1,'public.iskrik_inline_spark(bigint,text,text)','execute') s,has_table_privilege($1,'iskrik_private.card_seeds','select') t",[role])).rows[0];assert.deepEqual(px,{c:ok,s:ok,t:false})}
 const heads=()=>pool.query("select (select count(*) from iskrik_private.card_seeds) cards,(select count(*) from iskrik_private.receipts) receipts,(select count(*) from iskrik_private.days) days");
 const oldCounts=(await heads()).rows[0];const samples=await Promise.all(Array.from({length:8},()=>wh(question(FA))));
 assert.ok(samples.every(x=>x.results.every(r=>cardBytes.has(cardData(r)))));assert.deepEqual((await heads()).rows[0],oldCounts);
 passed("service-role-only RPC; repeated queries have at most 3 routing labels per pair/date and cause no durable DB writes");
 const day=(await state(FA)).day;
 await pool.query("insert into iskrik_private.days(nest,day,seat1,seat2) select nest,$1::date - n,true,true from iskrik_private.people cross join generate_series(1,2)n where actor=$2",[day,FA]);
 const outsider=await clicks(FC,resp.results[0]);assert.equal(outsider.method,"answerCallbackQuery");assert.equal(outsider.show_alert,false);assert.equal((await state(FC)).paired,false);
 const tag=(await state(FA)).pair_tag;
 const retryButton=pressed(FA,cardData(resp.results[1]));const first=await wh(retryButton);
 assert.equal(first.method,"answerCallbackQuery");assert.ok(first.text.length>0&&first.text.length<=200);assert.equal((await state(FA)).ritual.mine,"feed");
 const race=await Promise.all([wh(retryButton),wh(update(FA,"/spark")),clicks(FB,resp.results[2]),mini(FB,"care","play")]);
 assert.equal(race.length,4);const st=await state(FA);assert.equal(st.streak,3);assert.equal(st.stage,1);assert.equal(st.ritual.mine,"feed");assert.equal(st.ritual.partner,"play");assert.equal(st.ritual.mood,"together");
 const show=await state(FB);assert.equal(show.ritual.mine,"play");assert.equal(show.ritual.partner,"feed");assert.equal(show.week.length,7);assert.deepEqual(show.week.slice(-3).map(d=>[d.mine,d.partner]),[[true,true],[true,true],[true,true]]);
 assert.deepEqual([...show.week].map(d=>d.day),[...show.week].map(d=>d.day).sort());
 const n=await pool.query("select count(*)::int n from iskrik_private.days where nest=$1 and day=$2",[tag,day]);assert.equal(n.rows[0].n,1);
 passed("inline callback without chat_id + private /spark + Mini App concurrency hatch once; mirrored ritual and seven real calendar days");
 // Time-zone day transition without overriding system time: select a valid
 // IANA zone with a *different calendar date* from the fixture's current zone.
 await pool.query("update iskrik_private.nests set timezone=(select name from pg_timezone_names where (statement_timestamp() at time zone name)::date <> $2::date and name !~ '^(posix|right)/' order by name limit 1) where id=$1",[tag,day]);
 const newDay=await state(FA);assert.notEqual(newDay.day,day);const stale=await clicks(FA,resp.results[0]);assert.equal(stale.text,outsider.text);assert.equal((await state(FA)).my_checkin,newDay.my_checkin);
 const newer=await wh(question(FA));assert.ok(newer.results.every(r=>!cardBytes.has(cardData(r))));
 passed("day-boundary expiry, outsider indistinguishable from unavailable card, new local-day labels");
 await wh(update(FA,"leaveyes:"+tag,{callback:true}));await invite(FA,FC);
 const again=await clicks(FA,resp.results[1]);assert.equal(again.text,outsider.text);assert.equal((await state(FA)).my_checkin,false);
 const againSameDay=await clicks(FC,newer.results[2]);assert.equal(againSameDay.text,outsider.text);assert.equal((await state(FC)).my_checkin,false);
 await wh(update(FA,"forgetyes:"+(await state(FA)).pair_tag,{callback:true}));assert.equal((await state(FC)).paired,false);
 assert.equal((await clicks(FB,resp.results[1])).text,outsider.text);
 passed("after re-pair or profile erasure the old inline card never marks the new pet");
}
