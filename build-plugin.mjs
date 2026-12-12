import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { zipSync } from 'fflate';

const files = ['config.json', 'background.html', 'background.js', 'index.html', 'panel.css',
  'panel.js', 'link.js', 'editor.js', 'clip.png', 'clip@2x.png', 'LICENSE.txt'];
const entries = {};
for (const name of files) {
  const path = new URL(name === 'LICENSE.txt' ? 'LICENSE' : 'plugin/' + name, import.meta.url);
  const [contents, info] = await Promise.all([readFile(path), stat(path)]);
  // Keep the standalone plugin identical to the ZIP copy when tests rebuild it.
  entries[name] = [contents, { mtime: info.mtime }];
}
const out = new URL('./dist/', import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL('Clippendence-Day.plugin', out), zipSync(entries));
