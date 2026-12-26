// Non-destructive 04->05 branding migration proof. Uses an ephemeral PGlite database by default.
// Set QA_PG_DRIVER + QA_PG_BIN to run the same suite (including parallel connections)
// in a fresh localhost PostgreSQL cluster. Does not read a production DB URL or credentials.
import {randomUUID} from 'node:crypto';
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
   tmp=await mkdtemp(join(tmpdir(),'bublek-brand-'));const dir=join(tmp,'data');await mkdir(dir);
   execFileSync(join(process.env.QA_PG_BIN,'initdb'),['-D',dir,'-U','iskrik_test','-A','trust','--no-locale','-E','UTF8',...(process.env.QA_PG_SHARE?['-L',process.env.QA_PG_SHARE]:[])],{stdio:'pipe'});
   proc=spawn(join(process.env.QA_PG_BIN,'postgres'),['-D',dir,'-c','listen_addresses=127.0.0.1','-c','unix_socket_directories=','-c','port='+port,'-c','fsync=off','-c','shared_buffers=16MB'],{stdio:'ignore'});
   pool=new Pool({host:'127.0.0.1',port,user:'iskrik_test',database:'postgres',max:16,connectionTimeoutMillis:1000,statement_timeout:5000});
   for(let i=0;;i++){try{await pool.query('select 1');break;}catch(e){if(i>80||proc.exitCode!==null)throw e;await delay(60)}}
 } else {
   const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');pg=new PGlite();
 }
 const files=(await readdir(migrations)).filter(f=>f.endsWith('.sql')).sort();
 await exec('create role anon;create role authenticated;create role service_role bypassrls;');

 // Make populated data using the old release; do not insert names by hand.
 equal(files.slice(0,5).map(f=>f.slice(0,14)),['20260101000000','20260102000000','20260103000000','20260104000000','20260105000000']);
 for(const f of files.slice(0,4))await exec(await readFile(new URL(f,migrations),'utf8'));
 const a=60501,b=60502,c=60503,d=60504,e=60505,f=60506;
 const first=await makePair(a,b),second=await makePair(c,d);
 equal((await state(a)).pet_name,'Искрик');
 equal((await state(c)).pet_name,'Искрик');
 await oneCode('renamed',act(c,'rename','Крендель'));
 const send=(a,tag,text,id='web:'+randomUUID())=>val('select public.iskrik_chat($1,$2,$3,$4) v',[a,'chat_send',JSON.stringify({pair_tag:tag,text}),id]);
 const read=(a,tag)=>val('select public.iskrik_chat($1,$2,$3,$4) v',[a,'chat_read',JSON.stringify({pair_tag:tag}),'']);
 const key='web:'+randomUUID(),text='Доброе утро!';
 const line=await oneCode('chat_sent',send(a,first,text,key));
 await oneCode('chat_sent',send(b,first,'Привет!'));
 await oneCode('chat_sent',send(c,second,'Сохранить историю'));
 await oneCode('chat_sent',send(d,second,'Конечно!'));
 await oneCode('dressed',dress(a,first,0,{skin:'cream',accessory:'leaf',scene:'attic',decor:'mug'},'look_req'));
 await oneCode('dressed',dress(d,second,0,{skin:'moss',accessory:'scarf',decor:'plant'}));
 await oneCode('reminders_on',act(a,'reminders','on'));
 const pending=await oneCode('invite_created',act(e,'invite','abc'.padEnd(32,'0')));
 const oldSolo=await state(e); equal(oldSolo.pet_name,'Искрик');
 const oldAnonymous=await state(f);equal(oldAnonymous.pet_name,'Искрик');
 const pairs=await Promise.all([a,b,c,d].map(state));
 equal(pairs[0].look.rev,1);equal(pairs[0].streak,1);equal(pairs[2].best,1);equal(pairs[0].reminders,true);
 const chats=await Promise.all([read(a,first),read(b,first),read(c,second),read(d,second)]);
 const card=await val("select public.iskrik_inline_card($1,'warm') v",[a]);
 // Check every row in the old private schema, and all function/table ACL & RLS declarations.
 const snap=async()=>Object.fromEntries(await Promise.all(['nests','people','invites','days','receipts','nudges','card_seeds','chat_threads','chat_lines'].map(async name=>[name,await val("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) v from iskrik_private."+name+' t')])));
 const security=()=>val(`select jsonb_build_object(
 'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.oid,p.proname,pg_get_function_identity_arguments(p.oid),p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile) order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('iskrik_private','public')),
 'tables',(select jsonb_agg(jsonb_build_array(n.nspname,c.oid,c.relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity) order by c.oid) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='iskrik_private' and c.relkind='r'),
 'schema',(select nspacl from pg_namespace where nspname='iskrik_private')) v`);
 const before=await snap(),grants=await security();
 await exec(await readFile(new URL(files[4],migrations),'utf8'));
 equal(await snap(),before);equal(await security(),grants);
 equal(await Promise.all([a,b,c,d].map(state)),pairs);
 equal(await Promise.all([read(a,first),read(b,first),read(c,second),read(d,second)]),chats);
 equal(await val("select public.iskrik_inline_card($1,'warm') v",[a]),card);
 equal(await state(e),{...oldSolo,pet_name:'Бублек'});
 equal(await state(f),{...oldAnonymous,pet_name:'Бублек'});
 equal((await act(0,'state')).state.pet_name,'Бублек');
 equal((await act(a,'state')).state.pet_name,'Искрик');
 equal((await act(c,'state')).state.pet_name,'Крендель');
 equal((await oneCode('chat_sent',send(a,first,text,key))).messages,line.messages);
 equal((await send(a,first,'Другой текст',key)).code,'invalid_message');
 equal((await read(c,first)).code,'stale_chat');
 equal((await oneCode('dressed',dress(a,first,0,{skin:'cream',accessory:'leaf',scene:'attic',decor:'mug'},'look_req'))).state.look.rev,1);
 equal(await snap(),before); // Replay, reads and failed cross-pair requests made no changes.
 const newPair=await oneCode('joined',act(f,'join',pending.invite_token));
 equal(newPair.state.pet_name,'Бублек');equal((await state(e)).pet_name,'Бублек');equal(newPair.state.look,starter);
 const g=60507,h=60508;const tag=await makePair(g,h);equal((await state(g)).pet_name,'Бублек');
 equal((await oneCode('chat_sent',send(g,tag,'Бублек живёт!'))).state.pet_name,'Бублек');
 equal((await oneCode('renamed',act(h,'rename','Бублик'))).state.pet_name,'Бублик');
 equal((await oneCode('left',act(g,'leave',tag))).state.pet_name,'Бублек');
 equal((await state(h)).pet_name,'Бублек');equal((await read(h,tag)).code,'stale_chat');
 equal(await val('select count(*)::int v from iskrik_private.chat_lines where nest=$1',[tag]),0);
 const forget=await oneCode('forgotten',act(f,'forget',newPair.state.pair_tag));equal(forget.state.pet_name,'Бублек');
 console.log(`${done} branding SQL assertions passed (populated v4→v5 migration; ${native?'native PostgreSQL':'PGlite sequential'}, PostgreSQL ${(await val('select version() v')).split(' ')[1]}).`);
} finally {if(pool)await pool.end();if(proc){proc.kill('SIGTERM');for(let i=0;i<60&&proc.exitCode===null;i++)await delay(40);}if(tmp)await rm(tmp,{recursive:true,force:true});if(pg)await pg.close();}
