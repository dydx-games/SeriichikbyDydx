/* Искрик — public Mini App; no tokens or project keys are used here. */
(() => {
  "use strict";
  const stages = ["Крошка","Бублик","Кунжутный","Румяный","Золотой"];
  const steps = [0,3,7,14,30];
  const $ = (id) => document.getElementById(id);
  const put = (id, value) => { $(id).textContent = String(value); };
  const nword = (n) => (n % 100 >= 11 && n % 100 <= 14) ? "дней" : n % 10 === 1 ? "день" : n % 10 >= 2 && n % 10 <= 4 ? "дня" : "дней";
  const nday = (n) => n + " " + nword(n);
  const validState = (s) => s && typeof s === "object" && ["paired","my_checkin","partner_checkin","reminders","can_restore"].every(k => typeof s[k] === "boolean") &&
    ["stage","streak","best"].every(k => Number.isSafeInteger(s[k]) && s[k]>=0) && s.stage<=4 &&
    ["pet_name","day","timezone","status"].every(k=>typeof s[k] === "string") && /^\d{4}-\d{2}-\d{2}$/.test(s.day) && !Number.isNaN(Date.parse(s.day+"T12:00:00Z"));
  const stageFor = (n) => steps.reduce((idx, v, k)=> n>=v ? k : idx, 0);
  const dayInMoscow = () => {
    const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const get = k => parts.find(x=>x.type===k).value;
    return get("year")+"-"+get("month")+"-"+get("day");
  };
  const message = {
    checked_in:"Ваша искра на месте. Теперь очередь напарника.",day_complete:"Обе искры на месте — ещё один день вместе!",already_checked:"Ваша искра на сегодня уже зажжена.",
    renamed:"Имя питомца сохранено.",restored:"Серия восстановлена.",reminders_on:"Ваши напоминания включены.",reminders_off:"Ваши напоминания выключены.",
    not_paired:"Пара ещё не создана или уже расформирована. Перейдите в бот.",invalid_name:"Введите имя от 1 до 24 символов без переносов строк.",
    restore_unavailable:"Восстановление сейчас недоступно.",throttled:"Слишком много действий, подождите минуту.",invalid_request:"Некорректное действие. Обновите состояние."
  };
  const miniUrl = (v) => {
    try {const u=new URL(String(v));return u.protocol==="https:" && !u.username && !u.password && !u.search && !u.hash && /^\/functions\/v1\/miniapp-api\/?$/.test(u.pathname) ? u.href : null;} catch{return null}
  };
  const botUrl = name => /^(?=.{5,32}$)[A-Za-z][A-Za-z0-9_]*bot$/i.test(String(name)) ? "https://t.me/"+name : null;
  const careNames={warm:"Согреть",feed:"Покормить",play:"Поиграть"};
  const careWords={warm:"тепло",feed:"угощение",play:"игра"};
  const moodNames={quiet:"Тихая поляна",waiting:"В предвкушении встречи",warm:"Согретый",fed:"Сытый",playful:"Игривый",together:"Вместе веселее"};
  const pageMeta={home:["","Питомец",""],care:["","Ритуалы",""],rhythm:["","Ритм",""],chat:["","Чат",""]};
  let view="home",chosenDay="",lastPairDay="",demoOwner=0;
  let liveMode=false, demo=false, inFlight=false, state=null, endpoint, bot, tg;
  let themePref="auto",glassPref="auto",wardGroup="skin",draft=null,wardBase=null,wardFocus=null;
  let authorityEpoch=0, resyncOnFree=false, lastRead=0, retryKey=null, refreshing=false, lastFocus=null;
  const cfg=window.ISKRIK_CONFIG || {};
  function notice(txt){put("notice",txt);$("notice").hidden=!txt;}
  function announce(txt){put("live",txt);if($("prefs").open)put("modal-status",txt);else notice(txt);}
  function haptic(kind){try{if(tg && (!tg.isVersionAtLeast || tg.isVersionAtLeast("6.1")))tg.HapticFeedback?.notificationOccurred(kind)}catch{}}
  function goBot(){
    if(!bot){announce("Откройте личный чат с ботом и отправьте /invite.");return}
    try{if(liveMode && tg?.openTelegramLink){tg.openTelegramLink(bot);return}}catch{}
    window.open(bot,"_blank","noopener,noreferrer");
  }
  function screen(head,body,button,act){
    $("board").hidden=true;$("footer").hidden=true;$("settings").disabled=true;
    const pane=$("loadscreen");pane.hidden=false;pane.replaceChildren();
    const spark=document.createElement("div");spark.className="loading-spark";spark.textContent="✦";
    const title=document.createElement("h2");title.textContent=head;const txt=document.createElement("p");txt.textContent=body;pane.append(spark,title,txt);
    if(button&&act){const btn=document.createElement("button");btn.type="button";btn.className="secondary";btn.textContent=button;btn.addEventListener("click",act);pane.append(btn);}
  }
  function setView(next){
    if(!Object.hasOwn(pageMeta,next))return;
    const prev=view;view=next;
    if(prev==="chat"&&next!=="chat"){pauseChat();if(liveMode&&state?.paired&&!inFlight&&!refreshing)run("state")}
    if(next==="chat")activateChat();
    for(const k of Object.keys(pageMeta)){
      $("panel-"+k).hidden=k!==view;
      const t=$("tab-"+k);t.classList.toggle("active",k===view);t.setAttribute("aria-current",k===view?"page":"false");
    }
    const meta=pageMeta[view];put("overline",meta[0]);put("page-title",meta[1]);put("page-sub",meta[2]);
    put("folio","/ 0"+(Object.keys(pageMeta).indexOf(next)+1));
    if(typeof window.scrollTo==="function")window.scrollTo(0,0);
  }
  const shortDate = v => new Intl.DateTimeFormat("ru",{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(v+"T12:00:00Z"));
  const validDay = x=>x && typeof x.day==="string" && /^\d{4}-\d{2}-\d{2}$/.test(x.day) && Number.isFinite(Date.parse(x.day+"T12:00:00Z")) && typeof x.mine==="boolean" && typeof x.partner==="boolean";
  function shadeMood(m,p){if(!m&&!p)return "quiet";if(!m||!p)return "waiting";if(m!==p)return "together";return {warm:"warm",feed:"fed",play:"playful"}[m]}
  function weekDraw(s){
    put("rh-streak",nday(s.streak));put("rh-best",nday(s.best));
    const valid=Array.isArray(s.week)&&s.week.length===7&&s.week.every(validDay);
    const week=valid?s.week:[];put("rh-both",valid?week.filter(d=>d.mine&&d.partner).length+" / 7":"—");const grid=$("week");grid.replaceChildren();
    if(!valid){put("week-detail","Дневник недоступен. Обновите сервер бота до версии 2.");return}
    let selected=week.find(d=>d.day===chosenDay)||week[week.length-1];chosenDay=selected.day;
    for(const d of week){
      const day=new Date(d.day+"T12:00:00Z"),date=shortDate(d.day);const amount=Number(d.mine)+Number(d.partner);
      const btn=document.createElement("button");btn.type="button";btn.className="daycell c"+amount;btn.setAttribute("aria-pressed",String(d.day===chosenDay));btn.setAttribute("aria-label",date+": "+["нет искр","одна искра","обе искры"][amount]);
      const weekday=document.createElement("span");weekday.textContent=new Intl.DateTimeFormat("ru",{weekday:"short",timeZone:"UTC"}).format(day);
      const num=document.createElement("b");num.textContent=String(day.getUTCDate());const gem=document.createElement("i");gem.setAttribute("aria-hidden","true");btn.append(weekday,num,gem);
      btn.addEventListener("click",()=>{chosenDay=d.day;weekDraw(s);const controls=grid.children;for(const c of controls)if(c.getAttribute?.("aria-pressed")==="true"){c.focus();break}});grid.append(btn);
    }
    put("week-detail",shortDate(selected.day)+" · "+(selected.mine?"Ваша искра горит":"Вашей искры нет")+" · "+(selected.partner?"Искра напарника горит":"Искры напарника нет"));
  }
  function gameDraw(s){
    if(s.day!==lastPairDay){chosenDay=s.day;lastPairDay=s.day}
    const r=s.ritual,ready=r && Object.hasOwn(moodNames,r.mood);
    put("mood-label",ready?moodNames[r.mood]:"Ритуалы недоступны");
    put("care-mine",ready?(careWords[r.mine]||"ещё не выбрали"):"—");
    put("care-other",ready?(careWords[r.partner]||"ещё не выбрал"):"—");
    put("care-hint",!ready?"Для ритуалов обновите сервер до версии 2.":r.mine?"Ваш ритуал за сегодня уже выбран. Первый выбор сохраняется до завтра.":"Зажгите искру одним из трёх способов. Один выбор за сутки.");
    for(const k of Object.keys(careNames)){const btn=$("care-"+k),active=ready&&r.mine===k;btn.disabled=Boolean(!ready||s.my_checkin||inFlight);put("care-"+k,active?"✓ Выбрано":s.my_checkin?"До завтра":careNames[k]);$("choice-"+k).classList.toggle("chosen",Boolean(active))}
    weekDraw(s);put("scene-index",String(s.stage+1)+" из 5");
  }
  function showShare(){
    if(!state?.paired)return;
    const uname=bot?("@"+bot.split("/").pop()):null;
    put("share-status","");
    put("share-explain",demo?"Это пример без Telegram. В настоящем чате введите @имя_вашего_бота, поставьте пробел, выберите карточку и нажмите её кнопку.":("В нужной переписке наберите "+(uname||"@имя_вашего_бота")+", затем пробел. Выберите карточку и нажмите её кнопку. Только участники пары могут зажечь свою искру."));
    $("share-sim").hidden=!demo;$("share-sim").disabled=Boolean(state.my_checkin);put("share-sim",state.my_checkin?"Ваша искра уже зажжена":"🔥 Зажечь в демо");
    $("copy-handle").hidden=demo||!uname;
    if(!$("share-dialog").open)$("share-dialog").showModal();
    $("share-close").focus();
    if(!demo&&typeof tg?.switchInlineQuery==="function"){
      try{if(tg.isVersionAtLeast?.("6.7"))tg.switchInlineQuery("",["users","groups"])}catch{/* Manual directions shown above. */}
    }
  }
  const slots=["skin","accessory","scene","decor"];
  const slotNames={skin:"Цвет",accessory:"Наряд",scene:"Место",decor:"Предмет"};
  const defaults={skin:"amber",accessory:"none",scene:"meadow",decor:"none",rev:0};
  const items=k=>Array.isArray(window.IskrikCatalog?.[k])?window.IskrikCatalog[k]:[];
  const validLook=l=>l&&Number.isSafeInteger(l.rev)&&l.rev>=0&&slots.every(k=>items(k).some(x=>x.id===l[k]));
  const lookOf=()=>validLook(state?.look)?state.look:defaults;
  function localValue(k,choices){try{const v=window.localStorage.getItem("iskrik.v3."+k);return choices.includes(v)?v:"auto"}catch{return "auto"}}
  function setLocal(k,v){try{window.localStorage.setItem("iskrik.v3."+k,v)}catch{/* file URLs and privacy modes may deny storage */}}
  function art(target,method,options){
    const render=window.IskrikArt?.[method];if(typeof render!=="function"||typeof DOMParser!=="function")return;
    // The vector generator accepts catalog enums, not names, message strings, or network HTML.
    const tree=new DOMParser().parseFromString(render(options),"image/svg+xml").documentElement;
    if(tree.nodeName!=="svg")return;
    tree.classList.add("artwork");tree.setAttribute("aria-hidden","true");tree.removeAttribute("id");
    target.replaceChildren(document.importNode(tree,true));
  }
  function drawScene(target,look,fit=false){
    if(!state)return;
    const cfg={stage:state.stage,mood:state.ritual?.mood||"quiet",theme:document.documentElement.dataset.theme,...Object.fromEntries(slots.map(k=>[k,look[k]||defaults[k]]))};
    const key=JSON.stringify(cfg);if(target.dataset.artkey===key)return;
    art(target,"scene",cfg);target.dataset.artkey=key;
    if(fit)target.querySelector?.("svg")?.setAttribute("preserveAspectRatio","xMidYMid slice");
  }
  function syncTheme(){
    const osDark=liveMode&&tg?.colorScheme?tg.colorScheme==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;
    const dark=themePref==="dark"||(themePref==="auto"&&osDark);
    document.documentElement.dataset.theme=dark?"dark":"light";document.documentElement.dataset.glass=glassPref;
    document.querySelector('meta[name="theme-color"]').setAttribute("content",dark?"#211e1d":"#fbf8f3");
    if(state?.paired){drawScene($("scene"),lookOf());if(draft&&$("wardrobe").open)drawScene($("fit-art"),draft,true)}
  }
  function closeWard(){if($("wardrobe").open)$("wardrobe").close();}
  function startWard(trigger){
    if(!state?.paired)return;
    if(!validLook(state.look)||!state.pair_tag){announce("Гардероб пока недоступен. Обновите сервер приложения.");return}
    wardBase={...lookOf(),pair_tag:state.pair_tag};draft={...lookOf()};wardGroup="skin";wardFocus=trigger;put("ward-status","Примерьте новый образ перед сохранением.");
    if(!$("wardrobe").open)$("wardrobe").showModal();$("tab-wardrobe")?.setAttribute("aria-expanded","true");paintWard();$("ward-close").focus();
  }
  function conflicts(){return !state?.paired||state.pair_tag!==wardBase?.pair_tag||lookOf().rev!==wardBase?.rev}
  function lockedItems(){return slots.flatMap(k=>{const x=items(k).find(i=>i.id===draft?.[k]);return x&&x.min>state.best?[x]:[]})}
  function paintWard(){
    if(!draft||!$("wardrobe").open)return;
    if(conflicts()){wardBase={...lookOf(),pair_tag:state.pair_tag};draft={...lookOf()};put("ward-status","Напарник изменил оформление. Показан его вариант; примерьте свой заново.")}
    drawScene($("fit-art"),draft,true);
    const all=slots.flatMap(items);put("ward-collection",all.filter(x=>x.min<=state.best).length+" из "+all.length+" открыто · для двоих");
    const groups=$("ward-groups");groups.replaceChildren();
    for(const k of slots){const b=document.createElement("button");b.type="button";b.className="groupbtn";b.id="ward-group-"+k;b.textContent=slotNames[k];b.setAttribute("aria-pressed",String(k===wardGroup));b.addEventListener("click",()=>{wardGroup=k;paintWard();$("ward-group-"+k)?.focus()});groups.append(b)}
    const grid=$("ward-choices");grid.replaceChildren();
    for(const entry of items(wardGroup)){
      const b=document.createElement("button");b.type="button";b.className="swatch";b.id="look-"+wardGroup+"-"+entry.id;
      const locked=state.best<entry.min;b.setAttribute("aria-pressed",String(draft[wardGroup]===entry.id));b.setAttribute("aria-label",entry.label+(locked?" · примерить, открывается при рекорде "+nday(entry.min):""));
      const visual=document.createElement("span");visual.className="swatch-art";art(visual,"swatch",{category:wardGroup,id:entry.id});
      const title=document.createElement("span");title.className="swatch-title";title.textContent=entry.label;b.append(visual,title);
      if(locked){const badge=document.createElement("span");badge.className="swatch-lock";badge.textContent=String(entry.min)+" д.";b.append(badge)}
      b.disabled=inFlight;
      b.addEventListener("click",()=>{draft[wardGroup]=entry.id;const blocked=lockedItems();paintWard();put("ward-status",blocked.length?lockedTxt(blocked):"Примерено: "+entry.label+".");$("look-"+wardGroup+"-"+entry.id)?.focus()});grid.append(b);
    }
    const blocked=lockedItems(),changed=slots.some(k=>draft[k]!==wardBase[k]);$("ward-apply").disabled=inFlight||refreshing||blocked.length>0||!changed;
    $("ward-undo").disabled=inFlight||!changed;
    put("fit-badge",blocked.length?"Только примерка":changed?"Примерка":"Ваша коллекция");
  }
  const lockedTxt=xs=>xs.map(x=>x.label+": нужен рекорд "+nday(x.min)).join("; ")+". Можно примерить, но пока нельзя сохранить.";
  async function saveWard(){
    if(!draft||inFlight||refreshing||!state?.paired)return;
    if(conflicts()){paintWard();return}
    if(lockedItems().length){put("ward-status",lockedTxt(lockedItems()));return}
    const delta=Object.fromEntries(slots.filter(k=>draft[k]!==wardBase[k]).map(k=>[k,draft[k]]));
    if(!Object.keys(delta).length)return;
    const before={...draft};const res=await run("dress",JSON.stringify({pair_tag:wardBase.pair_tag,rev:wardBase.rev,...delta}));
    if(res?.ok){closeWard();announce("Оформление сохранено для вас обоих.")}
    else if(res?.code==="stale_look"||res?.code==="not_paired"){if(state?.paired){wardBase={...lookOf(),pair_tag:state.pair_tag};draft={...lookOf()};paintWard();put("ward-status","Облик изменился. Показан свежий вариант напарника.")}}
    else if($("wardrobe").open){draft=before;paintWard();put("ward-status",res?.code==="look_locked"?"Этот предмет пока не открыт.":"Не удалось сохранить. Выбор остался в примерке.");}
  }
  function redraw(){
    if(!state)return;
    const s=state;
    syncChatPair();
    if(!s.paired)closeWard();
    if(!s.paired&&$("share-dialog").open)$("share-dialog").close();
    $("refresh").hidden=!liveMode;$("refresh").disabled=inFlight||refreshing;
    if(!s.paired){
      if($("prefs").open)$("prefs").close();
      screen("Пока нет пары","В личном чате с ботом отправьте /invite и перешлите одноразовую ссылку напарнику. После его согласия вернитесь сюда и нажмите «Обновить состояние».","Открыть бота",goBot);
      return;
    }
    $("loadscreen").hidden=true;$("board").hidden=false;$("footer").hidden=false;$("settings").disabled=false;
    const stage=s.stage,next=steps[stage+1];$("scene").dataset.stage=String(stage);
    put("arttitle", stages[stage]+": "+s.pet_name+". "+(items("scene").find(x=>x.id===lookOf().scene)?.label||"Поляна")+".");drawScene($("scene"),lookOf());if($("wardrobe").open)paintWard();
    put("chapter","Уровень "+String(stage+1));
    put("petname",s.pet_name||"Бублек");put("stage",stages[stage]);
    put("streak",s.streak);put("dayword",nword(s.streak));put("best",nday(s.best));
    put("nextinfo",next ? "Дальше: "+nday(next) : "Все стадии открыты");
    const list=$("milestones");list.replaceChildren();
    steps.forEach((v,k)=>{const li=document.createElement("li");li.className=k===stage?"now":k<stage?"reached":"";li.title=stages[k]+": "+nday(v);li.setAttribute("aria-label",li.title+(k===stage?", текущая стадия":""));if(k===stage)li.setAttribute("aria-current","step");const sm=document.createElement("small");sm.textContent=String(v).padStart(2,"0");li.append(sm);list.append(li)});
    put("growthcopy",next ? (stage===0 ? "До следующего уровня: " : 'До стадии «'+stages[stage+1]+'»: ')+nday(Math.max(0,next-s.streak))+" вместе." : "Все стадии открыты. Теперь каждая встреча растит ваш рекорд.");
    put("today",new Intl.DateTimeFormat("ru",{timeZone:"UTC",day:"numeric",month:"short"}).format(new Date(s.day+"T12:00:00Z")));
    const both=s.my_checkin && s.partner_checkin;
    put("dailycopy",both?"Обе искры горят. Продолжим завтра!":s.my_checkin?"Ваша искра горит. Ждём напарника.":s.partner_checkin?"Напарник уже зажёг искру. Теперь ваша очередь.":"По одной искре от каждого до полуночи.");
    for(const [id,on] of [["me",s.my_checkin],["them",s.partner_checkin]]){put(id,on?"Искра горит":"Ещё нет");$(id).classList.toggle("done",on)}
    $("checkin").disabled=inFlight||s.my_checkin;put("checktxt",inFlight?"Минуточку…":s.my_checkin?"Искра зажжена":"Зажечь искру");
    $("restore").hidden=!s.can_restore;$("restore").disabled=inFlight;
    put("timezone","Сутки пары · "+s.timezone);
    put("foottext",demo?"Демо: пример пары. Изменения только на этом экране.":"Обычные переписки Telegram не читаются.");
    gameDraw(s);
    $("reminders").setAttribute("aria-checked",String(s.reminders));$("reminders").disabled=inFlight;$("save-name").disabled=inFlight;
  }
  function shiftedDay(base,n){const dt=new Date(base+"T12:00:00Z");dt.setUTCDate(dt.getUTCDate()+n);return dt.toISOString().slice(0,10)}
  function writeToday(s){const today={day:s.day,mine:s.my_checkin,partner:s.partner_checkin};s.week=[...s.week.filter(d=>d.day!==s.day),today].slice(-7)}
  function demoSeed(){
    const day=dayInMoscow();const week=Array.from({length:7},(_,i)=>({day:shiftedDay(day,i-6),mine:i!==6,partner:true}));
    return {paired:true,pet_name:"Бублек",stage:1,streak:6,best:6,look:{...defaults,accessory:"scarf"},pair_tag:"demo-local-pair",day,timezone:"Europe/Moscow",my_checkin:false,partner_checkin:true,reminders:false,can_restore:false,status:"waiting",ritual:{mine:null,partner:"feed",mood:"waiting"},week};
  }
  function demoAction(action,arg){
    const s={...state,ritual:{...state.ritual},week:state.week.map(x=>({...x}))};let code="state";
    if(action==="dress"){
      let patch;try{patch=JSON.parse(arg)}catch{return {ok:false,code:"invalid_look",state:s}}
      if(patch.pair_tag!==s.pair_tag||patch.rev!==s.look.rev)return {ok:false,code:"stale_look",state:s};
      for(const k of slots.filter(k=>Object.hasOwn(patch,k))){const choice=items(k).find(x=>x.id===patch[k]);if(!choice)return {ok:false,code:"invalid_look",state:s};if(choice.min>s.best)return {ok:false,code:"look_locked",state:s}}
      s.look={...s.look,...Object.fromEntries(slots.filter(k=>Object.hasOwn(patch,k)).map(k=>[k,patch[k]])),rev:s.look.rev+1};code="dressed";
    }
    if(action==="checkin"||action==="care"){if(s.my_checkin)code="already_checked";else{
      s.my_checkin=true;s.ritual.mine=action==="care"?arg:"warm";s.ritual.mood=shadeMood(s.ritual.mine,s.ritual.partner);
      code=s.partner_checkin?"day_complete":"checked_in";
      if(s.partner_checkin){s.streak+=1;s.best=Math.max(s.best,s.streak);s.stage=stageFor(s.streak);s.status="complete"}
      writeToday(s);
    }}
    if(action==="reminders"){s.reminders=arg==="on";code=s.reminders?"reminders_on":"reminders_off"}
    if(action==="rename"){s.pet_name=arg;code="renamed"}
    if(action==="restore"){return {ok:false,code:"restore_unavailable",state:s}}
    return {ok:true,code,state:s};
  }
  function simulateNext(){if(!demo||!state)return;const s=state;const complete=s.my_checkin&&s.partner_checkin;if(!complete){s.streak=0;s.stage=stageFor(0)}
    s.day=shiftedDay(s.day,1);s.my_checkin=false;s.partner_checkin=false;s.ritual={mine:null,partner:null,mood:"quiet"};s.status="waiting";writeToday(s);redraw();put("modal-status","В демо наступил "+shortDate(s.day)+".");}
  function simulateOther(){if(!demo||!state)return;[state.my_checkin,state.partner_checkin]=[state.partner_checkin,state.my_checkin];[state.ritual.mine,state.ritual.partner]=[state.ritual.partner,state.ritual.mine];state.week=state.week.map(d=>({...d,mine:d.partner,partner:d.mine}));demoOwner=1-demoOwner;if(view==="chat"){pauseChat();$("chat-input").value="";activateChat()}put("demo-who",demoOwner?"Сейчас: второй игрок":"Сейчас: первый игрок");redraw();put("modal-status","Вид условного игрока "+(demoOwner+1)+".");}
  function idFor(action,arg){
    if(retryKey?.action===action && retryKey.arg===arg)return retryKey.id;
    if(!crypto.randomUUID)throw new Error("context");
    const id=crypto.randomUUID();retryKey={action,arg,id};return id;
  }
  // Private letters are kept in volatile memory only, and never injected as markup.
  let chatTag="",chatEpoch=0,chatPoll=null,chatReading=false,chatSending=false,chatOlder=false,chatLoaded=false,chatCursor=0,chatAttempt=null;
  let letters=new Map(),demoLetters=[],demoSeq=0;
  const chatOpen=()=>view==="chat"&&!document.hidden&&Boolean(state?.paired&&state?.pair_tag);
  const validLetter=m=>m&&Number.isSafeInteger(m.id)&&m.id>0&&typeof m.mine==="boolean"&&typeof m.text==="string"&&Array.from(m.text).length<=1000&&typeof m.at==="string"&&Number.isFinite(Date.parse(m.at));
  const stopChatPoll=()=>{if(chatPoll!==null){clearTimeout(chatPoll);chatPoll=null}};
  function chatControls(){
    const n=Array.from(($("chat-input").value||"").trim()).length,enabled=Boolean(state?.paired&&state?.pair_tag);
    $("chat-send").disabled=!enabled||chatSending||inFlight||n===0||n>1000;
    $("chat-input").disabled=!enabled||chatSending;
    $("chat-refresh").disabled=!enabled||chatReading||chatSending;
    $("chat-older").disabled=chatReading||chatSending;
  }
  function pauseChat(){stopChatPoll();chatEpoch++;chatReading=false;chatLoaded=false;chatCursor=0;chatOlder=false;letters.clear();$("chat-list").replaceChildren();$("chat-empty").hidden=false;$("chat-older").hidden=true;}
  function clearChat(){pauseChat();chatSending=false;chatAttempt=null;chatTag="";$("chat-input").value="";put("chat-status","");}
  function syncChatPair(){
    const next=state?.paired&&state.pair_tag||"";
    if(chatTag!==next){clearChat();chatTag=next;if(view==="chat"&&next)activateChat()}
    if(view==="chat"){chatControls();$("chat-demo-other").hidden=!demo;if(demo)put("chat-demo-other","Демо: вы "+(demoOwner?"второй":"первый")+" игрок · сменить")}
  }
  function scheduleChat(){
    stopChatPoll();if(!chatOpen()||demo)return;
    chatPoll=setTimeout(()=>{chatPoll=null;if(!chatOpen())return;if(!$("prefs").open&&!$("wardrobe").open&&document.hasFocus?.()!==false)readChat("after");else scheduleChat()},10000);
  }
  function activateChat(){
    if(!chatOpen()){put("chat-status",state?.paired?"Для переписки обновите сервер.":"Сначала создайте пару в боте.");chatControls();return}
    chatTag=state.pair_tag;$("chat-demo-other").hidden=!demo;if(demo)put("chat-demo-other","Демо: вы "+(demoOwner?"второй":"первый")+" игрок · сменить");
    readChat(chatLoaded?"after":"latest");chatControls();
  }
  function paintLetters(direction){
    const box=$("postbox"),oldTop=box.scrollTop,oldH=box.scrollHeight,pinned=oldH-oldTop-box.clientHeight<50;
    const time=new Intl.DateTimeFormat("ru",{hour:"2-digit",minute:"2-digit"}),day=new Intl.DateTimeFormat("ru",{day:"numeric",month:"short"});
    const dates=Array.from(letters.values()).sort((a,b)=>a.id-b.id).slice(-240);
    const frag=document.createDocumentFragment();let prev="";
    for(const m of dates){const d=new Date(m.at),k=day.format(d);if(k!==prev){const sep=document.createElement("div");sep.className="letter-date";sep.textContent=k;frag.append(sep);prev=k}
      const row=document.createElement("article");row.className="letter "+(m.mine?"outgoing":"incoming");const bubble=document.createElement("p");bubble.textContent=m.text;const meta=document.createElement("small");meta.textContent=(m.mine?"Вы":"Напарник")+" · "+time.format(d);row.append(bubble,meta);frag.append(row)}
    $("chat-list").replaceChildren(frag);$("chat-empty").hidden=dates.length>0;$("chat-older").hidden=!chatOlder;
    if(direction==="before")box.scrollTop=oldTop+Math.max(0,box.scrollHeight-oldH);
    else if(direction==="send"||direction==="latest"||pinned)box.scrollTop=box.scrollHeight;
  }
  function chatDemoPacket(action,arg){
    const now=new Date(state.day+"T"+new Date().toISOString().slice(11)),cutoff=Date.parse(state.day+"T00:00:00Z")-6*864e5;
    demoLetters=demoLetters.filter(m=>Date.parse(m.at)>=cutoff);
    if(action==="chat_send"){
      const m={id:++demoSeq,owner:demoOwner,text:arg.text,at:now.toISOString()};demoLetters.push(m);demoLetters=demoLetters.slice(-240);
      return {ok:true,code:"chat_sent",messages:[{...m,mine:true}],has_more:false,state:demoAction("checkin","").state};
    }
    const selected=demoLetters.filter(m=>(arg.after===undefined||m.id>arg.after)&&(arg.before===undefined||m.id<arg.before));
    return {ok:true,code:"chat_read",messages:(arg.after!==undefined?selected.slice(0,30):selected.slice(-30)).map(m=>({...m,mine:m.owner===demoOwner})),has_more:selected.length>30};
  }
  async function chatPacket(action,arg,id){
    if(demo)return chatDemoPacket(action,arg);
    const payload={initData:tg.initData,action,arg:JSON.stringify(arg)};if(id)payload.requestId=id;
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
    try{const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:ctrl.signal});
      if(!response.ok){const e=new Error("http");e.status=response.status;throw e}
      const d=await response.json();if(!d||typeof d.ok!=="boolean"||(d.ok&&(!Array.isArray(d.messages)||d.messages.length>30||!d.messages.every(validLetter)||typeof d.has_more!=="boolean")))throw new Error("shape");
      return d;
    }finally{clearTimeout(timer)}
  }
  function chatProblem(code){
    if(["stale_chat","not_paired","pair_changed","stale_pair","invalid_pair"].includes(code)){
      clearChat();authorityEpoch++;retryKey=null;state=null;closeWard();setView("home");
      screen("Проверяем пару","Предыдущая переписка закрыта.","Обновить состояние",()=>run("state"));
      if(inFlight||refreshing)resyncOnFree=true;else run("state");return;
    }
    put("chat-status",code==="throttled"||code==="rate_limited"?"Слишком часто. Попробуйте чуть позже.":"Не удалось получить подтверждение. Попробуйте ещё раз.");
  }
  function addLetters(list){for(const m of list)letters.set(m.id,m);if(letters.size>240){const keys=[...letters.keys()].sort((a,b)=>a-b);for(const n of keys.slice(0,keys.length-240))letters.delete(n)}}
  async function readChat(direction){
    if(!chatOpen()||chatReading||chatSending)return;
    const epoch=chatEpoch,tag=state.pair_tag;chatReading=true;stopChatPoll();chatControls();
    const ids=[...letters.keys()],arg={pair_tag:tag};if(direction==="before"&&ids.length)arg.before=Math.min(...ids);if(direction==="after"&&chatLoaded&&chatCursor>0)arg.after=chatCursor;
    try{const res=await chatPacket("chat_read",arg);
      if(epoch!==chatEpoch||state?.pair_tag!==tag||view!=="chat")return;
      if(!res.ok){chatProblem(res.code);return}
      if(direction!=="after"||!chatLoaded)chatOlder=res.has_more;
      const newPeer=direction==="after"&&res.messages.some(m=>!m.mine&&!letters.has(m.id));
      chatLoaded=true;if(direction!=="before"&&res.messages.length)chatCursor=Math.max(chatCursor,...res.messages.map(m=>m.id));addLetters(res.messages);paintLetters(direction);
      put("chat-status",demo?"Демо · сообщения только на этом экране.":"Только вы и ваш напарник.");
      if(newPeer&&liveMode&&!inFlight&&!refreshing&&state?.paired)run("state");
    }catch(e){if(epoch===chatEpoch){if(e.status===401||e.status===403)showFailure(e);else chatProblem(e.status===429?"throttled":"network")}}
    finally{if(epoch===chatEpoch){chatReading=false;chatControls();scheduleChat()}}
  }
  async function sendChat(){
    const txt=($("chat-input").value||"").trim(),len=Array.from(txt).length;if(!chatOpen()||chatSending||inFlight||!len)return;
    if(len>1000){put("chat-status","Не больше 1000 знаков.");return}
    const tag=state.pair_tag,epoch=chatEpoch;chatSending=true;stopChatPoll();chatControls();
    try{
      if(!chatAttempt||chatAttempt.text!==txt||chatAttempt.tag!==tag)chatAttempt={text:txt,tag,id:demo?"local":crypto.randomUUID()};
      const res=await chatPacket("chat_send",{pair_tag:tag,text:txt},chatAttempt.id);
      if(state?.pair_tag!==tag)return;
      if(!res.ok){chatProblem(res.code);return}
      if(!validState(res.state)||res.state.pair_tag!==tag||!res.state.paired)throw new Error("state");
      chatAttempt=null;state=res.state;$("chat-input").value="";
      if(epoch===chatEpoch&&view==="chat"){addLetters(res.messages);paintLetters("send");put("chat-status","Записка доставлена. Ваша искра на сегодня горит.");put("live","Сообщение отправлено.")}
      redraw();
    }catch(e){if(state?.pair_tag===tag){if(e.status===401||e.status===403)showFailure(e);else chatProblem(e.status===429?"throttled":"network")}}
    finally{chatSending=false;chatControls();if(view==="chat"){if(!chatLoaded&&chatOpen())readChat("latest");else scheduleChat()}}
  }
  async function request(action,arg=""){
    if(demo)return demoAction(action,arg);
    const payload={initData:tg.initData,action};
    if(action!=="state"){payload.arg=arg;payload.requestId=idFor(action,arg)}
    const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),12000);
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:ctrl.signal});
      if(!response.ok){const e=new Error("http");e.status=response.status;throw e}
      const data=await response.json();if(!data || typeof data.ok!=="boolean" || !validState(data.state))throw new Error("shape");
      return data;
    }finally{clearTimeout(timer)}
  }
  function showFailure(err){
    const status=Number(err?.status);
    if(status===401 || status===403){authorityEpoch++;resyncOnFree=false;clearChat();closeWard();
      state=null;if($("share-dialog").open)$("share-dialog").close();if($("prefs").open)$("prefs").close();notice("");$("refresh").hidden=true;
      screen("Откройте приложение заново","Сеанс Telegram истёк или сайт не подтверждён сервером. Вернитесь в личный чат с ботом и откройте приложение его кнопкой.",bot?"К боту":null,goBot);return;
    }
    const txt=status===429?"Слишком много запросов. Подождите минуту и попробуйте ещё раз.":"Не удалось получить подтверждение от сервера. Проверьте соединение и обновите приложение.";
    if(state){announce(txt)}else{screen("Не удалось открыть приложение",txt,"Повторить",()=>run("state"))}
  }
  async function run(action,arg=""){
    if(inFlight||refreshing)return;
    const epoch=authorityEpoch;
    if(action==="state"){refreshing=true;lastRead=Date.now()}else inFlight=true;
    redraw();
    try{
      const res=await request(action,arg);if(epoch!==authorityEpoch)return;state=res.state;
      if(action!=="state")retryKey=null;
      if(action!=="state"){
        if(res.ok){haptic("success");if((action==="checkin"||action==="care")&&res.code!=="already_checked"){const wrap=$("scene").parentElement;if(wrap){wrap.classList.add("celebrate");setTimeout(()=>wrap.classList.remove("celebrate"),920)}}}
        const txt=message[res.code] || (res.ok?"Сохранено.":"Не получилось выполнить действие. Обновите приложение.");
        announce(txt);
      }else if(!res.ok){announce("Не удалось обновить состояние.")}else notice("");
      return res;
    }catch(err){if(epoch===authorityEpoch)showFailure(err)}finally{inFlight=false;refreshing=false;redraw();if(resyncOnFree){resyncOnFree=false;run("state")}}
  }
  function showPrefs(){
    if(!state?.paired)return; lastFocus=document.activeElement;put("modal-status","");$("pet-input").value=state.pet_name;
    if(!$("prefs").open){$("prefs").showModal();$("close").focus();}
  }
  function boot(){
    const wantsChat=new URLSearchParams(location.search||"").get("view")==="chat";
    $("chat-form").addEventListener("submit",e=>{e.preventDefault();sendChat()});
    $("chat-input").addEventListener("input",()=>chatControls());
    $("chat-input").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey&&(e.metaKey||e.ctrlKey)){e.preventDefault();sendChat()}});
    $("chat-older").addEventListener("click",()=>readChat("before"));$("chat-refresh").addEventListener("click",()=>readChat("after"));
    $("chat-demo-other").addEventListener("click",()=>{if(demo)simulateOther()});
    document.addEventListener("visibilitychange",()=>{if(view!=="chat")return;if(document.hidden){stopChatPoll()}else{activateChat()}});
    window.addEventListener("pagehide",clearChat);window.addEventListener("pageshow",e=>{if(e.persisted&&view==="chat"){if(liveMode)run("state").then(activateChat);else activateChat()}});
    tg=window.Telegram?.WebApp;
    const launch=new URLSearchParams(location.hash.slice(1));
    liveMode=Boolean(tg?.initData||launch.has("tgWebAppData")||(tg?.platform && tg.platform!=="unknown"));demo=!liveMode;
    endpoint=miniUrl(cfg.apiUrl);bot=botUrl(cfg.botUsername);
    themePref=localValue("theme",["auto","light","dark"]);glassPref=localValue("glass",["auto","opaque"]);$("color-pref").value=themePref;$("glass-pref").value=glassPref;
    $("color-pref").addEventListener("change",()=>{themePref=$("color-pref").value;setLocal("theme",themePref);syncTheme()});$("glass-pref").addEventListener("change",()=>{glassPref=$("glass-pref").value;setLocal("glass",glassPref);syncTheme()});
    for(const id of ["open-look","tab-wardrobe"])$(id)?.addEventListener("click",()=>startWard($(id)));
    $("ward-close").addEventListener("click",closeWard);$("ward-apply").addEventListener("click",saveWard);$("ward-undo").addEventListener("click",()=>{draft={...wardBase};paintWard();put("ward-status","Ваша текущая коллекция.")});
    $("wardrobe").addEventListener("close",()=>{draft=null;wardBase=null;$("tab-wardrobe")?.setAttribute("aria-expanded","false");wardFocus?.focus?.()});
    syncTheme();window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change",syncTheme);
    try{tg?.onEvent?.("themeChanged",syncTheme);if(liveMode){tg?.ready?.();tg?.expand?.()}}catch{}
    $("mode").classList.toggle("live",liveMode);put("mode",demo?"Демо":"Telegram");
    for(const k of Object.keys(pageMeta))$("tab-"+k).addEventListener("click",()=>setView(k));
    for(const k of Object.keys(careNames))$("care-"+k).addEventListener("click",()=>run("care",k));
    $("share-inline").addEventListener("click",showShare);
    $("share-close").addEventListener("click",()=>$("share-dialog").close());$("share-dialog").addEventListener("close",()=>{$("share-inline").focus()});
    $("share-sim").addEventListener("click",async()=>{if(!demo)return;await run("checkin");$("share-sim").disabled=Boolean(state?.my_checkin);put("share-status",state?.my_checkin?"Готово: демо-искра учтена. В Telegram ничего не отправлено.":"Действие не завершено.")});
    $("copy-handle").addEventListener("click",async()=>{if(!bot||demo)return;const value="@"+bot.split("/").pop();try{await window.navigator.clipboard.writeText(value);put("share-status","Скопировано: "+value)}catch{put("share-status","Введите вручную: "+value+" и пробел.")}});
    $("settings").addEventListener("click",showPrefs);$("close").addEventListener("click",()=>$("prefs").close());
    $("prefs").addEventListener("close",()=>{lastFocus?.focus?.()});$("prefs").addEventListener("click",e=>{if(e.target===$("prefs")){const r=$("prefs").getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$("prefs").close()}});
    $("checkin").addEventListener("click",()=>run("checkin"));$("refresh").addEventListener("click",()=>run("state"));$("restore").addEventListener("click",()=>run("restore"));
    $("reminders").addEventListener("click",()=>run("reminders",state?.reminders?"off":"on"));
    $("renameform").addEventListener("submit",e=>{e.preventDefault();const name=$("pet-input").value.trim();if(Array.from(name).length<1||Array.from(name).length>24||/[\u0000-\u001f\u007f]/u.test(name)){put("modal-status",message.invalid_name);return}run("rename",name)});
    if(demo){
      state=demoSeed();
      const wrap=document.createElement("div");wrap.className="demo-tools";const lab=document.createElement("label");lab.htmlFor="stage-demo";lab.textContent="Посмотреть стадии · только демо";
      const select=document.createElement("select");select.id="stage-demo";stages.forEach((name,idx)=>{const o=document.createElement("option");o.value=String(idx);o.textContent=name;select.append(o)});select.value="1";select.addEventListener("change",()=>{const v=Number(select.value);state={...state,stage:v,streak:steps[v],best:Math.max(state.best,steps[v]),my_checkin:false,ritual:{...state.ritual,mine:null,mood:shadeMood(null,state.ritual.partner)}};writeToday(state);redraw();put("modal-status","Пример стадии: "+stages[v])});wrap.append(lab,select);
      const who=document.createElement("strong");who.id="demo-who";who.textContent="Сейчас: первый игрок";wrap.append(who);
      for(const [id,title,fn] of [["demo-other","Поменяться местами",simulateOther],["demo-next","Следующий день",simulateNext]]){
        const b=document.createElement("button");b.type="button";b.className="secondary";b.id=id;b.textContent=title;b.addEventListener("click",fn);wrap.append(b);
      }
      const reset=document.createElement("button");reset.type="button";reset.id="demo-reset";reset.className="quiet";reset.textContent="Сбросить демо";reset.addEventListener("click",()=>{demoLetters=[];demoSeq=0;clearChat();state=demoSeed();demoOwner=0;chosenDay="";lastPairDay="";put("demo-who","Сейчас: первый игрок");select.value="1";redraw();put("modal-status","Демонстрационная пара сброшена.")});wrap.append(reset);
      $("prefs").append(wrap);redraw();if(wantsChat)setView("chat");
    }else if(!tg?.initData){
      screen("Нужна кнопка бота","Откройте мини-приложение кнопкой в личном чате с ботом. Обычная ссылка не передаёт подтверждённый сеанс.",bot?"К боту":null,goBot);
    }else if(!endpoint){
      screen("Сервер ещё не подключён","Владелец должен настроить адрес Mini App API для этой версии. Команды доступны в личном чате с ботом.",bot?"К боту":null,goBot);
    }else{
      run("state").then(()=>{if(state?.paired&&wantsChat)setView("chat")});
      const passiveRefresh=()=>{if(state&&!document.hidden&&!$("prefs").open&&!$("wardrobe").open&&Date.now()-lastRead>20000)run("state")};
      window.addEventListener("focus",passiveRefresh);document.addEventListener("visibilitychange",passiveRefresh);
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();
})();
