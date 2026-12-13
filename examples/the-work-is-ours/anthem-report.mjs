// The accepted pairs back both reports. Only the private log comes from disk.
// Pass a connected MCP caller from examples/production.mjs for document work.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { improvements, names, frame, cut } from './anthem.mjs';
import { campaignId } from './anthem-profile.mjs';

export const reports = ['07 Production notes.docx', '08 Twenty passes.xlsx'];
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const round = x => Math.round(x * 10) / 10;
const number = x => x.toLocaleString('en-US');
const sec = ms => (ms / 1000).toFixed(2);
const elapsed = (a, b) => sec(a) + ' s to ' + sec(b) + ' s';
const bytes = item => item.input + item.output;
const saved = (a, b) => 100 * (1 - b.ms / a.ms);
const change = pct => round(pct) === 0 ? 'unchanged to one decimal place'
  : Math.abs(round(pct)) + '% ' + (pct > 0 ? 'less time' : 'more time');
const outcome = (a, b) => a.ms === b.ms ? 'Tied' : a.ms < b.ms ? 'Slower' : 'Faster';
const pad = n => String(n).padStart(2, '0');
const stamp = value => pad(Math.floor(value / 60)) + ':' + pad(Math.floor(value % 60)) +
  (Number.isInteger(value) ? '' : '.' + pad(Math.round((value % 1) * 100)));

function validate(before, after, pass) {
  assert.ok(before && after, 'No complete control and candidate for pass ' + pass);
  assert.equal(before.pairId, after.pairId);
  assert.equal(before.bundleHash, after.bundleHash);
  assert.match(after.bundleHash, /^[a-f0-9]{64}$/);
  assert.equal(before.optimized, false);
  assert.equal(after.optimized, true);
  assert.deepEqual(after.changedPreviewIndices, []);
  assert.deepEqual(before.previewHashes, after.previewHashes);
  const clips = cut(pass);
  const timing = clips.map(s => Math.round(s.duration * 1000));
  assert.equal(timing.length, 10);
  assert.equal(timing.reduce((a,b) => a + b, 0), 60000);
  const brief = digest([names, clips, improvements[pass - 1]]);
  for (const r of [before, after]) {
    assert.equal(r.round, pass);
    assert.equal(r.briefHash, brief, 'Pass ' + pass + ' has a different creative brief.');
    assert.deepEqual(r.outputs, names);
    assert.ok(r.ms > 0 && r.calls > 0 && r.input > 0 && r.output > 0);
    assert.deepEqual(r.formatCounts, {written:48, refused:32, converted:1});
    assert.equal(r.rejected, 32);
    assert.equal(r.rendered, 34);
    assert.equal(r.checks[names[0]].sheets, 3);
    assert.equal(r.checks[names[1]].printedPages, 1);
    assert.equal(r.checks[names[2]].printedPages, 10);
    assert.equal(r.checks[names[5]].pages, 10);
    for (const name of [names[3], names[4]]) {
      assert.equal(r.checks[name].notes, 10);
      assert.deepEqual(r.checks[name].durationsMs, timing);
    }
    for (const [index, expected] of [[0,3],[1,1],[2,10],[3,10],[5,10]]) {
      const hashes = r.previewHashes[names[index]];
      assert.equal(hashes.length, expected);
      assert.equal(new Set(hashes).size, expected);
      hashes.forEach(hash => assert.match(hash, /^[a-f0-9]{64}$/));
      assert.equal(digest(hashes), r.fingerprints[names[index]]);
    }
  }
}

export async function readPairs(log) {
  const records = (await readFile(log, 'utf8')).split(/\r?\n/).filter(Boolean)
    .map(line => JSON.parse(line)).filter(r => r.campaignId === campaignId);
  assert.equal(improvements.length, 20);
  const pairs = improvements.map((_, i) => {
    const after = records.findLast(r => r.round === i + 1);
    assert.ok(after?.optimized, 'Finish the latest pair for pass ' + (i + 1));
    const before = records.findLast(r => r.pairId === after.pairId && !r.optimized);
    validate(before, after, i + 1);
    return [before, after];
  });
  assert.equal(new Set(pairs.map(([a]) => a.pairId)).size, 20);
  assert.equal(new Set(pairs.flat().map(a => a.home)).size, 40);
  assert.equal(new Set(pairs.flat().map(a => a.formatHome)).size, 40);
  assert.equal(new Set(pairs.map(([a]) => a.fingerprints[names[3]])).size, 20,
    'Each creative pass needs a visibly different deck.');
  return pairs;
}

const accent = {bold:true, fill:'#F8D479', color:'#172239'};
const warning = {bold:true, fill:'#FCE5D5', color:'#7C3414'};
function tab(name, widths, rows, height, special = () => ({})) {
  return {name, widths, rows, wrap:true, rowStyles:rows.map((r, i) => ({
    row:i + 1, fontSize:11, verticalAlign:'center', height:i ? height : 33,
    bold:i === 0, fill:i === 0 ? '#172239' : i%2 ? '#F3F6FA' : '#FFFFFF',
    color:i === 0 ? '#FFFFFF' : '#172239', ...(i ? special(i, r) : {})
  }))};
}

function evidence() {
  const prices = tab('Sources', [29,43,39], [
    ['US individual plans', 'Annual cost before tax', 'Vendor price pages'],
    ['Microsoft 365 Personal', '$99.99 at regular renewal. Word, Excel and PowerPoint share one subscription.', 'Microsoft Store • Personal'],
    ['Adobe Acrobat Standard', '$14.99 per month × 12 = $179.88 on an annual commitment billed monthly.', 'Adobe • Individuals'],
    ['If both renewals end', '$99.99 + $179.88 = $279.87', 'Potential annual fees avoided before replacement costs.'],
    ['What to compare', 'Check discounts, taxes, renewal dates and cancellation fees.', 'Cloud storage, AI and signing services may cost extra.'],
    ['Diagram files', 'The ONLYOFFICE diagram viewer is read-only.', 'No Visio fee enters the example.'],
    ['Scope', 'Prices checked 13 December 2026. Individual needs and actual prices vary.', 'Review the vendor terms and required features before switching.']
  ], 65, i => i === 3 ? accent : {});
  prices.links = [
    {address:'C2', url:'https://www.microsoft.com/en-us/microsoft-365/p/microsoft-365-personal/cfq7ttc0k5bf'},
    {address:'C3', url:'https://www.adobe.com/acrobat/plans.html'}
  ];
  return prices;
}

export async function makeReports(call, log, testCount) {
  assert.ok(Number.isInteger(testCount) && testCount > 0, 'Supply the number of tests that actually passed.');
  const pairs = await readPairs(log);
  const [a, b] = pairs.at(-1);
  const faster = pairs.filter(([x,y]) => x.ms > y.ms).length;
  const tied = pairs.filter(([x,y]) => x.ms === y.ms).length;
  const counts = faster + ' faster, ' + (20 - faster - tied) + ' slower, ' + tied + ' tied';
  const deltas = pairs.map(([x,y]) => saved(x,y)).sort((x,y) => x - y);
  const typical = change((deltas[9]+deltas[10])/2);
  const result = elapsed(a.ms,b.ms) + '    /    ' + change(saved(a,b));
  const traffic = number(bytes(a)) + ' to ' + number(bytes(b)) + ' bytes';
  const calls = a.calls + ' to ' + b.calls + ' MCP requests';
  const preview = elapsed(a.phases.preview,b.phases.preview);
  const clips = cut(20);
  const shapes = clips.reduce((n, s) => n + frame(s,20).shapes.length, 0);
  const countsLine = '20 pairs    /    ' + counts + '    /    median ' + typical;
  const tools = [...new Set(pairs.flat().flatMap(sample=>Object.keys(sample.tools)))];
  function workload(sample,tool){
    const ms=sample.measurements.filter(x=>x.name===tool).map(x=>x.ms).sort((a,b)=>a-b);
    if(!ms.length)return [0,0,null,null];
    const quantile=q=>round(ms[Math.ceil(ms.length*q)-1]);
    return [ms.length,round(ms.reduce((a,b)=>a+b)),quantile(0.5),quantile(0.95)];
  }
  const breakdown=tools.map(tool=>[tool,...workload(a,tool),...workload(b,tool)]).sort((x,y)=>y[2]-x[2]);
  const sheets = [
    tab('Summary', [26,83], [
      ['The Work Is Ours', 'Clippendence Day 0.6.1     /     FamousAspect, LLC     /     13 December 2026'],
      ['Final pass', result],
      ['All passes', countsLine],
      ['Final traffic', calls + '    /    ' + traffic],
      ['Final previews', preview + ' for the same 34 images.'],
      ['Output check', 'All 680 paired images matched by SHA-256. Each of the 20 storyboards produced a distinct deck.'],
      ['Method', 'Each pass rebuilt one creative revision twice in fresh profiles. The control used a fixed sequence. The candidate replayed cumulative optimizations.'],
      ['Reading the data', 'Positive values in Saved % mean the candidate took less time. Slower passes remain in the comparison. The median uses paired percentages.'],
      ['Included', 'Every run produced six campaign files and checked 48 writable formats, 32 expected refusals and one ODT import.'],
      ['Excluded', 'The clock omits builds, workspace setup, manual review, final delivery, desktop launch, cleanup and motion rendering.'],
      ['Traffic', 'Bytes count UTF-8 JSON tool arguments, tool names and replies. Connection handshakes and transport framing are excluded.'],
      ['Final tools','The last tab ranks calls by cumulative control time. P50 and P95 give the median and 95th percentile in milliseconds. Concurrent calls overlap. Connect is shown separately.'],
      ['Interpretation', 'Phases can overlap. Use total elapsed time to compare runs. The measurements reflect this workstation and workload.'],
      ['Price check', 'See Sources for the two US renewal prices, the annual calculation and what the example excludes.']
    ], 49, i => i <= 3 ? accent : {}),
    tab('Compare', [9,17,18,16,14,15,12], [['Pass','Control ms','Candidate ms','Saved ms','Saved %','Result','Matches'],
      ...pairs.map(([x,y]) => [x.round,x.ms,y.ms,round(x.ms-y.ms),round(saved(x,y)),outcome(x,y),34])],
      28, (i,r) => r[3] < 0 ? warning : i === 20 ? accent : {}),
    tab('Creative', [8,32,68], [['Pass','Editorial intent','Change on screen'],
      ...improvements.map(([intent,change],i) => [i+1,intent,change])], 50),
    tab('Code', [8,73,16,16], [['Pass','Cumulative change introduced','Preview calls before','Preview calls after'],
      ...improvements.map((row,i) => [i+1,row[2],...pairs[i].map(r => r.tools.preview_file.count)])], 42),
    tab('Traffic', [8,15,15,16,16,16,16,16,16],
      [['Pass','Calls before','Calls after','Sent B before','Sent B after','Reply B before','Reply B after','Total B before','Total B after'],
      ...pairs.map(([x,y]) => [x.round,x.calls,y.calls,x.input,y.input,x.output,y.output,bytes(x),bytes(y)])], 27),
    tab('Phases', [8,15,14,14,14,14,14,12,12],
      [['Pass','Run','Total ms','Create ms','Verify ms','Preview ms','Sweep ms','Renders','Refusals'],
      ...pairs.flat().map(r => [r.round,r.optimized?'Candidate':'Control',r.ms,r.phases.produce,
        r.phases.verify,r.phases.preview,r.phases.sweep,r.rendered,r.rejected])], 23,
      i => i%2 ? {} : {fill:'#E2ECF8'}),
    tab('Evidence', [8,30,39,39,12], [['Pass','Pair ID','Deck SHA-256','Server SHA-256','Matches'],
      ...pairs.map(([x,y]) => [x.round,x.pairId,y.fingerprints[names[3]],y.bundleHash,34])], 60),
    evidence(),
    tab('Final tools', [24,13,16,14,14,12,15,14,14], [['Pass 20','Calls before','Total ms before','P50 ms before','P95 ms before','Calls after','Total ms after','P50 ms after','P95 ms after'],...breakdown], 34, i=>i===1?accent:{})
  ];

  const paragraphs = [];
  const story = (text, style = {}) => paragraphs.push({ text, fontSize:11.5, spacingAfterPt:6, ...style });
  const page = (title, subtitle) => {
    story(title, {style:'title', fontSize:23, pageBreakBefore:paragraphs.length > 0, keepNext:true});
    story(subtitle, {italic:true, spacingAfterPt:9});
  };
  const head = text => story(text, {style:'heading1',fontSize:15,keepNext:true,spacingBeforePt:9,spacingAfterPt:4});

  page('The Work Is Ours', 'A 60-second film for ONLYOFFICE Desktop Editors    /    FamousAspect, LLC    /    13 December 2026');
  story('A fictional town meeting puts a price on a choice. Thirty children are coming on Monday. There are twenty-seven desks. One volunteer could redirect two personal subscription renewals to buy three more at $90 each, with $9.87 left for chalk.');
  head('The edit');
  let at = 0;
  for (const [i,s] of clips.entries()) {
    const start = at;
    at += s.duration;
    const label = s.name || s.title || s.beat || s.vo;
    story(pad(i+1) + '     ' + stamp(start) + ' – ' + stamp(at) + '     ' + label,
      {fontSize:11, spacingAfterPt:3});
  }
  head('Picture and sound');
  story('Keep the opening quiet. Build the rally one sentence at a time. Leave room around the dollar figures. Hold both costs long enough to compare them and keep the condition for saving visible with the total.');
  story('The three-sheet workbook sets the timing. The one-page script carries the spoken lines. The Visio board holds ' + number(shapes) + ' native shapes across ten pages. Each slide has its voice, motion and sound cues in the notes.');
  head('Screening order');
  story('Use the PPSX for a silent rehearsal, the PPTX to revise the edit and the ten-page PDF to check the frames. Slide advance depends on the player. The motion film has its own rendering pass.');

  page('What the numbers mean', 'US individual plans    /    Regular renewal rates before tax    /    13 December 2026');
  head('One person, two subscriptions');
  story('Microsoft 365 Personal renews at $99.99 a year in this example. Word, Excel and PowerPoint share that subscription. Count the fee once, even when all three apps appear on screen.');
  story('Adobe Acrobat Standard costs $14.99 per month on the annual plan billed monthly. Twelve payments total $179.88.');
  story('$99.99 + $179.88 = $279.87 a year before tax.', {bold:true, fontSize:13});
  story('Those annual fees can be avoided only if the viewer replaces both paid plans at renewal. Discounts, commitments and early cancellation fees affect the outcome. See the Sources tab in the workbook for links to both vendors.');
  head('What to check before switching');
  story('ONLYOFFICE Desktop Editors is free and open source. Check compatibility with the files and features you use. Cloud storage, AI models, hosting and signing services can add costs. ONLYOFFICE opens diagrams for viewing. The example assigns no savings to Visio.');
  head('What changed in 0.6.1');
  story('Windows, macOS and Linux packages now include setup guides for their own paths. The server looks for local editors, converters and font caches. A configured path takes precedence. Linux can also use installed Snap or Flatpak launchers.');
  story('CI on Windows x64, macOS on Apple silicon and Ubuntu x64 checked desktop pairing, two live workbooks, edits, revocation and PDF export. A test copy started automatically in the plugin folder. Plugin Manager installation is a separate manual check.');

  page('Twenty passes', '40 fresh profiles    /    20 creative revisions    /    680 matching image pairs');
  head('How the comparison works');
  story('For each pass, the MCP server built the same story twice from scratch. A fixed control ran first. The candidate replayed the cumulative optimizations through that pass. The two runs used the same server build. This measures their combined effect.');
  story('The changes include batch previews, smaller reads and concurrent checks. Some parallel steps require eight logical cores. The Creative and Code tabs show the editorial revision and the optimization tested at each step.');
  head('What we measured');
  story('On the final pass, production and verification went from ' + elapsed(a.ms,b.ms) + ' (' + change(saved(a,b)) + '). Previews went from ' + preview + '. Traffic went from ' + calls + ' and from ' + traffic + '.');
  story('Of 20 candidates, ' + faster + ' ran faster, ' + (20 - faster - tied) + ' ran slower and ' + tied + ' tied. The median result was ' + typical + '. These measurements reflect this workstation. Machine load and run order can affect small differences.');
  head('Checks and limits');
  story(testCount + ' automated tests passed. Each run checked 48 writable formats, 32 expected refusals and an ODT-to-DOCX import. After restart the driver verified the six campaign files and checked both presentations against the full minute of cues.');
  story('All 34 images matched within every pair, including pages rendered from the saved PDF. Every pass had a distinct deck. The hashes show whether the optimizations changed the pictures. Creative quality requires visual review.');
  story('Timing spans the MCP connections, saves, renders and checks. Builds, final delivery, desktop launch, manual review, reporting, cleanup and video rendering are outside the clock. Concurrent phases overlap.');

  for (const [name, content] of [[reports[0], { paragraphs }], [reports[1], { sheets }]]) {
    await call('create_file', { name, content });
    const notes = name === reports[0];
    const check = await call('verify_file', { name, includeContent:true, render:notes });
    assert.equal(check.verified, true);
    assert.deepEqual(check.content, content);
    if (notes) assert.equal(check.printedPages, 3, 'Review production notes pagination.');
    else assert.equal(check.sheets, sheets.length);
    console.log('Verified', name, notes ? check.printedPages + ' pages' : sheets.length + ' sheets');
  }
  const summary = { faster, tied, slower:20-faster-tied, typical, result, calls, traffic, preview, shapes };
  console.log(summary);
  return summary;
}
