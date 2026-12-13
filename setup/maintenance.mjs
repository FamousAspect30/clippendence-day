import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { writeFile, unlink } from 'node:fs/promises';
import { runUpdate, layout, nativeTarget } from './update.mjs';
import { locations, installed } from './install.mjs';

export const releaseKey = typeof __RELEASE_KEY__ === 'string' ? __RELEASE_KEY__ : '';

export async function checkUpdates(scheduled, options = {}) {
  const record=await installed(options);
  if (!record) throw Error('Install first.');
  const {root}=locations(options);
  if (scheduled && !record.automatic) return {status:'disabled'};
  if (!releaseKey) return {status:'unconfigured'};
  const result = await runUpdate({
    enabled:true, version:record.version, publicKey:releaseKey, stagingDir:join(root,'updates'),
    async apply({directory}) {
      const args = [join(directory,'setup.mjs'),'install',scheduled?'--update':'--manual-update',record.current];
      const child=spawn(join(directory,layout(nativeTarget).runtime),args,{stdio:'ignore',windowsHide:true});
      const [code]=await once(child,'exit');
      if (code!==0) throw Error('Update stopped. Review installation and client settings.');
    }
  });
  return result;
}

// Never delay MCP initialization on a network request. Only the current,
// explicitly opted-in installation may enqueue a daily signed update check.
export async function scheduleCheck(directory, options = {}) {
  if (!releaseKey || process.env.CLIPPENDENCE_SKIP_UPDATE==='1') return;
  const {root}=locations(options);
  const record=await installed(options);
  if (!record?.automatic || join(root,record.current)!==directory) return;
  const day=Math.floor(Date.now()/86_400_000);
  if (!await claimDay(root,day)) return;
  const worker=spawn(process.execPath,[join(directory,'setup.mjs'),'check','--scheduled'],{
    detached:true,stdio:'ignore',windowsHide:true
  });
  worker.on('error',()=>{});
  worker.unref();
}

export async function claimDay(root,day) {
  const stamp=n=>join(root,'update-day-'+n);
  try { await writeFile(stamp(day),'',{flag:'wx',mode:0o600}); }
  catch (error) { if (error.code==='EEXIST') return false; throw error; }
  await unlink(stamp(day-1)).catch(()=>{});
  return true;
}
