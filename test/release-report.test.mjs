import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { word } from '../authoring/word.mjs';
import { spreadsheet } from '../authoring/spreadsheet.mjs';
import { campaignId } from '../examples/the-work-is-ours/anthem-profile.mjs';
import { names, cut, improvements } from '../examples/the-work-is-ours/anthem.mjs';
import {
  review,
  markdown,
  releaseNotes,
  workbook,
  deliverReports,
  reportNames,
} from '../examples/the-work-is-ours/release-report.mjs';

const digest = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const cli = fileURLToPath(new URL('../examples/the-work-is-ours/release-report.mjs', import.meta.url));
function observation(round, optimized) {
  const previewHashes = Object.fromEntries(
    [
      [0, 3],
      [1, 1],
      [2, 10],
      [3, 10],
      [5, 10],
    ].map(([index, count]) => [
      names[index],
      Array.from({ length: count }, (_, i) => digest([round, index, i])),
    ]),
  );
  const fingerprints = Object.fromEntries(
    Object.entries(previewHashes).map(([name, pages]) => [name, digest(pages)]),
  );
  const timing = { notes: 10, durationsMs: cut(round).map((s) => Math.round(s.duration * 1000)) };
  const calls = Array.from({ length: 33 }, (_, i) => ({
    name: i < 32 ? 'create_file' : 'preview_file',
    rejected: i < 32,
    ms: i + 1,
    request: 1,
    reply: 2,
  }));
  const connects = Array.from({ length: 4 }, () => ({ name: 'connect', ms: 2, request: 0, reply: 0 }));
  const home = 'PRIVATE-user-' + round + '-' + optimized;
  return {
    round,
    optimized,
    home,
    formatHome: home + '/formats',
    campaignId,
    pairId: 'PRIVATE-pair-' + round,
    bundleHash: digest('build'),
    briefHash: digest([names, cut(round), improvements[round - 1]]),
    changedPreviewIndices: [],
    previewHashes,
    fingerprints,
    outputs: names,
    rendered: 34,
    checks: {
      [names[0]]: { sheets: 3 },
      [names[1]]: { printedPages: 1 },
      [names[2]]: { printedPages: 10 },
      [names[3]]: timing,
      [names[4]]: timing,
      [names[5]]: { pages: 10 },
    },
    formatCounts: { written: 48, refused: 32, converted: 1 },
    rejected: 32,
    calls: 33,
    input: 33,
    output: 66,
    ms: optimized ? ([1200, 1000][round - 1] ?? 500) : 1000,
    cores: 4,
    platform: 'linux',
    arch: 'x64',
    node: 'v22.1.3',
    phases: { produce: 100, verify: 100, preview: 120, campaign: 350, sweep: 100 },
    measurements: [...connects, ...calls],
    tools: { connect: { count: 4 }, create_file: { count: 32 }, preview_file: { count: 1 } },
  };
}

async function fixture(t, mutate = () => {}) {
  const base = await mkdtemp(join(tmpdir(), 'release-review-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const log = join(base, 'PRIVATE.ndjson');
  const records = Array.from({ length: 20 }, (_, i) => [
    observation(i + 1, false),
    observation(i + 1, true),
  ]).flat();
  mutate(records);
  await writeFile(log, records.map((r) => JSON.stringify(r)).join('\n'));
  return log;
}

test('the public report and both document models use validated data only', async (t) => {
  const log = await fixture(t);
  const data = await review(log, 158);
  assert.equal(data.counts, '18 faster, 1 slower, 1 tied');
  assert.equal(data.median, 50);
  assert.equal(data.final.before.median, 17);
  assert.equal(data.final.before.p95, 32);
  assert.equal(data.traffic, '33 to 33 tool calls and 99 to 99 bytes');
  const book = workbook(data),
    notes = releaseNotes(data, digest('rebuilt'));
  assert.deepEqual(spreadsheet.schema.parse(book), book);
  assert.deepEqual(word.schema.parse(notes), notes);
  assert.equal(notes.paragraphs.filter((p) => p.pageBreakBefore).length, 1);
  assert.ok(notes.paragraphs.some((p) => p.text.includes('different build')));
  assert.deepEqual(
    book.sheets.map((s) => s.rows.length),
    [15, 21, 21, 41, 21, 21, 11, 11],
  );
  assert.deepEqual(book.sheets[1].rows[1], [1, 1000, 1200, -200, -20, 'Slower', 34]);
  assert.match(book.sheets[2].rows[15][3], /Skipped/);

  const text = execFileSync(process.execPath, [cli, '--markdown', '158'], {
    encoding: 'utf8',
    env: { ...process.env, CLIPPENDENCE_BENCH_LOG: log, CLIPPENDENCE_DELIVERY: '' },
  });
  assert.equal(text, markdown(data));
  assert.match(text, /158 automated tests passed/);
  assert.match(text, /Linux x64/);
  assert.equal(text.match(/^\| \d+ \|/gm).length, 20);
  assert.doesNotMatch(text + JSON.stringify([book, notes]), /PRIVATE/);
});

test('reject incomplete pairs, mixed builds, mismatched traffic or preview hashes', async (t) => {
  const mixed = await fixture(t, (records) => {
    records[0].bundleHash = records[1].bundleHash = digest('different');
  });
  await assert.rejects(review(mixed, 1), /single server bundle/);
  await assert.rejects(review(mixed, 0), /number of tests/);
  await assert.rejects(review(await fixture(t, (rows) => rows.pop()), 1), /latest pair/);
  await assert.rejects(review(await fixture(t, (rows) => rows[0].output++), 1), assert.AssertionError);
  await assert.rejects(
    review(await fixture(t, (rows) => (rows[0].node = 'PRIVATE')), 1),
    assert.AssertionError,
  );
  await assert.rejects(
    review(await fixture(t, (rows) => (rows[0].phases.preview = 5000)), 1),
    /exceeds total/,
  );
  await assert.rejects(
    review(await fixture(t, (rows) => rows[1].previewHashes[names[0]].pop()), 1),
    assert.AssertionError,
  );
});

test('a nonempty delivery folder stops before launching the server', async (t) => {
  const log = await fixture(t);
  const env = {
    ...process.env,
    CLIPPENDENCE_BENCH_LOG: log,
    CLIPPENDENCE_COMPARE_LOG: '',
    CLIPPENDENCE_DELIVERY: dirname(log),
    CLIPPENDENCE_TEST_SERVER: join(dirname(log), 'missing.mjs'),
  };
  assert.throws(
    () => execFileSync(process.execPath, [cli, '158'], { env, stdio: 'pipe' }),
    /empty delivery folder/,
  );
});

test('delivery requires identical previews before writing and verifies all eight files', async (t) => {
  const data = await review(await fixture(t), 158);
  const documents = new Map(),
    verified = [];
  const manifest = [...names, ...reportNames];
  const call = async (tool, args) => {
    if (tool === 'create_file') return documents.set(args.name, args.content);
    if (tool === 'list_files') return { files: manifest.map((name) => ({ name })) };
    assert.equal(tool, 'verify_file');
    verified.push(args.name);
    return { verified: true, bytes: 123, content: documents.get(args.name), printedPages: 2, sheets: 8 };
  };
  const final = observation(20, true);
  await assert.rejects(deliverReports(call, data, { ...final, previewHashes: {} }), /Delivery differs/);
  assert.equal(documents.size, 0);
  assert.deepEqual(await deliverReports(call, data, final), manifest);
  assert.deepEqual([...documents.keys()], reportNames);
  assert.deepEqual(verified, manifest);
});

test('report compares only identical workloads on fixed builds and excludes private probe text', async (t) => {
  const log = await fixture(t);
  const results = join(dirname(log), 'private-builds.ndjson');
  const runs = ['old', 'new', 'new', 'old', 'old', 'new'].map((build, i) => {
    const pair = 1 + Math.floor(i / 2);
    return {
      ...observation(20, true),
      pair,
      pairId: 'private-' + pair,
      build,
      studyId: 'private',
      home: 'home-' + i,
      formatHome: 'formats-' + i,
      bundleHash: digest(build === 'old' ? 'build' : 'refactor'),
      probe: { inventory: Array(49).fill('PRIVATE'), samplesMs: Array(10).fill(build === 'old' ? 15 : 5) },
    };
  });
  const save = () => writeFile(results, runs.map((r) => JSON.stringify(r)).join('\n'));
  await save();
  const data = await review(log, 178, results);
  const book = workbook(data);
  assert.equal(book.sheets.length, 9);
  assert.deepEqual(spreadsheet.schema.parse(book), book);
  assert.match(markdown(data), /15 ms before and 5 ms after/);
  assert.doesNotMatch(markdown(data) + JSON.stringify(book), /PRIVATE/);
  runs[3].previewHashes[names[0]].pop();
  await save();
  await assert.rejects(review(log, 178, results), /previewHashes/);
});

test('the media run needs all five additional matched digests plus verified timing', async (t) => {
  const extend = (rows) => {
    for (const r of rows) {
      r.mediaProof = Object.fromEntries(
        ['form', 'gif', 'mp4', 'webm', 'webp'].map((kind) => [kind, digest([kind, r.round])]),
      );
      r.phases.encode = r.optimized ? 80 : 120;
    }
  };
  const report = await review(await fixture(t, extend), 190);
  assert.ok(markdown(report).includes('700 preview pairs'));
  assert.equal(report.media.table.length, 21);
  assert.deepEqual(report.media.table[1].slice(0, 5), [1, 120, 80, 40, 5]);
  const book = workbook(report);
  assert.equal(book.sheets.at(-1).name, 'Media');
  assert.deepEqual(spreadsheet.schema.parse(book), book);
  const doc = releaseNotes(report, report.hash);
  assert.deepEqual(word.schema.parse(doc), doc);
  assert.match(doc.paragraphs[0].text, /0\.10\.0/);
  assert.doesNotMatch(markdown(report) + JSON.stringify([doc, book]), /PRIVATE/);
  for (const mutate of [
    (r) => delete r.mediaProof.gif,
    (r) => (r.mediaProof.form = digest('changed')),
    (r) => (r.mediaProof.webm = 'bad'),
    (r) => (r.phases.encode = 2000),
  ]) {
    const log = await fixture(t, (rows) => {
      extend(rows);
      mutate(rows[7]);
    });
    await assert.rejects(review(log, 190), assert.AssertionError);
  }
});
