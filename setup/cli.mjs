import { createInterface } from 'node:readline/promises';
import { homedir } from 'node:os';
import { discoverOffice } from '../authoring/installation.mjs';
import { discoverClients, clientSnippet } from './clients.mjs';
import { installed, changeInstallation, locations, launch } from './install.mjs';
import { runDoctor } from './doctor.mjs';
import { releaseKey, checkUpdates } from './maintenance.mjs';

const {stdin, stdout} = process;
const [mode,...args]=process.argv.slice(2);
const source=import.meta.dirname;
const display = value => console.log(String(value).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,''));
const setting=flag=>{
  const i=args.indexOf(flag);
  if (i===-1) return;
  if (!args[i+1] || args[i+1].startsWith('--')) throw Error('Missing value for '+flag);
  return args[i+1];
};
async function doctor(demo) {
  const current=await installed();
  if (!current) throw Error('Run setup before checking the connection.');
  const flags=await runDoctor({...launch(locations().root,current.current),demo});
  display('Server and recovery check passed.\nEditor '+(flags.editorInstalled?'found':'missing')+
    '  ·  Converter '+(flags.converterInstalled?'found':'missing')+'  ·  Fonts '+(flags.fontsLocated?'found':'missing'));
  display(flags.formsVerified ? 'Fillable PDF check passed.' : 'Fillable PDF support was not reported.');
  if (flags.encoderInstalled === true) display('Optional FFmpeg executable found. Codecs were not tested.');
  else if (flags.encoderInstalled === false) display('Optional FFmpeg executable missing. For animation and video exports, set CLIPPENDENCE_FFMPEG to its absolute path.');
  else display('Media export support was not reported.');
  if (flags.practiceFile) display('Practice file  '+flags.practiceFile+
    '\nOpen Plugins → Background plugins → Clippendence Day. Pair once if prompted.\n'+
    'With the practice workbook connected, ask “Change Practice B2 to Ready.”');
}
async function install(action,options) {
  const result=await changeInstallation(source,action,options);
  if (result.installed) {
    display('Installed Clippendence Day '+result.installed.version+'. Restart your assistant and ONLYOFFICE.');
    if (!result.installed.clients.length) {
      display('For a custom MCP client, merge this entry into its settings.');
      display(clientSnippet('custom',launch(locations().root,result.installed.current)));
    }
  } else display('Removed setup-managed registrations and plugin. Documents, backups and private state are preserved.');
  for(const path of result.backups) display('Private settings backup  '+path);
  for(const path of result.warnings) display('Preserved directory  '+path);
}

async function wizard() {
  const ui=createInterface({input:stdin,output:stdout});
  const ask=async question=>(await ui.question(question+'  ')).trim();
  const yes=async question=>/^y(es)?$/i.test(await ask(question+' [y/N]'));
  try {
    display('\nClippendence Day   /   FamousAspect, LLC\n');
    const current=await installed();
    if(current){
      display('Installed version '+current.version+'\n1  Set up clients or upgrade\n2  Check installation and try a practice file\n3  Check and install a signed update\n4  Roll back\n5  Uninstall');
      const choice=await ask('Choose a number, or press Enter to exit.');
      if (choice==='2') return await doctor(await yes('Create and open a practice workbook?'));
      if (choice==='3') return display((await checkUpdates(false)).status);
      if (choice==='4'||choice==='5') {
        if (await yes('Pause sharing, forget this computer before removal, then close the editors and clients. '+(choice==='4'?'Restore the previous installation?':'Remove the plugin and managed registrations?')))
          await install(choice==='4'?'rollback':'uninstall',{});
        return;
      }
      if(choice!=='1') return;
    }
    const {desktop}=discoverOffice(process.platform,homedir(),process.env);
    display(desktop?'Found ONLYOFFICE Desktop Editors.':'Install ONLYOFFICE Desktop Editors before the first live edit.');
    display('Close the editors and clients before setup. Existing settings are backed up.\n'+
      'Remembered pairings automatically connect all open and future supported files. Clients can edit them, read any spreadsheet range including hidden cells and access managed files. Your model may receive their contents.');
    const clients=await discoverClients();
    clients.forEach((c,i)=>display((i+1)+'  '+c.name+(c.error?' (check configuration)':c.managed?' (connected)':c.configured?' (manual entry)':c.detected?' (detected)':'')));
    const answer=await ask('Enter client numbers separated by spaces, or press Enter to keep existing choices.');
    const ids=answer?answer.split(/[ ,]+/).map(s=>{
      const client=clients[Number(s)-1];
      if(!client || client.error || (client.configured&&!client.managed)) throw Error('Check the selection and existing manual settings first.');
      return client.id;
    }):[];
    const automatic=Boolean(releaseKey) && await yes('Allow signed updates from GitHub at most once per day?');
    if(!releaseKey) display('This build has no publisher key. Only manual upgrades are available.');
    if(!await yes('Install the plugin, server and selected connections?')) return;
    await install('install',{clients:ids,automatic});
    await doctor(Boolean(desktop) && await yes('Create and open a practice workbook?'));
  } finally {
    if(stdin.isTTY) await ask('Press Enter to close.').catch(()=>{});
    ui.close();
  }
}

async function main() {
  if(!mode) return wizard();
  if(mode==='list') {
    const clients=await discoverClients();
    for(const c of clients) display([c.id,c.name,c.detected?'detected':'unknown',c.managed?'managed':'',c.error||''].join('  '));
    return;
  }
  if(mode==='doctor') return doctor(args.includes('--demo'));
  if(mode==='check') return display((await checkUpdates(args.includes('--scheduled'))).status);
  if(mode==='uninstall'||mode==='rollback') return install(mode,{});
  if(mode==='install') {
    const expected=setting('--update') || setting('--manual-update');
    if(expected) return install('update',{expected,manual:args.includes('--manual-update')});
    if(args.includes('--auto')&&!releaseKey) throw Error('Automatic updates require a publisher key.');
    const customPath=setting('--custom');
    const clients=setting('--clients')?.split(',') || [];
    if(customPath) clients.push('custom');
    const approveCodexTools = args.includes('--approve-codex-tools') ? true :
      args.includes('--reset-codex-approvals') ? false : undefined;
    if (approveCodexTools !== undefined && !clients.includes('codex')) throw Error('Specify --clients codex for Codex approval settings.');
    if (args.includes('--approve-codex-tools') && args.includes('--reset-codex-approvals')) throw Error('Choose one approval setting.');
    return install('install',{clients,customPath,approveCodexTools,automatic:args.includes('--auto')?true:args.includes('--manual')?false:undefined});
  }
  throw Error('Use list, install [--clients ids] [--approve-codex-tools|--reset-codex-approvals] [--custom file.json] [--auto|--manual], doctor [--demo], check, rollback or uninstall.');
}
try { await main(); }
catch (error) { console.error('Clippendence Day setup stopped. '+error.message); process.exitCode=1; }
