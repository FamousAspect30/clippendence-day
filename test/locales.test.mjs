import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = file => readFileSync(new URL('../plugin/' + file, import.meta.url), 'utf8');
const languages = ['en', 'es', 'fr', 'de', 'pt', 'ja', 'zh'];
const catalogs = Object.fromEntries(languages.map(language =>
  [language, JSON.parse(source('translations/' + language + '.json'))]));
const script = new vm.Script(source('i18n.js'));
const params = text => (text.match(/\{[a-zA-Z]+\}/g) || []).sort();

test('all seven catalogs cover the same messages and preserve every named parameter', () => {
  const keys = Object.keys(catalogs.en).sort();
  assert.ok(keys.length > 150);
  for (const [lang, messages] of Object.entries(catalogs)) {
    assert.deepEqual(Object.keys(messages).sort(), keys, lang);
    for (const key of keys) {
      assert.equal(catalogs.en[key], key);
      assert.ok(messages[key].trim(), lang + ' ' + key);
      assert.deepEqual(params(messages[key]), params(key), lang + ' ' + key);
      if (key.includes('forget_device')) assert.match(messages[key], /forget_device/);
    }
  }
});

test('the source catalog covers the sidebar, localized attributes and editor errors', () => {
  const body = source('index.html').split(/<body\b[^>]*>/)[1].split('</body>')[0];
  const labels = body.replace(/<!--[\s\S]*?-->/g, '').split(/<[^>]+>/g);
  for (const [, text] of body.matchAll(/(?:placeholder|aria-label|title|alt)="([^"]+)"/g)) labels.push(text);
  for (const file of ['panel.js', 'panel-view.js', 'dispatch.js', 'link.js', 'editor.js']) {
    for (const [, text] of source(file).matchAll(/(?:\b(?:t|status|fail|disconnect|Error)\("|(?:error|message): ")([^"]+)"(?!\s*\+)/g)) {
      labels.push(text);
    }
  }
  const brands = new Set(['Clippendence Day', 'X', 'LinkedIn']);
  for (const label of labels) {
    const key = label.trim();
    if (!/[a-z]/i.test(key) || brands.has(key) || key.startsWith('©')) continue;
    assert.ok(Object.hasOwn(catalogs.en, key), 'Missing sidebar translation for ' + key);
  }
});

test('offline help keeps both prompts, privacy context and export requirements in each language', () => {
  const examples = source('index.html').match(/<details id="examples">([\s\S]*?)<\/details>/)?.[1];
  assert.match(examples, /^\s*<summary>.+?<\/summary>/);
  const prompts = [...examples.matchAll(/<blockquote>([^<]+)<\/blockquote>/g)].map(match => match[1]);
  const notes = [...examples.matchAll(/<p>([^<]+)<\/p>/g)].map(match => match[1]);
  assert.equal(prompts.length, 2);
  for (const catalog of Object.values(catalogs)) {
    assert.match(catalog[prompts[0]], /PDF/);
    assert.match(catalog[prompts[1]], /MP4/);
    assert.match(catalog[notes[1]], /MCP/);
    for (const name of ['FFmpeg', 'GIF', 'WebP', 'MP4', 'WebM']) assert.ok(catalog[notes[2]].includes(name));
  }
});

function fixture(lang = 'en-US', browser = 'fr-FR') {
  const input = {
    nodeType: 1, tagName: 'INPUT', value: 'Private', checked: true,
    attrs: {placeholder: 'Paste code', 'aria-label': 'Pairing code'},
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, value) { this.attrs[name] = value; }
  };
  const text = nodeValue => ({nodeType: 3, nodeValue});
  const label = text(' Remember this computer '), selected = text('Private');
  const body = {childNodes: [
    {nodeType: 1, tagName: 'LABEL', childNodes: [input, label]},
    {nodeType: 1, tagName: 'PRE', childNodes: [selected]}
  ]};
  const document = {body, documentElement: {}};
  const window = {clipLocales: catalogs, Asc: {plugin: {info: {lang}}}, navigator: {language: browser}};
  script.runInNewContext({window, document});
  return {i18n: window.clipI18n, document, input, label, selected};
}

test('localization honors editor locale, preserves controls and never translates user content', () => {
  const {i18n, input, label, selected, document} = fixture('es-MX');
  assert.equal(i18n.init(), 'es');
  assert.equal(document.documentElement.lang, 'es');
  assert.equal(input.attrs.placeholder, 'Pegar código');
  assert.equal(input.attrs['aria-label'], 'Código de vinculación');
  assert.equal(label.nodeValue, ' Recordar este equipo ');
  assert.equal(input.value, 'Private');
  assert.equal(input.checked, true);
  assert.equal(selected.nodeValue, 'Private');
  const userText = {nodeType: 3, nodeValue: 'Private'};
  document.body.childNodes.push(userText);
  assert.equal(i18n.init('zh_Hans_CN'), 'zh');
  assert.equal(document.documentElement.lang, 'zh-Hans');
  assert.equal(label.nodeValue, ' 记住此计算机 ');
  assert.equal(userText.nodeValue, 'Private');
  assert.equal(i18n.init('en'), 'en');
  assert.equal(label.nodeValue, ' Remember this computer ');
});

test('dynamic status parameters remain literal and unknown messages or locales fall back safely', () => {
  for (const [locale, language] of [['fr-CA','fr'], ['pt_BR','pt'], ['ja','ja'], ['DE','de'], ['unknown','en']]) {
    const {i18n} = fixture(locale);
    assert.equal(i18n.init(), language);
    assert.equal(i18n.t('Sharing with {count} clients', {count: 2}),
      catalogs[language]['Sharing with {count} clients'].replace('{count}', '2'));
    const sheet = '$& {address} <a>';
    const status = i18n.t('Shared {sheet} {address}.', {sheet, address: 'C3'});
    assert.ok(status.includes(sheet));
    assert.ok(status.includes('C3'));
    assert.equal(i18n.t('New editor error'), 'New editor error');
    assert.equal(i18n.t('constructor'), 'constructor');
  }
  assert.equal(fixture('').i18n.init(), 'fr');
});
