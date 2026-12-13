import { readFile, writeFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { platforms, renderGuide } from './guide/render.mjs';
import './build-plugin.mjs';

const server = await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  entryPoints: ['server.mjs'],
  outfile: 'dist/clippendence-day.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Bundled CommonJS modules use require for built-in Node modules.
  banner: {
    js: "import { createRequire as createNodeRequire } from 'node:module';\nconst require = createNodeRequire(import.meta.url);"
  },
  // Use ws's portable implementation even if a native accelerator is installed locally.
  define: {
    'process.env.WS_NO_BUFFER_UTIL': 'true',
    'process.env.WS_NO_UTF_8_VALIDATE': 'true'
  },
  metafile: true,
  write: false
});
const [output] = Object.values(server.metafile.outputs);
for (const dependency of output.imports) {
  if (dependency.external && !isBuiltin(dependency.path)) {
    throw new Error('Unbundled server dependency: ' + dependency.path);
  }
}

// Keep third-party notices with the distributable even when it is copied by itself.
const packages = new Set();
for (const input of Object.keys(output.inputs)) {
  const match = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+\//);
  if (match) packages.add(match[0]);
}
const notices = await Promise.all([...packages].sort().map(async directory => {
  const root = new URL(directory, import.meta.url);
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  const heading = [pkg.name, pkg.version, pkg.license].join(' ');
  // The 3.1.0 tarball omits https://github.com/nodable/val-parsers/blob/main/LICENSE.
  const path = pkg.name === '@nodable/entities' && pkg.version === '3.1.0'
    ? new URL('third-party/nodable-entities.LICENSE', import.meta.url)
    : new URL(({ 'pdf-lib': 'LICENSE.md', '@pdf-lib/standard-fonts': 'LICENSE.md',
      tslib: 'LICENSE.txt' })[pkg.name] ?? 'LICENSE', root);
  let license = await readFile(path, 'utf8');
  if (pkg.name === '@pdf-lib/standard-fonts') {
    license += '\nOriginal afm code under the MIT license above. Copyright 2015–2018 Christopher Brown.\n';
  }
  if (pkg.name === 'pako') {
    // This dependency distributes the zlib notice with its sources.
    const source = await readFile(new URL('lib/zlib/deflate.js', root), 'utf8');
    const header = source.replaceAll('\r\n', '\n').match(/^\/\/ \(C\) 1995-[^]+?(?=\n\n)/m)?.[0];
    if (!header?.includes('This notice may not be removed')) throw Error('Missing zlib attribution.');
    license += '\nBundled zlib JavaScript port from pako, repackaged by esbuild.\n' + header + '\n';
  }
  return heading + '\nhttps://www.npmjs.com/package/' + pkg.name + '/v/' + pkg.version +
    '\n\n' + license.trim().replaceAll('\r\n', '\n');
}));
const [bundle] = server.outputFiles;
const projectLicense = await readFile(new URL('LICENSE', import.meta.url), 'utf8');
const thirdParty = 'Clippendence Day — third-party licenses\n\n' + notices.join('\n\n') + '\n';
const asComments = text => text.trimEnd().split(/\r?\n/).map(line => '// ' + line).join('\n');
const serverText = asComments(projectLicense) + '\n\n' + bundle.text + '\n' + asComments(thirdParty) + '\n';
const out = new URL('./dist/', import.meta.url);
const [template, icon, plugin, manifest] = await Promise.all([
  readFile(new URL('./guide/install.html', import.meta.url), 'utf8'),
  readFile(new URL('./plugin/resources/dark/icon@2x.png', import.meta.url), 'base64'),
  readFile(new URL('Clippendence-Day.plugin', out)),
  readFile(new URL('./package.json', import.meta.url), 'utf8')
]);
const { version } = JSON.parse(manifest);
const shared = {
  'LICENSE.txt': Buffer.from(projectLicense),
  'THIRD_PARTY_NOTICES.txt': Buffer.from(thirdParty),
  'Clippendence-Day.plugin': plugin,
  'clippendence-day.mjs': Buffer.from(serverText)
};
await writeFile(bundle.path, serverText);
await writeFile(new URL('LICENSE.txt', out), projectLicense);
await writeFile(new URL('THIRD_PARTY_NOTICES.txt', out), thirdParty);
for (const platform of platforms) {
  const guide = renderGuide(template, platform, version, icon);
  const archive = zipSync({ 'INSTALL.html': Buffer.from(guide), ...shared });
  const filename = platform === 'Windows' ? 'INSTALL.html' : 'INSTALL-' + platform + '.html';
  await writeFile(new URL(filename, out), guide);
  await writeFile(new URL('Clippendence-Day-' + platform + '.zip', out), archive);
}
console.log('Built the server, plugin, guides and ZIPs for ' + platforms.join(', ') + ' in dist/');
