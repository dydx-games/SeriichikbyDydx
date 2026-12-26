import test from 'node:test';
import assert from 'node:assert/strict';
await import('../web/art.js');
const {scene,specimen,swatch}=globalThis.IskrikArt;
test('Bublek scenes have distinct locale and day/night palettes',()=>{
  const rooms=['meadow','attic','tram','pier'];
  const renders=rooms.flatMap(place=>['light','dark'].map(theme=>scene({stage:2,scene:place,theme})));
  assert.equal(new Set(renders).size,8);
  for(const s of renders){assert.match(s,/^<svg /);assert.match(s,/<title>/);assert.doesNotMatch(s,/<image|<script|<style|<foreignObject|<filter|<linearGradient|href=|url\(/i)}
});
test('all five bagel stages, six dough colours and accessory layers differ',()=>{
  assert.equal(new Set(Array.from({length:5},(_,stage)=>specimen({stage}))).size,5);
  for(const stage of [0,1,2,3,4]){
    assert.equal(new Set(['amber','cream','moss','plum','tide','ink'].map(skin=>specimen({stage,skin}))).size,6);
    assert.equal(new Set(['none','scarf','leaf','beret','satchel','crown'].map(accessory=>specimen({stage,accessory}))).size,6);
  }
  assert.equal(new Set(['none','mug','plant','books','lantern','radio'].map(decor=>scene({stage:2,decor}))).size,6);
  assert.equal(new Set(['quiet','waiting','warm','fed','playful','together'].map(mood=>scene({stage:2,mood}))).size,6);
});
test('look and flat option shapes produce identical output; unknown input has no markup effect',()=>{
 const look={skin:'moss',accessory:'scarf',scene:'attic',decor:'mug'};
 assert.equal(scene({look,stage:3}),scene({...look,stage:3}));
 const junk='<sentinel-test-marker>'; 
 for(const s of [scene({stage:-1,skin:junk,decor:junk,scene:junk,accessory:junk,theme:junk}),specimen({skin:junk}),swatch({category:'decor',id:junk})]){assert.ok(!s.includes(junk));assert.ok(!s.includes('undefined'))}
});

test('Bublek is an annular silhouette with exactly two separately animated legs',()=>{
 for(const stage of [0,1,2,3,4]){
  const s=specimen({stage});
  assert.equal((s.match(/fill-rule="evenodd"/g)||[]).length,2);
  assert.equal((s.match(/class="bagel-leg-left"/g)||[]).length,1);
  assert.equal((s.match(/class="bagel-leg-right"/g)||[]).length,1);
  assert.match(s,/Бублек/);
 }
 for(const [mood,klass] of [['waiting','bagel-walk'],['playful','bagel-joy'],['sleep','bagel-sleep']])assert.match(specimen({stage:1,mood}),new RegExp(`class="bagel-mascot ${klass}"`));
});
