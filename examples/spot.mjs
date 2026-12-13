import assert from 'node:assert/strict';
// Creative inputs. Each cue is used by more than one editor family.
const brief = [
  ["The brief",3,"Open on the title","This ad needed a shot list.","Put the title on navy. Cut to the empty shot list on the last word.","One slate clap, then a dry bass pulse.","Start as if you’re telling a friend what happened."],
  ["The handoff",5,"Show the share button","With Clippendence Day, I shared one ONLYOFFICE sheet with my AI assistant.","Show the paired sidebar. Click “Share this file” on the production workbook. Leave automatic sharing off.","Use the actual click. Add a quiet second beat.","Land the product name clearly. Keep the rest conversational."],
  ["The request",4,"Hold on cell F2","I asked for eight shots. Watch my cursor.","Show the request as an overlay. Keep F2 selected and park the mouse there before the write.","Two short taps. Stop all typing after the prompt.","Slow down on “watch” and let the viewer find F2."],
  ["The reveal",3,"Fill the shot list","There’s the list. Hang on.","Hold the same crop. Show all 24 values arriving in one write. Keep the coral band on row six.","One low tick when the values appear. Cut the music.","Let “Hang on” sound like a genuine discovery."],
  ["The instruction",3,"Zoom into shot five","“Zoom into shot five.”","Push into C6 as the narrator reads it. End on the word “five” at twice the starting scale.","A short rising whirr stops on “five.”","Read the cell out loud, deadpan. Pause at the end."],
  ["The double take",4,"Go closer","Okay. Who’s directing this thing?","Reveal “Go closer” in C7. Punch in once more and freeze for half a second.","Repeat the whirr one octave higher, then leave silence.","Smile just a little. Let the question hang."],
  ["The proof",4,"Pull back to F2","My cursor never moved. My formatting stayed put.","Return to the locked view. Match the pointer, the F2 selection and the coral band to the empty sheet.","Bring the bass back on the cut. Leave the mouse silent.","Give equal weight to “cursor” and “formatting.”"],
  ["The invitation",4,"Hold on GitHub","Get Clippendence Day free on GitHub.","Cut to the paperclip, project name and GitHub address. Keep the full address visible for four seconds.","Resolve with two notes. End cleanly at thirty seconds.","Read the invitation warmly. Leave the URL unspoken."]
];

const repo='github.com/FamousAspect30/clippendence-day';
const prompt='Fill Take!A2:C9 with eight shots for this 30-second ad.';
const brand='Clippendence Day';
const [sheetName,scriptName,drawingName,deckName,showName,proofName]=[
  '01 Shot list.xlsx','02 Voiceover.docx','03 Storyboard.vsdx',
  '04 Zoom into shot five.pptx','05 Zoom into shot five.ppsx','06 Review proof.pdf'
];
const navy='#162F4D', night='#0A213B', paper='#FFFDF8', coral='#FF795E', red='#A63024',
      mint='#CEF5E8', teal='#00624E', gray='#37536E', blue='#BCD5E8', sky='#E9F1F6', peach='#FFE1D6';
const stamp=n=>'00:'+String(n).padStart(2,'0');
const two=n=>String(n).padStart(2,'0');
const line=(text,style='normal')=>({text,style});
function sheets() {
  let t=0;
  const rows=brief.map(([beat,length,move,vo,action,sound],i)=>{
    const row=[i+1,t,t+length,length,i===4?'Move in':move,action,sound];
    t+=length;
    return row;
  });
  const head={row:1,verticalAlign:'center',fill:navy,color:paper,bold:true,fontSize:13,height:32};
  const key={row:6,fill:peach,color:red,bold:true};
  const takeStyles=[head,...rows.map((r,i)=>({row:i+2,verticalAlign:'center',horizontalAlign:'center',height:36,fontSize:15,fill:i%2?sky:paper,
    ...(i===4 ? key:{})}))];
  return {sheets:[
    {name:'Outline',widths:[9,10,10,10,30,54,46],wrap:true,rowStyles:[head,...rows.map((r,i)=>({
      row:i+2,verticalAlign:'center',height:50,fill:i%2?sky:paper,...(i===4?key:{})}))],
      rows:[['Shot','In (s)','Out (s)','Sec.','Camera move','Picture and motion','Sound'],...rows]},
    {name:'Take',widths:[12,15,42,3,3,27],rowStyles:takeStyles,
      rows:[['Shot','Start (s)','Camera move',null,null,'Director’s note'],
        ...rows.map((r,i)=>[null,null,null,null,null,i===0?'Rolling':null])]},
    {name:'Setup',widths:[22,94],wrap:true,rowStyles:[head,...Array.from({length:7},(_,i)=>({row:i+2,verticalAlign:'center',height:42}))],
      rows:[['Recording','30 seconds at 30 fps, 16:9'],
        ['Prepare','Use a fresh copy. Pair with a trusted MCP client and share just this workbook in ONLYOFFICE.'],
        ['Read','Select Outline!A2:E9. Have the assistant read the eight rows. Use columns A, B and E for shot, start and camera move.'],
        ['Frame','On Take, select F2 and park the mouse there. Keep the empty range A2:C9 visible. Start recording.'],
        ['Prompt',prompt],['Capture','Request one write_text call targeting Take!A2:C9. Record the real edit, then cut to C6 and C7 for the two zooms.'],
        ['Check','F2 still says Rolling. The coral band stays on row 6. Stop sharing when capture ends.'],
        ['End card',repo]]}
  ]};
}

async function outline(call) {
  const name=sheetName;
  const created=await call('create_file',{name,content:sheets()});
  await call('edit_file',{name,revision:created.revision,operations:[
    {op:'set_cells',sheet:'Outline',address:'E6',rows:[[brief[4][2]]]},
    {op:'set_hyperlink',sheet:'Setup',address:'B8',url:'https://'+repo}
  ]});
  const info=await call('verify_file',{name,includeContent:true});
  const {sheets:tabs}=info.content;
  assert.equal(info.links,1);assert.equal(info.sheets,3);
  assert.equal(tabs[1].rows[1][5],'Rolling');
  assert.ok(tabs[1].rows.slice(1).every(r=>r.slice(0,3).every(v=>v===null)));
  const shots=tabs[0].rows.slice(1).map(([i,start,end,length,move,action,sound])=>
    ({i,start,end,length,move,action,sound,win:stamp(start)+'–'+stamp(end),beat:brief[i-1][0]}));
  assert.equal(shots[4].start,15);assert.equal(shots[4].move,'Zoom into shot five');
  assert.equal(shots.reduce((sum,s)=>sum+s.length,0),30);
  return shots;
}

async function voice(call,shots) {
  const name=scriptName;
  const paragraphs=[line(brand+' voiceover','title'),line('Zoom into shot five     /     30 seconds     /     One voice'),
    {text:'Speak to a friend. Read the quote in shot five exactly as written. Let the second zoom get the laugh.',italic:true}];
  for(const s of shots){
    paragraphs.push({text:two(s.i)+'     '+s.win+'     '+s.beat,bold:true},s.i===5?'Read the camera cue.':brief[s.i-1][3]);
  }
  paragraphs.push({text:'Performance notes',bold:true},
    'Pause after “Hang on.” Read shot five deadpan. Smile on “Who’s directing this thing?” Let the last word land before the music ends.',
    {text:'Keep the GitHub address on screen. Do not read it aloud.',italic:true});
  const styled=paragraphs.map((item,i)=>{
    const p=typeof item==='string'?{text:item}:item;
    if(i===0)return {...p,spacingAfterPt:6,keepNext:true};
    if(p.bold)return {...p,fontSize:11,spacingBeforePt:8,spacingAfterPt:2,keepNext:true};
    return {...p,fontSize:p.italic?11:13,spacingAfterPt:5};
  });
  const doc=await call('create_file',{name,content:{paragraphs:styled}});
  await call('edit_file',{name,revision:doc.revision,operations:[
    {op:'update_paragraph',index:13,paragraph:'“'+shots[4].move+'.”'}]});
  const proof=await call('verify_file',{name,includeContent:true});
  const saved=proof.content.paragraphs;
  assert.equal(proof.paragraphs,saved.length);
  for(const s of shots){
    s.vo=saved[4+(s.i-1)*2].text;
    assert.equal(s.vo,brief[s.i-1][3]);
  }
}

// These are editable diagram shapes rather than screenshots. Their positions
// are also used for the matching PPTX boxes so that a flip preserves framing.
function frame(s,shots) {
  const shapes=[];
  function box(id,x,y,width,height,text,fontSize,color,fill,bold=true,align='left'){
    shapes.push({id,kind:'text',x,y,width,height,text,fontSize,color,fill,bold,align});
  }
  const block=(id,x,y,width,height,fill)=>shapes.push({id,kind:'text',x,y,width,height,fill});
  const studio=[1,3,4,6,7,8].includes(s.i);
  const film=i=>shots[i-1];
  block('Canvas',0,0,1280,720,studio?navy:s.i===5?peach:paper);
  if(s.i===1){
    box('Product',139,63,870,60,brand,26,paper);
    box('Opening',65,190,930,152,'This ad needs',78,paper);
    box('Payoff',65,324,900,158,'a shot list',86,coral);
    box('Counter',928,200,289,215,'30',123,navy,coral,true,'center');
    box('Unit',928,419,289,70,'SECONDS',22,navy,paper,true,'center');
    box('Byline',68,589,980,56,'An open-source MCP plugin for ONLYOFFICE',23,blue,undefined,false);
  }
  if(s.i===2){
    box('Pairing',66,125,578,110,'Pair once',62,navy);
    box('Sharing',66,241,600,103,'Share one',56,red);
    box('File',66,338,630,105,'workbook',56,red);
    box('Context',68,532,598,114,'I choose what my assistant can edit.',26,gray,undefined,false);
    block('Panel',707,90,494,532,sky);
    block('Sidebar title',707,90,494,126,navy);
    box('App',793,124,399,62,brand,23,paper);
    box('Setting',742,257,405,54,'File sharing',20,gray,undefined,false);
    box('Mode',740,309,407,78,'Manual',35,navy);
    box('Workbook',740,394,421,57,sheetName,21,navy,undefined,false);
    box('Share',744,485,418,77,'Share this file',23,paper,red,true,'center');
  }
  if([3,4,7].includes(s.i)){
    const empty=s.i===3;
    const title=empty?prompt:s.i===4?'All eight shots in one edit':'My cursor is still on F2';
    box('Headline',52,36,1190,86,title,empty?27:39,paper);
    const xs=[64,184,342], widths=[118,156,491];
    ['Shot','Start (s)','Camera move'].forEach((v,j)=>box('Column '+j,xs[j],158,widths[j],51,v,18,navy,blue,true,'center'));
    shots.forEach((shot,i)=>{
      const row=i+2,y=211+i*54,marked=i===4;
      const values=[String(shot.i),String(shot.start),shot.move];
      xs.forEach((x,j)=>box('R'+row+'C'+(j+1),x,y,widths[j],52,empty?'':values[j],
          18,marked?red:navy,marked?peach:i%2?sky:paper,marked,'center'));
    });
    box('Note column',888,158,324,51,'Director’s note',18,navy,blue,true,'center');
    block('Selection',888,211,324,56,mint);
    box('F2',892,215,316,48,'Rolling',19,navy,paper,true,'center');
    shapes.push({id:'Stationary mouse',kind:'cursor',x:1141,y:239,width:36,height:48,fill:coral,stroke:paper});
    box('Reference',889,286,324,75,'F2',37,mint,undefined,true,'center');
    box('Caption',889,376,324,112,empty?'Watch this cell':s.i===4?'Look at shot five':'Same formatting',23,paper,undefined,true,'center');
    box('Range',889,574,324,61,'Take!A2:C9',20,blue,undefined,false,'center');
  }
  if(s.i===5){
    box('Coordinate',68,77,1115,62,'TAKE     /     CELL C6     /     00:15',20,red);
    box('Shot number',68,204,244,235,'05',88,paper,red,true,'center');
    box('Direction',355,189,866,266,'Zoom into shot five',62,navy);
    box('Quiet',68,579,1100,67,'Camera move',22,red,undefined,false);
  }
  if(s.i===6){
    box('Coordinate',65,66,1120,62,'TAKE     /     CELL C7     /     00:18',21,blue);
    box('Direction',52,185,1180,311,film(6).move,138,coral);
    box('Counter',65,581,1110,65,'Shot 06',25,paper,undefined,false);
  }
  if(s.i===8){
    box('Brand',69,193,1154,151,brand,71,paper);
    box('Action',71,354,1125,85,'Get the free plugin on GitHub',37,coral);
    box('Destination',73,462,1152,72,repo,28,paper,undefined,false);
    box('License',72,611,1142,47,'FamousAspect, LLC     /     MIT license',16,blue,undefined,false);
  }
  return {name:two(s.i)+' '+s.beat,shapes};
}

async function makeSpot(call) {
  const shots=await outline(call);
  await voice(call,shots);
  console.log('Sheet and recording script agree:',shots.length,'shots.');
  const pages=shots.map(s=>frame(s,shots));
  const draft=await call('create_file',{name:drawingName,content:{pages:pages.slice(0,-1)}});
  await call('edit_file',{name:drawingName,revision:draft.revision,operations:[
    {op:'add_page',page:pages.at(-1)},{op:'update_shape',index:5,id:'Direction',shape:{text:shots[4].move}}
  ]});
  const board=await call('read_file',{name:drawingName,view:'drawing'});
  assert.equal(board.drawing.truncated,false);
  assert.deepEqual(board.drawing.pages.map(p=>p.name),pages.map(p=>p.name));
  assert.ok(board.drawing.pages[4].labels.includes(shots[4].move));
  const deck=await call('export_file',{name:drawingName,revision:board.revision,as:deckName});
  const images={1:[73,63,56],2:[731,126,54],8:[81,76,78]};
  await call('edit_file',{name:deckName,revision:deck.revision,operations:shots.map(s=>{
    const [x,y,size]=images[s.i]??[];
    const logo=size?{images:[{x,y,width:size,height:size,png:'clippendence-day'}]}:{};
    return {op:'update_slide',index:s.i,slide:{
      durationSeconds:s.length,transition:'cut',...logo,
      notes:[s.win+'     '+s.beat,'','Voiceover',s.vo,'','Action',s.action,'','Sound',s.sound,'',
        'Source',repo+'#readme'].join('\n')
    }};
  })});
  const {notes}=await call('read_file',{name:deckName,view:'notes'});
  assert.equal(notes.length,shots.length);
  assert.ok(notes.every((note,i)=>note.includes(shots[i].vo)));
  for(const as of [showName,proofName])await call('export_file',{name:deckName,as});
  for(const name of [deckName,showName]){
    const check=await call('verify_file',{name});
    assert.equal(check.slides,8);
    assert.equal(check.notes,8);
    assert.deepEqual(check.durationsMs,shots.map(s=>s.length*1000));
  }
  const pdf=await call('verify_file',{name:proofName});
  assert.equal(pdf.pages,8);
  console.log('Eight editable Visio pages, timed slides with notes, slideshow and PDF verified.');
  return [sheetName,scriptName,drawingName,deckName,showName,proofName];
}

export {makeSpot, sheetName, scriptName, drawingName, deckName, showName, proofName};
