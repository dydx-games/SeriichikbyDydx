/** Private, two-step text wardrobe. An inline-mode card never enters this handler. */
import { CATALOG, validDressArg } from "../_shared/wardrobe.mjs";
const SLOTS = Object.freeze({s:"skin",a:"accessory",l:"scene",d:"decor"});
const LABEL = Object.freeze({s:"Цвет",a:"Аксессуар",l:"Место",d:"Предмет"});
const TAG=/^[a-f0-9]{32}$/;
const back=(text,callback_data)=>({text,callback_data});
const readSlot=(slot)=>Object.hasOwn(SLOTS,slot)?CATALOG[SLOTS[slot]]:undefined;
const itemFor=(slot,id)=>readSlot(slot)?.find(i=>i.id===id);
const backHome=()=>[back("К Бублеку","pet")];
const best=st=>Number.isSafeInteger(st.best)&&st.best>=0?st.best:0;
const validLook=(st)=>!!st?.paired && TAG.test(st.pair_tag) && Number.isSafeInteger(st.look?.rev) &&
  st.look.rev>=0 && st.look.rev<=2147483647 && Object.keys(SLOTS).every(k=>itemFor(k,st.look[SLOTS[k]]));
function tagFor(stage,st,slot,id){
  // All fields ASCII; 4+32+3+7+1+7 <64 bytes. No user/partner ID is encoded.
  return stage+":"+st.pair_tag+"_"+st.look.rev.toString(36)+"_"+slot+"_"+id;
}
function decodeTag(arg){
  const k=/^([a-f0-9]{32})_([0-9a-z]{1,6})_([sald])_([a-z]{1,8})$/.exec(arg);
  if(!k || !itemFor(k[3],k[4]))return null;
  const rev=parseInt(k[2],36);
  if(rev.toString(36)!==k[2]||rev>2147483647)return null;
  return {pair_tag:k[1],rev,slot:k[3],id:k[4]};
}
function listLook(st,preview={}){
  return Object.keys(SLOTS).map(k=>LABEL[k]+": "+itemFor(k,preview[SLOTS[k]]??st.look[SLOTS[k]]).label).join("\n");
}
function hub(st,reply,intro=""){
  if(!st?.paired)return reply("Мастерская откроется, когда у вас появится общий Бублек. Пригласи друга через /invite.",[[back("Пригласить","invite")],backHome()]);
  if(!validLook(st))return reply("Не удалось прочитать оформление. Обнови Мастерскую через /style чуть позже.",[backHome()]);
  return reply((intro?intro+"\n\n":"")+"Мастерская Бублека\n\n"+listLook(st)+"\n\nЧто примерим?",[
    [back("Цвет","rack:s"),back("Аксессуар","rack:a")],
    [back("Место","rack:l"),back("Предмет","rack:d")], backHome()
  ]);
}
function category(st,slot,reply){
  const wardrobe=readSlot(slot);
  if(!wardrobe||!validLook(st))return hub(st,reply);
  const keys=wardrobe.map(i=>back((st.look[SLOTS[slot]]===i.id?"✓ ":i.min>best(st)?"🔒 ":"")+i.label,
    tagFor("try",st,slot,i.id)));
  const rows=[]; for(let i=0;i<keys.length;i+=2)rows.push(keys.slice(i,i+2));
  rows.push([back("Назад в мастерскую","style")]);
  return reply(LABEL[slot]+" · примерочная\n\n✓ Сейчас у вашего Бублека. Замок показывает вещи за рекорд серии. Пока ты выбираешь, у напарника ничего не меняется.",rows);
}
const staleText="Пока шла примерка, общий облик или пара изменились. Старый выбор не применён.";
export async function wardrobeInteraction(cmd,arg,hasCallback,act,reply){
  if(!["style","rack","try","wear"].includes(cmd))return null;
  if(cmd==="style" && !arg)return hub((await act("state")).state,reply);
  if(!hasCallback || (cmd==="rack"&&!readSlot(arg)))return reply("Открой мастерскую через /style.");
  if(cmd==="rack")return category((await act("state")).state,arg,reply);
  const draft=decodeTag(arg);
  if(!draft)return reply("Примерка не найдена. Открой мастерскую заново через /style.",[[back("Мастерская","style")]]);
  const {pair_tag,rev,slot,id}=draft;
  const patch={pair_tag,rev,[SLOTS[slot]]:id};
  if(cmd==="try"){
    const st=(await act("state")).state;
    if(!validLook(st)||st.pair_tag!==pair_tag||st.look.rev!==rev)return hub(st,reply,staleText);
    const item=itemFor(slot,id),locked=item.min>best(st),same=st.look[SLOTS[slot]]===id;
    let foot="Пока это только примерка. На обоих экранах облик изменится после «Применить».";
    if(same)foot="Уже выбрано для вашего Бублека.";
    else if(locked)foot="Откроется, когда ваш рекорд достигнет "+item.min+" дн. Сейчас: "+best(st)+".";
    const keys=[];
    if(!locked&&!same)keys.push([back("Применить: "+item.label,tagFor("wear",st,slot,id))]);
    keys.push([back("Назад: "+LABEL[slot],"rack:"+slot),back("В мастерскую","style")]);
    return reply("Примерка · "+item.label+"\n\n"+listLook(st,patch)+"\n\n"+foot,keys);
  }
  if(cmd!=="wear"||!validDressArg(JSON.stringify(patch)))return reply("Открой мастерскую заново: /style.");
  // Pass the tag/revision of the displayed preview, NOT newly fetched values!
  // RPC serializes, validates pair, threshold and revision, deduplicates update.
  const r=await act("dress",JSON.stringify(patch));
  const msg=r.ok ? (r.code==="unchanged"?"Этот облик уже выбран.":"Готово: "+itemFor(slot,id).label+". Новый облик виден вам обоим.") :
    ({stale_look:staleText,look_locked:"Этот предмет пока закрыт. Проверь рекорд серии.",invalid_look:"Такой вещи нет в мастерской.",throttled:"Подожди немного и попробуй снова."}[r.code]||"Не удалось применить этот выбор. Открой мастерскую ещё раз.");
  return hub(r.state,reply,msg);
}
