// SQL compatibility & migration proof. Uses an ephemeral PGlite database by default.
// Set QA_PG_DRIVER + QA_PG_BIN to run the same suite (including parallel connections)
// in a fresh localhost PostgreSQL cluster. Does not read a production DB URL or credentials.
import assert from "node:assert/strict";
import {execFileSync,spawn} from "node:child_process";
import {createServer} from "node:net";
import {mkdir,mkdtemp,readdir,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
let pg,pool,tmp,proc,done=0,seq=0;
const native=Boolean(process.env.QA_PG_DRIVER&&process.env.QA_PG_BIN);
const q=async(s,params=[])=>native?pool.query(s,params):pg.query(s,params);
const exec=s=>native?pool.query(s):pg.exec(s);
const val=async(s,params)=>(await q(s,params)).rows[0].v;
const equal=(a,b)=>{assert.deepEqual(a,b);done++;};
const act=(user,action,arg="",rid='test_'+ ++seq)=>val("select public.iskrik_action($1,$2,$3,$4) v",[user,action,arg,rid]);

const state=async a=>(await act(a,'state')).state;
const req=(tag,rev,opts)=>JSON.stringify({pair_tag:tag,rev,...opts});
const dress=(a,tag,rev,opts,id)=>act(a,'dress',req(tag,rev,opts),id);
const oneCode=async(expected,p)=>{const a=await p;equal(a.code,expected);return a;};
const makePair=async(a,b)=>{const tok=(await act(a,'invite',a.toString(16).padEnd(32,'0'))).invite_token;return (await oneCode('joined',act(b,'join',tok))).state.pair_tag};
const migrations=new URL('../../supabase/migrations/',import.meta.url);
const starter={skin:'amber',accessory:'none',scene:'meadow',decor:'none',rev:0};
try{
 if(native){
   const {Pool}=(await import(pathToFileURL(resolve(process.env.QA_PG_DRIVER)).href)).default;
   const server=createServer();await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));const port=server.address().port;await new Promise(ok=>server.close(ok));
   tmp=await mkdtemp(join(tmpdir(),'iskrik-upgrade-'));const dir=join(tmp,'data');await mkdir(dir);
   execFileSync(join(process.env.QA_PG_BIN,'initdb'),['-D',dir,'-U','iskrik_test','-A','trust','--no-locale','-E','UTF8',...(process.env.QA_PG_SHARE?['-L',process.env.QA_PG_SHARE]:[])],{stdio:'pipe'});
   proc=spawn(join(process.env.QA_PG_BIN,'postgres'),['-D',dir,'-c','listen_addresses=127.0.0.1','-c','unix_socket_directories=','-c','port='+port,'-c','fsync=off','-c','shared_buffers=16MB'],{stdio:'ignore'});
   pool=new Pool({host:'127.0.0.1',port,user:'iskrik_test',database:'postgres',max:16,connectionTimeoutMillis:1000,statement_timeout:5000});
   for(let i=0;;i++){try{await pool.query('select 1');break;}catch(e){if(i>80||proc.exitCode!==null)throw e;await delay(60)}}
 } else {
   const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');pg=new PGlite();
 }
 const files=(await readdir(migrations)).filter(f=>f.endsWith('.sql')).sort();
 await exec('create role anon;create role authenticated;create role service_role bypassrls;');
 for(const f of files.slice(0,2))await exec(await readFile(new URL(f,migrations),'utf8'));
 const a=87001,b=87002,c=87003,d=87004,tag=await makePair(a,b),other=await makePair(c,d);
 await oneCode('renamed',act(b,'rename','Каштaн'));
 await oneCode('reminders_on',act(a,'reminders','on'));
 const saved=(await state(a));equal(saved.look,undefined);
 const nest=await val('select nest v from iskrik_private.people where actor=$1',[a]);
 await q("insert into iskrik_private.days(nest,day,seat1,seat2,ritual1,ritual2) select $1::uuid, (statement_timestamp() at time zone 'Europe/Moscow')::date-i,true,true,'play','feed' from generate_series(1,2)i",[nest]);
 await oneCode('checked_in',act(a,'care','feed','tick_v2'));
 await oneCode('day_complete',act(b,'care','warm','other_tick_v2'));
 const before=await state(a),ct=await val("select public.iskrik_inline_card($1,'play') v",[a]);
 const inv=await act(87005,'invite','abc'.padEnd(32,'0'));
 const sizes=()=>Promise.all(['nests','people','days','receipts','card_seeds','invites','nudges'].map(tbl=>val('select count(*)::int v from iskrik_private.'+tbl)));
 const counts=await sizes();
 await exec(await readFile(new URL(files[2],migrations),'utf8'));
 equal(await sizes(),counts);
 const after=await state(a),{look,...old}=after;
 equal(old,before);equal(look,starter);equal((await state(97979)).look,starter);
 equal((await state(b)).look,starter);equal(after.best,3);equal(after.reminders,true);
 equal((await val("select public.iskrik_inline_card($1,'play') v",[a])).token,ct.token);
 const fresh=await act(87006,'join',inv.invite_token);equal(fresh.code,'joined');equal(fresh.state.look,starter);
 for (const role of ['anon','authenticated','service_role']) {
  equal(await val("select has_schema_privilege($1,'iskrik_private','usage') v",[role]),false);
  equal(await val("select has_function_privilege($1,'iskrik_private.action_v2(bigint,text,text,text)','execute') v",[role]),false);
  equal(await val("select has_function_privilege($1,'iskrik_private.with_look(jsonb,bigint)','execute') v",[role]),false);
  equal(await val("select has_function_privilege($1,'iskrik_private.look_min(text,text)','execute') v",[role]),false);
  equal(await val("select has_function_privilege($1,'public.iskrik_action(bigint,text,text,text)','execute') v",[role]),role==='service_role');
 }
 await oneCode('not_paired',dress(55555,tag,0,{skin:'cream'}));
 await oneCode('stale_look',dress(c,tag,0,{skin:'cream'}));
 equal((await state(c)).look,starter);equal((await state(a)).look,starter);
 // All below remain outside daily check-in and do not change streak/reminders.
 for (const body of ['','[]','null','"skin"','{}','{not json}',JSON.stringify({rev:0,pair_tag:tag}),req(tag,'0',{skin:'moss'}),
     req(tag,-1,{skin:'moss'}),req(tag,0,{currency:1}),req(tag,0,{skin:null}),req(tag,0,{skin:{id:'moss'}}),
     req(tag,0,{skin:3}),req(tag,0,{accessory:'tram'}),req(tag,0,{decor:'unknown'}),req('bad',0,{skin:'moss'}),req(tag,0,{skin:'x'.repeat(600)})]){
    await oneCode('invalid_look',act(a,'dress',body));
 }
 equal((await state(a)).look,starter);
 await oneCode('look_locked',dress(a,tag,0,{skin:'moss',accessory:'crown'}));
 equal((await state(a)).look,starter); // ALL fields rejected together
 await oneCode('unchanged',dress(b,tag,0,{skin:'amber',decor:'none'}));
 equal((await state(a)).look.rev,0);
 const desired={skin:'plum',accessory:'beret',scene:'tram',decor:'books'};
 const wr=await oneCode('dressed',dress(a,tag,0,desired,'change_once'));
 equal(wr.state.look,{...desired,rev:1});equal((await state(b)).look,wr.state.look);
 await oneCode('dressed',dress(a,tag,0,desired,'change_once'));equal((await state(a)).look.rev,1);
 await oneCode('invalid_request',dress(a,tag,0,{skin:'moss'},'change_once'));
 await oneCode('invalid_request',dress(a,tag,1,{skin:'moss'},'tick_v2'));
 await oneCode('stale_look',dress(b,tag,0,{skin:'cream'}));
 await oneCode('dressed',dress(b,tag,1,{decor:'none'}));equal((await state(a)).look,{...desired,decor:'none',rev:2});
 // Canonical table covers every record gate, shown even when current streak is broken.
 await q("update iskrik_private.days set day=day-100 where nest=$1",[nest]);
 equal((await state(a)).streak,0);equal((await state(a)).best,3);
 equal((await state(b)).look.skin,'plum');await oneCode('dressed',dress(b,tag,2,{accessory:'scarf'}));
 // New pair for catalog-wide tests; userA/B budgets shared with existing actions.
 const aa=89001,bb=89002,tt=await makePair(aa,bb),nn=await val('select nest v from iskrik_private.people where actor=$1',[aa]);
 const catalog={skin:{amber:0,cream:0,moss:0,plum:3,tide:7,ink:14},accessory:{none:0,scarf:0,leaf:0,beret:3,satchel:7,crown:30},scene:{meadow:0,attic:0,tram:3,pier:7},decor:{none:0,mug:0,plant:0,books:3,lantern:7,radio:14}};
 for (const [slot,items] of Object.entries(catalog)){
  for(const [item,min] of Object.entries(items)){
   equal(await val('select iskrik_private.look_min($1,$2) v',[slot,item]),min);
   if(min){await q('update iskrik_private.nests set best=$2 where id=$1',[nn,min-1]);await oneCode('look_locked',dress(bb,tt,(await state(bb)).look.rev,{[slot]:item}));}
   await q('update iskrik_private.nests set best=$2 where id=$1',[nn,min]);
   const prev=(await state(aa)).look;
   await oneCode(prev[slot]===item?'unchanged':'dressed',dress(aa,tt,prev.rev,{[slot]:item}));
   equal((await state(bb)).look[slot],item);
  }
 }
 if(native){
   const aa=99001,bb=99002,tt=await makePair(aa,bb);
   const writes=await Promise.all([dress(aa,tt,0,{skin:'moss'}),dress(bb,tt,0,{decor:'mug'})]);
   equal(writes.map(r=>r.code).sort(),['dressed','stale_look']);equal((await state(aa)).look.rev,1);
   const rev=(await state(aa)).look.rev;
   const two=await Promise.all([dress(aa,tt,rev,{scene:'attic'},'raced'),dress(aa,tt,rev,{scene:'attic'},'raced')]);
   equal(two.map(r=>r.code),['dressed','dressed']);equal((await state(bb)).look.rev,2);
 }
 const answer=await val("select public.iskrik_inline_spark($1,$2,'test_inline_v3') v",[a,ct.token]);
 equal(Object.keys(answer).sort(),['code','ok']);
 await oneCode('left',act(b,'leave',tag));equal((await state(a)).look,starter);
 const next=await makePair(a,87009);equal(next!==tag,true);
 await oneCode('stale_look',dress(a,tag,0,desired,'change_once'));equal((await state(a)).look,starter);
 console.log(`${done} wardrobe SQL assertions passed (populated v2→v3 migration; ${native?'native parallel PostgreSQL':'PGlite sequential'}, PostgreSQL ${await val('select version() v').then(x=>x.split(' ')[1])}).`);
} finally {if(pool)await pool.end();if(proc){proc.kill('SIGTERM');for(let i=0;i<60&&proc.exitCode===null;i++)await delay(40);}if(tmp)await rm(tmp,{recursive:true,force:true});if(pg)await pg.close();}
