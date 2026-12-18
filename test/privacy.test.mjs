import test from 'node:test';
import assert from 'node:assert/strict';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connectClient, serverPath, testEnvironment } from './support.mjs';

test('read-only server refuses writes before the editor or disk sees them', async t => {
  const {call,value} = await connectClient(t, new StdioClientTransport({
    command:process.execPath, args:[serverPath], env:{...await testEnvironment(), CLIPPENDENCE_READ_ONLY:'1'}
  }));
  for (const [name,args] of [
    ['create_file',{name:'Unwritten.docx',content:{paragraphs:['No write']}}],
    ['write_formula',{id:'unused',formula:'=1+2'}],
    ['write_text',{id:'unused',text:'never sent'}],
    ['sort_range',{id:'unused',column:'C',direction:'descending'}],
    ['insert_columns',{id:'unused',target:{sheet:'Data',column:2,count:1}}]
  ]) {
    const res = await call(name,args);
    assert.ok(res.isError);
    assert.match(res.content[0].text,/read-only/);
  }
  assert.deepEqual(await value('get_activity'),{readOnly:true,activity:[]});
  assert.deepEqual((await value('list_files')).files,[]);
});
