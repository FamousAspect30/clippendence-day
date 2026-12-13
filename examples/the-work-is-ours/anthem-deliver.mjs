import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {resolve} from 'node:path';
import {runPromo} from './anthem-profile.mjs';
import {readPairs,makeReports,reports} from './anthem-report.mjs';
import {names,cut} from './anthem.mjs';
import {connect} from '../production.mjs';
const mode=process.argv[2];
assert.ok(['build','report','verify','open','show'].includes(mode),'Use build, report, verify, open or show.');
assert.ok(process.env.CLIPPENDENCE_DELIVERY,'Set CLIPPENDENCE_DELIVERY to a dedicated output folder.');
const workspace=resolve(process.env.CLIPPENDENCE_DELIVERY);
const log=resolve(process.env.CLIPPENDENCE_BENCH_LOG || 'dist/anthem-log.ndjson');
const testCount=Number(process.argv[3]);
if(mode==='build'||mode==='report'){
  assert.ok(Number.isSafeInteger(testCount)&&testCount>0,'Pass the number of tests that passed after the command.');
}
if(mode==='build'){
  const pairs=await readPairs(log);
  const result=await runPromo({round:20,optimized:true,workspace,sweep:false});
  assert.deepEqual(result.previewHashes,pairs.at(-1)[1].previewHashes);
  console.log('Verified final',result.outputs,result.rendered);
}
const {call,client}=await connect(undefined,{CLIPPENDENCE_WORKSPACE:workspace});
try{
  if(mode==='build'||mode==='report')await makeReports(call,log,testCount);
  const all=[...names,...reports];
  const inventory=async()=> (await call('list_files')).files;
  const files=await inventory();
  assert.deepEqual(files.map(x=>x.name).sort(),all.slice().sort());
  for(const name of all){
    const check=await call('verify_file',{name});
    console.log(name,check.verified,check.bytes);
    assert.equal(check.verified,true);
  }
  if(mode==='open'){
    for(const name of all){
      const item=files.find(x=>x.name===name);
      if(!item.editorEvidence){
        const result=await call('open_file',{name});
        console.log('Launched',name,result.launched);
        await delay(1750);
      }
    }
    await delay(5500);
    console.log((await inventory()).map(x=>[x.name,x.editorEvidence]));
  }
  if(mode==='show'){
    const document=await call('read_file',{name:names[1]});
    const script=cut(20);
    for(const [i,s] of script.entries())assert.equal(s.vo,document.content.paragraphs[3+i*2].text);
    const {notes}=await call('read_file',{name:names[3],view:'notes'});
    assert.ok(script.every((s,i)=>notes[i].includes(s.vo)));
    console.log('SCRIPT '+JSON.stringify(script));
  }
}finally{await client.close()}
