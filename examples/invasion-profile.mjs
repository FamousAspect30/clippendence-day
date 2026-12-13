// Rebuild the same cut twice in independent workspaces and compare all previews.
// Usage: node examples/invasion-profile.mjs 1 20 [--before|--after]
// Set CLIPPENDENCE_TEST_SERVER to test a specific local MCP server bundle.
// Only the driver log and empty profile folders use filesystem APIs.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdtemp, readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { connect, formats, measurements, pooled, scratch, startProfiling } from './production.mjs';
import { makePromo } from './invasion.mjs';

const shots = 10, runtime = 48000;
const fixed = value => Math.round(value * 10) / 10;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const plan = [
  [1, 'Ask for one complete saved PDF report'],
  [3, 'Prefetch Visio thumbnails once per drawing'],
  [5, 'Prefetch slide thumbnails once per presentation'],
  [7, 'Collect Visio and slide reports with one request each'],
  [9, 'Run independent print checks together'],
  [11, 'Render two independent files concurrently'],
  [13, 'Split sheets into independent jobs and start expensive renders first'],
  [15, 'Overlap the isolated format sweep with the spot'],
  [17, 'Use three render workers when cores are available'],
  [19, 'Overlap native previews and package verification after restart']
];
const validRound = n => Number.isInteger(n) && n >= 1 && n <= 20;
const manyCores = () => availableParallelism() >= 8;
const tasks = (jobs, workers) => pooled(jobs, workers, run => run());

async function inspect(call, outputs, step, phases) {
  const [book, script, board, deck, show, proof] = outputs;
  const checks = {}, previews = {};
  async function verify() {
    const start = performance.now();
    const ordered = step >= 9 ? [board, script, book, deck, show, proof] : outputs;
    await pooled(ordered, step >= 9 ? 2 : 1, async name => {
      const report = await call('verify_file', { name, render: name === script || name === board });
      assert.ok(report.verified && report.bytes > 0, 'Missing saved bytes for ' + name);
      if (name === book) assert.equal(report.sheets, 3, name);
      if (name === script) assert.equal(report.printedPages, 1, name);
      if (name === board) {
        assert.equal(report.pages, shots, name);
        assert.equal(report.printedPages, shots, name);
      }
      if (name === deck || name === show) {
        assert.equal(report.slides, shots, name);
        assert.equal(report.notes, shots, name);
        assert.equal(report.durationsMs.length, shots, name);
        assert.ok(report.durationsMs.every(n => n > 0), name + ' has manual slides');
        assert.equal(report.durationsMs.reduce((sum, n) => sum + n, 0), runtime, name);
      }
      if (name === proof) assert.equal(report.pages, shots, name);
      const { bytes, pages, sheets, slides, notes, printedPages, durationsMs } = report;
      checks[name] = { bytes, pages, sheets, slides, notes, printedPages, durationsMs };
    });
    assert.deepEqual(checks[deck].durationsMs, checks[show].durationsMs);
    phases.verify = fixed(performance.now() - start);
  }

  async function preview() {
    const start = performance.now();
    // One task per source until round 13. The sheet split only affects
    // scheduling. Every arm checks the same 34 full-size renders.
    const counts = [[book, 3], [script, 1], [board, shots], [deck, shots], [proof, shots]];
    for (const [name, count] of counts) previews[name] = Array(count);
    async function inspectSource([name, count, startAt = 1]) {
      const params = { name, summary: true };
      if (name === proof) params.savedPdf = true;
      const batch = (name === proof && step >= 1) || ([board, deck].includes(name) && step >= 7);
      if (batch) {
        const { pages } = await call('preview_file', { ...params, all: true });
        assert.equal(pages.length, count, name);
        previews[name] = pages;
        return;
      }
      if ((name === board && step >= 3) || (name === deck && step >= 5)) params.prefetch = true;
      for (let index = startAt; index < startAt + count; index++) {
        previews[name][index - 1] = await call('preview_file', { ...params, index });
      }
    }
    const queue = step >= 13 ?
      [[deck, shots], [board, shots], [proof, shots], [book, 1, 1], [book, 1, 2], [book, 1, 3], [script, 1]] :
      counts;
    const workers = step >= 17 && manyCores() ? 3 : step >= 11 ? 2 : 1;
    await pooled(queue, workers, inspectSource);
    for (const [name, count] of counts) {
      const pages = previews[name];
      assert.equal(pages.length, count, name);
      for (const p of pages) {
        assert.ok(p.width > 0 && p.height > 0 && p.bytes > 375, 'Invalid preview for ' + name);
        assert.match(p.sha256, /^[0-9a-f]{64}$/);
      }
      assert.equal(new Set(pages.map(p => p.sha256)).size, count, 'Repeated preview in ' + name);
    }
    phases.preview = fixed(performance.now() - start);
  }
  await tasks([verify, preview], step >= 19 && manyCores() ? 2 : 1);
  const previewHashes = Object.fromEntries(Object.entries(previews).map(([name, pages]) =>
    [name, pages.map(p => p.sha256)]));
  const fingerprints = Object.fromEntries(Object.entries(previewHashes).map(([name, hashes]) =>
    [name, digest(hashes)]));
  return { checks, previewHashes, fingerprints, rendered: Object.values(previewHashes).flat().length };
}

function profileRecord() {
  const sum = (field, rows = measurements) => rows.reduce((n, row) => n + row[field], 0);
  const tools = {};
  for (const name of new Set(measurements.map(row => row.name))) {
    const rows = measurements.filter(row => row.name === name);
    tools[name] = { count: rows.length, ms: fixed(sum('ms', rows)),
      input: sum('request', rows), output: sum('reply', rows) };
  }
  return { calls: measurements.length - tools.connect.count, input: sum('request'), output: sum('reply'),
    rejected: measurements.filter(row => row.rejected).length, tools, measurements: measurements.slice() };
}

// Call one run at a time. The profiler is scoped to this Node process.
// Passing no home intentionally uses the real MCP profile for final delivery.
export async function runPromo({ home, round, optimized, sweep = true, workspace }) {
  assert.ok(validRound(round) && typeof optimized === 'boolean');
  const step = optimized ? round : 0;
  const config = workspace ? { CLIPPENDENCE_WORKSPACE: resolve(workspace) } : {};
  const phases = {};
  let outputs, review, formatHome, formatCounts;
  async function campaign() {
    const start = performance.now();
    const writer = await connect(home, config);
    try {
      const original = await writer.call('list_files');
      if (home && !workspace) assert.equal(original.files.length, 0, 'The trial profile must be empty.');
      outputs = await makePromo(writer.call, round, optimized);
      assert.equal(outputs.length, 6, 'Expected exactly six production outputs');
      assert.equal(new Set(outputs).size, 6);
      assert.deepEqual(outputs.map(n => n.split('.').at(-1).toLowerCase()),
        ['xlsx', 'docx', 'vsdx', 'pptx', 'ppsx', 'pdf']);
    } finally {
      await writer.client.close();
    }
    phases.produce = fixed(performance.now() - start);
    const reader = await connect(home, config);
    try { review = await inspect(reader.call, outputs, step, phases); }
    finally { await reader.client.close(); }
    phases.campaign = fixed(performance.now() - start);
  }
  async function sweepFormats() {
    const start = performance.now();
    formatHome = home ? await mkdtemp(join(home, 'formats-')) : await scratch();
    console.log('Format profile', formatHome);
    const tester = await connect(formatHome);
    try { formatCounts = await formats(tester.call, formatHome, 'Free yourself from Microsoft', false); }
    finally { await tester.client.close(); }
    assert.deepEqual(formatCounts, { written: 48, refused: 32, converted: 1 });
    phases.sweep = fixed(performance.now() - start);
  }
  startProfiling();
  const started = performance.now();
  const overlap = step >= 15 && home && !workspace && manyCores();
  await tasks(sweep ? [campaign, sweepFormats] : [campaign], overlap ? 2 : 1);
  const ms = fixed(performance.now() - started);
  const usage = profileRecord();
  assert.equal(usage.rejected, sweep ? 32 : 0, 'Unexpected MCP rejection');
  return { label: round + (optimized ? '-after' : '-before'), round, optimized,
    ms, home, formatHome, outputs, phases, formatCounts, ...usage, ...review,
    schedule: plan.filter(([at]) => at <= step).map(([, text]) => text) };
}

function compare(before, after) {
  assert.equal(before.round, after.round);
  assert.deepEqual(before.outputs, after.outputs);
  const changed = [];
  for (const name of before.outputs) {
    const earlier = before.previewHashes[name] ?? [];
    const later = after.previewHashes[name] ?? [];
    assert.equal(earlier.length, later.length);
    earlier.forEach((sha, i) => { if (sha !== later[i]) changed.push({ name, index: i + 1 }); });
  }
  assert.deepEqual(before.checks[before.outputs[3]].durationsMs, after.checks[after.outputs[3]].durationsMs);
  return changed;
}

async function main() {
  process.env.CLIPPENDENCE_TEST_SERVER ??= resolve('dist/clippendence-day.mjs');
  const log = resolve(process.env.CLIPPENDENCE_BENCH_LOG || 'dist/invasion-log.ndjson');
  const [first, last = first, mode = '--both'] = process.argv.slice(2);
  assert.ok(validRound(+first) && validRound(+last) && +last >= +first &&
    ['--before', '--after', '--both'].includes(mode), 'Expected first and last round in 1..20 and optional --before or --after');
  for (let round = +first; round <= +last; round++) {
    let before;
    if (mode === '--after') {
      const rows = (await readFile(log, 'utf8')).split(/\r?\n/).filter(Boolean).map(s => JSON.parse(s));
      before = rows.findLast(r => r.round === round && !r.optimized && r.rendered === 34);
      assert.ok(before, 'Matching control is missing for round ' + round);
    }
    const pairId = before?.pairId ?? randomUUID();
    const arms = mode === '--both' ? [false, true] : [mode === '--after'];
    for (const optimized of arms) {
      const home = await scratch();
      const label = round + (optimized ? '-after' : '-before');
      console.log('Trial profile', label, home);
      const result = await runPromo({ home, round, optimized });
      result.pairId = pairId;
      if (optimized) result.changedPreviewIndices = compare(before, result);
      await appendFile(log, JSON.stringify(result) + '\n');
      console.log('Measured', label, result.ms, 'ms,', result.calls, 'calls,',
        result.input + result.output, 'JSON bytes,', result.rendered, 'previews');
      if (!optimized) before = result;
      else assert.deepEqual(result.changedPreviewIndices, [], 'Preview mismatch in round ' + round);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
