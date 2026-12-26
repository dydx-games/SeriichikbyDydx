import {env,rpc,readJson,verifyInitData} from "../_shared/server.mjs";
import {validDressArg} from "../_shared/wardrobe.mjs";
import {normalizedChatArg} from "./chat.mjs";
const READ=new Set(["state","chat_read"]);
const CHAT=new Set(["chat_read","chat_send"]);
const ACTIONS = new Set(["state","checkin","care","restore","rename","reminders","dress","chat_read","chat_send"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const badValue = a => typeof a !== "string" || [...a].length>24 || /[\p{Cc}\p{Cf}]/u.test(a);
export function createMiniHandler({getEnv=env,callRpc=rpc,now=()=>Date.now()}={}) {
  return async request => {
    const origin = request.headers.get("origin"); let allowed = "";
    try {const u=new URL(getEnv("MINI_APP_URL")); if(u.protocol==="https:") allowed=u.origin;} catch{}
    const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",Vary:"Origin"};
    const response=(data,code)=>new Response(JSON.stringify(data),{status:code,headers});
    if(!allowed || origin!==allowed) return response({ok:false,code:"ORIGIN_DENIED"},403);
    headers["Access-Control-Allow-Origin"]=allowed;
    if(request.method==="OPTIONS") return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"600"}});
    if(request.method!=="POST") return response({ok:false,code:"METHOD"},405);
    let b; try {b=await readJson(request,24576);} catch {return response({ok:false,code:"BAD_REQUEST"},400);}
    let actor; try{actor=await verifyInitData(b.initData,getEnv("BOT_TOKEN"),now());}catch{}
    if(!actor) return response({ok:false,code:"AUTH_EXPIRED"},401);
    if(!ACTIONS.has(b.action) || (!READ.has(b.action) && (typeof b.requestId!=="string" || !uuid.test(b.requestId)))) return response({ok:false,code:"BAD_REQUEST"},400);
    let arg=b.arg??"";
    if(CHAT.has(b.action)){arg=normalizedChatArg(b.action,arg);if(arg===null)return response({ok:false,code:"BAD_REQUEST"},400);}
    else if(b.action==="rename"){if(badValue(arg) || !arg.trim())return response({ok:false,code:"BAD_NAME"},400);arg=arg.trim();}
    else if(b.action==="dress"){if(!validDressArg(arg))return response({ok:false,code:"invalid_look"},400);}
    else if(b.action==="care"){if(!["warm","feed","play"].includes(arg))return response({ok:false,code:"BAD_RITUAL"},400);}
    else if(b.action==="reminders"){if(!["on","off"].includes(arg))return response({ok:false,code:"BAD_ARGUMENT"},400);}
    else if(arg!=="")return response({ok:false,code:"BAD_ARGUMENT"},400);
    try {
      const r=await callRpc(CHAT.has(b.action)?"iskrik_chat":"iskrik_action",{p_actor:actor,p_action:b.action,p_arg:arg,p_request_id:READ.has(b.action)?"":"web:"+b.requestId});
      if(!r || typeof r.ok!=="boolean") throw new Error();
      return response(r,200);
    } catch {return response({ok:false,code:"TEMPORARY"},503);}
  };
}
