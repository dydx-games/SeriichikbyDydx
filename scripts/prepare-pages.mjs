import {writeFile} from "node:fs/promises";
export function publicConfig(endpoint,username) {
  const name=String(username??"").replace(/^@/,"");
  if(name && !/^[A-Za-z][A-Za-z0-9_]{2,31}$/.test(name))throw new Error("BOT_USERNAME: укажите username без @.");
  const s=String(endpoint??"").trim(); let apiUrl="";
  if(s) {
    const u=new URL(s);
    if(u.protocol!=="https:" || u.username || u.password || u.search || u.hash || !u.pathname.endsWith("/functions/v1/miniapp-api")) throw new Error("MINIAPP_API_URL: требуется HTTPS-путь /functions/v1/miniapp-api.");
    apiUrl=u.href;
  }
  return {apiUrl,botUsername:name};
}
if(process.argv[1] && import.meta.url===(await import("node:url")).pathToFileURL(process.argv[1]).href){
  try{const c=publicConfig(process.env.MINIAPP_API_URL,process.env.BOT_USERNAME);
    await writeFile(new URL("../web/config.js",import.meta.url),"window.ISKRIK_CONFIG = "+JSON.stringify(c)+";\n");console.log("Записана только публичная конфигурация Pages.");}
  catch(e){console.error(e.message);process.exitCode=1;}
}
