import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { platforms, renderGuide } from '../guide/render.mjs';

const template = await readFile(new URL('../guide/install.html', import.meta.url), 'utf8');
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
const guide = platform => renderGuide(template, platform, version, 'AA==');

function openGuide(platform, href) {
  const html = guide(platform);
  const fields = { path: {}, config: {}, copyPath: { hidden: true }, copyConfig: { hidden: true } };
  const document = { getElementById: id => fields[id], querySelectorAll: () => [] };
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  runInNewContext(script, { document, location: { href }, URL });
  return fields;
}

test('every installation guide is self-contained and contains only matching platform setup steps', () => {
  assert.deepEqual(platforms, ['Windows', 'macOS', 'Linux']);
  for (const platform of platforms) {
    const html = guide(platform);
    assert.ok(html.includes(platform + ' installation guide · Version ' + version));
    assert.ok(html.includes('data:image/png;base64,AA=='));
    assert.doesNotMatch(html, /{{|<(?:script|link)\s+(?:src|href)=/);
    const example = JSON.parse(html.match(/<pre id="config">([\s\S]*?)<\/pre>/)[1]);
    const config = example.mcpServers['clippendence-day'];
    assert.equal(config.command, 'node');
    assert.equal(config.args.length, 1);
    if (platform === 'Windows') {
      assert.match(config.args[0], /^C:\\/);
      assert.match(html, /Resolve-Path/);
    } else {
      assert.doesNotMatch(html, /Windows|PowerShell|LOCALAPPDATA|node\.exe|Resolve-Path/);
      assert.match(config.args[0], platform === 'macOS' ? /^\/Users\// : /^\/home\//);
      assert.ok(html.includes('node "$PWD/clippendence-day.mjs"'));
      assert.ok(html.includes('~/.clippendence-day'));
      assert.match(html, platform === 'macOS' ? /Applications/ : /DEB or RPM/);
    }
  }
  assert.throws(() => guide('unknown'), /Unknown guide platform/);
  assert.throws(() => renderGuide('{{INVALID}}', 'macOS'), /Missing guide field/);
});

for (const [platform, folder, expected] of [
  ['Windows', '/C:/Demo%20%26%20%23%20%E2%98%85', 'C:\\Demo & # ★\\'],
  ['macOS', '/Users/alex/Fran%C3%A7ois%20%2B%20Co.', '/Users/alex/François + Co./'],
  ['Linux', '/home/demo/%22demo%22%20%3Ctest%3E%25', '/home/demo/"demo" <test>%/']
]) {
  test(platform + ' path and JSON preserve spaces, Unicode and special characters as one argument', () => {
    const location = 'file://' + folder + '/INSTALL.html?ignored=1#server';
    const { path, config, copyPath, copyConfig } = openGuide(platform, location);
    assert.equal(path.textContent, expected + 'clippendence-day.mjs');
    assert.deepEqual(JSON.parse(config.textContent), {
      mcpServers: { 'clippendence-day': { command: 'node', args: [path.textContent] } }
    });
    assert.equal(copyPath.hidden, false);
    assert.equal(copyConfig.hidden, false);
  });
}

test('unusable, non-local or platform-mismatched URLs never enable configuration copying', () => {
  for (const platform of platforms) {
    const prefix = platform === 'Windows' ? 'file:///C:/' : 'file:///home/';
    for (const href of [
      'https://example.com/INSTALL.html', 'about:blank', 'file://network/share/INSTALL.html',
      'file:////server/share/INSTALL.html', prefix + 'invalid%FF/INSTALL.html',
      prefix + 'broken%/INSTALL.html', prefix + 'control%0A/INSTALL.html',
      prefix + 'hidden%2Fpath/INSTALL.html',
      platform === 'Windows' ? 'file:///home/user/INSTALL.html' : 'file:///C:/Tools/INSTALL.html'
    ]) {
      const fields = openGuide(platform, href);
      assert.equal(fields.copyPath.hidden, true, href);
      assert.equal(fields.copyConfig.hidden, true, href);
    }
  }
});
