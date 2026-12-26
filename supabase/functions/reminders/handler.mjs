import {env,rpc,constantEqual} from "../_shared/server.mjs";
async function sendReminder(chatId, getEnv) {
  const token=getEnv("BOT_TOKEN"); if(!token) throw new Error();
  const r=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(6500),body:JSON.stringify({
    chat_id:chatId,text:"✨ Бублек ещё ждёт твою искру сегодня. Отметиться: /spark. Отключить напоминания можно в /reminders."
  })});
  const data=await r.json(); return r.ok && data.ok===true;
}
export function createReminderHandler({getEnv=env,callRpc=rpc,send=sendReminder}={}) {
  return async req=>{
    const out=(x,s=200)=>Response.json(x,{status:s,headers:{"Cache-Control":"no-store"}});
    if(req.method!=="POST")return out({ok:false,code:"METHOD"},405);
    if(!await constantEqual(req.headers.get("x-reminder-secret"),getEnv("REMINDER_SECRET")))return out({ok:false,code:"UNAUTHORIZED"},401);
    if(!getEnv("BOT_TOKEN"))return out({ok:false,code:"UNCONFIGURED"},503);
    try{
      const rows=await callRpc("iskrik_claim_reminders",{p_limit:24});
      if(!Array.isArray(rows))throw new Error();
      let sent=0, failed=0;
      // Bounded throughput and time. Claims are at-most-once per local day.
      for(let i=0;i<rows.length;i+=4) await Promise.all(rows.slice(i,i+4).map(async row=>{
        try { const id=String(row.chat_id); if(!/^[1-9]\d{0,15}$/.test(id))throw new Error();
          if(await send(id,getEnv))sent++;else failed++;
        } catch {failed++;}
      }));
      return out({ok:failed===0,claimed:rows.length,sent,failed},failed?207:200);
    }catch{return out({ok:false,code:"TEMPORARY"},503);}
  };
}
