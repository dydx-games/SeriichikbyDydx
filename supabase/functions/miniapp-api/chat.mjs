/** Transport validation for the pair's in-app conversation. The service-only
 * SQL RPC rechecks the verified user's CURRENT pair tag on every page/send. */
const tagPattern=/^[0-9a-f]{32}$/;
const badControls=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u;
const cursor=(k,n)=>Number.isInteger(n)&&n<=2147483647&&n>=(k==="after"?0:1);
export function normalizedChatArg(action,arg) {
  if(typeof arg!=="string"||arg.length>8000)return null;
  try {
    const p=JSON.parse(arg);
    if(!p||Array.isArray(p)||typeof p!=="object"||typeof p.pair_tag!=="string"||!tagPattern.test(p.pair_tag))return null;
    const keys=Object.keys(p);
    if(action==="chat_read"){
      if(keys.length>2||!keys.every(k=>k==="pair_tag" || ((k==="after"||k==="before")&&cursor(k,p[k]))))return null;
      return JSON.stringify(p);
    }
    if(action!=="chat_send"||keys.length!==2||!Object.hasOwn(p,"text")||typeof p.text!=="string")return null;
    const text=p.text.replace(/\r\n?/g,"\n").replace(/^[ \t\n]+|[ \t\n]+$/g,"");
    const n=[...text].length;
    if(n===0||n>1000||!text.trim()||badControls.test(text)||!text.isWellFormed())return null;
    return JSON.stringify({pair_tag:p.pair_tag,text});
  } catch {return null;}
}
