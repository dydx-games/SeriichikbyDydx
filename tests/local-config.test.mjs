import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,stat } from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalConfig,writeLocal} from '../scripts/connect-local.mjs';
test('local wizard: writes only a new private file, validates public values, never overwrites v1 secrets',async()=>{
 const fake={username:'@DemoBot',token:'12345:LOCAL_TEST_PLACEHOLDER_ONLY',ref:'x'.repeat(20),mini:'https://owner.github.io/pet/'};
 const c=createLocalConfig(fake);assert.ok(c.contents.includes('BOT_USERNAME=DemoBot'));assert.ok(c.contents.includes('BOT_TOKEN='+fake.token));assert.ok(!c.endpoint.includes(fake.token));
 for(const mini of ['https://x.example/?token=BAD','https://u:p@x.test/','http://x.test','https://x.tld/a\nDANGER=y'])assert.throws(()=>createLocalConfig({...fake,mini}));
 for(const ref of ['bad-arg',' x y ','A'.repeat(20)])assert.throws(()=>createLocalConfig({...fake,ref}));
 const dir=await mkdtemp(path.join(tmpdir(),'iskrik-conf-'));try{const f=path.join(dir,'.env.local');await writeLocal(f,c.contents);await assert.rejects(writeLocal(f,'no'),/не перезаписано/);assert.equal(await readFile(f,'utf8'),c.contents);if(process.platform!=='win32')assert.equal((await stat(f)).mode&0o777,0o600);}finally{await rm(dir,{recursive:true});}
});

test('deployment plan is offline, bounded to fixed commands, and never puts a token in CLI arguments',async()=>{
 const {plan,localPreflight}=await import('../scripts/deploy-local.mjs');
 assert.throws(()=>plan('xx && bad'));const ref='x'.repeat(20);const p=plan(ref,true);
 assert.deepEqual(p.inspect.map(s=>s.args[0]),['login','link','migration','db']);assert.equal(p.inspect.at(-1).args.at(-1),'--dry-run');
 assert.deepEqual(p.apply.filter(x=>x.args[0]==='functions').map(x=>x.args[2]),['telegram-webhook','miniapp-api','reminders']);
 assert.deepEqual(p.apply[1].args,['secrets','set','--env-file','.env.local']);
 assert.equal(p.apply.at(-1).args.at(-1),'--enable-inline');
 const dir=await mkdtemp(path.join(tmpdir(),'iskrik-plan-'));try{
  const c=createLocalConfig({username:'DemoBot',token:'12345:LOCAL_TEST_PLACEHOLDER_ONLY',ref});const f=path.join(dir,'.env.local');await writeLocal(f,c.contents);assert.equal(localPreflight(f),'DemoBot');
  const g=path.join(dir,'bad.env');await writeLocal(g,c.contents+'UNRELATED_PRIVATE_KEY=x\n');assert.throws(()=>localPreflight(g),/посторонние/);
 }finally{await rm(dir,{recursive:true});}
});
