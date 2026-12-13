// All primitives are editable in the drawing and the derived slide deck.
// Each change stays in the following cuts. Never use the pass number as artwork.
export const revisions = [
  ['First bell', 'Set the story at dawn with a school clock against a coral sun.'],
  ['Monday morning', 'Light the windows and send three birds across the morning sky.'],
  ['Take attendance', 'Turn a count of 27 desks into five rows for 30 children.'],
  ['Find the gap', 'Outline only the three missing places and count them in coral.'],
  ['Ask the block', 'Show the teacher writing to neighbors on school stationery.'],
  ['Make it personal', 'Add a closing line, a live caret and the school bell seal.'],
  ['Price one desk', 'Put the parent’s three units and $90 price in separate cells.'],
  ['Show the math', 'Reveal the formula and select the $270 total in gold.'],
  ['Give the floor', 'Let a student take the stage in front of the rallying line.'],
  ['Fill the hall', 'Seat the neighbors in the foreground and add a microphone.'],
  ['Make it official', 'Bring the three desks and their cost onto one PDF order.'],
  ['Leave a mark', 'Add an ink signature and check the approval box.'],
  ['Name the suite', 'Put the free desktop tools together under one rising sun.'],
  ['Keep it local', 'Set four familiar file extensions on individual sheets.'],
  ['Count each plan once', 'Separate the two US renewal fees and name the three bundled apps.'],
  ['Explain the total', 'Expose all twelve Adobe payments and spotlight the conditional savings.'],
  ['Spend it here', 'Replace the annual figure with three classroom desks at $90 each.'],
  ['Remember the chalk', 'Lay down the last $9.87 in chalk beside the desk budget.'],
  ['Take attendance again', 'Return to the exact seating plan and fill the last three places.'],
  ['Let the light in', 'Bring daylight into the room and close on a direct download address.']
];

const ink='#10182F', dusk='#212C50', blue='#344678', cloud='#B8C9E6', paper='#FFFAEB',
  ivory='#FFF2D2', gold='#FFD374', orange='#FF734D', red='#A53822', wood='#AA5230',
  slate='#40506C', milk='#FFFFFF';
const n = value => String(value).padStart(2,'0');

export function frame(s,r) {
  const {i}=s,shapes=[];
  function add(kind,x,y,width,height,attrs={}) {
    shapes.push({id:n(i)+' '+kind+' '+(shapes.length+1),kind,x,y,width,height,...attrs});
  }
  const box=(x,y,w,h,fill)=>add('rect',x,y,w,h,{fill});
  const border=(x,y,w,h,stroke,strokeWidth=2)=>add('rect',x,y,w,h,{stroke,strokeWidth});
  const round=(x,y,d,fill,h=d)=>add('ellipse',x-d/2,y-h/2,d,h,{fill});
  const ring=(x,y,d,stroke,strokeWidth=2)=>add('ellipse',x-d/2,y-d/2,d,d,{stroke,strokeWidth});
  const line=(x,y,a,b,stroke,strokeWidth=2)=>add('line',x,y,a-x,b-y,{stroke,strokeWidth});
  const type=(x,y,w,h,text,fontSize,color=ink,bold=true,align='left',fontFamily='Arial')=>
    add('text',x,y,w,h,{text,fontSize,color,bold,align,fontFamily});
  const center=(y,h,text,pt,c,b=true)=>type(40,y,1200,h,text,pt,c,b,'center');
  const bg=fill=>box(0,0,1280,720,fill);
  const check=(x,y,c,k=1)=>{
    line(x-13*k,y,x-3*k,y+10*k,c,5*k);line(x-5*k,y+10*k,x+16*k,y-12*k,c,5*k);
  };
  function transition(from,to,ext) {
    box(0,600,1280,120,ink);
    box(68,600,1144,1,blue);
    type(60,625,310,65,from,16,cloud,false);
    line(355,658,431,658,gold,3);
    line(421,648,432,658,gold,3);line(421,668,432,658,gold,3);
    type(469,625,625,65,'ONLYOFFICE '+to+' Editor',21,paper);
    type(1078,625,142,65,ext,16,gold,true,'right');
  }
  function seating(full) {
    const day=full && r>=20;
    for(let j=0;j<30;j++) {
      const x=628+(j%6)*91,y=158+Math.floor(j/6)*91;
      const newDesk=j>=27;
      if(!full && newDesk) {
        if(r>=3){
          border(x,y,68,40,r>=4?red:'#CBBFA5',r>=4?3:1.6);
          if(r>=4) {
            line(x+26,y+20,x+42,y+20,red,2);
            line(x+34,y+12,x+34,y+28,red,2);
          }
        }
        continue;
      }
      const color=newDesk && r>=19 ? (day?orange:gold) : day?ink:full?paper:ink;
      box(x,y,68,40,color);
      if(full||r>=3) {
        box(x+20,y+46,28,7,color);
        round(x+34,y+52,21,newDesk&&full&&r>=19?color:day?slate:full?cloud:blue);
      }
    }
  }
  if(i===1) {
    bg(ink);
    // The skyline masks the lower part of the sun and school.
    round(931,368,560,dusk);
    round(931,368,490,'#613C52');
    round(931,368,436,orange);
    round(931,403,334,gold);
    for(let j=0;j<4;j++)box(673,440+j*24,518,2+j*2,dusk);
    round(808,549,630,blue,149);
    round(1012,572,508,dusk,155);
    box(0,542,1280,178,ink);
    box(1266,488,14,83,ink);
    if(r>=2) {
      for(const [x,y,k] of [[634,186,1],[689,153,.78],[731,164,.54]]) {
        line(x-16*k,y-8*k,x,y,paper,2.5);line(x,y,x+16*k,y-11*k,paper,2.5);
      }
    }
    box(759,416,335,150,ink);
    box(740,413,374,9,ink);
    box(867,298,119,196,ink);
    box(856,291,141,10,ink);
    for(let a=0;a<7;a++)box(864+a*9,282-9*a,125-18*a,10,ink);
    line(926,230,926,173,ink,4);
    box(928,174,44,20,ink);
    round(926,356,70,paper);
    line(926,356,926,332,ink,4);line(926,356,910,364,ink,5);round(926,356,8,orange);
    for(let a=0;a<6;a++){
      const x=774+41*a+(a>2?72:0);
      box(x,446,23,47,r>=2?gold:dusk);
      if(r>=2)box(x,460,23,4,ink);
    }
    round(926,473,54,r>=2?orange:blue);
    box(899,473,54,72,r>=2?orange:blue);box(924,474,4,71,ink);
    box(883,541,86,5,gold);box(871,551,110,4,orange);
    line(72,626,1208,626,blue,1.4);
    type(64,106,496,54,'MONDAY MORNING',16,gold);
    type(58,196,560,133,'The work',70,paper);
    type(58,300,560,133,'is ours.',70,paper);
    type(65,459,488,81,'30 children.',31,cloud,false);
    for(let j=0;j<3;j++)round(1157+23*j,626,10,gold);
  } else if(i===2) {
    bg(paper);
    type(71,109,510,58,'THE CLASSROOM',16,red);
    type(65,213,510,98,'30 children.',49);
    type(65,306,510,98,'27 desks.',49);
    type(65,428,510,108,r>=4?'3 short.':'3 more needed.',r>=4?55:37,red);
    seating(false);
    if(r>=4){
      line(893,592,1156,592,red,2);
      line(893,582,893,592,red,2);line(1156,582,1156,592,red,2);
    }
  } else if(i===3) {
    bg('#FFE7BB');
    round(951,307,582,orange);
    box(544,75,578,492,'#CE724A');
    box(529,59,578,492,paper);
    box(582,116,435,2,'#DDD6C6');
    type(571,68,390,44,r>=5?'ROOM  3':'DRAFT',13,slate);
    if(r>=6) {
      round(1024,118,78,ink);ring(1024,118,64,gold,1.5);
      round(1024,114,23,gold);box(1012,114,24,11,gold);
      box(1007,124,34,4,gold);round(1024,132,6,gold);
    }
    type(569,175,493,65,r>=5?'Dear neighbors,':'To the town,',27,ink,false,'left','Georgia');
    type(569,261,502,62,'We need three desks.',29,ink,true,'left','Georgia');
    if(r>=5)type(569,326,490,54,'Can you help?',25,ink,false,'left','Georgia');
    if(r>=6){
      type(569,424,470,61,'With thanks, Room 3',22,slate,false,'left','Georgia');
      line(859,437,859,473,red,2.5);
    }
    type(58,153,420,100,'A teacher',49);
    type(58,241,450,100,'writes.',49);
    type(63,377,420,56,'One letter to the block.',20,wood,false);
    transition('Word','Document','.docx');
  } else if(i===4) {
    bg(dusk);
    type(59,130,455,100,'A parent',50,paper);
    type(59,220,482,100,'prices it.',50,paper);
    type(62,347,430,58,'$90 for each desk.',22,gold,false);
    box(530,112,682,394,ink);
    box(517,97,682,394,paper);
    box(517,97,682,62,blue);
    type(545,101,500,52,'CLASSROOM QUOTE',14,paper);
    if(r>=8) {
      type(823,101,122,52,'B2',14,gold,true,'right');
      type(975,101,191,52,'C2',14,gold,true,'right');
    }
    if(r>=7){
      for(const x of [818,951])line(x,159,x,352,'#DAD3C6',1);
      line(517,245,1199,245,'#DAD3C6',1);
      for(const [x,w,label,amount] of [[541,261,'Item','Desk'],[826,118,'Qty','3'],[964,202,'Unit price','$90']]){
        type(x,174,w,54,label,17,slate,true,x===541?'left':'right');
        type(x,257,w,73,amount,26,ink,true,x===541?'left':'right');
      }
    } else {
      type(543,203,595,107,'3 desks at $90 each',31,ink,false);
    }
    box(533,353,649,117,r>=8?gold:ivory);
    type(544,367,331,83,r>=8?'=B2*C2':'Total',24,ink,false);
    type(911,356,249,108,'$270',46,ink,true,'right');
    if(r>=8){border(905,353,278,117,red,4);box(1175,462,15,15,red);}
    transition('Excel','Spreadsheet','.xlsx');
  } else if(i===5) {
    bg(ink);
    box(0,0,1280,497,orange);
    round(911,248,470,gold);
    round(911,264,386,ivory);
    box(0,478,1280,39,wood);
    type(64,69,670,58,'AT THE TOWN MEETING',16,ink);
    type(57,153,660,135,'A seat for',65,ink);
    type(57,264,712,135,'everyone.',65,ink);
    if(r>=9) {
      // A small speaker, a very large audience.
      round(902,288,79,ink);
      round(891,259,71,ink);
      round(860,284,43,ink);
      round(941,293,12,ink);
      box(886,318,32,47,ink);
      round(898,377,130,ink,80);
      box(833,377,130,99,ink);
      line(943,364,991,327,ink,18);
      line(985,330,1016,270,ink,16);
      round(1016,270,20,ink);
      for(let a=0;a<3;a++)line(1011+a*5,269,1005+a*9,250-4*(a%2),ink,4);
      box(793,399,200,22,blue);box(806,421,174,65,dusk);
      box(804,414,179,4,gold);
      if(r>=10) {
        line(847,399,842,359,slate,4);line(842,359,858,340,slate,4);
        round(858,340,15,ink);
      }
    }
    if(r>=10) {
      for(let a=0;a<11;a++){
        const x=75+a*113, y=503+(a*19)%36;
        round(x,y,57+(a%3)*6,ink);
        round(x,y+62,138,ink,84);
      }
    } else box(0,511,1280,89,ink);
    transition('PowerPoint','Presentation','.pptx');
  } else if(i===6) {
    bg(ivory);
    box(105,65,577,495,'#E1BB87');
    box(91,49,577,495,milk);
    box(91,49,577,14,orange);
    type(134,84,476,74,'Purchase approval',29,ink);
    line(144,166,612,166,ink,2);
    type(134,175,315,66,r>=11?'3 classroom desks':'Classroom supplies',20,slate,false);
    type(441,172,180,70,'$270',25,ink,true,'right');
    border(144,276,33,33,slate,2);
    type(191,254,365,78,'Approved',22,ink);
    line(144,447,607,447,'#A9B1BC',1.8);
    type(133,458,451,49,'Signature',15,slate,false);
    if(r>=12) {
      check(162,292,red,1.3);
      const points=[[154,425],[201,371],[215,356],[225,352],[221,369],[179,447],[197,415],
        [243,364],[252,369],[209,424],[243,405],[255,410],[242,418],[243,423],[259,417],
        [289,390],[295,393],[274,424],[311,406],[306,421],[355,363],[371,348],[384,352],
        [383,363],[366,380],[328,392],[347,416],[370,427],[388,426],[430,400],[414,418],
        [439,410],[439,422],[464,400],[457,420],[490,411],[526,414]];
      points.slice(1).forEach(([x,y],j)=>line(...points[j],x,y,blue,3.3));
      line(261,438,537,427,blue,2.7);round(297,377,5,blue);
    }
    type(734,132,500,97,'The town',46,ink);
    type(734,217,500,97,'signs off.',46,ink);
    type(737,350,450,62,'One order. Three desks.',19,wood,false);
    transition('Adobe Acrobat Standard','PDF','.pdf');
  } else if(i===7) {
    bg(ink);
    round(640,303,506,dusk);
    ring(640,303,505,blue,1.5);
    round(640,303,427,orange);
    round(640,303,356,gold);
    box(0,348,1280,372,ink);
    type(300,162,680,205,'$0',104,ink,true,'center');
    center(369,104,'ONLYOFFICE Desktop Editors',44,paper);
    center(474,59,r>=13?'Free. Open source. Local files.':'Free and open source.',24,gold,false);
    if(r>=14) {
      for(const [j,ext] of ['.docx','.xlsx','.pptx','.pdf'].entries()){
        const x=344+152*j;
        box(x,592,31,39,paper);
        box(x+21,592,10,10,orange);
        for(let a=0;a<2;a++)box(x+6,609+a*7,18-5*a,2,slate);
        type(x+36,584,100,55,ext,16,cloud);
      }
    }
  } else if(i===8) {
    bg(paper);
    type(74,44,1174,66,'Two renewals. One year.',33,ink);
    type(76,118,1150,49,'U.S. individual plans at regular renewal rates, before tax',18,slate,false);
    line(84,195,1196,195,ink,2);
    type(75,217,751,59,'Microsoft 365 Personal',24);
    type(74,275,780,49,r>=15?'Word, Excel and PowerPoint in one plan':'One annual plan',17,slate,false);
    type(842,224,366,89,'$99.99',37,ink,true,'right');
    line(84,351,1196,351,'#DAD3C6',1.5);
    type(75,375,810,59,'Adobe Acrobat Standard',24);
    type(74,433,810,48,r>=16?'$14.99 per month × 12 on the annual plan':'Annual plan billed monthly',17,slate,false);
    type(842,382,366,89,'$179.88',37,ink,true,'right');
    box(0,522,1280,198,r>=16?ink:ivory);
    type(75,556,718,68,'Potential annual savings',27,r>=16?paper:ink);
    type(75,621,710,55,'If you replace both paid plans at renewal',17,r>=16?cloud:slate,false);
    type(733,545,475,147,'$279.87',62,r>=16?gold:ink,true,'right');
  } else if(i===9) {
    bg(ink);
    box(0,508,1280,212,dusk);
    center(36,56,'IN THIS STORY',15,gold);
    center(104,110,'$270 for three desks.',48,paper);
    for(const x of [308,640,972]) {
      round(x,528,308,ink,24);
      box(x-69,263,138,88,orange);
      box(x-60,273,120,4,gold);
      for(const side of [-1,1]) {
        box(x+side*55-5,341,10,95,wood);
        box(x+side*60-6,440,12,80,wood);
        box(x+side*99-8,385,16,145,orange);
        box(x+side*99-8,456,5,74,gold);
      }
      box(x-77,425,154,17,wood);
      box(x-107,381,214,47,wood);
      box(x-121,366,242,23,gold);
      box(x-121,385,242,6,orange);
      if(r>=17)type(x-98,393,196,44,'$90',16,paper,true,'center');
    }
    if(r>=18) {
      type(322,565,741,94,'And $9.87 for chalk.',32,gold);
      line(816,645,968,639,paper,3);
      for(const [j,c] of [paper,orange,gold].entries()) {
        const x=237+j*21;
        line(x,591,x-20,636,c,13);
        round(x,591,12,c,5);
      }
    } else center(565,96,'$9.87 left for chalk.',29,gold,false);
  } else {
    const day=r>=20;
    bg(day?ivory:ink);
    if(day) {
      round(245,164,209,'#FFCC83');round(245,164,152,orange);
      box(33,175,420,135,ivory);
      line(77,175,465,175,wood,1.7);
      for(let a=0;a<3;a++)line(174+a*29,193+12*a,340-a*25,193+12*a,orange,2);
    }
    type(60,247,536,97,'Everyone',51,day?ink:paper);
    type(60,329,550,100,'gets a seat.',51,day?ink:paper);
    type(63,489,523,65,'ONLYOFFICE Desktop Editors',21,day?slate:cloud);
    type(63,551,516,65,day?'onlyoffice.com/desktop':'Free and open source.',20,day?red:gold);
    seating(true);
  }
  return {name:n(i)+' '+s.name, width:1280,height:720,shapes};
}
