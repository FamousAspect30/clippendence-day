import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, posix, win32 } from 'node:path';
import { unzipSync } from 'fflate';
import { clientLocations, discoverClients, configureClient, removeClient, rollbackClient } from './clients.mjs';
import { layout, nativeTarget, sha256, verifyDistribution } from './update.mjs';

const guid = '{AC02867D-C632-43A8-B256-290E422212B3}';
const slot = /^v\d+\.\d+\.\d+-[A-Za-z0-9]{6}$/;
const fileOptions = { flag:'wx', mode:0o600, flush:true };
const info = path => lstat(path).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});

export function locations(options = {}) {
  const { home = homedir(), platform = process.platform } = options;
  const env = options.env ?? (options.home ? {} : process.env);
  const { join, isAbsolute } = platform === 'win32' ? win32 : posix;
  const base = platform === 'win32'
    ? (isAbsolute(env.LOCALAPPDATA || '') ? env.LOCALAPPDATA : join(home, 'AppData/Local'))
    : platform === 'darwin' ? join(home, 'Library/Application Support')
    : (isAbsolute(env.XDG_DATA_HOME || '') ? env.XDG_DATA_HOME : join(home, '.local/share'));
  const vendor = platform === 'win32' ? 'ONLYOFFICE/DesktopEditors'
    : platform === 'darwin' ? 'asc.onlyoffice.ONLYOFFICE' : 'onlyoffice/desktopeditors';
  const root = join(base, 'Clippendence Day', 'app');
  return {root, base, state:join(root,'active.json'), plugin:join(base,vendor,'data/sdkjs-plugins',guid)};
}

async function ensureFolder(path) {
  const stat = await info(path);
  if (stat) {
    if (!stat.isDirectory()) throw Error('Expected an ordinary directory at ' + path);
    return;
  }
  await ensureFolder(dirname(path));
  try { await mkdir(path,{ mode:0o700 }); }
  catch (error) { if (error.code !== 'EEXIST' || !(await lstat(path)).isDirectory()) throw error; }
}

async function checkParents(path, base) {
  for (let dir=path; ; dir=dirname(dir)) {
    const stat=await info(dir);
    if (stat && !stat.isDirectory()) throw Error('Refusing to install through a link at ' + dir);
    if (dir===base || dir===dirname(dir)) return;
  }
}

export async function installed(options = {}) {
  const paths = locations(options);
  await checkParents(paths.root,paths.base);
  const meta = await info(paths.state);
  if (!meta) return null;
  if (!meta.isFile() || meta.nlink !== 1 || meta.size > 16384) throw Error('Invalid setup record.');
  const row = JSON.parse(await readFile(paths.state,'utf8'));
  if (!slot.test(row.current) || (row.previous && !slot.test(row.previous)) ||
      !Array.isArray(row.clients) || row.clients.some(id => typeof id !== 'string') ||
      (row.customPath && !isAbsolute(row.customPath))) throw Error('Invalid installation state.');
  return row;
}

export function launch(root, name) {
  if (!slot.test(name)) throw Error('Invalid installation folder.');
  const directory = join(root,name);
  return { command:join(directory,layout(nativeTarget).runtime), args:[join(directory,'server-launch.mjs')] };
}

async function unpackPlugin(folder) {
  const entries = unzipSync(await readFile(join(folder,'Clippendence-Day.plugin')), {
    filter({name,originalSize}) {
      if (!/^[\w@.-]+(?:\/[\w@.-]+)*$/.test(name) ||
          name.split('/').some(part=>part.startsWith('.')) || originalSize>8388608) {
        throw Error('Invalid plugin archive member.');
      }
      return true;
    }
  });
  const config = JSON.parse(Buffer.from(entries['config.json']));
  if (config.guid !== 'asc.'+guid || !entries['index.html'] || !entries['background.html']) {
    throw Error('Invalid plugin identity.');
  }
  return entries;
}

// Refuse to replace someone else's manual install or a local customization.
async function matches(folder, files) {
  if (!(await info(folder))?.isDirectory()) return false;
  const expected = new Set(Object.keys(files));
  async function visit(prefix) {
    for (const item of await readdir(join(folder,prefix),{withFileTypes:true})) {
      const key = prefix+item.name;
      if (item.isDirectory()) {
        if (!Object.keys(files).some(name=>name.startsWith(key+'/')) || !await visit(key+'/')) return false;
      } else if (!item.isFile() || !expected.delete(key) ||
                 sha256(await readFile(join(folder,key))) !== files[key]) return false;
    }
    return true;
  }
  return await visit('') && !expected.size;
}

async function stage(source, root, release) {
  const dest = await mkdtemp(join(root,'v'+release.version+'-'));
  try {
    await mkdir(join(dest,'runtime'),{mode:0o700});
    const {runtime,launcher} = layout(nativeTarget);
    for (const name of [...Object.keys(release.files),'release.json']) {
      const executable = name===runtime || name===launcher;
      await writeFile(join(dest,name),await readFile(join(source,name)),{...fileOptions,mode:executable?0o700:0o600});
    }
    await verifyDistribution(dest);
    return dest;
  } catch (error) {
    await rm(dest,{recursive:true,force:true});
    throw error;
  }
}

async function retire(root, name) {
  if (!name || !slot.test(name)) return;
  const folder = join(root,name);
  const release=await verifyDistribution(folder);
  const hashes={...release.files,'release.json':sha256(await readFile(join(folder,'release.json')))};
  if (!await matches(folder,hashes)) throw Error('Preserved modified installation ' + folder);
  await rm(folder,{recursive:true,maxRetries:2});
}

export async function changeInstallation(source, action, options={}) {
  if (!['install','update','rollback','uninstall'].includes(action)) throw Error('Unknown setup action.');
  const paths = locations(options);
  const {root,plugin,state} = paths;
  await checkParents(root,paths.base);
  await checkParents(plugin,paths.base);
  await ensureFolder(root);
  const lock=join(root,'setup.lock');
  await writeFile(lock,String(process.pid),fileOptions);
  try { return await apply(source,action,options,paths); }
  finally { await unlink(lock); }
}

async function apply(source,action,options,{root,plugin,state}) {
  const before=await installed(options);
  const remove=action==='uninstall';
  const rollback=action==='rollback';
  if (!before && action!=='install') throw Error('No managed installation found.');
  if (rollback && !before.previous) throw Error('No earlier installation to restore.');
  if (action==='update' && ((!options.manual && !before.automatic) || before.current!==options.expected)) throw Error('Update settings changed.');
  const customPath=options.customPath || before?.customPath;
  if (before?.customPath && before.customPath!==customPath) throw Error('Remove the previous custom client first.');
  const clientOptions={...options,customPath};
  const clients = [...new Set([...(before?.clients||[]), ...(options.clients||[])])];
  const locationsById=new Map(clientLocations(clientOptions).map(row=>[row.id,row.path]));
  for (const id of clients) {
    if (!locationsById.has(id) || (before?.clientPaths[id] && before.clientPaths[id]!==locationsById.get(id))) {
      throw Error('Check the client profile path for '+id);
    }
  }
  if (before && !remove) {
    const profiles=await discoverClients(clientOptions);
    for (const id of clients) {
      if (action!=='update' && options.clients?.includes(id)) continue;
      if (!profiles.find(item=>item.id===id)?.managed) throw Error('Client was disconnected or modified. Review setup.');
    }
  }
  const present=await info(plugin);
  if (!present && action==='update') throw Error('Plugin has been removed. Automatic updates paused.');
  if (present) {
    if (!before) throw Error('An existing plugin is present. Remove the manual copy in Plugin Manager before installing.');
    const previous=join(root,before.current);
    await verifyDistribution(previous);
    const files = await unpackPlugin(previous);
    const hashes = Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,sha256(bytes)]));
    if (!await matches(plugin,hashes)) throw Error('Plugin files changed. Preserved the installed copy.');
  }
  const incoming=rollback?join(root,before.previous):source;
  const release=remove?null:await verifyDistribution(incoming);
  const transaction=randomUUID();
  const tempPlugin=plugin+'.new-'+transaction, priorPlugin=plugin+'.old-'+transaction;
  const changes=[];
  const tempState=state+'.'+transaction;
  let dest, moved=false, placed=false, prepared=false, row;
  try {
    if (!remove) {
      dest=rollback?incoming:await stage(incoming,root,release);
      const entries=await unpackPlugin(dest);
      if (JSON.parse(Buffer.from(entries['config.json'])).version!==release.version) throw Error('Plugin/server version mismatch.');
      await ensureFolder(dirname(plugin));
      await mkdir(tempPlugin,{mode:0o700});
      prepared=true;
      for (const [name,bytes] of Object.entries(entries)) {
        await ensureFolder(dirname(join(tempPlugin,name)));
        await writeFile(join(tempPlugin,name),bytes,fileOptions);
      }
      const current=dest.slice(root.length+1);
      row={current,previous:before?.current,version:release.version,clients,
        clientPaths:Object.fromEntries(clients.map(id=>[id,locationsById.get(id)])),
        automatic:!rollback && (options.automatic ?? before?.automatic ?? false),customPath};
      await writeFile(tempState,JSON.stringify(row),fileOptions);
    }
    for (const id of clients) {
      changes.push(remove?await removeClient(id,clientOptions):
        await configureClient(id,{...clientOptions,...launch(root,row.current)}));
    }
    if (present) { await rename(plugin,priorPlugin); moved=true; }
    if (!remove) { await rename(tempPlugin,plugin); placed=true; }
    if (remove) await unlink(state);
    else await rename(tempState,state);
  } catch (error) {
    const problems=[error];
    const undo=async fn=>{try{await fn();}catch(e){problems.push(e);}};
    if (placed) await undo(()=>rename(plugin,tempPlugin));
    if (moved) await undo(()=>rename(priorPlugin,plugin));
    for (const change of changes.reverse()) await undo(()=>rollbackClient(change));
    if (prepared) await undo(()=>rm(tempPlugin,{recursive:true,force:true}));
    if (dest && !rollback && problems.length===1) await undo(()=>retire(root,row?.current || dest.slice(root.length+1)));
    if (!remove) await undo(()=>rm(tempState,{force:true}));
    if (problems.length>1) throw new AggregateError(problems,'Setup stopped. Review backups and preserved files under '+root+' before retrying. '+error.message);
    throw error;
  }
  const warnings=[];
  if (moved) await rm(priorPlugin,{recursive:true,force:true}).catch(()=>warnings.push(priorPlugin));
  for (const old of [before?.current,before?.previous]) {
    if (old && old!==row?.current && old!==row?.previous) {
      await retire(root,old).catch(()=>warnings.push(join(root,old)));
    }
  }
  return {installed:row,backups:changes.map(c=>c.backup).filter(Boolean),warnings};
}
