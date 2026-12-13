import assert from 'node:assert/strict';
import {frame, revisions} from './anthem-frames.mjs';
export {frame};
export const names=['01 Call sheet.xlsx','02 The address.docx','03 A place for everyone.vsdx','04 The Work Is Ours.pptx','05 The Work Is Ours.ppsx','06 Screening copy.pdf'];
const url='https://www.onlyoffice.com/desktop';
const sources=[url,'https://www.microsoft.com/en-us/microsoft-365/p/microsoft-365-personal/cfq7ttc0k5bf','https://www.adobe.com/acrobat/plans.html','https://www.onlyoffice.com/home-use'];
const changes=["Count actual PDF pages in one request.","Save the outline and link in one transaction.","Prefetch the ten Visio frames.","Read the outline with its structural check.","Prefetch the ten presentation frames.","Apply the closing script line on first save.","Use two complete ten-frame reports.","Read the recording script with its page check.","Overlap the two print checks.","Read just native drawing labels.","Preview two independent sources together.","Add the final Visio page in the first transaction.","Balance the preview queue.","Transfer the drawing and apply slide edits atomically.","Run the independent format checks concurrently.","Return just the ten notes from the deck.","Use a third preview worker on large hosts.","Export the show and PDF independently.","Overlap the final checks with preview work.","Check the two timed packages concurrently."];
export const improvements=revisions.map(([intent,change],i)=>[intent,change,changes[i]]);
const pad=x=>String(x).padStart(2,'0'), tc=t=>pad(Math.floor(t/60))+':'+pad(t%60);
const timeline=[[0,6],[6,11],[11,17],[17,23],[23,29],[29,35],[35,41],[41,49],[49,55],[55,60]];
const speech=["When that bell rings Monday morning, thirty children will come through those doors.","Tonight, we have twenty-seven desks.","To the teacher who wrote the first letter, you started this.","To the father who found desks at ninety dollars apiece, you gave us a plan.","To the student who stood here and spoke for all thirty, we heard you.","Tonight, we sign. And we decide where our money goes.","With ONLYOFFICE Desktop Editors, we can do that work for free.","If we replace both subscriptions, we can save nearly two hundred and eighty dollars a year.","That buys three desks. And leaves nine dollars and change for chalk.","On Monday, everyone gets a seat."];
const rough=['School starts on Monday morning. Thirty children are coming.','There are twenty-seven desks.','A teacher wrote to us about the classroom.','A parent found desks at a good price.','A student spoke to the whole town.','We can approve the plan tonight.','We can use ONLYOFFICE Desktop Editors for free.','Replacing two paid plans can save us money.','That is enough to buy the missing desks.','We can make room for everyone.'];
const direction=[
 ['First bell','Out of a dark sky, a school bell catches the first light. A single window glows.','One bell. Hold the silence until the voice arrives.'],
 ['Three short','Rise above a room of desks. Count to twenty-seven, then reveal three gaps.','Three soft knocks in the space after “desks.”'],
 ['The letter','Zoom into a letter to the neighbors. Trade Word for the ONLYOFFICE Document Editor.','Paper against wood. A piano answers the bell.'],
 ['The quote','A ruled line becomes a spreadsheet. Three desks at $90 each. The total lands on $270.','Begin the pulse. Three taps and a low string.'],
 ['The floor','Push through the budget cell into a presentation at the town meeting. Show the student’s title slide.','Open the register. A chord rises behind the voice.'],
 ['The vote','A looping pen stroke signs the approval in the PDF Editor. Pull back to the whole page.','Nib on paper. Hold a breath between sentences.'],
 ['The choice','Gather all four files on one desktop. Reveal ONLYOFFICE Desktop Editors and the zero price.','Open out into warm brass and strings.'],
 ['The arithmetic','Show both US renewal prices. Count the Office suite once. Settle on $279.87 if both plans go.','Two piano notes and a rising fifth. Let the total breathe.'],
 ['The change','Turn $270 into three desks. Turn the last $9.87 into a stick of chalk.','Three firm landings. One small chalk squeak.'],
 ['Monday','Fill the three gaps in morning light. Hold the download address through the final bell.','Resolve the opening bell over a held chord.']
];
export function cut(r){
  assert.ok(Number.isInteger(r)&&r>=1&&r<=20);
  return direction.map(([name,action,sound],i)=>{
    const [start,end]=timeline[i];
    const vo=r>=2*i+2?speech[i]:rough[i];
    return {i:i+1,start,duration:end-start,window:tc(start)+'–'+tc(end),name,action,sound,vo};
  });
}
const ink='#11203B',bone='#FFF9EB',white='#FFFFFF',sun='#FFCB78';
function sheet(name,widths,rows,h,highlights=[]){
  return {name,widths,rows,wrap:true,rowStyles:rows.map((_,i)=>({
    row:i+1,fontSize:i?11:12,verticalAlign:'center',bold:i===0||highlights.includes(i),
    height:i?h:34,fill:i===0?ink:highlights.includes(i)?sun:i%2?white:bone,color:i?ink:white
  }))};
}
function plan(shots){
  return {sheets:[
    sheet('Cues',[8,18,9,22,49,37],[['Shot','Time','Sec.','Beat','On screen','Sound'],
      ...shots.map(s=>[pad(s.i),s.window,s.duration,s.name,s.action,s.sound])],61,[8]),
    sheet('Budget',[32,17,13,18,55],[
      ['Annual fees','USD / unit','Units','USD total','Assumptions for one US volunteer'],
      ['Microsoft 365 Personal',99.99,1,99.99,'Regular annual renewal. Word, Excel and PowerPoint are in this one plan.'],
      ['Adobe Acrobat Standard',14.99,12,179.88,'Individual annual plan billed monthly. No introductory offer.'],
      ['ONLYOFFICE Desktop Editors',0,1,0,'Local editing only. No charge for the desktop software.'],
      ['Possible fees avoided',null,null,279.87,'Both plans replaced at renewal. Before tax and any new costs.'],
      ['Illustrative school budget',null,null,null,'The classroom is fictional. These are sample amounts, not market prices.'],
      ['Desks',90,3,270,'Thirty students minus twenty-seven desks leaves three spaces.'],
      ['Available for chalk',null,null,9.87,'The difference between the yearly fees and the three desks.'],
      ['Limits',null,null,null,'Review storage, cloud sharing, AI, e-signatures and other paid services separately. No Visio savings counted.']
    ],52,[4,7]),
    sheet('Sources',[28,88],[['The Work Is Ours','A 60-second independent spot for ONLYOFFICE Desktop Editors'],
      ['Concept','A town has twenty-seven desks for thirty students. One volunteer has a choice about two personal renewals.'],
      ['Performance','Address the room in a natural voice. Give each person a moment. Build to a public decision, then let the chalk be funny.'],
      ['Art direction','Move from deep blue to morning gold. Classroom lights, grid cells and the three missing desks carry the story.'],
      ['Verification','US prices checked 13 December 2026. One regular renewal and twelve monthly payments under an annual commitment.'],
      ['Distribution','Independent concept by FamousAspect, LLC. No vendor endorsement is implied.'],
      ['Download','ONLYOFFICE Desktop Editors'],
      ['US renewal','Microsoft 365 Personal'],
      ['US annual plan','Adobe Acrobat Standard'],
      ['Free desktop use','ONLYOFFICE for home']
    ],45)
  ]};
}
function script(shots){
  const paragraphs=[{text:'The Work Is Ours',style:'title',fontSize:21,spacingAfterPt:5},
    {text:'ONLYOFFICE Desktop Editors     /     60 seconds     /     Town meeting',fontSize:11,italic:true,spacingAfterPt:9}];
  for(const s of shots)paragraphs.push(
    {text:pad(s.i)+'     '+s.window+'     '+s.name,bold:true,fontSize:10,keepNext:true,spacingBeforePt:5,spacingAfterPt:1},
    {text:s.vo,fontSize:12,spacingAfterPt:3});
  paragraphs.push({text:'Performance',bold:true,fontSize:11,spacingBeforePt:8,spacingAfterPt:2},
    {text:'Start close to the microphone. Speak to the teacher, the parent and the student in turn. Let the last line belong to the whole room.',fontSize:11,italic:true});
  return {paragraphs};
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
  await commit(book,plan(shots,round),sources.map((url,i)=>({op:'set_hyperlink',sheet:'Sources',address:'B'+(i+7),url})),2);
  const {sheets}=await verifyAndRead(book,4);
  const cue=sheets[0].rows.slice(1);
  assert.equal(cue.length,10);
  assert.equal(cue.reduce((total,row)=>total+row[2],0),60);
  const costs=sheets[1].rows;
  const pennies=n=>Math.round(n*100);
  for (const j of [1,2,3,6])assert.equal(pennies(costs[j][3]),pennies(costs[j][1])*costs[j][2]);
  assert.equal(pennies(costs[4][3]),pennies(costs[1][3])+pennies(costs[2][3])-pennies(costs[3][3]));
  assert.equal(pennies(costs[7][3]),pennies(costs[4][3])-pennies(costs[6][3]));
  assert.deepEqual(sheets[2].links.map(link=>link.url),sources);
  for(const [i,s] of shots.entries())[,s.window,s.duration,s.name,s.action,s.sound]=cue[i];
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
  assert.ok(src.drawing.pages[9].labels.length>0);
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
