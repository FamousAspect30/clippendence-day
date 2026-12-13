import assert from 'node:assert/strict';
export const names=['01 Flight plan.xlsx','02 Transmission.docx','03 Orbit.vsdx','04 Free yourself.pptx','05 Free yourself.ppsx','06 Screening proof.pdf'];
const repo='github.com/FamousAspect30/clippendence-day';
const brand='Clippendence Day', url='https://'+repo;
const time=s=>'00:'+String(s).padStart(2,'0');
const n=i=>String(i).padStart(2,'0');
export const improvements=[
  ['Land the first signal','Open on a silver disc and a courteous greeting.','Count actual PDF pages in one request.'],
  ['Give the invasion a calendar','Use three consecutive July dates as the setup.','Save the outline and link in one transaction.'],
  ['Make the threat mundane','Trade a takeover for a renewal notice in a beam of light.','Prefetch the ten Visio frames.'],
  ['Cut the trailer voice','Match the two transmissions word for word until “bill.”','Read the outline with its structural check.'],
  ['Put the joke in orbit','A nameless office visitor becomes a small piece of bent wire.','Prefetch the ten presentation frames.'],
  ['Fire the paper clip','Turn a breakup line into a literal request for space.','Apply the closing script line on first save.'],
  ['Change the scale','Leave a tiny clip hanging in a wide shot after the dismissal.','Use two complete ten-frame reports.'],
  ['Give the product daylight','Cut to white. A bent line resolves into a check.','Read the recording script with its page check.'],
  ['Bring the aliens back','Let the visitor interrupt the reveal with a demand.','Overlap the two print checks.'],
  ['Hand back control','Answer a demand for one leader with three choices.','Read just native drawing labels.'],
  ['Make choice tangible','Draw the model, harness and agent in one visual language.','Preview two independent sources together.'],
  ['Give the laptop a day job','Let a world-saving laptop do expenses while the user types the request.','Add the final Visio page in the first transaction.'],
  ['Let viewers get there first','Match two invoice IDs before the line lands.','Balance the preview queue.'],
  ['Hide the year in the bill','Give the two charges the film’s release year.','Transfer the drawing and apply slide edits atomically.'],
  ['Write the receipt gag','Change the duplicate into a second mothership rental.','Run the independent format checks concurrently.'],
  ['Let the accountant speak','Say “We only ordered one mothership.” Keep a straight face.','Return just the ten notes from the deck.'],
  ['Show the arithmetic','Remove the extra line and show a corrected total in green.','Use a third preview worker on large hosts.'],
  ['Separate the prices','Give the zero plugin fee its own beat away from the fictional bill.','Export the show and PDF independently.'],
  ['Recall the opening','Put the silver craft on a long departure orbit under the final line.','Overlap the final checks with preview work.'],
  ['Leave one last joke','Send the paper clip to a new job in aerospace, then hold on the invitation.','Check the two timed packages concurrently.']
];
export function cut(r){
  assert.ok(Number.isInteger(r)&&r>=1&&r<=20);
  const price=r>=14?1996:2000, fee='$'+price.toLocaleString('en-US')+'.00';
  const rental=r>=15?'Mothership rental':'Equipment rental';
  const shots=[
    ['First contact',4,'We come in peace.', 'A silver rim breaks the dark. Ease toward its center without revealing its size.','A low fifth grows out of radio static.'],
    ['The terms',4,r>=4?'We bill annually.':r>=3?'Your renewal is due.':'We have a proposal.',r>=3?'An invoice descends in the beam. Keep the date in exactly the same place.':'A second light passes over the disc.',r>=4?'Drop the bass. One comically small printer chirp.':'Repeat the chord.'],
    ['The separation',4,r>=6?'Clippy, we need space.':r>=5?'Goodbye, paper clip.':'Time for some space.',r>=7?'Turn the saucer edge on. A plain silver wire clip recedes into orbit.':'Let the visitor drift off the edge of the frame.','A tiny metallic ping hangs in the silence.'],
    ['The reveal',5,'Meet Clippendence Day. It’s free and open source for ONLYOFFICE.',r>=8?'Snap to white. A stroke draws a check. Set the name underneath.':'Introduce the plugin in the center of the frame.','A felt piano note and a bright answering pluck.'],
    ['The interruption',4,r>=9?'Take me to your leader.':'Who is in charge?',r>=9?'The transmission interrupts. Build a narrow band of light out of the voice.':'Return to the first signal.','Band-limit the voice. Duck the piano.'],
    ['The answer',6,r>=10?'You choose. Your model. Your harness. Your agent.':'Choose your model, harness and agent.',r>=11?'Resolve the signal into three symbols. Place each on a different beat.':'Set the three choices in a row.','Three pitched clicks, then a brief rest.'],
    ['The request',5,r>=12?'In ’96, a laptop saved the world. Today, it does expenses.':'Check this invoice.',r>=12?'Show the request “Check this invoice for duplicates. Keep my formatting.” Keep the selection still.':'Push in on the expense sheet.','A dry keyboard figure. Finish with Return.'],
    ['The damage',4,r>=16?'We only ordered one mothership.':r>=15?'Two motherships?':r>=13?'That’s the same bill. Twice.':'One line is repeated.',r>=13?'Light both matching IDs before the punchline. Let the second row hang for half a beat.':'Isolate the matching lines.','Two identical notes. Pause before the second.'],
    ['The correction',6,r>=18?'Catch the mistake. Skip the copy-paste. Pay no plugin fee.':'Catch errors, save time and spend less on software.',r>=17?'Collapse the extra line. Count down to '+fee+'. Hold the layout. '+(r>=18?'Cut to a separate zero-dollar plugin fee.':''):'Highlight the corrected amount.','One note remains. Let the chord open up.'],
    ['The invitation',6,'Free yourself from Microsoft. Get Clippendence Day on GitHub.',r>=20?'Send a silver clip into orbit. Flash “Clippy now works in aerospace.” Hold the name and address for four seconds.':r>=19?'A silver glint echoes the first encounter. Leave the address on screen.':'Hold the invitation and the project address.','Resolve to the first note. One distant metallic ping.']
  ];
  let t=0;
  return shots.map(([name,duration,vo,action,sound],i)=>{
    const start=t;t+=duration;
    return {i:i+1,name,start,duration,vo,action,sound,window:time(start)+'–'+time(t),price,fee,rental};
  });
}
const ink='#090B10', white='#FFFFFF', gray='#59616C', light='#BAC3D1',
      acid='#AEFF6C', leaf='#237338', night='#121822', blue='#95CCFF', warm='#A04220';
function sheet(name,widths,rows,height=42,accent=0){
  return {name,widths,rows,wrap:true,rowStyles:rows.map((row,i)=>({
    row:i+1,fontSize:i?11:12,verticalAlign:'center',bold:i===0||i===accent,
    height:i?height:33,fill:i===0?ink:i===accent?acid:i%2?white:'#EEF1F5',color:i===0?white:ink
  }))};
}
function plan(shots,r){
  const {rental,price}=shots[0];
  return {sheets:[
    sheet('Cue sheet',[8,19,10,23,55,37],[['Shot','Time','Sec.','Beat','Motion','Sound'],
      ...shots.map(s=>[n(s.i),s.window,s.duration,s.name,s.action,s.sound])],55,8),
    sheet('Invoice',[27,41,22,29],[['Invoice','Expense','USD','Status'],
      ['INV-0704',rental,price,'Keep'],
      [r>=13?'INV-0704':'INV-0001',rental,price,'Duplicate'],
      [null,'Billed twice',price*2,null],[null,'Correct total',price,'One rental'],
      [null,null,null,null],['Illustration','Fictional expense. The plugin is free.',null,null]],38,4),
    sheet('Direction',[24,81],[['Free yourself','Clippendence Day    /    48 seconds    /    16:9'],
      ['Premise','An alien transmission arrives with a renewal notice. The assistant catches a duplicate in the invasion budget.'],
      ['Visual rule','Deep black for the invaders. White for the work. Let one thin line carry the eye between them.'],
      ['Read','A dry, courteous transmission. Answer it as if the end of the world were a minor accounting issue.'],
      ['Demonstration','Use the Invoice tab as the source. Check both invoice numbers before clearing the duplicate. Keep the first row and its formatting.'],
      ['Price','The example charge is fictional. The plugin is free. A model or hosting provider may charge separately.'],
      ['Get the code',repo]],45)
  ]};
}
function script(shots){
  const paragraphs=[{text:'Free yourself from Microsoft.',style:'title',fontSize:21,spacingAfterPt:6},
    {text:'Clippendence Day     /     48 seconds     /     Two voices',fontSize:12,italic:true,spacingAfterPt:12}];
  for(const s of shots){
    const who=[1,2,5].includes(s.i)?'Transmission':s.i===7&&s.vo.startsWith('Check')?'User':'Narrator';
    paragraphs.push({text:n(s.i)+'     '+s.window+'     '+who,bold:true,fontSize:10.5,keepNext:true,spacingBeforePt:6,spacingAfterPt:1},
      {text:s.vo,fontSize:13,spacingAfterPt:4});
  }
  paragraphs.push({text:'Direction',bold:true,fontSize:12,spacingBeforePt:12,spacingAfterPt:3},
    {text:'The visitor is perfectly polite. The human never panics. Leave room for the invoice to land before reading the joke. Keep the final address silent.',fontSize:11,italic:true});
  return {paragraphs};
}
export function frame(s,r){
  const {i}=s, shapes=[];
  const add=(kind,x,y,width,height,attrs)=>shapes.push({id:'Layer '+(shapes.length+1),kind,x,y,width,height,...attrs});
  const block=(x,y,w,h,fill)=>add('rect',x,y,w,h,{fill});
  const oval=(x,y,w,h,fill,stroke,strokeWidth)=>add('ellipse',x-w/2,y-h/2,w,h,{fill,stroke,strokeWidth});
  const line=(x,y,xx,yy,stroke,strokeWidth=1)=>add('line',x,y,xx-x,yy-y,{stroke,strokeWidth});
  const txt=(x,y,w,h,text,fontSize,color=ink,bold=false,align='center',fontFamily='Arial')=>
    add('text',x,y,w,h,{text,fontSize,color,bold,align,fontFamily});
  const center=(y,h,t,size,c,b=false)=>txt(50,y,1180,h,t,size,c,b);
  const dark=i<=3||i===5||i===10;
  block(0,0,1280,720,dark?ink:white);
  function stars(count){
    for(let j=0;j<count;j++){
      const x=31+(j*619+347)%1218,y=20+(j*j*151+97)%678;
      const d=j%7===0?3:1.4;
      if(Math.abs(x-640)>360||y<70||y>640)oval(x,y,d,d,j%3===0?light:'#526075');
    }
  }
  function saucer(x,y,k){
    const e=(offset,w,h,col)=>oval(x,y+offset*k,w*k,h*k,col);
    e(0,679,126,'#3E4B5D');e(-2,680,124,'#D8E2ED');e(-5,677,118,'#435364');
    e(-13,665,97,'#0C121B');e(-20,375,68,'#202F40');e(-23,368,65,night);
    for(let j=0;j<17;j++) {
      const t=(j+1)*Math.PI/18;
      oval(x+294*k*Math.cos(t),y+45*k*Math.sin(t)-2*k,4*k,3*k,j===8?acid:blue);
    }
    if(r>=10){
      for(let j=0;j<9;j++){
        const y0=-21-j*1.35;
        e(y0,354-j*15,58-j*2,['#192536','#1B293B','#1E2C3F','#213144','#25374D','#304458','#3B5065','#465A72','#50677E'][j]);
      }
      e(-38,211,40,'#122030');
      e(-42,153,26,'#09111D');
    }
    e(37,110,16,'#4D788F');e(36,94,10,'#EBFBFF');
  }
  function clip(x,y,k,c){
    const points=[[-26,50],[-26,-48]];
    for(let j=1;j<=16;j++)points.push([-26*Math.cos(j*Math.PI/16),-48-26*Math.sin(j*Math.PI/16)]);
    points.push([26,42]);
    for(let j=1;j<=16;j++)points.push([5+21*Math.cos(j*Math.PI/16),42+21*Math.sin(j*Math.PI/16)]);
    points.push([-16,-44]);
    for(let j=1;j<=16;j++)points.push([-1-15*Math.cos(j*Math.PI/16),-44-15*Math.sin(j*Math.PI/16)]);
    points.push([14,32]);
    const coords=points.map(([u,v])=>[x+(u*.79-v*.61)*k,y+(v*.79+u*.61)*k]);
    coords.slice(1).forEach(([xx,yy],j)=>line(...coords[j],xx,yy,c,4*k));
    if(r>=9)for(const [u,v] of coords)oval(u,v,4*k,4*k,c);
  }
  function tick(x,y,k){
    oval(x,y,140*k,140*k,acid);
    line(x-35*k,y+2*k,x-8*k,y+28*k,ink,10*k);line(x-11*k,y+28*k,x+38*k,y-29*k,ink,10*k);
    if(r>=17)for(const [u,v] of [[-35,2],[-9,28],[38,-29]])oval(x+u*k,y+v*k,10*k,10*k,ink);
  }
  if(i<=3){
    stars(r>=7?64:24);
    if(r>=2)center(50,47,'J U L Y     '+(1+i),15,light,true);
    if(i===1)saucer(640,290,1.31);
    if(i===2){
      if(r>=3){
        line(598,207,547,434,'#36485D',2);line(682,207,733,434,'#36485D',2);
        block(568,259,144,179,white);block(588,287,63,7,ink);
        [80,70,96,80,96].forEach((v,j)=>block(588,312+j*12,v,3,'#BDC6D0'));
        txt(575,372,131,48,'DUE',18,warm,true);
      }
      saucer(640,r>=3?180:300,.89);
    }
    if(i===3){
      if(r>=5){
        if(r>=7)oval(640,306,814,146,undefined,'#3C4858',1.6);
        clip(640,300,r>=7?1.75:2.4,'#CCD6E0');
        if(r>=7)oval(1010,337,10,10,acid);
      }else saucer(640,288,.51);
    }
    center(483,114,s.vo,58,white,true);
  } else if(i===4){
    if(r>=8)tick(640,214,1.1);
    center(309,117,brand,76,ink,true);
    center(446,65,'Free. Open source. For ONLYOFFICE.',27,gray);
  } else if(i===5){
    stars(28);
    if(r>=9){
      for(let j=-42;j<=42;j++){
        const h=3+Math.exp(-j*j/520)*(20+124*Math.abs(Math.sin(j*.62+.42)));
        block(638+j*10,299-h/2,4,h,Math.abs(j)<16?acid:'#667789');
      }
    } else saucer(640,268,.7);
    center(462,126,s.vo,55,white,true);
  } else if(i===6){
    center(90,110,r>=10?'You choose.':'Choose your tools.',62,ink,true);
    for(let j=0;j<3;j++){
      const x=306+j*334,y=364;
      if(r>=11){
        if(!j)for(let a=0;a<3;a++)oval(x,y-36+36*a,152,72,undefined,ink,4.5);
        if(j===1){
          for(let a=0;a<3;a++)oval(x-36+36*a,y,74,148,undefined,ink,4.5);
        }
        if(j===2){
          oval(x,y,148,148,undefined,ink,4.5);oval(x,y,78,78,acid);oval(x,y,28,28,ink);
        }else oval(x+52,y-42,22,22,acid);
      }else oval(x,y,112,112,j===2?acid:ink);
      txt(x-150,485,300,78,['Your model.','Your harness.','Your agent.'][j],26,ink,true);
    }
    if(r>=11)center(614,40,'Connect through MCP.',16,gray);
  } else if(i<=9){
    const done=i===9&&r>=17;
    let headline=i===7?(r>=12?'Check this invoice for duplicates.':'Check this invoice.'):i===8?s.vo:'Catch errors. Save time.';
    center(58,105,headline,42,ink,true);
    if(i===7&&r>=12)center(150,64,'Keep my formatting.',26,gray);
    const x=140,y=257;
    block(x-8,y-7,1016,262,'#E7EBEF');block(x,y,1000,248,white);
    const rd=(j,vals,back,c,b=false)=>{
      block(x,y+62*j,1000,62,back);
      const sizes=[203,464,275];
      vals.forEach((v,a)=>txt(x+[21,236,701][a],y+j*62, sizes[a],62,v,19,c,b,a===2?'right':'left'));
    };
    rd(0,['Invoice','Expense','Amount'],ink,white,true);
    rd(1,['INV-0704',s.rental,s.fee],white,ink);
    if(done){
      txt(x+22,y+124,651,62,'Duplicate removed',18,leaf,true,'left');
    }
    if(!done)rd(2,[r>=13?'INV-0704':'INV-0001',s.rental,s.fee],i===8&&r>=13?'#FFE6D9':'#EFF2F6',i===8&&r>=13?warm:ink,i===8);
    rd(3,['',done?'Corrected total':'Total',done?s.fee:'$'+(s.price*2).toLocaleString('en-US')+'.00'],done?acid:'#E7EBEF',ink,true);
    if(i===8&&r>=13)center(551,64,r>=18?'Same number. Same ship.':'Duplicate invoice number',20,warm);
    if(i===7)center(551,64,r>=12?'ONLYOFFICE     /     Invasion budget.xlsx':'ONLYOFFICE',18,gray);
    if(i===9)center(546,80,r>=18?'No copy-paste.  $0 plugin fee.':'Keep the formatting.',27,leaf,true);
    if(i===9&&r>=18)center(637,43,'Model and hosting costs may apply.',15,gray);
  } else {
    if(r>=19){
      stars(41);
      oval(640,149,624,99,undefined,'#3C4858',1.5);clip(917,126,.62,'#D4DCE3');
    }
    if(r>=20)center(122,53,'Clippy now works in aerospace.',18,light);
    center(236,118,'Free yourself from Microsoft.',53,white,true);
    center(391,75,brand,37,acid,true);
    center(481,60,repo,23,white);
    center(623,41,'FamousAspect, LLC     /     MIT license',14,light);
  }
  return {name:n(i)+' '+s.name,shapes};
}
export async function makePromo(call,round,optimized){
  const step=optimized?round:0, [book,doc,board,deck,show,proof]=names;
  const shots=cut(round);
  const commit=async(name,content,operations,threshold)=>{
    if(step>=threshold)return call('create_file',{name,content,operations});
    const draft=await call('create_file',{name,content});
    return call('edit_file',{name,revision:draft.revision,operations});
  };
  const verifyAndRead=async(name,threshold)=>{
    const report=await call('verify_file',{name,includeContent:step>=threshold});
    assert.ok(report.verified);
    return report.content??(await call('read_file',{name})).content;
  };
  await commit(book,plan(shots,round),[{op:'set_hyperlink',sheet:'Direction',address:'B7',url}],2);
  const {sheets}=await verifyAndRead(book,4);
  const cue=sheets[0].rows.slice(1);
  assert.equal(cue.length,10);
  assert.equal(cue.reduce((total,row)=>total+row[2],0),48);
  const inv=sheets[1].rows;
  assert.equal(inv[3][2],inv[1][2]+inv[2][2]);
  assert.equal(inv[4][2],inv[1][2]);
  assert.equal(sheets[2].links[0].url,url);
  for(const [i,s] of shots.entries()){
    [,s.window,s.duration,s.name,s.action,s.sound]=cue[i];
    s.rental=inv[1][1];s.price=inv[1][2];
  }
  const copy=script(shots), close=copy.paragraphs[21].text;
  copy.paragraphs[21].text='Closing line';
  await commit(doc,copy,[{op:'update_paragraph',index:22,paragraph:close}],6);
  const {paragraphs}=await verifyAndRead(doc,8);
  shots.forEach((s,j)=>{
    assert.equal(paragraphs[3+j*2].text,s.vo);
    s.vo=paragraphs[3+j*2].text;
  });
  const pages=shots.map(s=>frame(s,round));
  await commit(board,{pages:pages.slice(0,9)},[{op:'add_page',page:pages[9]}],12);
  const src=await call('read_file',{name:board,...(step>=10?{view:'drawing'}:{})});
  assert.equal(src.drawing.truncated,false);
  assert.deepEqual(src.drawing.pages.map(p=>p.name),pages.map(p=>p.name));
  assert.ok(src.drawing.pages[9].labels.includes(brand));
  const operations=shots.map(s=>({op:'update_slide',index:s.i,slide:{durationSeconds:s.duration,transition:'cut',
    notes:[s.window+'     '+s.name,'','Voice',s.vo,'','Motion',s.action,'','Sound',s.sound].join('\n')}}));
  const source={name:board,revision:src.revision,as:deck};
  if(step>=14)await call('export_file',{...source,operations});
  else{
    const draft=await call('export_file',source);
    await call('edit_file',{name:deck,revision:draft.revision,operations});
  }
  const read=await call('read_file',{name:deck,...(step>=16?{view:'notes'}:{})});
  const notes=read.notes??read.content.slides.map(s=>s.notes);
  assert.deepEqual(notes,operations.map(op=>op.slide.notes));
  const exports=as=>call('export_file',{name:deck,revision:read.revision,as});
  if(step>=18)await Promise.all([show,proof].map(exports));
  else for(const as of [show,proof])await exports(as);
  const check=async name=>{
    const verified=await call('verify_file',{name});
    assert.deepEqual(verified.durationsMs,shots.map(s=>s.duration*1000));
  };
  if(step>=20)await Promise.all([deck,show].map(check));
  else for(const name of [deck,show])await check(name);
  return names;
}
