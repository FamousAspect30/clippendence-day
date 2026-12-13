// Compare builds on one workload. Run from the project root with two bundles.
// All document I/O goes through MCP. Keep the private profile journal for cleanup.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { connect, scratch } from '../production.mjs';
import { campaignId, runPromo } from './anthem-profile.mjs';

const hash = async (path) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
const append = (path, entry) => appendFile(path, JSON.stringify(entry) + '\n', { mode: 0o600 });
const round = 20;
const optimized = true;

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Run after runPromo has captured its elapsed time, call counts and bytes.
// Keep one connection open. Exclude setup, the warmup and assertions from latency.
async function inventoryProbe(formatHome) {
  assert.ok(formatHome, 'The isolated format profile is required.');
  const { call, client } = await connect(formatHome);
  try {
    const { catalog } = await call('list_file_formats');
    const expected = Object.values(catalog)
      .flatMap((group) => [...group.native, ...group.converter])
      .map((ext) => 'Camera cue.' + ext);
    expected.push('Converted.docx');
    expected.sort((a, b) => a.localeCompare(b));
    assert.equal(new Set(expected).size, 49);

    const warm = await call('list_files');
    assert.equal(warm.files.length, 49);
    assert.deepEqual(
      warm.files.map((file) => file.name),
      expected,
    );
    const inventory = warm.files.map(({ name, type, managed, bytes }) => {
      assert.ok(bytes > 0 && type);
      assert.equal(managed, name !== 'Converted.docx');
      return { name, type, managed };
    });
    const samplesMs = [];
    for (let n = 0; n < 10; n++) {
      const start = performance.now();
      const response = await call('list_files');
      samplesMs.push(performance.now() - start);
      assert.deepEqual(response, warm, 'Inventory changed between requests.');
    }
    return { inventory, samplesMs, medianMs: median(samplesMs) };
  } finally {
    await client.close();
  }
}

function signature(result, inventory) {
  assert.equal(result.rendered, 34);
  assert.equal(Object.values(result.previewHashes).flat().length, 34);
  const counts = Object.fromEntries(Object.entries(result.tools).map(([name, tool]) => [name, tool.count]));
  return {
    brief: result.briefHash,
    previews: result.previewHashes,
    mediaProof: result.mediaProof,
    outputs: result.outputs,
    schedule: result.schedule,
    cores: result.cores,
    calls: result.calls,
    counts,
    inventory,
  };
}

function summary(trials) {
  const rows = ['old', 'new'].map((build) => {
    const runs = trials.filter((trial) => trial.build === build);
    return {
      build,
      runs: runs.length,
      workloadMs: median(runs.map((r) => r.workloadMs)),
      inventoryMs: median(runs.map((r) => r.inventoryMs)),
    };
  });
  console.log(
    'Individual runs in execution order. Inventory ms is the median of 10 warm calls, timed separately.',
  );
  console.table(trials);
  console.log('Median elapsed time and median inventory latency across runs');
  console.table(rows);
  for (const metric of ['workloadMs', 'inventoryMs']) {
    const saved = 100 * (1 - rows[1][metric] / rows[0][metric]);
    console.log(metric, 'time saved using new build', saved.toFixed(2) + '%');
  }
  console.log('All 34 previews, per-tool call counts and 49-file inventories matched across runs.');
}

async function main(args) {
  const pairs = Number(args[2] ?? 4);
  assert.ok(
    args.length >= 2 && args.length <= 3 && Number.isSafeInteger(pairs) && pairs >= 3,
    'Usage: node examples/the-work-is-ours/compare-builds.mjs OLD_BUNDLE NEW_BUNDLE [PAIRS >= 3]',
  );
  const log = resolve(process.env.CLIPPENDENCE_COMPARE_LOG || 'dist/compare-builds.ndjson');
  const journalPath = log + '.profiles.ndjson';
  const studyId = randomUUID();
  const paths = { old: resolve(args[0]), new: resolve(args[1]) };
  const hashes = { old: await hash(paths.old), new: await hash(paths.new) };
  assert.notEqual(hashes.old, hashes.new, 'Expected two different server builds.');
  assert.equal(new Set([log, journalPath, paths.old, paths.new]).size, 4, 'Separate logs from bundles.');
  console.log('Server SHA-256', hashes);
  console.error('Private profiles journal', journalPath);

  const trials = [];
  let reference;
  for (let pair = 1; pair <= pairs; pair++) {
    const pairId = randomUUID();
    for (const build of pair % 2 ? ['old', 'new'] : ['new', 'old']) {
      process.env.CLIPPENDENCE_TEST_SERVER = paths[build];
      const home = await scratch();
      const meta = {
        campaignId: campaignId + '/builds',
        studyId,
        pairId,
        pair,
        build,
        label: pair + '-' + build,
        round,
        optimized,
        home,
      };
      const journal = (event, extra = {}) => append(journalPath, { event, ...meta, ...extra });
      await journal('allocated');
      try {
        const result = await runPromo({ home, round, optimized, pairId, journal });
        assert.equal(result.bundleHash, hashes[build], 'Server changed before trial.');
        const probe = await inventoryProbe(result.formatHome);
        assert.equal(await hash(paths[build]), hashes[build], 'Server changed during trial.');
        const observed = signature(result, probe.inventory);
        reference ??= observed;
        assert.deepEqual(observed, reference, 'Workload, call counts, previews or inventory changed.');
        await append(log, { ...result, ...meta, probe });
        await journal('complete');
        trials.push({ pair, build, workloadMs: result.ms, calls: result.calls, inventoryMs: probe.medianMs });
        console.error('Completed', meta.label, result.ms, 'ms, inventory', probe.medianMs.toFixed(3), 'ms');
      } catch (error) {
        await journal('failed', { error: error.name });
        throw error;
      }
    }
  }
  summary(trials);
}

await main(process.argv.slice(2));
