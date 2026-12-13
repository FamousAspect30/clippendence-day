// Use a fresh MCP server profile and empty document directory for each trial.
// The profiler records timings and lengths only, never file contents.
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { appendFile } from 'node:fs/promises';
import { runProduction, scratch, startProfiling, measurements } from './production.mjs';

process.env.CLIPPENDENCE_TEST_SERVER ??= resolve('dist/clippendence-day.mjs');
const home = await scratch();
console.log('Trial profile',home);
// Nest the isolated format sweep and any converter scratch under the trial.
process.env.TEMP = process.env.TMP = process.env.TMPDIR = home;
startProfiling();
const t = performance.now();
await runProduction(home);
const elapsed = performance.now()-t;
const add = (k,list = measurements) => list.reduce((a,b)=>a+b[k],0);
const round = n => Math.round(n*10)/10;
const tools = Object.fromEntries([...new Set(measurements.map(x=>x.name))].map(name=>{
  const rows=measurements.filter(s=>s.name===name);
  return [name,{count:rows.length,ms:round(add('ms',rows)),input:add('request',rows),output:add('reply',rows)}];
}));
const record = { label:process.argv[2] ?? 'trial', home, ms:round(elapsed),
  calls:measurements.length-tools.connect.count, rejected:measurements.filter(s=>s.rejected).length,
  input:add('request'), output:add('reply'), tools };
if (process.env.CLIPPENDENCE_BENCH_LOG) {
  await appendFile(process.env.CLIPPENDENCE_BENCH_LOG,JSON.stringify({...record,measurements})+'\n');
}
console.log('Profile',JSON.stringify(record));
