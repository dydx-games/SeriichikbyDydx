/**
 * Iskrik: Telegram Bot API handler, no framework or external dependencies.
 * Returning a Bot API method as the webhook's JSON body is supported by
 * https://core.telegram.org/bots/api#making-requests-when-getting-updates
 * Telegram does not report delivery of such replies. SQL deduplicates all
 * state changes by actor + update_id; ambiguous transport retries may display
 * an extra reply, but cannot award an extra check-in or create a second pair.
 */
import { RITUALS, inlineUpdate, ritualName } from "./inline.mjs";
import { wardrobeInteraction } from "./style.mjs";
const HEX = /^[0-9a-f]{32}$/;
const BOTNAME = /^[A-Za-z][A-Za-z0-9_]{2,31}$/;
const STAGES = ["Крошка", "Бублик", "Кунжутный", "Румяный", "Золотой"];
const MILESTONES = [3,7,14,30];
const HELP = [
  "Как растить Бублека вдвоём",
  "1. Открой /invite и перешли личную ссылку одному другу.",
  "2. Каждый день согревайте, угощайте или играйте с Бублеком в /care. Любой ритуал даёт одну искру, общий день засчитывается только после двух отметок.",
  "3. Искру можно зажечь прямо в вашей переписке: /inline покажет, как отправить карточку. Просто отправить карточку недостаточно: каждый нажимает кнопку.",
  "4. После трёх общих дней подряд открывается стадия «Бублик». Следующие стадии на 7, 14 и 30 днях.",
  "5. Напиши напарнику в отдельной переписке Бублека: /chat. Первое сообщение за день даёт твою искру; серия растёт, когда отметитесь оба.",
  "Команды: /pet · /spark · /care · /week · /style · /chat · /inline · /invite · /name Имя · /restore · /reminders · /privacy · /leave · /forget.",
  "Бот не читает вашу личную переписку в Telegram. Для переписки в Бублеке не требуется добавлять бота в группу.",
].join("\n\n");
const PRIVACY = [
  "🔒 Бот не читает ваши личные диалоги Telegram. Обычная переписка в Telegram не даёт искру. В inline-карточке нет ваших имён, счётчика или статуса напарника. Текст inline-поиска не сохраняется.",
  "Чат Бублека в Mini App — отдельный разговор для вашей пары. Отправленный туда текст сохраняется на сервере приложения, доступен вам обоим и не защищён сквозным шифрованием. В чате видны последние 240 сообщений не старше 7 дней. Первое сообщение за день зажигает искру так же, как ритуал.",
  "Для игры сохраняются ID участников, связь пары, отметки по датам, имя и облик питомца, настройка напоминаний. Уйти из пары: /leave; вместе с питомцем удалится история чата. Удалить свой профиль: /forget. Отключить напоминания: /reminders off.",
].join("\n\n");
const errors = {
  not_paired:"Пока нет пары. Создай приглашение и перешли его другу.",
  already_paired:"У тебя уже есть пара. Новую можно создать только после выхода из текущей.",
  invalid_invite:"Это приглашение недействительно, уже использовано или истекло. Попроси новую ссылку.",
  self_invite:"Это твоя ссылка. Перешли её другу, а не открывай сам 🙂",
  restore_unavailable:"Восстановление сейчас недоступно. Проверь текущую серию через /pet.",
  invalid_name:"Имя питомца должно содержать от 1 до 24 символов в одну строку.",
  stale_confirmation:"Состояние пары изменилось. Ничего не удалено. Начни заново через /pet.",
  invalid_arg:"Не получилось распознать значение. См. /help.",
  throttled:"Слишком часто. Подожди немного и попробуй снова.",
  invalid_request:"Этот запрос уже не подходит. Попробуй заново.",
};
const json = (v, s=200) => new Response(JSON.stringify(v), {status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const cb = (text, callback_data) => ({text,callback_data});
const isId = n => Number.isSafeInteger(n) && n > 0;
const asInt = n => Math.max(0,Number.isSafeInteger(n)?n:0);
const plainName = s => (typeof s==="string" ? s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0,96) : "") || "Бублек";
const smallText = (s,max) => typeof s === "string" && Array.from(s).length<=max;
function appURL(raw) {
  try { const u=new URL(raw);return u.protocol==="https:"&&!u.username&&!u.password ? u.href : null; } catch{return null}
}
function chatLink(app) {const u=new URL(app);u.searchParams.set("view","chat");return u.href;}
function rows(st, app) {
  const keys = !st?.paired ? [[cb("🔗 Ссылка для друга","invite")],[cb("Как играть","help")]] :
    [[cb(st.my_checkin?"✨ Искра уже здесь":"✨ Зажечь искру",st.my_checkin?"pet":"spark")],
    ...(st.can_restore?[[cb("Вернуть серию","restore")]]:[]),
    [cb("Уход","care"),cb("Неделя","week"),cb("Обновить","pet")],
    [{text:"💌 Отправить карточку в чат",switch_inline_query:""}],
    [cb("Мастерская","style"),cb("Напоминания","prefs")]];
  if(app && st?.paired)keys.push([{text:"✉ Переписка вдвоём",web_app:{url:chatLink(app)}}]);
  if (app) keys.push([{text:"Открыть Бублека",web_app:{url:app}}]);
  return keys;
}
function petCard(st) {
  if(!st?.paired) return "🥯 Бублек — ваш питомец на двоих. Пригласи одного друга, чтобы начать на стадии «Крошка».\n\nОбщайтесь каждый день, чтобы растить его вместе. На третий общий день откроется стадия «Бублик».";
  const ritual=RITUALS[st.ritual?.mine];
  const n=asInt(st.streak), b=asInt(st.best), stageIdx=Math.min(4,asInt(st.stage)), stage=STAGES[stageIdx];
  const next=stageIdx<4?"Следующая стадия: "+STAGES[stageIdx+1]+" ("+n+"/"+MILESTONES[stageIdx]+")":"Все этапы роста открыты.";
  return [
    "🥯 "+plainName(st.pet_name)+" · "+stage,
    "Серия: "+n+"   ·   Рекорд: "+b+"\n"+next,
    "Сегодня: ты "+(st.my_checkin?("✨"+(ritual?" ("+ritual.title+")":"")):"○")+"  ·  напарник "+(st.partner_checkin?"✨":"○"),
    (st.my_checkin&&st.partner_checkin?"Обе искры на месте. До завтра!":st.my_checkin?"Твоя искра на месте. Осталась искра напарника.":st.partner_checkin?"Напарник уже здесь. Добавь свою искру.":"Сегодня ещё никто не зажёг искру."),
    (st.can_restore?"Доступно восстановление серии.\n":"")+"Сутки пары: "+(st.day||"—")+" · "+(st.timezone||"Europe/Moscow")
  ].join("\n\n");
}
function weekView(st){
  const entries = Array.isArray(st.week)?st.week.slice(-7):[];
  const days = entries.filter(d=>typeof d?.day==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d.day));
  if(!days.length)return "История за неделю пока недоступна. Попробуй /week позже.";
  const n=days.filter(d=>d.mine===true&&d.partner===true).length;
  return ["📅 Семь дней пары · "+n+" из "+days.length+" вместе","В каждом ряду: твоя искра | искра напарника.",
    days.map(d=>{
      const label=d.day===st.day?"Сегодня":d.day.slice(8,10)+"."+d.day.slice(5,7);
      return (d.mine===true?"✦":"·")+"  |  "+(d.partner===true?"✦":"·")+"     "+label;
    }).join("\n"),"Здесь только фактические отметки. Восстановление не добавляет вымышленную искру."].join("\n\n");
}
function validName(s) {return typeof s==="string" && s.trim().length>0 && smallText(s,24) && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(s);}
function messageReply(chatId,text,keys,mid) {
  const r={method: mid?"editMessageText":"sendMessage",chat_id:chatId,text,link_preview_options:{is_disabled:true}};
  if(mid) r.message_id=mid;
  if(keys?.length||mid) r.reply_markup={inline_keyboard:keys||[]};
  return json(r);
}
async function inviteToken(token,actor,updateId) {
  const msg=new TextEncoder(), key=await crypto.subtle.importKey("raw",msg.encode(token),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,msg.encode("iskrik/invite/v1:"+actor+":"+updateId)));
  return Array.from(bytes.subarray(0,16), b=>b.toString(16).padStart(2,"0")).join("");
}
function botLink(name,token){return "https://t.me/"+name+"?start=pet_"+token;}
// Secrets only come from the deployment's server environment.
export function createTelegramHandler({env, rpc, constantEqual, readJson, fetchImpl=fetch, now=Date.now}) {
  return async function telegramWebhook(req) {
    if(req.method!=="POST") return json({ok:false,code:"method_not_allowed"},405);
    const secret=env("TELEGRAM_WEBHOOK_SECRET"), token=env("BOT_TOKEN"), username=(env("BOT_USERNAME")||"").replace(/^@/,"");
    if(!secret||!token||!BOTNAME.test(username)) return json({ok:false,code:"unconfigured"},503);
    if(!await constantEqual(secret,req.headers.get("x-telegram-bot-api-secret-token"))) return json({ok:false,code:"forbidden"},403);
    let u;try{u=await readJson(req,65536)}catch{return json({ok:false,code:"bad_update"},400)}
    if(!Number.isSafeInteger(u.update_id)||u.update_id<0) return json({ok:false,code:"bad_update"},400);
    const inline=await inlineUpdate(u,rpc); if(inline)return inline;
    const q=u.callback_query,m=q?q.message:u.message,from=q?q.from:m?.from;
    const chat=m?.chat;
    if(!m||!chat||!from||from.is_bot!==false||!isId(from.id)||!Number.isSafeInteger(chat.id)||!chat.id||m.sender_chat||m.via_bot) return json({ok:true});
    const privateChat=chat.type==="private" && chat.id===from.id;
    const group=(chat.type==="group"||chat.type==="supergroup")&&chat.id<0;
    // The independent inline branch above handles only the allowed capability.
    // Do not process inaccessible messages, forwarded
    // callbacks, sender_chat/channel posts or commands addressed to other bots.
    if(!privateChat&&!group) return json({ok:true});
    const actor=String(from.id), chatId=chat.id, reqId="tg:"+u.update_id, app=appURL(env("MINI_APP_URL"));
    let cmd="", arg="", mid=0;
    if(q){
      if(!privateChat||!isId(m.message_id)||!isId(m.date)||!smallText(q.id,256)||!q.id||!smallText(q.data,64)) return json({ok:true});
      // Reject stale confirmations/invitations by identity in SQL as well.
      // Keep other ordinary menu buttons usable after the 10-minute window.
      mid=m.message_id;
      try{
        const ack=await fetchImpl("https://api.telegram.org/bot"+token+"/answerCallbackQuery",{
          method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({callback_query_id:q.id}),redirect:"error",signal:AbortSignal.timeout(1800)
        }); await ack.body?.cancel();
      }catch{/* Non-authoritative, spinner feedback only. Never log the token. */}
      const k=/^([a-z]+)(?::([A-Za-z0-9_\-]+))?$/.exec(q.data);
      if(!k) return json({ok:true});
      [,cmd,arg=""]=k;
      if(["leaveyes","forgetyes"].includes(cmd)&&(m.date*1000<now()-600000||m.date*1000>now()+30000))
        return messageReply(chatId,"Это подтверждение устарело. Ничего не удалено. Начни заново через /leave или /forget.",[[cb("Мой питомец","pet")]],mid);
    }else{
      if(typeof m.text!=="string"||!m.text.startsWith("/")||m.forward_origin||m.is_automatic_forward) return json({ok:true});
      const k=/^\/([a-zA-Z0-9_]{1,32})(?:@([A-Za-z0-9_]{3,32}))?(?:[ \t]+([^\r\n]*))?$/.exec(m.text.trim());
      if(!k||k[2]&&k[2].toLowerCase()!==username.toLowerCase()) return json({ok:true});
      cmd=k[1].toLowerCase();arg=(k[3]||"").trim();
      if(group&&!(cmd==="spark"&&k[2]&&arg===""))return json({ok:true});
      // Destructive confirmation and invitation acceptance are inline-only.
      if(["leaveyes","forgetyes","join","prefs","pref","cancel","rack","try","wear"].includes(cmd))return json({ok:true});
    }
    const reply=(s,keys=[])=>messageReply(chatId,s,keys,mid);
    async function act(action,argument=""){
      const r=await rpc("iskrik_action",{p_actor:actor,p_action:action,p_arg:argument,p_request_id:action==="state"?"":reqId});
      if(typeof r?.ok!=="boolean"||typeof r.code!=="string"||!r.state||typeof r.state.paired!=="boolean") throw Error("BAD_DB_RESPONSE");
      return r;
    }
    const fromResult=(r, prefix="") => reply(r.ok?(prefix?prefix+"\n\n":"")+petCard(r.state):errors[r.code]||"Сейчас это действие недоступно. Проверь /pet.", rows(r.state,app));
    try{
      if(group) {
        // Never show membership, streak or whether the other person checked in.
        // No incoming text, chat_id or chat name is sent to the database.
        await act("checkin"); return reply("✨ Команда обработана. Состояние питомца проверь в личном чате с ботом.");
      }
      const style=await wardrobeInteraction(cmd,arg,Boolean(q),act,reply); if(style)return style;
      switch(cmd) {
        case "inline":case "start":{
          if (cmd==="inline"||arg==="inline"){
            const st=(await act("state")).state;
            if(!st.paired)return reply("Чтобы зажигать искры вдвоём, сначала пригласи напарника. Отправь ему одну личную ссылку, дождись принятия, затем вернись к /inline.",[[cb("🔗 Ссылка для друга","invite")],[cb("Мой питомец","pet")]]);
            return reply("💌 Карточка для вашей переписки\n\nВведи @"+username+" и пробел в поле сообщения, выбери ритуал и отправь карточку. Затем каждый из вас нажимает «Зажечь искру». Остальные участники чата не увидят ваш прогресс и не смогут засчитать себе день.",[[{text:"Выбрать переписку",switch_inline_query:""}],[cb("Мой питомец","pet")]]);
          }
          if(arg){
            if(!/^pet_[0-9a-f]{32}$/.test(arg))return reply("Не узнаю эту ссылку. Попроси друга создать новую через /invite.",[[cb("Мой питомец","pet")]]);
            return reply("🥯 Тебя приглашают растить Бублека вдвоём. Напарник увидит твою отметку за день и сообщения, которые ты сам отправишь в чат Бублека. Переписка в Telegram туда не попадает. Просто открыть ссылку недостаточно: принять приглашение?",[[cb("Принять приглашение","join:"+arg.slice(4))],[cb("Не сейчас","cancel")]]);
          }
          return fromResult(await act("state"));
        }
        case "chat":{
          if(!app)return reply("Переписка работает внутри Mini App. Владелец ещё не подключил адрес мини-приложения. Ритуалы /care и мастерская /style доступны здесь.");
          const st=(await act("state")).state;
          if(!st.paired)return reply("Переписка откроется, когда появится общий Бублек. Пригласи одного друга.",[[cb("Пригласить","invite")]]);
          return reply("Переписка вдвоём. Первое сообщение за день даёт твою искру. Бот не читает ваши диалоги Telegram: сюда попадёт только то, что вы отправите в приложении.",[[{text:"Открыть переписку",web_app:{url:chatLink(app)}}],[cb("О данных","privacy")]]);
        }
        case "help":return reply(HELP,[[cb("Мой питомец","pet")]]);
        case "privacy":return reply(PRIVACY,[[cb("Мой питомец","pet")]]);
        case "cancel":return reply("Ничего не изменилось.",[[cb("Мой питомец","pet")]]);
        case "pet":case "status":return fromResult(await act("state"));
        case "week":{
          const r=await act("state");
          return !r.state.paired?fromResult({...r,ok:false,code:"not_paired"}):
            reply(weekView(r.state),[[cb("Уход за сегодня","care"),cb("Мой питомец","pet")]]);
        }
        case "invite":{
          const generated=await inviteToken(token,actor,u.update_id), r=await act("invite",generated);
          if(!r.ok)return fromResult(r);
          if(!HEX.test(r.invite_token)||r.invite_token!==generated) throw Error("BAD_INVITE");
          const link=botLink(username,r.invite_token);
          return reply("🔗 Ссылка для одного друга\n\n"+link+"\n\nОна действует 24 часа и используется один раз. Не публикуй её в открытом чате. Новая ссылка заменит предыдущую.",[[{text:"Переслать другу",url:"https://t.me/share/url?url="+encodeURIComponent(link)}],[cb("Мой питомец","pet")]]);
        }
        case "join":{
          if(!q||!HEX.test(arg))return reply("Это приглашение устарело. Попроси у друга новое.");
          return fromResult(await act("join",arg),"Теперь у вас один Бублек на двоих!");
        }
        case "care":case "spark":{
          if(cmd==="care"&&!arg){
            const r=await act("state");
            if(!r.state.paired)return fromResult({...r,ok:false,code:"not_paired"});
            if(r.state.my_checkin)return reply("Сегодня твоя искра уже учтена. Ритуал можно выбрать снова завтра.",[[cb("Неделя","week"),cb("Мой питомец","pet")]]);
            return reply("Уход за Бублеком\n\nКак ты хочешь зажечь сегодняшнюю искру? Выбери один ритуал.",[...Object.entries(RITUALS).map(([v,x])=>[cb(x.icon+" "+x.label,"care:"+v)]),[cb("Мой питомец","pet")]]);
          }
          const mode=cmd==="care"?ritualName(arg):"warm";
          if(!mode)return reply("Выбери один из трёх ритуалов через /care.");
          const r=cmd==="spark"?await act("checkin"):await act("care",mode);
          const i=MILESTONES.indexOf(r.state.streak);
          const prize=i===0?"Три общих дня! Открыта стадия «Бублик».":i>0?"Новый этап: "+STAGES[i+1]+"!":"✨ Обе искры собраны!";
          return fromResult(r,r.code==="day_complete"?prize:r.code==="already_checked"?"Твоя искра уже учтена.":"✨ Твоя искра зажжена!");
        }
        case "restore":return fromResult(await act("restore"),"Серия восстановлена.");
        case "name":{
          if(q||!validName(arg))return reply("Новое имя: /name Бублек\nОт 1 до 24 символов в одну строку.",[[cb("Мой питомец","pet")]]);
          return fromResult(await act("rename",arg),"Имя обновлено.");
        }
        case "prefs":case "pref":case "reminders":{
          if(cmd==="prefs"||!arg){
            const r=await act("state");
            return reply("Напоминания о твоей искре: "+(r.state.reminders?"включены":"выключены")+".\n\nЕсли включить, бот может прислать одно напоминание за день. Отказаться можно в любой момент.",[[cb("Включить","pref:on"),cb("Выключить","pref:off")],[cb("Мой питомец","pet")]]);
          }
          if(!["on","off"].includes(arg))return reply("Используй /reminders on или /reminders off.");
          return fromResult(await act("reminders",arg),arg==="on"?"Напоминания включены.":"Напоминания выключены.");
        }
        case "leave":case "forget":{
          const r=await act("state"), tag=r.state.paired?r.state.pair_tag:"solo";
          if(cmd==="leave"&&!r.state.paired)return fromResult(r,"Ты сейчас не в паре.");
          if(tag!=="solo"&&!HEX.test(tag))throw Error("BAD_PAIR_TAG");
          // Issued as a fresh message so its date is the confirmation's age.
          const question=cmd==="leave"?"Выйти из пары? Общий питомец, серия и история чата исчезнут у вас обоих.":"Удалить твой профиль и игровые данные? Если у тебя есть пара, общий питомец, серия и история чата исчезнут у обоих.";
          return messageReply(chatId,question,[[cb(cmd==="leave"?"Да, выйти":"Да, удалить",cmd+"yes:"+tag)],[cb("Отмена","cancel")]],0);
        }
        case "leaveyes":case "forgetyes":{
          if(!q||!(HEX.test(arg)||cmd==="forgetyes"&&arg==="solo"))return json({ok:true});
          const action=cmd==="leaveyes"?"leave":"forget", r=await act(action,arg);
          if(!r.ok)return fromResult(r);
          return reply(action==="leave"?"Пара завершена. Чтобы начать снова, используй /invite.":"Профиль удалён. Напоминания отключены.");
        }
        default: return q?json({ok:true}):reply("Я понимаю /spark, /pet и другие команды из /help. Обычные сообщения не считаются отметками.",[[cb("Как играть","help")]]);
      }
    }catch{
      // Telegram retries non-2xx webhook calls; database mutation remains
      // idempotent on its stable tg:<update_id> key. Never log request bodies.
      return json({ok:false,code:"temporarily_unavailable"},503);
    }
  };
}
