/** Build a single-file local demo: no Telegram SDK, config, remote fonts or hosting. */
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const web=path.join(root,'web');
let html=await fs.readFile(path.join(web,'index.html'),'utf8');
const tags=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi)];
const scripts=[];
for(const [tag,src] of tags) {
  html=html.replace(tag,()=> '');
  if(src==='./config.js'||src.startsWith('https://telegram.org/js/telegram-web-app.js'))continue;
  if(!/^\.\/[a-zA-Z0-9_-]+\.js$/.test(src))throw Error('Unknown script: '+src);
  const js=await fs.readFile(path.join(web,src),'utf8');
  scripts.push('<script>\n'+js.replace(/<\/script/gi,'<\\/script')+'\n</script>');
}
if(!tags.some(x=>x[1]==='./app.js')||scripts.length<3)throw Error('Incomplete v3 graph');
for(const [tag,src] of html.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["'](\.\/[a-zA-Z0-9_-]+\.css)["'][^>]*>/gi)){
 const css=await fs.readFile(path.join(web,src),'utf8');
 if(/@import\s|url\(\s*["']?https?:/i.test(css))throw Error('Offline stylesheet has an external dependency');
 html=html.replace(tag,()=>'<style>'+css+'</style>');
}
html=html.replace(/<\/body>/i,()=>scripts.join('\n')+'\n</body>');
const target=path.join(root,'docs/previews/Bublek-3.1-demo.html');
await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,html);
console.log('Wrote docs/previews/Bublek-3.1-demo.html ('+scripts.length+' inlined scripts; no Telegram credentials)');
