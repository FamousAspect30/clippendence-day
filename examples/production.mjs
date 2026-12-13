import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { resolve, join } from 'node:path';
import { availableParallelism, tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
// A profiler can subscribe without changing the requests made by the normal driver.
export const measurements = [];
export let profile = false;
export function startProfiling() { profile = true; measurements.length = 0; }
const scratch = async () => mkdtemp(join(tmpdir(),'clippendence-run-'));
const connect = async (home, config = {}, clientName = 'clippendence-production-test') => {
  const staged = process.env.CLIPPENDENCE_TEST_SERVER || resolve('server.mjs');
  const client = new Client({name:clientName,version:'1'});
  const env = { ...Object.fromEntries(['LOCALAPPDATA','ProgramFiles','USERPROFILE','TEMP','TMP','SystemRoot',
    'CLIPPENDENCE_ALL_FONTS','CLIPPENDENCE_X2T','CLIPPENDENCE_EDITOR','XDG_DATA_HOME','TMPDIR',
    'DISPLAY','WAYLAND_DISPLAY','XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS','XAUTHORITY'].filter(k => process.env[k]).map(k => [k, process.env[k]])),
    ...(home ? {CLIPPENDENCE_HOME:home} : {}), ...config };
  const start = performance.now();
  await client.connect(new StdioClientTransport({command:process.execPath,args:[staged],env}));
  if (profile) measurements.push({name:'connect',ms:performance.now()-start,request:0,reply:0});
  const call = async (name,args = {}) => {
    const request = {name,arguments:args};
    const begin = performance.now();
    const r = await client.callTool(request);
    if (profile) measurements.push({ name, ms: performance.now()-begin,
      request: Buffer.byteLength(JSON.stringify(request)), reply: Buffer.byteLength(JSON.stringify(r)),
      ext: (args.as ?? args.name)?.split('.').at(-1), rejected: !!r.isError });
    if (r.isError) throw Error(name + ' ' + (args.name ?? '') + ' ' + r.content[0].text.slice(0,480));
    return r.content[0].type === 'image' ? r.content[0] : JSON.parse(r.content[0].text);
  };
  return {client,call};
};

import { makeSpot, sheetName, scriptName, drawingName, deckName, showName, proofName } from './spot.mjs';

// Each filename has its own sequential chain. Cap concurrent conversions
// to keep the workstation responsive while exercising independent outputs.
async function pooled(items, count, action) {
  const pending = items.values();
  const worker = async () => {
    for (const item of pending) await action(item);
  };
  const results = await Promise.allSettled(Array.from({length:count}, worker));
  const error = results.find(r => r.status === 'rejected');
  if (error) throw error.reason;
}

async function formats(call, home, cue = 'Zoom into shot five', verbose = true) {
  const {catalog} = await call('list_file_formats');
  const tested = [], inputOnly = [];
  let source;
  const origin = 'Clippendence Day';

  const samples = {
    word: [{paragraphs:[origin]}, {op:'add_paragraph',paragraph:cue}],
    cell: [{sheets:[{name:'Shots',rows:[['Shot','In','Camera move']]}]},
      {op:'set_cells',sheet:'Shots',address:'A2:C2',rows:[[5,15,cue]]}],
    slide: [{slides:[{title:origin}]},{op:'update_slide',index:1,slide:{body:cue,notes:'Read the cell.'}}],
    diagram: [{pages:[{name:'The instruction',shapes:[]}]},{op:'add_shape',index:1,
      shape:{kind:'text',id:'cue',x:50,y:240,width:1180,height:220,fontSize:60,text:cue}}]
  };
  samples.pdf = samples.word;
  const long=[], short=[];
  for(const [key,group] of Object.entries(catalog)) {
    const [content,operation]=samples[key];
    for(const ext of [...group.native,...group.converter]) {
      // Queue the expensive x2t families first so that a long conversion
      // cannot leave the other worker idle at the very end of a sweep.
      const queue = key==='pdf' || ext==='epub' ? long : short;
      queue.push(async () => {
        const name='Camera cue.'+ext;
        const created=await call('create_file',{name,content});
        const edited=await call('edit_file',{name,revision:created.revision,operations:[operation]});
        assert.notEqual(edited.revision,created.revision);
        const verified=await call('verify_file',{name,includeContent:true});
        assert.ok(verified.verified);
        assert.ok(JSON.stringify(verified.content).includes(cue));
        if(ext==='odt')source=edited.path;
      });
      tested.push(ext);
    }
    for(const ext of group.input) {
      await assert.rejects(call('create_file',{name:'Unsupported.'+ext}),/input format/);
      inputOnly.push(ext);
    }
  }
  await pooled([...long,...short],availableParallelism() >= 8 ? 3 : 2, run => run());
  const other=await connect(home,{CLIPPENDENCE_SOURCE:source});
  try {
    const copy=await other.call('open_source',{as:'Converted.docx'});
    assert.ok(copy.saved && !copy.managed && copy.bytes>1000);
    for(const ext of tested) {
      const r=await other.call('read_file',{name:'Camera cue.'+ext});
      assert.ok(JSON.stringify(r.content).includes(cue));
    }
  } finally {await other.client.close()}
  if (verbose) console.log('Format checks',tested.length,'written, changed, checked and reopened:',tested.join(' '));
  if (verbose) console.log('Input only',inputOnly.length,'creation refused:',inputOnly.join(' '),'ODT import produced DOCX');
  return { written: tested.length, refused: inputOnly.length, converted: 1 };
}

// All actual production actions, including render requests, use the MCP SDK.
// Only a fresh temporary profile is allocated by the harness. Keep it until
// the evaluator has inspected results, then discard that test directory.
async function campaign(home) {
  const {call,client}=await connect(home);
  let output;
  try {
    const original = await call('list_files');
    assert.ok(!original.files.some(f=>[sheetName,scriptName,drawingName,deckName,showName,proofName].includes(f.name)));
    output=await makeSpot(call);
    const previews=[[sheetName,3],[drawingName,8],[deckName,8],[scriptName,1]];
    await pooled(previews,2, async ([name,limit])=>{
      const pages=[];
      if(name===drawingName || name===deckName) {
        pages.push(...(await call('preview_file',{name,summary:true,all:true})).pages);
      } else {
        for(let index=1;index<=limit;index++) pages.push(await call('preview_file',{name,index,summary:true}));
      }
      assert.equal(pages.length,limit);
      assert.equal(new Set(pages.map(p=>p.sha256)).size,limit);
      for(const preview of pages){
        assert.ok(preview.width>0 && preview.height>0 && preview.bytes>375);
        assert.match(preview.sha256,/^[0-9a-f]{64}$/);
      }
      console.log('Previewed',name,limit);
    });
  } finally {await client.close()}
  const reopened=await connect(home);
  try {
    await pooled(output,2,async name=>{
      const render=name===scriptName || name===drawingName;
      const info=await reopened.call('verify_file',{name,render});
      assert.ok(info.verified);
      if(name===scriptName)assert.equal(info.printedPages,1);
      if(name===drawingName){
        assert.equal(info.pages,8);
        assert.equal(info.printedPages,8);
      }
      console.log('Saved',name,info.bytes,'bytes');
    });
  } finally {await reopened.client.close()}
}

async function sweep() {
  const tests=await scratch();
  console.log('Format profile',tests);
  const runner=await connect(tests);
  try{await formats(runner.call,tests)}finally{await runner.client.close()}
}

export async function runProduction(home, verifyFormats = true) {
  if (!verifyFormats) return campaign(home);
  // Fresh profiles have independent file stores. Keep the delivery path
  // sequential on the user's real profile and on smaller workstations.
  if (!home || availableParallelism() < 8) {
    await campaign(home);
    await sweep();
    return;
  }
  await pooled([()=>campaign(home),sweep],2,run=>run());
}

export {connect, scratch, formats, pooled};
