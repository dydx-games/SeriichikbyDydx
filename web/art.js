/* Бублек — original, DOM-free vector artwork. Closed catalog only; no external resources. */
(function(host) {
  'use strict';
  const INK='#49332d', WARM='#fff0c9';
  // crust, baked side, fresh rim, blush, shade. Six distinct collectible dough colours.
  const coats={
    amber:['#e8a34f','#b86e34','#ffde92','#d87956','#d48b3e'],
    cream:['#ead7ad','#b69569','#fff2d6','#cc927b','#d5ba91'],
    moss:['#a4af75','#748351','#dbdfab','#c68f72','#87975f'],
    plum:['#c1a0bd','#92708f','#ebcfe0','#d98992','#ab84a6'],
    tide:['#85bbb7','#548b95','#c0ded3','#dd9487','#6aa6a8'],
    ink:['#916656','#593d39','#dab598','#c97875','#795346']
  };
  const lids=['none','scarf','leaf','beret','satchel','crown'], rooms=['meadow','attic','tram','pier'], bits=['none','mug','plant','books','lantern','radio'];
  const labels={meadow:'Тихая поляна',attic:'На чердаке',tram:'В трамвае',pier:'У причала',none:'Без предмета',mug:'Кружка',plant:'Росток в горшке',books:'Книги',lantern:'Фонарь',radio:'Радиоприёмник',amber:'Медовый',cream:'Ванильный',moss:'Фисташковый',plum:'Черничный',tide:'Мятный',ink:'Какао',scarf:'Шарф',leaf:'Лист',beret:'Берет',satchel:'Сумка',crown:'Корона'};
  const stageNames=['Крошка','Бублик','Кунжутный','Румяный','Золотой'];
  const choice=(v,all,fallback)=>all.includes(v)?v:fallback;
  const join=s=>Array.isArray(s)?s.join(''):s;
  const p=(d,f='none',s='none',w=1)=>`<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const line=(d,s=INK,w=1.5)=>p(d,'none',s,w);
  const el=(x,y,rx,ry,f,s='none',w=1)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}" stroke="${s}" stroke-width="${w}"/>`;
  const rect=(x,y,w,h,r,f,s='none',sw=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`;
  const g=(v,t='',cls='')=>`<g${t?' transform="'+t+'"':''}${cls?' class="'+cls+'"':''}>${join(v)}</g>`;
  const at=(x,y,s,v)=>g(v,`translate(${x} ${y}) scale(${s})`);
  const svg=(vb,title,v)=>`<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="${vb}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${title}"><title>${title}</title>${join(v)}</svg>`;
  const ring=(outer,hole,fill,stroke='none',w=1)=>`<path d="${outer} ${hole}" fill-rule="evenodd" clip-rule="evenodd" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const glint=(x,y,k,col)=>at(x,y,k,p('M0 -7Q1 -1 7 0Q1 1 0 7Q-1 1 -7 0Q-1 -1 0 -7Z',col));
  const dot=(x,y,size,c)=>el(x,y,size,size,c);
  // Five baked silhouettes in local coordinates; every silhouette = real annulus.
  const profiles=[
    {cy:79,rx:35,ry:27,hx:10,hy:7,legs:13},
    {cy:73,rx:42,ry:33,hx:14,hy:10,legs:17},
    {cy:70,rx:46,ry:36,hx:16,hy:12,legs:19},
    {cy:67,rx:50,ry:39,hx:17,hy:12.5,legs:21},
    {cy:65,rx:51,ry:41,hx:18,hy:13,legs:22}
  ];
  const n=x=>Math.round(x*100)/100;
  // Closed cubic ovals with slight dough asymmetry. The two opposite subpaths make a hole.
  function outline(cx,cy,rx,ry,skew=0){
    return `M${n(cx+skew)} ${n(cy-ry)}C${n(cx+rx*.57)} ${n(cy-ry-1)} ${n(cx+rx)} ${n(cy-ry*.59)} ${n(cx+rx)} ${n(cy-skew)}C${n(cx+rx+1)} ${n(cy+ry*.58)} ${n(cx+rx*.54)} ${n(cy+ry)} ${n(cx-1)} ${n(cy+ry)}C${n(cx-rx*.59)} ${n(cy+ry+1)} ${n(cx-rx-1)} ${n(cy+ry*.52)} ${n(cx-rx)} ${n(cy+1)}C${n(cx-rx)} ${n(cy-ry*.6)} ${n(cx-rx*.54)} ${n(cy-ry)} ${n(cx+skew)} ${n(cy-ry)}Z`;
  }
  function sesame(x,y,a,s,c,edge){
    return g([el(0,0,1.7*s,3.8*s,edge),el(-.25,-.35,1.1*s,3.2*s,c)],`translate(${n(x)} ${n(y)}) rotate(${a})`);
  }
  function wear(id,o,c){
    const {cy,rx,ry}=o,top=cy-ry,bottom=cy+ry,left=64-rx,right=64+rx;
    if(id==='scarf')return g([
      p('M-16 -7Q-7 -2 0 -4Q7 -6 15 -7L17 2Q3 10 -16 1Z','#568e92',INK,1.9),
      p('M-7 2q-4 9 -3 15l7 1 4 -14 5 10 6 -4 -7 -12Z','#6eaaa4',INK,1.7),line('M-9 13l7 1m10 -4 -4 3','#cce3d6',1.25),
      el(-1,1,6,5,'#8bc2b1',INK,1.7)
    ],`translate(64 ${bottom-2}) scale(${rx/48})`);
    if(id==='leaf')return g([p('M0 0q1 -13 14 -16q2 15 -12 17Z','#7ba674',INK,1.65),line('M1 0L10 -10','#d5dfad',1.25),line('M1 0q-7 -5 -8 -9',INK,1.6)],`translate(${64+rx*.23} ${top+3})`);
    if(id==='beret')return g([
      p('M-19 6q-8 -7 -3 -12q7 -10 21 -10q15 0 21 9q6 8 -3 11q-15 0 -33 4Z','#b85a55',INK,1.8),
      p('M-17 5q16 -5 33 -4l-1 6q-16 -1 -31 5Z','#8a4245',INK,1.5),line('M-14 -7q5 -5 10 -4','#e4a393',2),line('M0 -15q-2 -4 0 -6',INK,2.4)
    ],`translate(${64-rx*.20} ${top+2}) rotate(-9) scale(${rx/45})`);
    if(id==='satchel')return g([
      p('M3 -28q5 14 2 28l-4 1q2 -15 -3 -27Z','#8e6849',INK,1.2),
      rect(-13,-1,26,19,5,'#b67e50',INK,1.8),p('M-13 1q12 -4 26 0l-2 7q-10 5 -22 0Z','#d4a671',INK,1.45),
      rect(-3,6,6,6,1.6,'#edc78d',INK,1.15),dot(0,9,.8,INK)
    ],`translate(${right-11} ${cy+ry*.52}) scale(${rx/46})`);
    if(id==='crown')return g([
      p('M-19 4l-2 -17 12 6 9 -13 9 13 12 -6 -2 17Z','#f3c664',INK,1.8),rect(-19,2,38,5,1.7,'#d99d45',INK,1.4),
      el(0,-2,3.2,3.6,'#c58178',INK,1),dot(-21,-13,2.4,'#f9df92'),dot(0,-20,2.4,'#f9df92'),dot(21,-13,2.4,'#f9df92')
    ],`translate(64 ${top+1}) scale(${rx/48})`);
    return '';
  }
  function creature(o){
    const {stage,skin,accessory,mood}=o,c=coats[skin].slice(),r=profiles[stage],{cy,rx,ry,hx,hy,legs}=r;
    const joy=['play','playful','happy','playful_pair','complete','joy','together'].includes(mood),sleep=['sleep','sleeping','asleep'].includes(mood);
    const walking=['walk','walking','waiting'].includes(mood); const fed=['feed','fed','full'].includes(mood);const warm=['warm','cozy','warmth'].includes(mood);
    const klass='bagel-mascot '+(sleep?'bagel-sleep':joy?'bagel-joy':walking?'bagel-walk':'bagel-idle');
    const dark=skin==='ink'?'#352725':INK,legY=105;
    const blend=(a,b,k)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-k)+parseInt(b.slice(i,i+2),16)*k).toString(16).padStart(2,'0')).join('');
    if(stage===0)c[0]=blend(c[0],c[2],.22);
    if(stage===3)c[0]=blend(c[0],c[1],.17);
    if(stage===4)c[0]=blend(c[0],skin==='amber'?'#f6c356':c[2],.14);
    // Two short, independently animated legs. No torso or tail; the body is the bread.
    const leg=(x,dir)=>g([
      p(`M${x-4} ${legY-5}Q${x-5} 112 ${x-5+dir} 118L${x-4+dir} 122Q${x+4+dir} 126 ${x+5+dir} 120L${x+4} ${legY-4}Z`,c[1],dark,2),
      p(`M${x-4+dir} 118q-7 0 -7 5q1 3 12 2q8 0 7 -3q-1 -3 -5 -5Z`,dark),
      line(`M${x-6+dir} 121q3 -1 6 0`,c[2],.9)
    ],'',dir<0?'bagel-leg-left':'bagel-leg-right');
    const hole=outline(64,cy+3,hx,hy,0),facehole=outline(64,cy+1,hx+2.6,hy+2.4,0);
    // The rear ring is offset down to make baked wall; both rings leave transparent negative space.
    const rear=ring(outline(64,cy+3,rx,ry+1,1),hole,c[1],dark,2.45);
    const faceOuter=outline(64,cy-3,rx,ry-1,-1);
    let body=[rear,ring(faceOuter,facehole,c[0],dark,2.3)];
    // Restrained highlights and toast bands follow the dough contour, never paint over the aperture.
    body.push(line(`M${n(64-rx*.82)} ${n(cy-ry*.48)}Q${n(64-rx*.60)} ${n(cy-ry*.93)} ${n(64-rx*.22)} ${n(cy-ry*.91)}`,c[2],3.1),
      line(`M${n(64+rx*.85)} ${n(cy+ry*.29)}q-4 ${n(ry*.56)} -${n(rx*.76)} ${n(ry*.52)}`,c[4],2.5));
    // Added toast texture and sesame at later stages are deterministic, sparse, and stay on the crust.
    const spots=[[-158,.79],[-124,.78],[-57,.78],[-28,.77],[15,.77],[48,.8],[82,.72],[111,.78],[145,.78],[-10,.59],[170,.59],[62,.62],[126,.60]];
    const count=[0,3,7,10,13][stage];
    const order=[4,6,8,0,1,2,3,5,7,9,10,11,12];
    for(let i=0;i<count;i++){
      const [ang,f]=spots[order[i]],a=ang*Math.PI/180,x=64+Math.cos(a)*rx*f,y=cy-3+Math.sin(a)*ry*f;
      if(stage===1)body.push(el(n(x),n(y),1.5,1.1,c[4]));
      else if(!(y<cy-8 && x>64-rx*.42 && x<64+rx*.42))body.push(sesame(x,y,ang+90,.70+((i%3)*.07),c[2],c[1]));
    }
    if(stage>=3){
      body.push(line(`M${n(64-rx*.70)} ${n(cy+ry*.44)}q5 5 11 4`,c[4],1.45),line(`M${n(64+rx*.67)} ${n(cy-ry*.43)}l4 4`,c[4],1.45));
    }
    if(stage===4){
      body.push(glint(64+rx*.88,cy-ry*.78,.65,'#efc568'),glint(64-rx*.84,cy+ry*.04,.4,'#f6d69d'));
    }
    // Eyes and mouth are ABOVE the transparent opening. They always sit on the bread's upper rim.
    const ey=n(cy-hy-13),gap=stage===0?11:stage===1?13:14;
    const eyes=joy?line(`M${64-gap-4} ${ey+1}q4 -7 8 0m${gap*2-8} 0q4 -7 8 0`,dark,2.4):
      sleep?line(`M${64-gap-4} ${ey-1}q4 4 8 0m${gap*2-8} 0q4 4 8 0`,dark,2):
      [el(64-gap,ey,2.9,3.7,dark),el(64+gap,ey,2.9,3.7,dark),dot(64-gap+.75,ey-1.3,.9,'#fff5db'),dot(64+gap+.75,ey-1.3,.9,'#fff5db')].join('');
    const mouth=joy?[p(`M59 ${ey+4}q5 1 10 0q-1 8 -5 8q-4 0 -5 -8Z`,dark),el(64,ey+9,2.6,1.3,'#da897a')].join(''):
      sleep?el(64,ey+5,2.2,1.6,'none',dark,1.4):fed?line(`M60 ${ey+5}q4 4 8 0`,dark,1.8):walking?el(64,ey+6,1.9,1.5,'none',dark,1.5):line(`M60.5 ${ey+5}q3.5 3.5 7 0`,dark,1.6);
    body.push(g(eyes,'','bagel-eyes'),mouth,el(64-gap-6,ey+6,stage===0?2.75:4,1.7,c[3]),el(64+gap+6,ey+6,stage===0?2.75:4,1.7,c[3]));
    if(warm)body.push(line(`M${64-gap-5} ${ey+5}l2 -1m${gap*2+8} 1l2 -1`,c[2],1.2));
    body.push(wear(accessory,r,c));
    if(sleep)body.push(g([line('M0 0h8l-8 9h8',dark,1.7),line('M12 -8h5l-5 6h5',dark,1.2)],`translate(${Math.min(111,64+rx*.72)} ${Math.max(14,cy-ry-3)})`));
    return g([leg(64-legs,-1),leg(64+legs,1),g(body,'','bagel-body')],'',klass);
  }
  // Scene art: open compositions so the character dominates. Soft daylight and natural dark variants.
  const palette={
    meadow:{day:['#e9ead8','#dce9d5','#b8cdb5','#98ba98','#bfd0a1','#7eaa86','#e5bd75','#adc093','#789473'],night:['#344958','#59696b','#566f70','#4e6861','#657b66','#8ba18a','#e9dcb5','#5f766a','#455d54']},
    attic:{day:['#e8d9c4','#d4bb9e','#b3c9c4','#e4c8a9','#c9a989','#8a7863','#f7ddb3','#af8b6b','#ad8075'],night:['#4b4b55','#64605e','#606e7c','#6f665f','#827164','#3e424b','#ddd5bd','#635a54','#9a736f']},
    tram:{day:['#c6d6c9','#a8b8b2','#ebdcc0','#a4c4c1','#b77867','#c8c0ab','#dbb79b','#9caca0','#738b87'],night:['#4f6266','#617678','#a49f91','#6e8996','#8b5d5a','#687570','#c8b1a1','#5d6e69','#3b525a']},
    pier:{day:['#deeadf','#9fbfc3','#8eacb4','#cae0d9','#d3c7b1','#bba58c','#e6cf9e','#839da5','#8d8a7a'],night:['#3e5367','#54717e','#476672','#8fa7ac','#817b6e','#655f59','#c6bdab','#799aa2','#4e646c']}
  };
  function meadow(d){const [sky,cloud,far,hill,lawn,trees,sun,path,edge]=palette.meadow[d?'night':'day'];return [
    rect(0,0,600,376,0,sky),el(466,67,35,35,sun),
    p('M31 70Q45 57 62 63Q76 40 95 53Q111 42 129 61Q151 59 164 72Z',cloud),p('M327 48q13 -12 26 -6q18 -13 32 6q19 -1 25 6h-86Z',cloud),
    d?glint(159,29,.55,sun)+glint(406,34,.5,sun)+glint(530,118,.35,sun):'',
    p('M0 168q84 -48 152 -19q53 9 108 -54q22 -25 44 -1l84 75q49 -24 99 -48q39 -18 113 37v96H0Z',far),
    p('M0 204q120 -70 236 -37q114 39 194 6q75 -32 170 0v118H0Z',hill),
    p('M0 242Q118 214 252 225Q437 244 600 205V376H0Z',lawn),
    p('M0 288q164 -31 292 -12q139 15 308 -20v20q-163 37 -309 17q-126 -18 -291 14Z',path),
    // Edge trees intentionally keep the middle of the picture clear.
    rect(46,102,14,145,5,edge),el(51,99,47,63,trees),el(34,70,29,39,trees),rect(540,127,11,115,5,edge),el(546,127,38,50,trees),
    [[80,315],[123,251],[496,305],[548,343],[33,350],[476,255]].map(([x,y],i)=>at(x,y,.8,[line('M0 0q-1 -7 -4 -11m4 11q3 -7 6 -8',edge,2),i%2===0?el(-4,-12,3,2.8,sun):''])).join(''),
    line('M119 237q15 -3 28 0M431 303q22 -4 34 0M150 345h18m5 0h8',edge,1.3)
  ].join('')}
  function attic(d){const [wall,trim,glass,floor,wood,inkc,sun,shadow,cloth]=palette.attic[d?'night':'day'];return [
    rect(0,0,600,376,0,wall),p('M0 0h90L0 72ZM496 0h104v87Z',wood),p('M0 81L102 0m398 0 100 85',trim,inkc,3),
    rect(44,55,176,145,13,trim),rect(53,64,158,127,9,glass),el(163,92,18,18,sun),p('M53 151q50 -36 84 -12q36 -31 74 -14v65H53Z',d?'#4c6672':'#9db8a9'),
    rect(126,65,6,126,2,trim),rect(55,123,154,6,2,trim),rect(40,195,184,9,3,inkc),
    p('M45 55h33q-2 37 -14 68q7 34 3 71H45Z',cloth),line('M54 63q12 40 1 60q5 26 2 62',trim,1.5),
    rect(420,109,67,53,4,trim,inkc,1.5),rect(426,115,55,41,2,glass),p('M428 147l17 -17 19 14 15 -10v19h-51Z',wood),dot(464,125,5,sun),
    rect(0,241,600,135,0,floor),rect(0,235,600,8,0,shadow),line('M0 303h600m-600 54h600m-501 -115 -42 61m445 -61 37 61m-351 0 -18 54m238 -54 8 54',shadow,1.4),
    el(300,303,187,45,trim),el(300,302,175,38,wall),
    rect(504,166,64,78,6,cloth),rect(493,203,87,38,10,cloth,inkc,1.5),rect(500,232,9,27,3,inkc),rect(564,232,9,27,3,inkc),
    rect(513,214,44,12,5,trim),rect(19,209,46,8,2,inkc),rect(25,216,7,30,1,inkc),rect(52,216,7,30,1,inkc),
    p('M28 208q-9 -12 3 -24l-1 -10h15l-1 10q11 13 2 24Z',glass,shadow,1.5),line('M34 174q-1 -11 -7 -15M41 174q1 -9 9 -14',inkc,1.5)
  ].join('')}
  function tram(d){const [wall,frame,trim,glass,seat,floor,clay,road,edge]=palette.tram[d?'night':'day'];return [
    rect(0,0,600,376,0,wall),rect(0,20,600,7,3,edge),
    [[21,164],[202,196],[415,164]].map(([x,w],i)=>g([rect(x,59,w,124,11,frame),rect(x+5,64,w-10,114,8,glass),
      p(`M${x+7} 133h25v-20h20v-13h34v27h20v-38h26v22h22v67H${x+7}Z`,road),rect(x+16,155,w-32,14,0,frame),
      line(`M${x+19} 78l13 -6m-2 16 24 -10`,trim,1.8),rect(x+w/2,64,3,113,1,frame),rect(x-1,183,w+2,5,2,edge)] )).join(''),
    rect(0,210,600,40,9,seat),rect(0,239,600,16,0,clay),line('M188 216v25m218 -25v25',edge,1.1),
    rect(0,254,600,122,0,floor),line('M0 286h600m-600 43h600m-600 44h600',road,1.25),
    [67,185,415,533].map(x=>at(x,25,1,[rect(-3,-4,6,21,2,edge),p('M-2 15l-11 20q-1 5 4 5H9q5 0 4 -5L2 15Z','none',edge,4)])).join(''),
    rect(30,0,5,275,2,edge),rect(566,0,5,266,2,edge),rect(242,3,115,13,5,trim),line('M250 10h22l8 -3h21l8 3h37',edge,2),
    [250,271,282,308,346].map(x=>dot(x,x===282?7:10,1.7,edge)).join(''),
    rect(525,152,34,32,5,clay,edge,1.5),rect(530,157,24,7,2,edge),p('M538 175l10 -7 3 2 -12 9Z',trim)
  ].join('')}
  function pier(d){const [sky,sea,deep,foam,wood,plank,sun,accent,edge]=palette.pier[d?'night':'day'];return [
    rect(0,0,600,376,0,sky),el(446,70,32,32,sun),rect(0,134,600,132,0,sea),
    p('M0 153q79 -20 139 -3q87 15 160 -4q81 -17 143 -5q88 18 158 -5v130H0Z',deep),
    line('M21 179q33 -4 67 0m20 1h15m347 -5q53 5 104 -2M45 214h54m387 -11h31m13 0h43M154 191h22m235 13h28',foam,2),
    p('M0 132q57 -24 123 -7q49 18 82 11v9H0Z',edge),
    rect(70,87,14,49,1,foam),rect(70,104,14,10,0,accent),rect(67,83,20,8,2,edge),p('M66 83l11 -10 11 10Z',accent),
    p('M503 159l-10 7h30l8 -7Z',foam),line('M516 158v-28',foam,1.8),p('M514 132l-14 23h14Z',sun),p('M518 135l10 20h-10Z',foam),
    p('M0 261l600 -40v155H0Z',wood),line('M0 278l600 -35M0 307l600 -27M0 340l600 -15M0 373l600 -5m-485 -113 5 47m369 -71 -17 51m-299 9 5 49m309 -59 -2 47',plank,2),
    [35,548].map(x=>g([rect(x,214,12,82,3,plank,edge,1.3),el(x+6,215,7,3,wood,edge,1.2)])).join(''),
    line('M41 238Q113 267 154 241m400 -4q-63 25 -104 2',edge,4),
    line('M52 328h18m82 22h13m342 -50h31m-58 45h11',plank,2)
  ].join('')}
  function decor(id){
    if(id==='none')return '';
    if(id==='mug')return [el(11,35,10,10,'none',INK,2),rect(-18,24,32,28,6,'#e7d5ab',INK,1.9),el(-2,24,16,4,'#806154',INK,1.4),line('M-10 41h18','#748e83',2),line('M-8 17q-5 -6 1 -11m6 11q5 -6 0 -12','#c9c4aa',1.4)].join('');
    if(id==='plant')return [p('M-15 32h30l-5 19q-10 4 -20 0Z','#bb8167',INK,1.8),rect(-18,26,36,8,2,'#d5a18a',INK,1.5),line('M0 27q1 -18 -8 -27m8 25q9 -17 13 -25','#6f966d',2.2),p('M-7 8q-17 1 -16 -12q13 -5 16 12Zm10 5q4 -13 21 -12q-1 14 -21 12Zm-5 -14q-7 -11 4 -18q11 9 -4 18Z','#90b28b',INK,1.3)].join('');
    if(id==='books')return [rect(-25,40,49,12,2,'#63918c',INK,1.6),rect(-20,43,43,6,1,'#e7d8b8'),g([rect(-21,28,49,12,2,'#b97b6d',INK,1.6),rect(-15,31,42,6,1,'#e7d8b8')],'rotate(3 0 35)'),g([rect(-23,17,50,12,2,'#caaa6d',INK,1.5),line('M-14 23h27','#e8d6a7',1.5)],'rotate(-5 0 22)')].join('');
    if(id==='lantern')return [line('M-12 5q-7 -22 9 -24q17 -2 15 24',INK,2),rect(-14,4,28,8,3,'#6f8f87',INK,1.6),rect(-12,11,24,30,8,'#efd8a2',INK,1.6),p('M0 35q-8 -3 -4 -10q3 -4 2 -9q9 7 7 15q-1 4 -5 4Z','#d79856'),line('M-9 13l18 25m0 -25 -18 25','#bda574',1.4),rect(-16,40,32,12,3,'#738e82',INK,1.7)].join('');
    return [line('M-17 13l-8 -29',INK,2),p('M-8 12V6q0 -5 5 -5H8q5 0 5 5v6','none',INK,2.2),rect(-28,12,56,40,6,'#c3836b',INK,1.8),rect(-22,18,30,27,3,'#e2cb9a',INK,1.2),line('M-19 24h24m-24 5h24m-24 5h24m-24 5h24','#9f896d',1.25),el(18,26,5,5,'#f3d9a8',INK,1.2),line('M18 22l1 3',INK,1.3),rect(13,36,10,6,2,'#687b70'),dot(20,39,1.2,'#ebc878')].join('');
  }
  function normal(q){
    const o=q&&typeof q==='object'?q:{},look=o.look&&typeof o.look==='object'?o.look:o;
    const moods=['quiet','waiting','together','warm','warmth','cozy','feed','fed','full','play','playful','happy','playful_pair','sleep','sleeping','asleep','complete','joy','walk','walking'];
    return {stage:Number.isInteger(o.stage)&&o.stage>=0&&o.stage<=4?o.stage:1,skin:choice(look.skin,Object.keys(coats),'amber'),accessory:choice(look.accessory,lids,'none'),scene:choice(look.scene||look.background,rooms,'meadow'),decor:choice(look.decor,bits,'none'),mood:choice(o.mood,moods,'quiet'),dark:o.theme==='dark'||o.theme==='night'||o.dark===true};
  }
  const backdrops={meadow,attic,tram,pier};
  function scene(q={}){
    const o=normal(q),k=o.accessory==='crown'||o.accessory==='beret'?Math.min(2.40,[2.55,2.75,2.65,2.55,2.55][o.stage]):[2.55,2.75,2.65,2.55,2.55][o.stage],shadow=o.scene==='attic'?(o.dark?'#555157':'#bea78d'):o.scene==='tram'?(o.dark?'#526263':'#a3aea6'):o.scene==='pier'?(o.dark?'#68645f':'#a99880'):(o.dark?'#536c60':'#a8b88b');
    return svg('0 0 600 376','Бублек · '+labels[o.scene],[backdrops[o.scene](o.dark),
      el(300,315,profiles[o.stage].rx*k*.78,8,shadow),at(300-64*k,315-125*k,k,creature(o)),
      o.decor==='none'?'':el(509,315,36,4,shadow)+at(509,256,1.12,decor(o.decor)),
      o.mood==='playful'||o.mood==='play'?glint(158,147,.75,'#e6b866')+glint(437,132,.48,'#e6b866'):
      o.mood==='together'?at(448,145,1,p('M0 7q-16 -10 -10 -16q5 -5 10 3q5 -8 10 -3q6 6 -10 16Z','#d98b86',INK,1.5)):
      o.mood==='fed'||o.mood==='feed'||o.mood==='full'?at(434,296,.9,[el(0,0,5,4,'#cba77d',INK,1),el(10,-2,2.7,2.2,'#cba77d'),el(-7,-3,2.2,2,'#cba77d')]):
      o.mood==='warm'||o.mood==='cozy'?at(448,205,.8,line('M0 0q-8 -6 -1 -15m7 13q-4 -5 2 -12',shadow,2)):
      o.mood==='waiting'?at(452,201,.95,[el(0,0,9,9,'#e2cfac',INK,1.5),line('M0 -5v6l3 2',INK,1.3)]):''
    ]);
  }
  function specimen(q={}){const o=normal(q);return svg('0 0 128 144','Бублек · '+stageNames[o.stage]+' · '+labels[o.skin],creature(o));}
  function swatch(q={}){
    const cat=q&&q.category,id=q&&q.id;
    if(cat==='skin')return specimen({stage:1,skin:id});
    if(cat==='accessory')return specimen({stage:2,accessory:id});
    if(cat==='scene'){const sc=choice(id,rooms,'meadow');return svg('0 0 600 376',labels[sc],backdrops[sc](false));}
    if(cat==='decor'){const piece=choice(id,bits,'none');return svg('0 0 96 68',labels[piece],piece==='none'?line('M26 48L70 20','#a6a69a',2):at(48,21,.78,decor(piece)));}
    return specimen({});
  }
  host.IskrikArt=Object.freeze({scene,specimen,swatch});
})(typeof window!=='undefined'?window:globalThis);
