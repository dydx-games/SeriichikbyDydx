/**
 * Telegram Inline Bot API. Only opaque card capabilities ever enter a shared
 * message. No chat id is available (or required); only callback_query.from is
 * trusted after the webhook secret was checked by the parent handler.
 * https://core.telegram.org/bots/inline
 * https://core.telegram.org/bots/api#answerinlinequery
 * https://core.telegram.org/bots/api#answercallbackquery
 */
export const RITUALS = Object.freeze({
  warm:{label:"Согреть", title:"Тепло", icon:"🔥", line:"Позаботьтесь о Бублеке вместе.", keywords:["тепло","согреть","греть","warm","огонь","искра","🔥"]},
  feed:{label:"Покормить", title:"Угощение", icon:"🍓", line:"Угостите Бублека вдвоём.", keywords:["покормить","угостить","накормить","угощение","корм","еда","feed","🍓"]},
  play:{label:"Поиграть", title:"Игра", icon:"🪁", line:"Проведите время с Бублеком.", keywords:["игра","играть","поиграть","play","🪁"]},
});
const TOKEN = /^[0-9a-f]{32}$/;
const VALID_CALLBACK = /^i2:([0-9a-f]{32})$/;
const actorOK = a => a?.is_bot===false && Number.isSafeInteger(a.id) && a.id>0;
const idOK = id => typeof id==="string" && id.length>0 && id.length<=512;
const text = (value, limit) => typeof value==="string" && value.length<=limit;
const response = v => new Response(JSON.stringify(v), {status:200, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const toast = (id,message) => response({method:"answerCallbackQuery",callback_query_id:id,text:message,show_alert:false,cache_time:0});
const editorButton = {text:"Написать Бублеку",start_parameter:"inline"};
const denied = "Карточка недоступна. Открой Бублека в личном чате или создай новую.";
const modes=Object.keys(RITUALS);
export function ritualName(query) {
  // Search text is used transiently to choose one of three public menu labels.
  // Never send the text, original Telegram query ID or chat information to SQL.
  if (!text(query,256))return undefined;
  const word=query.toLocaleLowerCase("ru-RU").trim().normalize("NFC");
  return word?modes.find(mode=>RITUALS[mode].keywords.some(x=>x.startsWith(word))):undefined;
}
function makeArticle(mode,token){
  const r=RITUALS[mode];
  return {type:"article",id:"ritual-"+mode+"-"+token,title:r.icon+" "+r.label+" Бублека",description:r.line,
    input_message_content:{message_text:r.icon+" Бублек  ·  "+r.title+"\n\n"+r.line+"\n\nНажми «Зажечь искру», чтобы сделать свою отметку за сегодня. У каждого участника пары одна отметка в день."},
    reply_markup:{inline_keyboard:[[{text:"🔥 Зажечь искру",callback_data:"i2:"+token}]]}};
}
export async function inlineUpdate(u,rpc){
  const iq=u.inline_query, cq=u.callback_query;
  if (iq) {
    if (!actorOK(iq.from)||!idOK(iq.id)||!text(iq.query,256)||!text(iq.offset??"",64))return response({ok:true});
    const answer=(results,button)=>response({method:"answerInlineQuery",inline_query_id:iq.id,is_personal:true,cache_time:0,next_offset:"",results,...(button?{button}:{})});
    if (iq.offset)return answer([]); // no extra pages, no DB writes
    const wanted=ritualName(iq.query), list=wanted?[wanted]:modes;
    try{
      const issue = mode=>rpc("iskrik_inline_card",{p_actor:String(iq.from.id),p_mode:mode});
      // One early membership check avoids querying three times for strangers.
      const first=await issue(list[0]);
      if(first?.ok!==true||!TOKEN.test(first.token??""))return answer([],{text:first?.code==="not_paired"?"Сначала создать пару":"Открыть Бублека",start_parameter:"inline"});
      const rest=await Promise.all(list.slice(1).map(issue)), data=[first,...rest];
      // Any invalid returned capability is discarded, never displayed as text.
      return answer(list.flatMap((mode,i)=>data[i]?.ok===true&&TOKEN.test(data[i].token??"")?[makeArticle(mode,data[i].token)]:[]),editorButton);
    }catch{return answer([],{text:"Временно недоступно · в личку",start_parameter:"inline"});}
  }
  if(cq && Object.hasOwn(cq,"inline_message_id")){
    if(!idOK(cq.id))return response({ok:true});
    // A real inline callback has inline_message_id, not a regular chat/message.
    // Unknown/stale inline actions still receive an acknowledgement (no spinner).
    if(!actorOK(cq.from)||!idOK(cq.inline_message_id)||cq.message||typeof cq.data!=="string")
      return toast(cq.id,denied);
    const match=VALID_CALLBACK.exec(cq.data);
    if(!match)return toast(cq.id,denied);
    try{
      const r=await rpc("iskrik_inline_spark",{p_actor:String(cq.from.id),p_token:match[1],p_request_id:"tg:"+u.update_id});
      if(r?.ok!==true)return toast(cq.id,r?.code==="throttled"?"Слишком часто. Попробуй чуть позже.":denied);
      const txt={checked_in:"Твоя искра зажжена ✨",day_complete:"Обе искры на месте. Общий день засчитан! 🔥",already_checked:"Сегодня твоя искра уже учтена ✨"};
      return toast(cq.id,txt[r.code]||denied);
    }catch{return toast(cq.id,"Не удалось подтвердить отметку. Нажми ещё раз — повтор не добавит лишний день.");}
  }
  return null; // private chat / explicit group commands are handled separately
}
