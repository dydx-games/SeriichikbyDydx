// Pair chat validation / DB-only CI smoke. Uses an ephemeral PGlite database by default.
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

 for(const f of files)await exec(await readFile(new URL(f,migrations),'utf8'));
 const a=5601,b=5602,c=5603,pair_tag=await makePair(a,b),key=()=>"web:"+randomUUID();
 const call=(actor,action,opts,id="")=>val("select public.iskrik_chat($1,$2,$3,$4) v",[actor,action,JSON.stringify(opts),id]);
 const read=(who,more={})=>call(who,"chat_read",{pair_tag,...more});const send=(who,text,id=key())=>call(who,"chat_send",{pair_tag,text},id);
 equal((await read(c)).code,"stale_chat");equal((await read(a)).messages,[]);equal((await read(a,{before:1,after:1})).ok,false);
 equal((await send(c,"не участник")).ok,false);
 for(const msg of [" ",String.fromCharCode(10,9),"x".repeat(1001),"A"+String.fromCharCode(7)+"B","A"+String.fromCharCode(0x202e)+"B"])equal((await send(a,msg)).code,"invalid_message");
 equal((await send(a,"wrong","web:"+"-".repeat(36))).ok,false);
 const text="Привет 🛶",id=key(),v=await send(a,text,id);
 equal(v.code,"chat_sent");equal(v.messages.length,1);equal(v.state.my_checkin,true);equal(v.state.look,starter);
 const replay=await send(a,text,id);equal(replay.messages,v.messages);equal((await send(a,"другой текст",id)).code,"invalid_message");
 const toB=(await read(b)).messages;equal(toB.length,1);equal(toB[0].mine,false);equal(toB[0].text,text);
 const res=await send(b,"Ответ ✨");equal(res.code,"chat_sent");equal(res.state.streak,1);
 equal((await read(a,{after:v.messages[0].id})).messages.map(x=>x.text),["Ответ ✨"]);
 equal((await read(a,{before:res.messages[0].id})).messages.map(x=>x.text),[text]);
 equal((await act(b,"care","play")).state.streak,1);equal((await act(a,"state")).state.ritual.mine,"warm");
 await q("update iskrik_private.chat_lines set created_at=statement_timestamp()-interval '8 days' where nest=$1 and seq=1",[pair_tag]);
 equal((await read(a)).messages.map(x=>x.text),["Ответ ✨"]);equal(await val("select public.iskrik_chat_purge() v"),1);
 equal((await send(a,text,id)).ok,false);
 equal((await act(a,"leave",pair_tag)).ok,true);equal((await read(b)).code,"stale_chat");
 equal(await val("select count(*)::int v from iskrik_private.chat_lines where nest=$1",[pair_tag]),0);
 console.log(done+" chat SQL assertions passed ("+(native?"native PostgreSQL":"PGlite sequential")+").");
} finally {if(pool)await pool.end();if(proc){proc.kill('SIGTERM');for(let i=0;i<60&&proc.exitCode===null;i++)await delay(40);}if(tmp)await rm(tmp,{recursive:true,force:true});if(pg)await pg.close();}
