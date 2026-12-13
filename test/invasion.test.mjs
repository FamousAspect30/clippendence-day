import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cut,frame,improvements} from '../examples/invasion.mjs';
import {diagram} from '../authoring/diagram.mjs';
import {startServer} from './support.mjs';

test('every creative cut changes the board without changing the 48 second delivery',()=>{
  const seen=new Set();
  assert.equal(improvements.length,20);
  for(let round=1;round<=20;round++){
    const clips=cut(round);
    assert.equal(clips.length,10);
    assert.equal(clips.reduce((t,c)=>t+c.duration,0),48);
    const result=diagram.schema.parse({pages:clips.map(clip=>frame(clip,round))});
    const key=JSON.stringify(result);
    assert.ok(!seen.has(key));
    seen.add(key);
    if(round===20){
      assert.match(key,/Clippy now works in aerospace/);
      assert.match(key,/1,996/);
      assert.match(key,/Free yourself from Microsoft/);
    }
  }
});

test('atomic create and export preserve the source and leave no draft after errors',async t=>{
  const c=await startServer(t);
  const name='Signal.vsdx';
  const page={name:'First contact',shapes:[{kind:'ellipse',id:'craft',x:80,y:240,width:1050,height:120,stroke:'#102030',strokeWidth:3}]};
  const original=await c.value('create_file',{name,content:{pages:[page]},
    operations:[{op:'add_page',page:{name:'Orbit',shapes:[]}}]});
  const source={name,revision:original.revision,as:'Rendered.pptx'};
  const notes={op:'update_slide',index:1,slide:{notes:'First contact',durationSeconds:4}};
  for(const op of [{...notes,index:6},{op:'delete_page',index:1}]){
    const result=await c.call('export_file',{...source,operations:[notes,op]});
    assert.ok(result.isError);
  }
  const failure=await c.call('create_file',{name:'Invalid.docx',operations:[{op:'delete_paragraph',index:1}]});
  assert.ok(failure.isError);
  assert.equal((await c.value('list_files')).files.length,1);
  const result=await c.value('export_file',{...source,operations:[notes]});
  assert.deepEqual((await c.value('read_file',{name:result.name,view:'notes'})).notes,['First contact','']);
  assert.equal((await c.value('read_file',{name})).revision,original.revision);
  assert.deepEqual((await c.value('verify_file',{name:result.name})).durationsMs,[4000,null]);
});
