// Parse before and after every change. Preserve unrelated text, including comments,
// line endings, settings and large integers, instead of reserializing the file.
import { createHash } from 'node:crypto';
import { applyEdits, createScanner, getNodeValue, modify, parseTree, SyntaxKind } from 'jsonc-parser';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';

const key = 'clippendence-day';
const marker = 'CLIPPENDENCE_SETUP_SHA256';
const invalid = () => new Error('Invalid or ambiguous client configuration. Repair it or configure manually.');
const conflict = () => new Error('Existing Clippendence Day entry is unmanaged or has changed. Review it manually.');

function definition(id, { command, args = [] }) {
  const literal = value => typeof value === 'string' && !/[\x00-\x1f\x7f]|\$\{/.test(value);
  if (!literal(command) || !command.trim() || !Array.isArray(args) || !args.every(literal)) {
    throw new Error('Use a literal command and an array of literal arguments.');
  }
  if (['vscode', 'copilot', 'claude-code', 'cursor'].includes(id)) return { type: 'stdio', command, args };
  if (['codex', 'claude-desktop', 'custom'].includes(id)) return { command, args };
  throw new Error('Unsupported MCP client.');
}

const tableName = id => id === 'codex' ? 'mcp_servers' : id === 'vscode' ? 'servers' : 'mcpServers';

function render(id, entry) {
  const document = { [tableName(id)]: { [key]: entry } };
  return id === 'codex' ? stringifyToml(document) : JSON.stringify(document, null, 2) + '\n';
}

// A copied snippet is user-maintained. The installer never takes ownership of it.
export function clientSnippet(id, launch) {
  return render(id, definition(id, launch));
}

// This fingerprint detects manual edits. It is not an authentication mechanism.
function owned(id, launch, approvalMode) {
  const base = definition(id, launch);
  if (id === 'codex' && approvalMode === 'approve') base.default_tools_approval_mode = approvalMode;
  const digest = createHash('sha256').update(JSON.stringify([id, base])).digest('hex');
  return { ...base, env: { [marker]: digest } };
}

function sameEntry(id, entry) {
  if (!entry) return false;
  try {
    const expected = owned(id, entry, entry.default_tools_approval_mode);
    return Object.keys(entry).length === Object.keys(expected).length &&
      Object.keys(expected).every(k => Object.hasOwn(entry, k) &&
        JSON.stringify(entry[k]) === JSON.stringify(expected[k]));
  } catch { return false; }
}

function unique(node, name) {
  if (!node) return;
  if (node.type !== 'object') throw invalid();
  const props = node.children.filter(prop => prop.children[0].value === name);
  if (props.length > 1) throw invalid();
  return props[0]?.children[1];
}

function jsonEntry(id, text) {
  const errors = [];
  const comments = id === 'vscode';
  const root = parseTree(text, errors, { allowTrailingComma: comments, disallowComments: !comments });
  if (!root || errors.length) throw invalid();
  const servers = unique(root, tableName(id));
  const node = unique(servers, key);
  if (node?.type === 'object') {
    for (const prop of node.children) unique(node, prop.children[0].value);
    unique(unique(node, 'env'), marker);
  }
  return { node, entry: node && getNodeValue(node) };
}

// Remove only the property and one comma. jsonc-parser's default removal may
// also discard neighboring comments or leave a comma in an empty object.
function eraseProperty(text, node) {
  const prop = node.parent;
  const siblings = prop.parent.children;
  const prior = siblings[siblings.indexOf(prop) - 1];
  const scanner = createScanner(text, true);
  scanner.setPosition(prior ? prior.offset + prior.length : prop.offset + prop.length);
  const edits = [{ offset: prop.offset, length: prop.length, content: '' }];
  if (scanner.scan() === SyntaxKind.CommaToken) {
    edits.push({ offset: scanner.getTokenOffset(), length: 1, content: '' });
  }
  return applyEdits(text, edits);
}

function tomlEntry(text) {
  const servers = parseToml(text).mcp_servers;
  if (servers !== undefined && (!servers || Array.isArray(servers) || typeof servers !== 'object')) throw invalid();
  return { entry: servers?.[key] };
}

function inspect(id, text) {
  try {
    const result = id === 'codex' ? tomlEntry(text) : jsonEntry(id, text);
    return { ...result, configured: result.entry !== undefined, managed: sameEntry(id, result.entry) };
  } catch {
    // TOML parser diagnostics may echo a nearby credential.
    throw invalid();
  }
}

function changeToml(text, previous, entry) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const block = record => render('codex', record).replaceAll('\n', eol);
  if (!previous) return text + (text && !text.endsWith('\n') ? eol : '') + block(entry);
  const old = block(previous);
  const index = text.indexOf(old);
  if (index === -1 || text.lastIndexOf(old) !== index || (index && text[index - 1] !== '\n')) throw conflict();
  return text.slice(0, index) + (entry ? block(entry) : '') + text.slice(index + old.length);
}

export function clientConfig(id, original) {
  const bom = original?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = original === undefined ? (id === 'codex' ? '' : '{}') : original.slice(bom.length);
  const { entry, node, configured, managed } = inspect(id, text);
  return {
    configured, managed,
    edit(launch) {
      if (configured && !managed) throw conflict();
      const mode = launch?.approveCodexTools ?? (entry?.default_tools_approval_mode === 'approve');
      const next = launch && owned(id, launch, mode ? 'approve' : undefined);
      if (!next && !configured) return original;
      if (next && managed && next.env[marker] === entry.env[marker]) return original;
      let updated;
      if (id === 'codex') updated = changeToml(text, entry, next);
      else if (!next) updated = eraseProperty(text, node);
      else if (original === undefined) updated = render(id, next);
      else updated = applyEdits(text, modify(text, [tableName(id), key], next, {}));
      const check = inspect(id, updated);
      if (next ? !check.managed || check.entry.env[marker] !== next.env[marker] : check.configured) throw invalid();
      return bom + updated;
    }
  };
}
