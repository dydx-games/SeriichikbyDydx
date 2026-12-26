// Local setup only. No HTTP, no subprocesses, no remote changes. Node >=22.
import { randomBytes } from 'node:crypto';
import { chmod, lstat, writeFile } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
const publicUsername=s=>typeof s==='string' && /^[a-z][a-z0-9_]{2,31}$/i.test(s);
export function createLocalConfig(values,secret=()=>randomBytes(32).toString('base64url')){
  const name=String(values.username||'').trim().replace(/^@/,'');
  const token=String(values.token||'').trim(), ref=String(values.ref||'').trim(), raw=String(values.mini||'').trim();
  if(!publicUsername(name))throw new Error('Проверьте username Telegram (без пробелов).');
  if(!/^[1-9]\d{0,15}:[A-Za-z0-9_-]{20,128}$/.test(token))throw new Error('Неверный формат токена BotFather. Значение не сохранено.');
  if(!/^[a-z0-9]{20}$/.test(ref))throw new Error('Нужен 20-символьный PROJECT_REF из вашего Supabase.');
  if(raw){let u;try{u=new URL(raw)}catch{};if(!u||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||/\s|["'\\#]/.test(raw))throw new Error('Для Поляны нужен чистый публичный HTTPS URL без параметров или пароля.');}
  const out=['# PRIVATE — not for GitHub, chats or screenshots.','BOT_USERNAME='+name,'BOT_TOKEN='+token,'TELEGRAM_WEBHOOK_SECRET='+secret(),'REMINDER_SECRET='+secret(),'MINI_APP_URL='+raw,''].join('\n');
  return {contents:out,reference:ref,endpoint:'https://'+ref+'.supabase.co/functions/v1/telegram-webhook'};
}
export async function writeLocal(destination,contents){
  try{await writeFile(destination,contents,{flag:'wx',mode:0o600});await chmod(destination,0o600);}
  catch(e){if(e.code==='EEXIST')throw new Error('.env.local уже есть: ничего не перезаписано. При обновлении используйте прежние секреты.');throw new Error('Не удалось сохранить отдельный закрытый .env.local.');}
}
export async function main(){
  if(!process.stdin.isTTY || !process.stdout.isTTY)throw new Error('Откройте личный интерактивный терминал: ввод токена из конвейера запрещён.');
  const destination=new URL('../.env.local',import.meta.url);
  try { await lstat(destination); throw new Error('.env.local уже есть: ничего не перезаписано. При обновлении используйте прежние секреты.'); } catch(e){if(e.code!=='ENOENT')throw e;}
  let hidden=false;
  const sink=new Writable({write(chunk,_e,cb){if(!hidden)process.stdout.write(chunk);cb();}});
  const cli=createInterface({input:process.stdin,output:sink,terminal:true});
  const stop=()=>{hidden=false;cli.close();process.stdout.write('\n');process.exitCode=130;};
  cli.once('SIGINT',stop);
  try{
    console.log('ИСКРИК 2 / Локальная настройка. Ничего не отправляется в сеть. Не используйте общий компьютер или запись терминала.\nДля существующего бота V1 сохраните старый .env.local: не нужно менять секреты.');
    const username=await cli.question('Публичный @username бота: ');
    const ref=await cli.question('Supabase Project Ref (Project Settings): ');
    const mini=await cli.question('Публичный HTTPS адрес Поляны (можно Enter и настроить позже): ');
    process.stdout.write('Токен от BotFather (ввод полностью скрыт): '); hidden=true;
    const token=await cli.question(''); hidden=false;process.stdout.write('\n');
    const config=createLocalConfig({username,ref,mini,token});
    await writeLocal(destination,config.contents);
    console.log('Готово: создан локальный .env.local, секреты сгенерированы. Эта команда ничего не разворачивает.\nДальше: README.md, раздел «Запустить чат-бота».\nPROJECT_REF для команд: '+config.reference+'\nWebhook: '+config.endpoint+'\nНе выкладывайте .env.local — ни в репозиторий, ни в чат.');
  }finally{hidden=false;cli.close();}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
