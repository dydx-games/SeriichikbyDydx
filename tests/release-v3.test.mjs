import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {CATALOG,validDressArg} from '../supabase/functions/_shared/wardrobe.mjs';
test('The client and server list precisely the same 22 original wardrobe presets and unlock thresholds',async()=>{
 const source=await readFile(new URL('../web/wardrobe-catalog.js',import.meta.url),'utf8');const ctx={window:{}};
 runInNewContext(source,ctx);assert.deepEqual(JSON.parse(JSON.stringify(ctx.window.IskrikCatalog)),CATALOG);
 const all=Object.values(CATALOG).flat();assert.equal(all.length,22);assert.equal(all.filter(i=>i.min===0).length,11);
 assert.equal(validDressArg(JSON.stringify({pair_tag:'-invalid',rev:0,skin:'amber'})),false);
});
test('The stand-alone demo contains no external script/config requests, and includes the actual drawing and app code',async()=>{
 const html=await readFile(new URL('../docs/previews/Bublek-3.1-demo.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/<script\b[^>]*\bsrc\s*=/i);assert.doesNotMatch(html,/<link\b[^>]*rel=["']stylesheet/i);
 assert.ok(html.includes('IskrikArt'));assert.ok(html.includes('IskrikCatalog'));assert.ok(html.includes('Бублек'));
});
