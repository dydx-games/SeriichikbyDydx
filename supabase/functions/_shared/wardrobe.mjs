/** Immutable public wardrobe definitions. SQL repeats the same whitelist for authority. */
const items = (...rows) => Object.freeze(rows.map(([id,label,min])=>Object.freeze({id,label,min})));
export const CATALOG = Object.freeze({
  skin:items(['amber','Медовый',0],['cream','Ванильный',0],['moss','Фисташковый',0],['plum','Черничный',3],['tide','Мятный',7],['ink','Какао',14]),
  accessory:items(['none','Без аксессуара',0],['scarf','Шарф',0],['leaf','Лист',0],['beret','Берет',3],['satchel','Сумка',7],['crown','Корона',30]),
  scene:items(['meadow','Поляна',0],['attic','Мансарда',0],['tram','Трамвай',3],['pier','Причал',7]),
  decor:items(['none','Без предмета',0],['mug','Кружка',0],['plant','Цветок',0],['books','Книги',3],['lantern','Фонарь',7],['radio','Радио',14]),
});
export function validDressArg(arg){
  if(typeof arg!=='string'||arg.length>450)return false;
  try {
    const p=JSON.parse(arg); if(!p||Array.isArray(p)||typeof p!=='object')return false;
    const k=Object.keys(p),opts=k.filter(x=>Object.hasOwn(CATALOG,x));
    return typeof p.pair_tag==='string' && /^[0-9a-f]{32}$/.test(p.pair_tag)
      && Number.isSafeInteger(p.rev) && p.rev>=0 && p.rev<=2147483647 && opts.length>0
      && k.length===opts.length+2 && opts.every(x=>typeof p[x]==='string'&&CATALOG[x].some(i=>i.id===p[x]));
  }catch{return false;}
}
