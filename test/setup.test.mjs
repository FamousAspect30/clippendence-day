import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, lstat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { packageArchive } from '../setup/package.mjs';
import { layout, nativeTarget, targets } from '../setup/update.mjs';
import { locations, changeInstallation, installed, launch } from '../setup/install.mjs';
import { clientLocations, discoverClients } from '../setup/clients.mjs';

const native = (name,fn)=>test(name,{skip: !Object.hasOwn(targets,nativeTarget)},fn);
const guid='asc.{AC02867D-C632-43A8-B256-290E422212B3}';
async function fixture(t) {
  const home=await mkdtemp(join(tmpdir(),'clippendence-setup-test-'));
  t.after(()=>rm(home,{recursive:true,force:true,maxRetries:3}));
  const options={home,env:{},clients:['codex','cursor']};
  const paths=locations(options);
  const client=id=>clientLocations(options).find(c=>c.id===id).path;
  async function build(version) {
    const dir=join(home,version);
    const files=Object.fromEntries(layout(nativeTarget).files.map(name=>[name,Buffer.from('test '+name)]));
    files['Clippendence-Day.plugin']=zipSync({
      'config.json':Buffer.from(JSON.stringify({version,guid})),
      'index.html':Buffer.from('test'), 'background.html':Buffer.from('test'),
      'resources/light/icon.png':Buffer.from('test')});
    const pkg=unzipSync(packageArchive(nativeTarget,version,files));
    await mkdir(join(dir,'runtime'),{recursive:true});
    for(const [name,bytes] of Object.entries(pkg))await writeFile(join(dir,name),bytes);
    return dir;
  }
  return {options,paths,client,build};
}

test('plugin destinations use the three native user data folders',()=>{
  for(const [platform,home,pattern] of [
    ['win32','C:\\Users\\Tester',/AppData\\Local\\ONLYOFFICE\\DesktopEditors\\data\\sdkjs-plugins/],
    ['darwin','/Users/test',/Library\/Application Support\/asc.onlyoffice.ONLYOFFICE\/data\/sdkjs-plugins/],
    ['linux','/home/test',/\.local\/share\/onlyoffice\/desktopeditors\/data\/sdkjs-plugins/]
  ])assert.match(locations({home,platform}).plugin,pattern);
});

native('a fresh setup, update, rollback and uninstall leave unrelated client configuration intact',async t=>{
  const {options,paths,client,build}=await fixture(t);
  await mkdir(dirname(client('codex')),{recursive:true});
  const original='model="local"\n# keep me\n';
  await writeFile(client('codex'),original);
  const first=await build('0.8.0');
  const second=await build('0.9.0');
  const {installed:a}=await changeInstallation(first,'install',{...options,automatic:true});
  assert.equal((await discoverClients(options)).filter(c=>c.managed).length,2);
  assert.ok((await lstat(launch(paths.root,a.current).command)).isFile());
  const edit={...options,expected:a.current};
  await changeInstallation(second,'update',edit);
  assert.equal((await installed(options)).version,'0.9.0');
  await assert.rejects(changeInstallation(second,'update',edit),/changed/);
  await changeInstallation(second,'rollback',options);
  assert.equal((await installed(options)).automatic,false);
  assert.equal(JSON.parse(await readFile(join(paths.plugin,'config.json'))).version,'0.8.0');
  await changeInstallation(second,'uninstall',options);
  assert.equal(await installed(options),null);
  assert.equal(await readFile(client('codex'),'utf8'),original);
  assert.deepEqual(await readdir(paths.root),[]);
  await assert.rejects(lstat(paths.plugin),{code:'ENOENT'});
});

native('conflicting registration rolls back earlier changes, and a manual plugin is preserved',async t=>{
  const {options,paths,client,build}=await fixture(t);
  const src=await build('0.8.0');
  await mkdir(dirname(client('cursor')),{recursive:true});
  await writeFile(client('cursor'),'{"mcpServers":{"clippendence-day":{"command":"custom"}}}');
  await assert.rejects(changeInstallation(src,'install',options),/unmanaged/);
  await assert.rejects(lstat(client('codex')),{code:'ENOENT'});
  assert.equal(await installed(options),null);
  await mkdir(paths.plugin,{recursive:true});
  await writeFile(join(paths.plugin,'mine'),'keep');
  await assert.rejects(changeInstallation(src,'install',options),/manual/);
  assert.equal(await readFile(join(paths.plugin,'mine'),'utf8'),'keep');
});

native('updates preserve local changes and respect client removal',async t=>{
  const {options,paths,client,build}=await fixture(t);
  const src=await build('0.8.0');
  const {installed:a}=await changeInstallation(src,'install',{...options,automatic:true});
  await writeFile(join(paths.plugin,'custom'),'do not replace');
  await assert.rejects(changeInstallation(src,'uninstall',options),/changed/);
  await writeFile(client('codex'),'');
  await assert.rejects(changeInstallation(src,'update',{...options,expected:a.current}),/disconnected/);
  assert.equal(await readFile(join(paths.plugin,'custom'),'utf8'),'do not replace');
});

native('refuses a linked plugin parent before modifying a profile',async t=>{
  const {options,paths,build}=await fixture(t);
  const src=await build('0.8.0');
  await mkdir(dirname(dirname(paths.plugin)),{recursive:true});
  await symlink(options.home,dirname(paths.plugin),process.platform==='win32'?'junction':'dir');
  await assert.rejects(changeInstallation(src,'install',options),/link/);
  assert.equal(await installed(options),null);
});

test('only one concurrent client can schedule the daily update',async t=>{
  const {claimDay}=await import('../setup/maintenance.mjs');
  const {options}=await fixture(t);
  const claims=await Promise.all(Array.from({length:8},()=>claimDay(options.home,41)));
  assert.equal(claims.filter(Boolean).length,1);
  assert.equal(await claimDay(options.home,42),true);
  assert.deepEqual(await readdir(options.home),['update-day-42']);
});

native('reinstall never silently re-enables a manually disconnected client',async t=>{
  const {options,client,build}=await fixture(t);
  const src=await build('0.8.0');
  await changeInstallation(src,'install',options);
  await writeFile(client('codex'),'');
  await assert.rejects(changeInstallation(src,'install',{...options,clients:[]}),/disconnected/);
  assert.equal(await readFile(client('codex'),'utf8'),'');
});
