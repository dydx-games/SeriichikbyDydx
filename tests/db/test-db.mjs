// Run from a fresh checkout: npm install --no-save --ignore-scripts @electric-sql/pglite@0.3.14; node tests/db/test-db.mjs
// Or PGLITE_MODULE=file:///absolute/path/to/pglite/dist/index.js node tests/db/test-db.mjs
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db=new PGlite();let checks=0, seq=0;
const ok=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
const arg=(a,b='',c='',id=`q_${++seq}`)=>db.query('select public.iskrik_action($1,$2,$3,$4) as r',[a,b,c,id]).then(x=>x.rows[0].r);
const code=async (expected,...args)=>{const a=await arg(...args);ok(a.code,expected,expected);return a;};
const one=async(s,params=[])=>Object.values((await db.query(s,params)).rows[0])[0];
const query=async(s,params=[])=>db.query(s,params);const h=(s)=>s.padEnd(32,'0');
const makePair=async(a,b)=>{const tok=(await arg(a,'invite',h(a.toString(16)))).invite_token;const res=await code('joined',b,'join',tok);return res.state.pair_tag};
try {
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls');
 const migrations=new URL('../../supabase/migrations/',import.meta.url);
 for(const name of (await fs.readdir(migrations)).filter(f=>f.endsWith('.sql')).sort()){await db.exec(await fs.readFile(new URL(name,migrations),'utf8'));}
 for(const role of ['anon','authenticated']){
  await db.exec(`set role ${role}`);
  for(const s of ["select public.iskrik_action(1,'state')","select public.iskrik_claim_reminders(20)","select * from iskrik_private.people","select iskrik_private.view_for(1,now())"]){await assert.rejects(db.exec(s),e=>e.code==='42501');checks++;}
  await db.exec('reset role');
 }
 await db.exec('set role service_role');ok((await arg(1,'state')).state.paired,false);await db.exec('reset role');
 await code('invalid_request',0,'state'); await code('unknown_action',1,'x'); await code('not_paired',1,'checkin');
 await code('invalid_request',1,'invite',h('a'),'');await code('invalid_arg',1,'invite','short');
 const created=await code('invite_created',1,'invite',h('aa'),'repeat');ok(created.invite_token,h('aa'));
 ok((await arg(1,'invite',h('aa'),'repeat')).invite_token,h('aa'));await code('invalid_request',1,'join',h('aa'),'repeat');
 await code('self_invite',1,'join',h('aa'));await code('invalid_invite',2,'join',h('bbbb'));
 await arg(1,'invite',h('bb'));await code('invalid_invite',4,'join',h('aa'));await code('invalid_invite',1,'invite',h('aa'),'repeat');
 const joined=await code('joined',2,'join',h('bb'));const tag=joined.state.pair_tag;
 ok(tag.length,32);await code('invalid_invite',3,'join',h('bb'));await code('already_paired',1,'invite',h('3'));
 ok((await arg(2,'state')).state.my_checkin,false);await code('checked_in',1,'checkin','','first');
 await code('already_checked',1,'checkin');const completed=await code('day_complete',2,'checkin','','second');
 ok(completed.state.streak,1);ok(completed.state.best,1);ok(completed.state.partner_checkin,true);
 await code('day_complete',2,'checkin','','second');ok((await arg(1,'state')).state.streak,1);
 await code('invalid_name',2,'rename','\n');await code('invalid_name',2,'rename','x'.repeat(25));
 await code('renamed',2,'rename','  Уголёк  ');ok((await arg(1,'state')).state.pet_name,'Уголёк');
 await code('reminders_on',2,'reminders','on');ok((await arg(1,'state')).state.reminders,false);await code('reminders_off',2,'reminders','off');
 await code('stale_confirmation',1,'leave','old');await code('stale_confirmation',2,'forget','solo');
 await code('left',1,'leave',tag);ok((await arg(2,'state')).state.paired,false);
 const tag2=await makePair(1,3);ok(tag2!==tag,true);await code('stale_confirmation',1,'leave',tag);await arg(1,'checkin','','first');ok((await arg(1,'state')).state.my_checkin,false);
 await code('forgotten',1,'forget',tag2);ok(await one('select count(*)::int from iskrik_private.people where actor=1'),0);
 ok(await one('select count(*)::int from iskrik_private.receipts where actor=1'),0);ok((await arg(3,'state')).state.paired,false);
 await arg(8,'invite',h('8'));await query("update iskrik_private.invites set expires_at=now()-interval '1 sec' where owner_id=8");await code('invalid_invite',9,'join',h('8'));
 const tt=await makePair(10,11);const N=await one('select nest from iskrik_private.people where actor=10');const D=(await arg(10,'state')).state.day;
 const initDates=async (days)=>{await query('delete from iskrik_private.days where nest=$1',[N]);await query('update iskrik_private.nests set best=0 where id=$1',[N]);for(const x of days){await query('insert into iskrik_private.days(nest,day,seat1,seat2) values($1,$2::date+$3::int,true,true)',[N,D,x]);}};
 await initDates([-2,-1]);await arg(10,'checkin');const hatch=await arg(11,'checkin');ok(hatch.state.stage,1);ok(hatch.state.streak,3);
 for(const [len,stage] of [[7,2],[14,3],[30,4]]){await initDates(Array.from({length:len},(_,i)=>-i));ok((await arg(10,'state')).state.stage,stage);}
 await initDates([-4,-3,-2]);ok((await arg(10,'state')).state.can_restore,true);ok((await arg(10,'state')).state.streak,0);
 const r=await code('restored',10,'restore');ok(r.state.streak,3);ok(r.state.my_checkin,false);await code('restore_unavailable',11,'restore');
 await arg(10,'checkin');ok((await arg(11,'checkin')).state.streak,4);
 await initDates([-5,-4,-3,-1]);ok((await arg(10,'state')).state.can_restore,true);ok((await arg(10,'restore')).state.streak,4);
 await initDates([-5,-4,-3]);ok((await arg(10,'state')).state.can_restore,false);await code('restore_unavailable',10,'restore');
 await initDates([-3,-2]);await code('restore_unavailable',10,'restore');
 await initDates([-4,-3,-2]);await query("insert into iskrik_private.days(nest,day,restored_at) values($1,$2::date-10,now()-interval '10 days')",[N,D]);await code('restore_unavailable',10,'restore');
 // Verify 19–21h gates on a real timestamp without changing application clock: choose test pair's IANA zone with the desired current hour.
 const selectZone=async a=>one('select name from pg_timezone_names where extract(hour from statement_timestamp() at time zone name)=$1::int order by length(name) limit 1',[a]);
 await initDates([]);await query('update iskrik_private.nests set timezone=$1 where id=$2',[await selectZone(12),N]);await arg(11,'reminders','on');
 ok(await one('select public.iskrik_claim_reminders(10)'),[]);await query('update iskrik_private.nests set timezone=$1 where id=$2',[await selectZone(19),N]);
 ok(await one('select public.iskrik_claim_reminders(0)'),[]);ok(await one('select public.iskrik_claim_reminders(10)'),[{chat_id:'11'}]);ok(await one('select public.iskrik_claim_reminders(10)'),[]);
 await arg(10,'reminders','on');await arg(10,'checkin');ok(await one('select public.iskrik_claim_reminders(10)'),[]);
 await arg(12,'invite',h('12'));for(let i=0;i<30;i++)await arg(12,'rename','z');await code('throttled',12,'rename','z');
 console.log(`${checks} SQL assertions passed (${await one('show server_version')}, PGlite 0.3.14).`);
}finally{await db.close();}
