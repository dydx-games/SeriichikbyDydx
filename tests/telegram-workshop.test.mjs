import test from 'node:test';
import assert from 'node:assert/strict';
import {createTelegramHandler} from '../supabase/functions/telegram-webhook/handler.mjs';
import {constantEqual,readJson} from '../supabase/functions/_shared/server.mjs';
import {CATALOG} from '../supabase/functions/_shared/wardrobe.mjs';
const actor=818020304050,tag='f0'.repeat(16),date=1793115900;
const fresh=()=>({paired:true,pair_tag:tag,look:{skin:'amber',accessory:'none',scene:'meadow',decor:'none',rev:0},best:0});
const msg=(text,opts={})=>({message:{message_id:1,chat:{type:'private',id:actor},from:{is_bot:false,id:actor},date,text,...opts}});
const tap=(data,opts={})=>({callback_query:{data,id:'q',message:{message_id:9,chat:{type:'private',id:actor},date,...opts},from:{is_bot:false,id:actor}}});
const gp={chat:{type:'supergroup',id:-778833}};
function bed(db,app='https://pet.example/mini/?launch=telegram'){
  let update=0;const calls=[]; const vals={BOT_USERNAME:'FakeWorkshopBot',BOT_TOKEN:'fixture-token',TELEGRAM_WEBHOOK_SECRET:'fixture-webhook',MINI_APP_URL:app};
  const h=createTelegramHandler({env:k=>vals[k],constantEqual,readJson,fetchImpl:async()=>new Response(''),now:()=>date*1000,rpc:async(n,p)=>{calls.push([n,p]);return db?await db(n,p):{ok:true,code:'state',state:fresh()};}});
  const fire=async(v)=>{const r=await h(new Request('https://worker.test',{method:'POST',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':'fixture-webhook'},body:JSON.stringify({update_id:++update,...v})}));assert.equal(r.status,200);return r.json();};
  return {calls,fire};
}
const keys=r=>r.reply_markup.inline_keyboard.flat();
const named=(r,t)=>keys(r).find(k=>k.text.includes(t));
test('private workshop: browse/preview is read-only, save pinned tagged version with stable delivery id',async()=>{
 const state=fresh();
 const f=bed((n,p)=>{
  assert.equal(n,'iskrik_action');
  if(p.p_action==='dress'){assert.deepEqual(JSON.parse(p.p_arg),{pair_tag:tag,rev:0,skin:'cream'});state.look.skin='cream';state.look.rev=1;return {ok:true,code:'dressed',state};}
  return {ok:true,code:'state',state};});
 const start=await f.fire(msg('/style'));assert.match(start.text,/Медовый/);
 const colors=await f.fire(tap(named(start,'Цвет').callback_data));
 const preview=await f.fire(tap(named(colors,'Ванильный').callback_data));
 assert.match(preview.text,/только примерка/);assert.match(preview.text,/Цвет: Ванильный/);assert.equal(state.look.skin,'amber');
 const button=named(preview,'Применить');assert.ok(button?.callback_data);
 const saved=await f.fire(tap(button.callback_data));
 assert.match(saved.text,/Новый облик виден вам обоим/);assert.equal(state.look.skin,'cream');
 assert.deepEqual(f.calls.map(c=>c[1].p_action),['state','state','state','dress']);
 assert.equal(f.calls[3][1].p_request_id,'tg:4');assert.ok(f.calls.every(c=>c[1].p_actor===String(actor)));
});
test('all four workshop racks include complete catalog; max version still fits Telegram limit; closed items never have Apply',async()=>{
 const state=fresh();state.look.rev=2147483647;
 const f=bed(()=>({ok:true,code:'state',state}));
 for(const[slot,id]of Object.entries({s:'skin',a:'accessory',l:'scene',d:'decor'})){
  const r=await f.fire(tap('rack:'+slot)),buttons=keys(r).filter(x=>x.callback_data.startsWith('try:'));
  assert.equal(buttons.length,CATALOG[id].length);
  for(const item of CATALOG[id]){
   const b=buttons.find(x=>x.callback_data.endsWith('_'+slot+'_'+item.id));
   assert.ok(b);assert.ok(Buffer.byteLength(b.callback_data)<=64);const v=await f.fire(tap(b.callback_data));
   if(item.min>0){assert.match(v.text,/Откроется/);assert.equal(named(v,'Применить'),undefined);}
   else if(state.look[id]===item.id)assert.equal(named(v,'Применить'),undefined);
   else assert.ok(Buffer.byteLength(named(v,'Применить').callback_data)<=64);
  }
 }
 assert.ok(f.calls.every(c=>c[1].p_action==='state'));
});
test('late preview and stale apply do not overwrite new look or a new pair; malformed callbacks fail safely',async()=>{
 const state=fresh();const f=bed((_,p)=>p.p_action==='dress'?{ok:false,code:'stale_look',state}:{ok:true,code:'state',state});
 const catalog=await f.fire(tap('rack:l')),draft=named(catalog,'Мансарда').callback_data;
 const preview=await f.fire(tap(draft)),button=named(preview,'Применить').callback_data;
 state.look.rev=1;const changed=await f.fire(tap(draft));assert.match(changed.text,/Старый выбор не применён/);
 const refused=await f.fire(tap(button));assert.match(refused.text,/Старый выбор не применён/);assert.equal(JSON.parse(f.calls.at(-1)[1].p_arg).rev,0);
 const old=f.calls.length;for(const c of ['wear:no','rack:constructor','wear:'+tag+'_1_l_imposter'])await f.fire(tap(c));
 assert.equal(f.calls.length,old);
 const solo=bed(()=>({ok:true,code:'state',state:{paired:false}}));assert.match((await solo.fire(msg('/style'))).text,/Пригласи/);
});
test('no new group permissions, auto-reads, forwarded/inline access or fake workshop commands',async()=>{
 const f=bed(()=>assert.fail('must not fetch state or write'));
 for(const text of ['зажги меня','/style@FakeWorkshopBot','/chat@FakeWorkshopBot','/autoon@FakeWorkshopBot'])assert.deepEqual(await f.fire(msg(text,gp)),{ok:true});
 for(const u of [msg('личный текст'),tap('style',gp),tap('wear:'+tag+'_0_l_attic',gp),msg('/wear '+tag+'_0_l_attic'),msg('/chat',{forward_origin:{type:'user'}})])assert.deepEqual(await f.fire(u),{ok:true});
 await f.fire({callback_query:{inline_message_id:'inline-z',from:{id:actor,is_bot:false},id:'q-inline',data:'wear:'+tag+'_0_l_attic'}});assert.equal(f.calls.length,0);
});
test('/chat opens only a private web_app link without a pair/actor identifier or message; no Pages has a useful fallback',async()=>{
 const f=bed(),reply=await f.fire(msg('/chat')),url=new URL(keys(reply)[0].web_app.url);
 assert.equal(url.origin,'https://pet.example');assert.equal(url.searchParams.get('view'),'chat');assert.equal(url.searchParams.get('launch'),'telegram');
 assert.equal(url.href.includes(tag),false);assert.equal(url.href.includes(String(actor)),false);assert.match(reply.text,/не читает/);
 assert.equal(f.calls[0][1].p_action,'state');
 const offline=bed(()=>assert.fail(),'');assert.match((await offline.fire(msg('/chat'))).text,/не подключил/);
 const solo=bed(()=>({ok:true,code:'state',state:{paired:false}}));assert.ok(keys(await solo.fire(msg('/chat'))).every(b=>!b.web_app));
});
