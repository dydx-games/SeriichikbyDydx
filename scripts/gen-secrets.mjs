// Locally generate two random secrets; no network, no tokens printed.
import { randomBytes } from "node:crypto";
import { readFile,writeFile,chmod } from "node:fs/promises";
const dst=new URL("../.env.local",import.meta.url);
const template=await readFile(new URL("../.env.example",import.meta.url),"utf8");
const out=template.replace(/^TELEGRAM_WEBHOOK_SECRET=$/m,"TELEGRAM_WEBHOOK_SECRET="+randomBytes(32).toString("base64url"))
  .replace(/^REMINDER_SECRET=$/m,"REMINDER_SECRET="+randomBytes(32).toString("base64url"));
try {await writeFile(dst,out,{flag:"wx",mode:0o600});await chmod(dst,0o600);console.log("Создан .env.local. Добавьте BOT_TOKEN и BOT_USERNAME только туда.");}
catch{console.error("Файл .env.local уже существует или не может быть создан; он не изменён.");process.exitCode=1;}
