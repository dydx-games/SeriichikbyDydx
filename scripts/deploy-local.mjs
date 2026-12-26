// Guided owner-run deployment. By default PRINT ONLY. Never passes a secret as a CLI argument.
import {spawn} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';
import {createInterface} from 'node:readline/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
export function plan(ref,enableInline=false){
 if(!/^[a-z0-9]{20}$/.test(ref??''))throw new Error('Вместо PROJECT_REF укажите 20 знаков ID вашего проекта Supabase.');
 const s=(...args)=>({tool:'supabase',args}),url='https://'+ref+'.supabase.co/functions/v1/telegram-webhook';
 return {inspect:[s('login'),s('link','--project-ref',ref),s('migration','list'),s('db','push','--dry-run')],apply:[s('db','push'),s('secrets','set','--env-file','.env.local'),...['telegram-webhook','miniapp-api','reminders'].map(n=>s('functions','deploy',n,'--use-api')),{tool:'node',args:['--env-file=.env.local','scripts/setup-telegram.mjs',url,...(enableInline?['--enable-inline']:[])]}]};
}
export function localPreflight(file){
 let conf;try{conf=parseEnv(readFileSync(file,'utf8'));}catch{throw new Error('Не найден читаемый .env.local. Для новой установки сначала node scripts/connect-local.mjs, для v1 используйте прежние секреты.');}
 if(!/^[a-z][a-z0-9_]{2,31}$/i.test(conf.BOT_USERNAME??'')||!/^\d+:[A-Za-z0-9_-]{20,}$/.test(conf.BOT_TOKEN??'')||!['REMINDER_SECRET','TELEGRAM_WEBHOOK_SECRET'].every(k=>/^[\w-]{32,256}$/.test(conf[k]??'')))throw new Error('Проверьте BOT_USERNAME, BOT_TOKEN, REMINDER_SECRET и TELEGRAM_WEBHOOK_SECRET в локальном файле. Содержимое не выводится.');
 if(Object.keys(conf).some(k=>!['BOT_USERNAME','BOT_TOKEN','MINI_APP_URL','TELEGRAM_WEBHOOK_SECRET','REMINDER_SECRET'].includes(k)))throw new Error('В .env.local есть посторонние переменные — не отправляем их в Supabase.');
 return conf.BOT_USERNAME;
}
async function run(step){
 let exe,args;
 if(step.tool==='node'){exe=process.execPath;args=step.args;}
 else if(process.platform==='win32'){
  const npx=join(dirname(process.execPath),'node_modules','npm','bin','npx-cli.js');if(!existsSync(npx))throw new Error('Не найден npx-cli.js рядом с Node.js. Установите официальный Node с npm или используйте команды из README.');
  exe=process.execPath;args=[npx,'--yes','supabase@2',...step.args];
 }else{exe='npx';args=['--yes','supabase@2',...step.args];}
 await new Promise((ok,no)=>{const job=spawn(exe,args,{cwd:root,stdio:'inherit',shell:false});job.once('error',()=>no(new Error('Не удалось запустить '+step.tool+'. Проверьте Node.js/npm и доступ к сети.')));job.once('exit',code=>code===0?ok():no(new Error('Шаг не закончен ('+step.tool+'). Ранее применённые изменения сохранены; после устранения ошибки повторите запуск, не сбрасывайте БД.')));});
}
const describe=s=>(s.tool==='supabase'?'npx supabase@2':'node')+' '+s.args.join(' ');
export async function main(argv=process.argv.slice(2)){
 const [ref,...flags]=argv;if(flags.some(x=>!['--apply','--enable-inline'].includes(x)))throw new Error('Неизвестный флаг. Используйте PROJECT_REF [--apply] [--enable-inline].');
 const steps=plan(ref,flags.includes('--enable-inline'));
 console.log('ПЛАН / '+ref+'\n'+[...steps.inspect,...steps.apply].map(describe).join('\n'));
 if(!flags.includes('--apply')){console.log('\nЭто был просмотр плана: ничего не выполнено. Для запуска добавьте --apply.');return;}
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw new Error('Развёртывание требует личного интерактивного терминала. В контейнере/CI выполните вручную команды README.');
 const username=localPreflight(join(root,'.env.local'));
 const confirm=async msg=>{const rl=createInterface({input:process.stdin,output:process.stdout});try{return (await rl.question(msg)).trim()===ref;}finally{rl.close();}};
 if(!await confirm('\nЦель: @'+username+', Supabase '+ref+'. Сначала login/link и просмотр миграций. Для продолжения введите ID проекта: ')){console.log('Отменено.');return;}
 for(const step of steps.inspect)await run(step);
 if(!await confirm('\nПроверьте вывод миграций выше. Далее: БД, секреты, 3 функции, меню и замена webhook. Для применения ещё раз введите ID проекта: ')){console.log('Остановлено до применения.');return;}
 for(const step of steps.apply)await run(step);
 console.log('Команды завершены. Теперь проверьте /start и inline с двумя реальными аккаунтами. GitHub Pages настраивается отдельно.');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
