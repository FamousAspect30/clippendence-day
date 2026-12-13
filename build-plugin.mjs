import { mkdir, readFile, stat, writeFile, readdir } from 'node:fs/promises';
import { zipSync } from 'fflate';
import pkg from './package.json' with {type:'json'};
import config from './plugin/config.json' with {type:'json'};

if (pkg.version !== config.version) throw Error('Update the plugin and server versions together.');
const files = ['config.json', 'background.html', 'background.js', 'index.html', 'panel.css',
  'panel.js', 'panel-view.js', 'dispatch.js', 'link.js', 'editor.js', 'i18n.js', 'LICENSE.txt', 'CHANGELOG.md', 'privacy.html'];
const dir = new URL('./plugin/', import.meta.url);
for (const folder of ['resources','translations']) {
  for (const leaf of (await readdir(new URL(folder+'/',dir),{recursive:true})).sort()) {
    const name=folder+'/'+leaf.replaceAll('\\','/');
    if (/\.(png|json)$/.test(name)) files.push(name);
  }
}
const entries={};
const catalogs={};
for(const name of files) {
  const path = name==='LICENSE.txt'?new URL('./LICENSE',import.meta.url):
    name==='CHANGELOG.md'?new URL('./CHANGELOG.md',import.meta.url):new URL(name,dir);
  const [contents,info]=await Promise.all([readFile(path),stat(path)]);
  if (name.startsWith('translations/')) catalogs[name.slice(13,-5)]=JSON.parse(contents);
  entries[name]=[contents,{mtime:info.mtime}];
}
// No fetches on startup. The sidebar works offline, including file:// deployments.
entries['i18n.js'][0]=Buffer.concat([
  Buffer.from('window.clipVersion='+JSON.stringify(config.version)+';window.clipLocales='+JSON.stringify(catalogs)+';\n'),
  entries['i18n.js'][0]
]);
for (const path of config.variations[0].store.screenshots) {
  if (!entries[path]) throw Error('Missing marketplace screenshot '+path);
}
const out = new URL('./dist/', import.meta.url);
await mkdir(out,{recursive:true});
await writeFile(new URL('Clippendence-Day.plugin',out), zipSync(entries));
