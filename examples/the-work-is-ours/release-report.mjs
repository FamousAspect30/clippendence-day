// Run from the project root with CLIPPENDENCE_BENCH_LOG set to the private
// profile log and the number of passing tests as the first argument.
// --markdown prints a public summary without touching any production files.
// Without it, set CLIPPENDENCE_DELIVERY to a fresh output directory.
// All campaign and reporting outputs are authored and checked using the MCP client.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from '../production.mjs';
import { improvements, names } from './anthem.mjs';
import { runPromo } from './anthem-profile.mjs';
import { extras } from './campaign-media.mjs';
import { mediaReports, mediaMarkdown, mediaRelease, reviewMedia } from './media-report.mjs';
import { readPairs } from './anthem-report.mjs';

export const reportNames = ['07 Release report.docx', '08 Performance review.xlsx'];
const phaseNames = {
  produce: 'Author files',
  verify: 'Verify files',
  preview: 'Render previews',
  campaign: 'Whole campaign',
  sweep: 'Format sweep',
};
const toolNames = [
  'connect',
  'list_files',
  'list_file_formats',
  'create_file',
  'edit_file',
  'verify_file',
  'read_file',
  'export_file',
  'preview_file',
  'open_source',
];
const number = (n) => n.toLocaleString('en-US');
const round = (n) => Math.round(n * 10) / 10;
const seconds = (ms) => (ms / 1000).toFixed(2) + ' s';
const span = (before, after) => seconds(before) + ' to ' + seconds(after);
const sum = (rows, select) => rows.reduce((total, row) => total + select(row), 0);
const bytes = (row) => row.input + row.output;
const describe = (saved) =>
  round(saved) === 0
    ? 'unchanged to one decimal place'
    : Math.abs(round(saved)) + '% ' + (saved > 0 ? 'less time' : 'more time');

function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { median, p95: sorted[Math.ceil(sorted.length * 0.95) - 1] };
}

// readPairs validates each pair's documents, digests, creative brief and
// timing. Also reconcile stored metrics and ensure a single comparison build.
// Project only known numeric fields, fixed labels and verified hashes. The
// log includes private directories, session IDs and other local metadata.
function project(run) {
  const valid = (n) => Number.isFinite(n) && n >= 0;
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  assert.ok(valid(run.ms) && run.ms > 0 && count(run.cores) && run.cores > 0);
  const durations = Object.keys(phaseNames).map((key) => run.phases[key]);
  assert.ok(durations.every(valid), 'Missing or invalid phase duration.');
  assert.ok(Math.max(...durations) <= run.ms, 'A phase exceeds total elapsed time.');
  const calls = run.measurements.filter((item) => item.name !== 'connect');
  assert.equal(run.measurements.length - calls.length, 4, 'Expected four fresh connections.');
  assert.equal(calls.length, run.calls, 'Call count differs from the log.');
  assert.equal(calls.filter((item) => item.rejected).length, run.rejected);
  assert.equal(
    sum(calls, (item) => item.request),
    run.input,
  );
  assert.equal(
    sum(calls, (item) => item.reply),
    run.output,
  );
  const times = Object.fromEntries(toolNames.map((name) => [name, []]));
  for (const item of run.measurements) {
    assert.ok(toolNames.includes(item.name), 'Unknown tool in benchmark.');
    assert.ok(valid(item.ms) && count(item.request) && count(item.reply), 'Invalid tool metrics.');
    times[item.name].push(item.ms);
  }
  for (const name of toolNames) assert.equal(times[name].length, run.tools[name]?.count ?? 0);
  return {
    ms: run.ms,
    calls: run.calls,
    input: run.input,
    output: run.output,
    phases: Object.fromEntries(Object.keys(phaseNames).map((key, i) => [key, durations[i]])),
    times,
    ...distribution(calls.map((item) => item.ms)),
  };
}

// Project only numeric measurements and fixed labels into public documents.
// Keep the server-only experiment separate from the workflow comparisons.
function compareServers(records, baseline) {
  assert.ok(records.length >= 6 && records.length % 2 === 0, 'Incomplete build comparison.');
  const fresh = (key) => new Set(records.map((r) => r[key])).size === records.length;
  assert.ok(fresh('home') && fresh('formatHome'));
  const updated = records[1].bundleHash;
  assert.match(updated, /^[a-f0-9]{64}$/);
  assert.notEqual(updated, baseline.bundleHash);
  const table = [['Pair', 'Order', 'Server', 'Calls', 'Total ms', 'List 49 files (ms)']];
  const samples = { old: [], new: [] };
  for (const [i, row] of records.entries()) {
    const build = ['old', 'new', 'new', 'old'][i % 4];
    assert.equal(row.studyId, records[0].studyId);
    assert.equal(row.pair, Math.floor(i / 2) + 1);
    assert.equal(row.pairId, records[i - (i % 2)].pairId);
    assert.equal(row.build, build);
    assert.equal(row.bundleHash, build === 'old' ? baseline.bundleHash : updated);
    for (const key of [
      'briefHash',
      'previewHashes',
      'mediaProof',
      'formatCounts',
      'calls',
      'schedule',
      'cores',
      'node',
      'platform',
      'arch',
    ]) {
      assert.deepEqual(row[key], baseline[key], 'Build comparison changed ' + key);
    }
    const timing = project(row);
    for (const name of toolNames) assert.equal(timing.times[name].length, baseline.tools[name]?.count ?? 0);
    const { samplesMs, inventory } = row.probe;
    assert.equal(inventory.length, 49);
    assert.deepEqual(inventory, records[0].probe.inventory);
    assert.equal(samplesMs.length, 10);
    assert.ok(samplesMs.every((ms) => Number.isFinite(ms) && ms > 0));
    const latency = distribution(samplesMs).median;
    samples[build].push([timing.ms, latency]);
    table.push([
      row.pair,
      (i % 2) + 1,
      build === 'old' ? 'Checkpoint' : 'Refactor',
      timing.calls,
      timing.ms,
      round(latency),
    ]);
  }
  const medians = (build) => [0, 1].map((i) => distribution(samples[build].map((s) => s[i])).median);
  const [oldTime, oldList] = medians('old');
  const [newTime, newList] = medians('new');
  const method =
    'We alternated the two builds across ' +
    records.length / 2 +
    ' pairs using the same optimized pass 20 workload. All preview hashes, tool counts and inventories matched.';
  const result =
    'Median run time went from ' +
    span(oldTime, newTime) +
    '. Listing 49 files took ' +
    round(oldList) +
    ' ms before and ' +
    round(newList) +
    ' ms after.';
  const limit =
    'The listing test ran separately. Each row reports the median of ten calls after one warmup. Small differences in total time may be noise.';
  return { table, updated, method, result, limit };
}

function comparisonMarkdown(comparison) {
  if (!comparison) return [];
  const { table, updated, method, result, limit } = comparison;
  return [
    '## Refactored server',
    '',
    method,
    '',
    result,
    '',
    limit,
    '',
    '| ' + table[0].join(' | ') + ' |',
    '| ---: | ---: | --- | ---: | ---: | ---: |',
    ...table.slice(1).map((row) => '| ' + row.join(' | ') + ' |'),
    '',
    'Refactored server SHA-256 ' + updated,
    '',
  ];
}

export async function review(log, passed, comparisonLog) {
  assert.ok(Number.isSafeInteger(passed) && passed > 0, 'Supply the actual number of tests passed.');
  const pairs = await readPairs(log);
  const media = reviewMedia(pairs);
  const comparison = comparisonLog
    ? compareServers(
        (await readFile(comparisonLog, 'utf8')).trim().split(/\r?\n/).map(JSON.parse),
        pairs.at(-1)[1],
      )
    : undefined;
  const hash = pairs[0][0].bundleHash;
  assert.equal(
    new Set(pairs.flat().map((run) => run.bundleHash)).size,
    1,
    'Rerun all pairs with a single server bundle.',
  );
  const { platform, arch, node, cores } = pairs[0][0];
  assert.ok(['linux', 'win32', 'darwin'].includes(platform) && ['x64', 'arm64'].includes(arch));
  assert.match(node, /^v\d+\.\d+\.\d+$/);
  assert.ok(
    pairs
      .flat()
      .every(
        (run) => run.platform === platform && run.arch === arch && run.node === node && run.cores === cores,
      ),
    'The benchmark environment changed between runs.',
  );
  const os = { linux: 'Linux', win32: 'Windows', darwin: 'macOS' }[platform];
  const host = os + ' ' + arch + ' · Node.js ' + node + ' · ' + cores + ' available logical processors';
  const trials = pairs.map(([control, candidate], i) => {
    const before = project(control),
      after = project(candidate);
    const saved = 100 * (1 - after.ms / before.ms);
    const result = saved > 0 ? 'Faster' : saved < 0 ? 'Slower' : 'Tied';
    const [scene, revision, change] = improvements[i];
    const inactive = candidate.cores < 8 && [15, 17, 19].includes(i + 1);
    const action = inactive ? 'Skipped on this host. ' + change : change;
    return { pass: i + 1, scene, revision, action, before, after, saved, result };
  });
  const faster = trials.filter((t) => t.result === 'Faster').length;
  const slower = trials.filter((t) => t.result === 'Slower').length;
  const counts = faster + ' faster, ' + slower + ' slower, ' + (trials.length - faster - slower) + ' tied';
  const median = distribution(trials.map((t) => t.saved)).median;
  const final = trials.at(-1);
  const { before, after } = final;
  const traffic =
    before.calls +
    ' to ' +
    after.calls +
    ' tool calls and ' +
    number(bytes(before)) +
    ' to ' +
    number(bytes(after)) +
    ' bytes';
  return {
    passed,
    hash,
    host,
    trials,
    counts,
    median,
    traffic,
    final,
    comparison,
    finalTime: span(before.ms, after.ms) + ' (' + describe(final.saved) + ')',
    preview: span(before.phases.preview, after.phases.preview),
    finalHashes: pairs.at(-1)[1].previewHashes,
    media,
  };
}

const defaultCoverage =
  'Each run created six campaign files, exercised 48 writable formats, checked 32 expected refusals and imported an ODT as DOCX.';
const defaultIntegrity = 'All 680 preview pairs matched by SHA-256. Each of the 20 cuts had a distinct deck.';
const method =
  'We ran each cut twice in fresh profiles on one server build, first with the original workflow and then with all client optimizations through that pass.';
const caveat =
  'The results measure cumulative changes. Each cut has a different workload. Run order and machine load can affect small differences.';
const clock =
  'Elapsed time includes MCP connections, creation, saves, conversion, verification, previews and the format sweep. Phase and tool times may overlap.';
const defaultExclusions =
  'Builds, reports, final delivery, desktop launch, cleanup and movie rendering are outside the clock.';
const quantiles =
  'P50 is the median. P95 is the nearest-rank 95th percentile. Per-call figures include expected refusals and exclude connection setup.';
const savings =
  'Time saved is the control time minus candidate time, divided by control time. A negative value means the candidate took longer.';

function scope(data) {
  return (
    data.media ?? { coverage: defaultCoverage, exclusions: defaultExclusions, integrity: defaultIntegrity }
  );
}

export function markdown(data) {
  const { coverage, exclusions, integrity } = scope(data);
  const { passed, hash, host, trials, counts, median, finalTime, preview, traffic, final } = data;
  const { before, after } = final;
  return [
    '# Clippendence Day ' + (data.media ? '0.10.0' : '0.9.0') + ' performance review',
    '',
    'The Work Is Ours · 20 paired cuts · 40 fresh runs',
    '',
    '**Pass 20** went from ' + finalTime + '. Preview time went from ' + preview + '.',
    'MCP traffic went from ' + traffic + '.',
    '',
    '**Across 20 pairs** the results were ' +
      counts +
      '. The median paired change was ' +
      describe(median) +
      '.',
    '',
    method + ' ' + caveat,
    '',
    '| Pass | Control ms | Candidate ms | Saved % | Result | Optimization introduced |',
    '| ---: | ---: | ---: | ---: | --- | --- |',
    ...trials.map(
      (t) => '| ' + [t.pass, t.before.ms, t.after.ms, round(t.saved), t.result, t.action].join(' | ') + ' |',
    ),
    '',
    savings,
    '',
    '## Pass 20 in detail',
    '',
    '| Measurement | Control | Candidate |',
    '| --- | ---: | ---: |',
    ...Object.entries(phaseNames).map(
      ([key, label]) => '| ' + label + ' (ms) | ' + before.phases[key] + ' | ' + after.phases[key] + ' |',
    ),
    '| Tool calls | ' + before.calls + ' | ' + after.calls + ' |',
    '| Requests (bytes) | ' + before.input + ' | ' + after.input + ' |',
    '| Replies (bytes) | ' + before.output + ' | ' + after.output + ' |',
    '| P50 per call (ms) | ' + round(before.median) + ' | ' + round(after.median) + ' |',
    '| P95 per call (ms) | ' + round(before.p95) + ' | ' + round(after.p95) + ' |',
    '',
    quantiles,
    '',
    ...(data.media ? mediaMarkdown(data.media) : []),
    ...comparisonMarkdown(data.comparison),
    '## Measurement and coverage',
    '',
    '- ' + host,
    '- ' + coverage,
    '- ' + integrity + ' Both presentations used the same ten timed slides for a one-minute show.',
    '- ' + clock + ' ' + exclusions,
    '- Traffic counts UTF-8 JSON tool requests and replies, excluding protocol framing and connection handshakes.',
    '- ' + passed + ' automated tests passed separately from the timed runs.',
    '- Measured server SHA-256 ' + hash,
    '',
    '## Reproducing the measurements',
    '',
    '1. Use a local checkout with Node.js, the locked dependencies and ONLYOFFICE Desktop Editors. Open the editor once to initialize its fonts. Record the operating system, CPU allocation, Node and editor versions when comparing machines.',
    data.media
      ? '2. Set `CLIPPENDENCE_BENCH_MEDIA=1` and point `CLIPPENDENCE_FFMPEG` to an absolute FFmpeg executable with libwebp, GIF, libx264 and libvpx-vp9. Build the pre-refactor 0.10.0 commit `ac66d60` and the final commit separately with `npm run build`. Keep both bundles. Run `npm test`.'
      : '2. Build checkpoint `add9c0e` with `npm run build` in a separate checkout. Keep that server bundle available under a different path. Build the refactored checkout and run `npm test`.',
    '3. Point `CLIPPENDENCE_TEST_SERVER` at the checkpoint bundle and `CLIPPENDENCE_BENCH_LOG` at a new private NDJSON file. Run `node examples/the-work-is-ours/anthem-profile.mjs 1 20`. This measures the 20 cumulative workflow changes against the original workflow.',
    data.media ? '4. Set `CLIPPENDENCE_COMPARE_LOG` to a separate new private NDJSON file. Run `node examples/the-work-is-ours/compare-builds.mjs OLD_BUNDLE NEW_BUNDLE 6` with both bundle paths. Run order alternates across pairs.' : '4. Set `CLIPPENDENCE_COMPARE_LOG` to a separate new private NDJSON file. Run `node examples/the-work-is-ours/compare-builds.mjs OLD_BUNDLE NEW_BUNDLE 4`, substituting both bundle paths. Each build runs the same optimized workload four times. Alternating the order helps limit the influence of warm caches.',
    '5. Run `node examples/the-work-is-ours/release-report.mjs TEST_COUNT --markdown` with the actual passing test count to verify the logs and print the tables. Inspect the two associated `.profiles.ndjson` journals before recycling the temporary profiles. They contain local paths and should remain private.',
    '',
    'To create a final set of documents, set `CLIPPENDENCE_TEST_SERVER` to the refactored bundle and `CLIPPENDENCE_DELIVERY` to a new, empty folder. Run the last command without `--markdown`. It checks the campaign previews and any media fingerprints against the last optimized pass, then verifies all saved files. Run on the same machine and with the same fonts used for profiling.',
    '',
  ].join('\n');
}

function sheet(name, widths, rows, height = 27, emphasize = () => null) {
  const colors = {
    heading: ['#132F47', '#FFFFFF'],
    positive: ['#D2F3E9', '#0A5248'],
    slower: ['#FFE6DF', '#842E1C'],
    odd: ['#EFF4F8', '#132F47'],
    even: ['#FFFFFF', '#132F47'],
  };
  const rowStyles = rows.map((row, index) => {
    const accent = index ? emphasize(index, row) : 'heading';
    const [fill, color] = colors[accent || (index % 2 ? 'odd' : 'even')];
    return {
      row: index + 1,
      bold: Boolean(accent),
      fill,
      color,
      verticalAlign: 'center',
      ...(['Compare', 'Traffic', 'Latency', 'Phases', 'Server builds'].includes(name)
        ? { horizontalAlign: 'center' }
        : {}),
      height: index ? height : 38,
      fontSize: 11,
    };
  });
  return { name, widths, rows, rowStyles, wrap: true };
}

function toolBreakdown(runs) {
  return toolNames.map((name) => {
    const times = runs.flatMap((run) => run.times[name]);
    if (!times.length) return [name, 0, 0, null, null];
    const { median, p95 } = distribution(times);
    return [name, times.length, round(sum(times, (ms) => ms)), round(median), round(p95)];
  });
}

function tools(name, trials) {
  const before = toolBreakdown(trials.map((t) => t.before));
  const after = toolBreakdown(trials.map((t) => t.after));
  const rows = before.map((row, i) => [...row, ...after[i].slice(1)]).sort((a, b) => b[2] - a[2]);
  return sheet(
    name,
    [21, 11, 13, 11, 11, 11, 13, 11, 11],
    [
      [
        'Tool or connection',
        'Calls before',
        'Sum ms before',
        'P50 ms before',
        'P95 ms before',
        'Calls after',
        'Sum ms after',
        'P50 ms after',
        'P95 ms after',
      ],
      ...rows,
    ],
    46,
    (i) => (i === 1 ? 'positive' : null),
  );
}

export function workbook(data) {
  const { coverage, exclusions, integrity } = scope(data);
  const { passed, hash, host, trials, counts, median, finalTime, preview, traffic, final } = data;
  const highlight = (i) => (i === trials.length ? 'positive' : null);
  const phases = Object.keys(phaseNames);
  const runs = trials.flatMap((t) => [
    [t.pass, 'Control', t.before],
    [t.pass, 'Candidate', t.after],
  ]);
  return {
    sheets: [
      sheet(
        'Overview',
        [24, 88],
        [
          [
            'The Work Is Ours',
            'Clippendence Day ' + (data.media ? '0.10.0' : '0.9.0') + '    /    Paired performance review',
          ],
          ['Pass 20', finalTime + '. Previews went from ' + preview + '.'],
          [
            'Final traffic',
            traffic +
              '. Bytes count UTF-8 tool request and reply JSON, excluding protocol framing and handshakes.',
          ],
          ['20 passes', counts + '. Median paired change was ' + describe(median) + '.'],
          ['Comparison', method],
          ['Reading the results', savings],
          ['Scope', coverage],
          ['Evidence', integrity + ' Separately, ' + passed + ' automated tests passed.'],
          ['Timing', clock],
          ['Outside the run', exclusions],
          ['Latency', quantiles],
          [
            'Tool tables',
            'Compare all 20 pairs in All tools and pass 20 in Final tools. Both tabs sort by cumulative control time and show connections separately.',
          ],
          ['Limits', caveat],
          ['Environment', host],
          ['Server SHA-256', hash],
          ...(data.comparison
            ? [
                ['Server builds', data.comparison.method],
                ['Refactor', data.comparison.result],
                ['List timing', data.comparison.limit],
                ['New SHA-256', data.comparison.updated],
              ]
            : []),
        ],
        52,
        (i) => (i <= 3 ? 'positive' : null),
      ),
      sheet(
        'Compare',
        [9, 17, 18, 16, 14, 15, 12],
        [
          ['Pass', 'Control ms', 'Candidate ms', 'Saved ms', 'Saved %', 'Result', 'Matches'],
          ...trials.map((t) => [
            t.pass,
            t.before.ms,
            t.after.ms,
            round(t.before.ms - t.after.ms),
            round(t.saved),
            t.result,
            34,
          ]),
        ],
        27,
        (i, row) => (row[5] === 'Slower' ? 'slower' : highlight(i)),
      ),
      sheet(
        'Changes',
        [8, 27, 42, 42],
        [
          ['Pass', 'Story beat', 'Creative revision', 'Optimization introduced'],
          ...trials.map((t) => [t.pass, t.scene, t.revision, t.action]),
        ],
        68,
        highlight,
      ),
      sheet(
        'Phases',
        [8, 15, 13, 15, 15, 15, 15, 14],
        [
          ['Pass', 'Run', 'Total ms', ...Object.values(phaseNames).map((label) => label + ' ms')],
          ...runs.map(([pass, label, run]) => [pass, label, run.ms, ...phases.map((key) => run.phases[key])]),
        ],
        30,
      ),
      sheet(
        'Traffic',
        [8, 13, 13, 12, 12, 14, 14, 14, 14],
        [
          [
            'Pass',
            'Calls before',
            'Calls after',
            'Sent B before',
            'Sent B after',
            'Reply B before',
            'Reply B after',
            'Total B before',
            'Total B after',
          ],
          ...trials.map(({ pass, before: a, after: b }) => [
            pass,
            a.calls,
            b.calls,
            a.input,
            b.input,
            a.output,
            b.output,
            bytes(a),
            bytes(b),
          ]),
        ],
        27,
        highlight,
      ),
      sheet(
        'Latency',
        [9, 17, 17, 17, 17, 17, 17],
        [
          [
            'Pass',
            'P50 ms before',
            'P50 ms after',
            'P95 ms before',
            'P95 ms after',
            'Preview calls before',
            'Preview calls after',
          ],
          ...trials.map(({ pass, before: a, after: b }) => [
            pass,
            round(a.median),
            round(b.median),
            round(a.p95),
            round(b.p95),
            a.times.preview_file.length,
            b.times.preview_file.length,
          ]),
        ],
        27,
        highlight,
      ),
      tools('All tools', trials),
      tools('Final tools', [final]),
      ...(data.media ? [sheet('Media', [8, 14, 14, 13, 15, 50], data.media.table, 40, highlight)] : []),
      ...(data.comparison
        ? [
            sheet('Server builds', [9, 10, 23, 12, 15, 25], data.comparison.table, 32, (i, row) =>
              row[2] === 'Refactor' ? 'positive' : null,
            ),
          ]
        : []),
    ],
  };
}

export function releaseNotes(data, deliveryHash) {
  const { coverage, exclusions, integrity } = scope(data);
  const { passed, hash, counts, median, finalTime, preview, traffic } = data;
  const paragraphs = [];
  const body = (text, style = {}) => paragraphs.push({ text, fontSize: 11.5, spacingAfterPt: 6, ...style });
  const title = (text, subtitle) => {
    body(text, { style: 'title', fontSize: 23, pageBreakBefore: paragraphs.length > 0, keepNext: true });
    body(subtitle, { italic: true, spacingAfterPt: 9 });
  };
  const heading = (text) =>
    body(text, { style: 'heading1', fontSize: 15, keepNext: true, spacingBeforePt: 9, spacingAfterPt: 4 });

  if (data.media) mediaRelease({ title, heading, body });
  else {
    title(
      'Clippendence Day 0.9.0',
      'FamousAspect, LLC    /    Release report    /    ONLYOFFICE Desktop Editors',
    );
    heading('0.7    Control what the agent can change');
    body(
      'Share an open file as read-only or restrict writes across the server. Activity history shows the last 30 requests in the sidebar and 100 write attempts on the server without recording document contents.',
    );
    body(
      'Before a managed edit, the server saves a recovery copy. Close the file and restore from history. The server checks the current revision first. For changes in a live editor, use Undo.',
    );
    heading('0.8    Set up a working connection');
    body(
      'The setup kits for Windows x64, Linux x64 and macOS on Apple silicon include Node.js. Choose which MCP clients to configure, run a health check and try a practice workbook. Setup preserves existing manual registrations and supports rollback.',
    );
    body(
      'Automatic updates are optional. They require a trusted public key in the build and a signed release. Development builds without that key cannot install updates automatically.',
    );
    heading('0.9    Work in your own language');
    body(
      'The sidebar adds keyboard navigation, connection diagnostics and offline privacy help. It supports English, Spanish, French, German, Portuguese, Japanese and Simplified Chinese. Light and dark icons come in five sizes.',
    );
    heading('Engineering changes');
    body(
      'We separated pairing from tool registration, sidebar controls from request handling, and installation steps from file operations. The server reads up to four file records at once, stages independent writes together and reuses validated preview data.',
    );
    heading('What still requires hands-on review');
    body(
      'Check installation, pairing, live edits, Undo and revocation in the target editor and client. Automated checks cannot confirm every client version or establish marketplace approval.',
    );
  }
  title('The Work Is Ours', 'Performance review    /    20 creative revisions    /    40 fresh runs');
  heading('Final comparison');
  body('Elapsed time went from ' + finalTime + '. Preview time went from ' + preview + '.', { bold: true });
  body(
    'The workflow went from ' +
      traffic +
      '. Across 20 passes, the optimized runs were faster in ' +
      data.trials.filter((t) => t.saved > 0).length +
      ' and slower in ' +
      data.trials.filter((t) => t.saved < 0).length +
      '. The median paired change was ' +
      describe(median) +
      '.',
  );
  heading('How to read the numbers');
  body(method + ' ' + caveat);
  body(clock + ' ' + exclusions);
  heading('What passed');
  body(passed + ' automated tests passed separately from the timed runs. ' + coverage);
  body(
    integrity + ' Both slide packages carried ten timed slides and ten sets of notes for a one-minute show.',
  );
  if (data.comparison) {
    heading('Server changes measured separately');
    body(data.comparison.method);
    body(data.comparison.result + ' The listing test ran separately. Run times vary with machine load.');
  }
  heading('Delivery checks');
  const build = data.comparison
    ? 'The refactored server created these files.'
    : hash === deliveryHash
      ? 'The delivery used the benchmark build.'
      : 'A different build produced the delivery. The timings apply only to the measured build.';
  body(
    build +
      (data.media
        ? ' All 35 previews and four media payloads matched pass 20.'
        : ' All 34 final previews matched pass 20. Image matches confirm visual consistency. Review the creative choices before publication.'),
  );
  body(
    'See the performance workbook for individual changes, phase times, traffic, call latency and the measured server fingerprint.',
  );
  return { paragraphs };
}

export async function deliverReports(call, data, final) {
  assert.equal(final.rendered, 34);
  if (data.comparison) assert.equal(final.bundleHash, data.comparison.updated);
  assert.deepEqual(final.previewHashes, data.finalHashes, 'Delivery differs from pass 20.');
  assert.match(final.bundleHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(final.mediaProof, data.media?.proof, 'Delivery differs from the measured form or media.');
  const outputs = data.media ? mediaReports : reportNames;
  const reports = [releaseNotes(data, final.bundleHash), workbook(data)];
  for (const [index, name] of outputs.entries()) {
    await call('create_file', { name, content: reports[index] });
  }
  const manifest = [...names, ...(data.media ? extras : []), ...outputs];
  const inventory = await call('list_files');
  assert.deepEqual(inventory.files.map((f) => f.name).sort(), manifest.toSorted());
  for (const name of manifest) {
    const index = outputs.indexOf(name);
    const check = await call('verify_file', { name, includeContent: index >= 0, render: index === 0 });
    assert.ok(check.verified && check.bytes > 0, 'Could not verify ' + name);
    if (index >= 0) assert.deepEqual(check.content, reports[index]);
    if (index === 0) assert.equal(check.printedPages, 2, 'Review release report pagination.');
    if (index === 1) assert.equal(check.sheets, reports[index].sheets.length);
  }
  return manifest;
}

async function main() {
  const args = process.argv.slice(2);
  const print = args.includes('--markdown');
  const values = args.filter((arg) => arg !== '--markdown');
  assert.ok(
    values.length === 1 && /^\d+$/.test(values[0]) && args.length === 1 + Number(print),
    'Usage: node examples/the-work-is-ours/release-report.mjs TESTS_PASSED [--markdown]',
  );
  const { CLIPPENDENCE_BENCH_LOG: log, CLIPPENDENCE_DELIVERY: path } = process.env;
  assert.ok(log, 'Set CLIPPENDENCE_BENCH_LOG to the private NDJSON file.');
  const data = await review(log, Number(values[0]), process.env.CLIPPENDENCE_COMPARE_LOG);
  if (print) return process.stdout.write(markdown(data));
  assert.ok(path?.trim(), 'Set CLIPPENDENCE_DELIVERY to a fresh output folder.');
  const workspace = resolve(path);
  // list_files checks managed files. Also reject folders containing unrelated files.
  try {
    assert.equal((await readdir(workspace)).length, 0, 'Choose a fresh, empty delivery folder.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const final = await runPromo({
    round: 20,
    optimized: true,
    workspace,
    sweep: false,
    includeMedia: !!data.media,
  });
  const { call, client } = await connect(undefined, { CLIPPENDENCE_WORKSPACE: workspace });
  try {
    const files = await deliverReports(call, data, final);
    console.log('Verified all', files.length, 'files and matched the final campaign.');
    console.log(files.join('\n'));
  } finally {
    await client.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
