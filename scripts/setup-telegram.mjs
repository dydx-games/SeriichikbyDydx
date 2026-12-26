import { pathToFileURL } from "node:url";
export async function setup(options, call) {
  const {username,secret,webhook,mini,enableInline=false} = options;
  const u=new URL(webhook);
  if(u.protocol!=="https:" || u.username || u.password || u.search || u.hash || !u.pathname.endsWith("/functions/v1/telegram-webhook"))throw new Error("Нужен HTTPS URL функции telegram-webhook.");
  if(!/^[a-zA-Z0-9_-]{32,256}$/.test(secret??""))throw new Error("Нужен TELEGRAM_WEBHOOK_SECRET длиной 32–256 символов.");
  if(mini){const z=new URL(mini);if(z.protocol!=="https:"||z.username||z.password)throw new Error("MINI_APP_URL должен быть HTTPS.");}
  const me=await call("getMe",{});
  if(!/^[A-Za-z][A-Za-z0-9_]{2,31}$/.test(username??"") || !me?.is_bot || me.username?.toLowerCase()!==username.toLowerCase())throw new Error("BOT_USERNAME не совпадает с getMe. Webhook не изменён.");
  if(!me.supports_inline_queries){
    if(!enableInline)throw new Error("Inline не включён. В @BotFather: /setinline → ваш бот → подсказка. Затем повторите настройку. Для Bot API 10.5+ можно добавить --enable-inline.");
    try {
      await call("setMySettings",{supports_inline_queries:true,inline_query_placeholder:"Выберите ритуал для Бублека"});
      const verified=await call("getMe",{});
      if(!verified?.supports_inline_queries || verified.id!==me.id)throw new Error();
    } catch {throw new Error("Включение inline не подтверждено. В @BotFather: /setinline → ваш бот → подсказка. Затем повторите команду. Webhook не изменён.");}
  }
  await call("setMyCommands",{commands:[
    ["start","Начать и познакомиться с Бублеком"],["invite","Пригласить друга"],["pet","Посмотреть питомца"],["spark","Дать искру на сегодня"],["care","Выбрать ритуал дня"],["style","Мастерская: облик и место Бублека"],["chat","Открыть приватную переписку пары"],["week","Семь дней пары"],["inline","Отправить карточку в другой чат"],["name","Имя питомца"],["restore","Восстановить серию"],["reminders","Включить или выключить напоминания"],["leave","Покинуть пару"],["forget","Удалить свои данные"],["privacy","О данных и приватности"],["help","Правила и команды"]
  ].map(([command,description])=>({command,description})),scope:{type:"all_private_chats"}});
  await call("setMyCommands",{commands:[{command:"spark",description:"Дать искру своей паре"}],scope:{type:"all_group_chats"}});
  await call("setChatMenuButton",{menu_button:mini?{type:"web_app",text:"Бублек",web_app:{url:mini}}:{type:"commands"}});
  await call("setWebhook",{url:u.href,secret_token:secret,allowed_updates:["message","callback_query","inline_query"],drop_pending_updates:false,max_connections:10});
  const check=await call("getWebhookInfo",{});
  if(check?.url!==u.href || !Array.isArray(check.allowed_updates) || !["message","callback_query","inline_query"].every(v=>check.allowed_updates.includes(v)))throw new Error("getWebhookInfo не подтвердил адрес. Проверьте конфигурацию.");
  return {username:me.username,pending:check.pending_update_count??0,inline:true};
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try {
    const {BOT_TOKEN:token,BOT_USERNAME:username,TELEGRAM_WEBHOOK_SECRET:secret,MINI_APP_URL:mini}=process.env;
    if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token??""))throw new Error("BOT_TOKEN не задан в локальном .env.local.");
    const webhook=process.argv[2];if(!webhook)throw new Error("Параметр: https://PROJECT.supabase.co/functions/v1/telegram-webhook");
    const result=await setup({username,secret,webhook,mini,enableInline:process.argv.slice(3).includes("--enable-inline")},async(method,body)=>{
      let r;try {r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(12000)});}catch{throw new Error("Не удалось связаться с Telegram ("+method+").");}
      let data;try{data=await r.json();}catch{}if(!r.ok||!data?.ok)throw new Error("Telegram не принял "+method+" (HTTP "+r.status+").");return data.result;
    });
    console.log("Готово: @"+result.username+", inline и webhook подтверждены, очередь "+result.pending+". Проверьте /start с двух аккаунтов.");
  }catch(e){console.error(e.message);process.exitCode=1;}
}
