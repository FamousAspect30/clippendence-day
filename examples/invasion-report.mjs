import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { improvements, names, frame, cut } from './invasion.mjs';

export const reports=['07 Production notes.docx','08 Twenty cuts.xlsx'];
const round=n=>Math.round(n*10)/10;
const sec=n=>(n/1000).toFixed(2);
const bytes=o=>o.input+o.output;
const savings=(x,y)=>round(100*(1-y/x));
const median=nums=>{const a=nums.slice().sort((x,y)=>x-y);return (a[9]+a[10])/2};
const number=n=>n.toLocaleString('en-US');

function tab(name,widths,rows,height=29,style=()=>({})){
  return {name,widths,rows,wrap:true,rowStyles:rows.map((row,i)=>({
    row:i+1,fontSize:11,verticalAlign:'center',bold:i===0,height:i?height:33,
    fill:i===0?'#090B10':i%2?'#F2F4F7':'#FFFFFF',color:i===0?'#FFFFFF':'#101826',...(i?style(i,row):{})
  }))};
}
const key={bold:true,fill:'#BDFF88'};
const warm={fill:'#FFEADB',color:'#873814'};
function validate(before,after){
  assert.equal(before.pairId,after.pairId);
  assert.notEqual(before.home,after.home);
  assert.deepEqual(before.previewHashes,after.previewHashes);
  assert.equal(after.changedPreviewIndices.length,0);
  for(const r of [before,after]){
    assert.deepEqual(r.formatCounts,{written:48,refused:32,converted:1});
    assert.equal(r.rendered,34);
    assert.equal(r.rejected,32);
    assert.equal(r.checks[names[5]].pages,10);
    assert.equal(r.checks[names[1]].printedPages,1);
    assert.deepEqual(r.checks[names[4]].durationsMs,cut(r.round).map(s=>s.duration*1000));
  }
}

export async function makeReports(call,log,testCount){
  const records=(await readFile(log,'utf8')).trim().split(/\r?\n/).map(line=>JSON.parse(line));
  const pairs=improvements.map((_,i)=>{
    const after=records.findLast(x=>x.round===i+1&&x.optimized&&x.changedPreviewIndices?.length===0);
    assert.ok(after,'Missing completed pair '+(i+1));
    const before=records.findLast(x=>x.pairId===after.pairId&&!x.optimized);
    validate(before,after);
    return [before,after];
  });
  assert.equal(new Set(pairs.flat().map(x=>x.home)).size,40);
  assert.equal(new Set(pairs.map(([x])=>x.fingerprints[names[3]])).size,20);
  const [x,y]=pairs.at(-1);
  const faster=pairs.filter(([a,b])=>b.ms<a.ms).length;
  const shapes=cut(20).reduce((num,s)=>num+frame(s,20).shapes.length,0);
  const typical=median(pairs.map(([a,b])=>100*(1-b.ms/a.ms)));
  const traffic=number(bytes(x))+' to '+number(bytes(y))+' bytes';
  const comparison=sec(x.ms)+' s to '+sec(y.ms)+' s';
  const change=savings(x.ms,y.ms)+'% less elapsed time';
  const preview=sec(x.phases.preview)+' s to '+sec(y.phases.preview)+' s';
  const controls=[
    ['Measurement','Free yourself from Microsoft     /     Clippendence Day 0.6.1'],
    ['Final comparison',comparison+'     /     '+change],
    ['Tool traffic',x.calls+' to '+y.calls+' calls     /     '+traffic],
    ['Across 20 cuts',faster+' faster, '+(20-faster)+' slower or tied. Median paired reduction of '+round(typical)+'%.'],
    ['Method','Two new profiles per cut. Both built the same revised story and checked the same formats. Each control ran the original schedule. Each candidate included all changes through that round.'],
    ['Image parity','All 680 paired images matched by SHA-256. Every cut had a distinct deck. Visual and comedy judgments remain editorial.'],
    ['Reading the tabs','Compare gives elapsed time for each pair. Creative lists the revision. Code shows the newly enabled optimization. Traffic and Phases contain the detailed measurements.'],
    ['Clock','The driver starts before connecting and stops after disconnecting. Concurrent phases overlap. Do not add them together.'],
    ['Scope','Each arm built the six primary files, checked 34 renders, tested 48 outputs, refused 32 unsupported output requests and converted one ODT to DOCX.'],
    ['Exclusions','The benchmark excludes builds, manual review, the two reports, desktop launch, cleanup and video rendering.'],
    ['Bytes','UTF-8 JSON for tool parameters, including the tool name, and SDK replies. Framing and handshakes are excluded.'],
    ['Interpretation','These are measured times on one Windows workstation. The demo invoice is fictional. The price of the plugin is separate from model or hosting costs.']
  ];
  const timing=[['Cut','Control ms','Optimized ms','Saved ms','Saved %','Result','Matches'],
    ...pairs.map(([a,b])=>[a.round,a.ms,b.ms,round(a.ms-b.ms),savings(a.ms,b.ms),b.ms<a.ms?'Faster':'Slower',34])];
  const trafficRows=[['Cut','Calls before','Calls after','Sent B before','Sent B after','Reply B before','Reply B after','Total B before','Total B after'],
    ...pairs.map(([a,b])=>[a.round,a.calls,b.calls,a.input,b.input,a.output,b.output,bytes(a),bytes(b)])];
  const phases=[['Cut','Version','Total ms','Create ms','Verify ms','Preview ms','Sweep ms','Renders','Refusals'],
    ...pairs.flat().map(t=>[t.round,t.optimized?'Optimized':'Control',t.ms,t.phases.produce,t.phases.verify,t.phases.preview,t.phases.sweep,t.rendered,t.rejected])];
  const table=[
    tab('Summary',[24,83],controls,52,i=>i<4?key:{}),
    tab('Compare',[9,17,18,16,14,15,12],timing,29,(i,row)=>i===20?key:row[3]<0?warm:{}),
    tab('Creative',[8,32,66],[['Cut','Intent','What changed on screen'],...improvements.map(([a,b],i)=>[i+1,a,b])],42),
    tab('Code',[9,72,18],[['Cut','New optimization','Preview calls'],...improvements.map((x,i)=>[i+1,x[2],pairs[i][1].previewHashes?pairs[i][1].tools.preview_file.count:null])],34),
    tab('Traffic',[9,14,14,16,16,16,16,17,17],trafficRows),
    tab('Phases',[8,16,12,14,14,14,14,12,12],phases,23,(i)=>i%2?{}:{fill:'#E6F4E0'}),
    tab('Evidence',[8,33,39,19],[['Cut','Pair ID','Deck render fingerprint','Image matches'],...pairs.map(([a,b])=>[a.round,a.pairId,b.fingerprints[names[3]],34])],56)
  ];
  const paragraphs=[];
  function title(text){paragraphs.push({text,style:'title',fontSize:21,pageBreakBefore:paragraphs.length>0,spacingAfterPt:8})}
  function body(text){paragraphs.push({text,fontSize:12,spacingAfterPt:6})}
  function h(text){paragraphs.push({text,style:'heading1',fontSize:15,spacingBeforePt:10,spacingAfterPt:4,keepNext:true})}
  function sub(text){paragraphs.push({text,fontSize:12,italic:true,spacingAfterPt:10})}
  title('Free yourself from Microsoft.');
  sub('Clippendence Day    /    FamousAspect, LLC    /    48 seconds    /    13 December 2026');
  body('A visitor from space arrives in peace and bills annually. It takes a spreadsheet to find out what the invasion actually cost. The expense report is the product demonstration.');
  h('How to watch');
  body('Start with 05 Free yourself.ppsx for a silent timed rehearsal. Use 04 Free yourself.pptx for the editable master. Its ten speaker notes carry the voice, movement and sound direction. The ten-page PDF is the review copy.');
  body('The motion film follows the same 48-second timeline. The opening transmission is calm and formal. When the speaker says “We bill annually,” the music cuts out for one small printer sound.');
  h('How the joke works');
  body('The three July dates recall Independence Day. A saucer gives way to an ordinary clip. “Clippy, we need space” sends it into orbit. When the visitor asks for the leader, the answer belongs to the viewer.');
  body('The laptop that saved the world in ’96 now does expenses. Two entries show the same invoice number. Each is $1,996. Let the viewer catch the duplicate before the narrator says, “We only ordered one mothership.”');
  h('How to reproduce the demo');
  body('The flight plan contains a cue sheet, the fictional invoice and the direction for the shoot. Work on a copy. Compare the IDs, clear the extra rental and change the displayed total from $3,992 to $1,996. Keep the original cell formatting.');
  body('The invoice illustrates an error. It is separate from the actual offer. The open-source plugin costs $0. Models, hosting and other software can carry their own charges.');
  title('From a cell to a screening copy');
  sub('The MCP server created all eight supporting files. The film has a separate rendering pass.');
  h('One timeline, six production files');
  body('The driver reads the saved workbook and uses its times for the one-page recording script. It reads the lines back, creates ten editable Visio pages and transfers them to the presentation. The final drawing contains '+shapes+' native shapes. The slides carry the script in their notes.');
  body('The test checks saved slide durations against the cue sheet. It counts the printed script and diagram pages, checks the ten-page PDF and renders 34 images. The package timings describe automatic advances. Individual players may handle them differently.');
  h('New in the local build');
  body('Visio-to-slide export now carries ellipses, lines, arrows, outlines, stroke widths and named typefaces. Connectors retain their direction. The desktop Visio preview can substitute its default face. PowerPoint and the review PDF use the requested face.');
  body('create_file and export_file accept optional operations. A drawing can become a presentation with timing and notes in one save. A bad edit leaves no partial copy. The source drawing stays intact.');
  body('Batch previews, compact label and note reads, and concurrent checks avoid repeated work. Linking the files through MCP keeps the editing sequence independent of a particular agent or harness.');
  h('Coverage and boundaries');
  body(testCount+' automated tests passed. Each trial checked 37 native and 11 converter-backed outputs with a fresh connection. It also checked 32 expected refusals for input-only formats and a separate ODT-to-DOCX import. The test did not open every format in the desktop editor.');
  body('The workbook records the creative revisions and their paired results. These notes and the workbook are the last two documents in the production set.');
  title('The twenty-cut test');
  sub('One control and one optimized run per revision    /    40 fresh profiles');
  h('The last pair');
  body('Time to build and check the final cut fell from '+comparison+', or '+change+'. The preview phase went from '+preview+'. The same 34 images appeared in both runs.');
  body('The final control made '+x.calls+' MCP calls. The optimized version made '+y.calls+'. The total request and response sizes went from '+traffic+'. The largest reductions came from moving only the required content across the connection and avoiding repeated rendering.');
  h('How to read the comparison');
  body('Each round started from an empty profile. Both arms used identical creative input. The control used the same straightforward sequence each time. The optimized arm accumulated the changes shown in the Code tab. Each row measures the total effect through that round.');
  body(faster+' of the 20 optimized runs were faster. The median paired reduction was '+round(typical)+'%. Small changes are sensitive to machine load. The benchmark measures the production process on this workstation, including its automated checks.');
  body('A separate check compared 680 pairs of PNG hashes across the 20 cuts. All matched. Each one of the 20 deck versions had a distinct render fingerprint. The hashes check that the optimizations preserved the pictures. They cannot measure how funny a line is.');
  h('What changed creatively');
  body('The first version introduced the visitor. Later cuts added the annual bill, the breakup, the laptop callback, the duplicated rental and a new job for the clip. The final edit leaves four seconds for the project address.');
  body('The Creative tab details every revision. The Phases tab records elapsed time in milliseconds. Several phases overlap. Builds, film rendering, manual inspection and reporting sit outside the timer.');
  for(const [name,content] of [[reports[0],{paragraphs}],[reports[1],{sheets:table}]]){
    await call('create_file',{name,content});
    const verified=await call('verify_file',{name,includeContent:true,render:name===reports[0]});
    assert.deepEqual(verified.content,content);
    console.log(name,verified.printedPages??verified.sheets,verified.bytes);
  }
  console.log({faster,shapes,change,comparison,preview,traffic,typical});
}
