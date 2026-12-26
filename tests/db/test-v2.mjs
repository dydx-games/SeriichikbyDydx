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
const card=(a,m)=>val("select public.iskrik_inline_card($1,$2) v",[a,m]);
const spark=(a,t,rid='cb_'+ ++seq)=>val("select public.iskrik_inline_spark($1,$2,$3) v",[a,t,rid]);
const oneCode=async(expected,p)=>{const a=await p;equal(a.code,expected);return a;};
const makePair=async(a,b)=>{const tok=(await act(a,'invite',a.toString(16).padEnd(32,'0'))).invite_token;return (await oneCode('joined',act(b,'join',tok))).state.pair_tag};
const syntheticA=10201, syntheticB=10202, outsider=11201,other=11202;
const migrations=new URL('../../supabase/migrations/',import.meta.url);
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
 await exec(await readFile(new URL(files[0],migrations),'utf8'));
 const a=syntheticA,b=syntheticB;
 const tag=await makePair(a,b);
 await oneCode('renamed',act(a,'rename','Тлеющий'));
 await oneCode('reminders_on',act(b,'reminders','on'));
 const n=await val('select nest v from iskrik_private.people where actor=$1',[a]);
 await q("insert into iskrik_private.days(nest,day,seat1,seat2) select $1::uuid, (statement_timestamp() at time zone 'Europe/Moscow')::date-i,true,true from generate_series(1,2)i",[n]);
 await oneCode('checked_in',act(a,'checkin','','v1_request'));const before=(await act(a,'state')).state;
 await act(4444,'invite','abc'.padEnd(32,'0'));
 const invBefore=await val('select count(*)::int v from iskrik_private.invites');
 const recBefore=await val('select count(*)::int v from iskrik_private.receipts');
 for(const f of files.slice(1))await exec(await readFile(new URL(f,migrations),'utf8'));
 equal(await val('select count(*)::int v from iskrik_private.invites'),invBefore);
 equal(await val('select count(*)::int v from iskrik_private.receipts'),recBefore);
 equal(await val('select count(*)::int v from iskrik_private.card_seeds'),1);
 const existing=(await act(a,'state')).state;
 for(const [k,v] of Object.entries(before))equal(existing[k],v);
 equal(existing.ritual,{mine:'warm',partner:null,mood:'waiting'});
 equal(existing.week.length,7);equal(existing.week.slice(-3).map(x=>[x.mine,x.partner]),[[true,true],[true,true],[true,false]]);
 equal((await act(b,'state')).state.reminders,true);
 equal((await act(a,'checkin','','v1_request')).state.ritual.mine,'warm');
 equal((await act(4333,'state')).state.week.every(x=>!x.mine&&!x.partner),true);
 equal((await act(4333,'state')).state.ritual,{mine:null,partner:null,mood:'quiet'});
 const checkPriv=await q("select r as role,has_function_privilege(r,'public.iskrik_inline_card(bigint,text)','EXECUTE') as issue,has_function_privilege(r,'public.iskrik_inline_spark(bigint,text,text)','EXECUTE') as click,has_schema_privilege(r,'iskrik_private','USAGE') as priv,has_function_privilege(r,'iskrik_private.card_label(bytea,date,text)','EXECUTE') as derive from unnest(array['anon','authenticated','service_role']) r order by r");
 equal(checkPriv.rows.map(x=>[x.role,x.issue,x.click,x.priv,x.derive]),[['anon',false,false,false,false],['authenticated',false,false,false,false],['service_role',true,true,false,false]]);
 const seedRls=await val("select relrowsecurity v from pg_class where oid='iskrik_private.card_seeds'::regclass");equal(seedRls,true);
 await oneCode('invalid_request',card(0,'warm'));await oneCode('invalid_arg',card(a,'dance'));await oneCode('not_paired',card(9999,'warm'));
 const bRec=await val('select count(*)::int v from iskrik_private.receipts');
 const tickets=await Promise.all(Array.from({length:45},(_,i)=>card(i%2?a:b,['warm','feed','play'][i%3])));
 const modes=new Set(tickets.map(x=>x.token));equal(modes.size,3);
 equal(tickets.every(x=>x.ok&&x.code==='inline_card'&&/^[a-f0-9]{32}$/.test(x.token)&&Object.keys(x).length===3),true);
 equal(await val('select count(*)::int v from iskrik_private.receipts'),bRec);
 equal((await act(b,'state')).state.my_checkin,false);
 await makePair(outsider,other);const old=(await card(b,'play')).token;
 await oneCode('inline_unavailable',spark(outsider,old));await oneCode('inline_unavailable',spark(9999,old));
 await oneCode('inline_unavailable',spark(b,'invalid-token'));await oneCode('invalid_request',spark(b,old,''));
 const oldDay=await val("select iskrik_private.card_label(s.seed,(statement_timestamp() at time zone n.timezone)::date-1,'play') v from iskrik_private.nests n join iskrik_private.card_seeds s on s.nest=n.id where n.id=$1",[n]);await oneCode('inline_unavailable',spark(b,oldDay));
 const good=await oneCode('day_complete',spark(b,old,'old_inline'));equal(good,{ok:true,code:'day_complete'});
 equal((await spark(b,old,'old_inline')).code,'day_complete');
 equal((await act(b,'state')).state.ritual,{mine:'play',partner:'warm',mood:'together'});equal((await act(a,'state')).state.stage,1);
 equal((await act(b,'care','feed')).code,'already_checked');equal((await act(b,'state')).state.ritual.mine,'play');
 equal((await act(a,'care','dance')).code,'invalid_arg');
 for(const [mode,mood] of [['warm','warm'],['feed','fed'],['play','playful']]){
   const C=30001+100*done,D=C+1;await makePair(C,D);
   const ct=(await card(C,mode)).token;
   const one=await (native?Promise.all([spark(C,ct,'repeat1'),spark(C,ct,'repeat2'),act(C,'care',mode,'repeat3')]):Promise.all([spark(C,ct),spark(C,ct),act(C,'care',mode)]));
   equal(one.filter(x=>x.code==='checked_in').length,1);equal(one.filter(x=>x.code==='already_checked').length,2);
   const rr=await Promise.all([spark(D,ct,'mirror'),spark(D,ct,'mirror')]);equal(rr.map(x=>x.code),['day_complete','day_complete']);
   const state=(await act(C,'state')).state;equal(state.ritual,{mine:mode,partner:mode,mood});equal(state.streak,1);
   equal(state.week.slice(-1)[0],{day:state.day,mine:true,partner:true});
 }
 await oneCode('left',act(a,'leave',tag));equal(await val('select count(*)::int v from iskrik_private.card_seeds where nest=$1',[n]),0);
 await oneCode('inline_unavailable',spark(b,old,'old_inline'));await makePair(a,b);
 await oneCode('inline_unavailable',spark(b,old,'old_inline'));equal((await act(b,'state')).state.my_checkin,false);
 equal((await card(a,'play')).token===old,false);
 if(native){ // Simultaneous unpair vs old card. Re-create a pair, then verify the stale card cannot mark it.
   const pet=(await act(a,'state')).state,cur=(await card(a,'warm')).token;
   await Promise.all([spark(b,cur),act(a,'leave',pet.pair_tag)]);await makePair(a,b);
   await oneCode('inline_unavailable',spark(b,cur));equal((await act(b,'state')).state.my_checkin,false);
 }
 console.log(`${done} v2 SQL assertions passed (v1→v2 migration with live data, ${native?'native parallel PostgreSQL':'PGlite'}, PostgreSQL ${await val("select current_setting('server_version') v")}).`);
} finally {if(pg)await pg.close();if(pool)await pool.end();if(proc&&proc.exitCode===null){const ex=new Promise(ok=>proc.once('exit',ok));proc.kill('SIGTERM');await ex;}if(tmp)await rm(tmp,{recursive:true,force:true});}
