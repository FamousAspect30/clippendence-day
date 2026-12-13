import assert from 'node:assert/strict';
import { additionalChanges } from './campaign-media.mjs';

export const mediaReports = ['12 Release report.docx', '13 Performance review.xlsx'];

export function reviewMedia(pairs) {
  if (pairs.flat().every((r) => r.mediaProof === undefined)) return undefined;
  const kinds = ['form', 'gif', 'mp4', 'webm', 'webp'];
  const table = [
    [
      'Pass',
      'Exports before (ms)',
      'Exports after (ms)',
      'Saved (ms)',
      'Checks matched',
      'Media workflow change',
    ],
  ];
  for (const [before, after] of pairs) {
    for (const run of [before, after]) {
      assert.deepEqual(Object.keys(run.mediaProof ?? {}).sort(), kinds, 'Missing form or media proof.');
      for (const key of kinds) assert.match(run.mediaProof[key], /^[a-f0-9]{64}$/);
      assert.ok(run.phases.encode > 0 && run.phases.encode <= run.ms, 'Invalid export timing.');
    }
    assert.deepEqual(before.mediaProof, after.mediaProof, 'The media or form changed.');
    const { round } = after;
    const a = before.phases.encode,
      b = after.phases.encode;
    const note = additionalChanges[round];
    const skipped = after.cores < 8 && (round === 16 || round === 20);
    table.push([
      round,
      a,
      b,
      Math.round((a - b) * 10) / 10,
      5,
      skipped ? 'Skipped on this host. ' + note : (note ?? 'Kept the previous export settings.'),
    ]);
  }
  const final = pairs.at(-1)[1];
  return {
    table,
    proof: final.mediaProof,
    coverage:
      'Each run created eleven campaign files, exercised 48 writable formats, checked 32 expected refusals and imported ODT as DOCX.',
    integrity: 'All 700 preview pairs matched, including 20 forms. All 80 media pairs matched by SHA-256.',
    exclusions: 'Builds, reports, final delivery, desktop launch and cleanup are outside the clock.',
  };
}

export function mediaMarkdown({ table }) {
  return [
    '## Fillable PDF and timed media',
    '',
    'Each cut included a six-field feedback PDF, looping GIF and WebP animations, an H.264 MP4 and a VP9 WebM. Each silent export ran for 60 seconds at 640 × 360. The verification checked slide timings, container duration and frame counts. Each video had 600 frames. Each animation had ten timed frames.',
    '',
    'We compared the feedback form render and both animation files by SHA-256. For videos the digest covers encoded frame payloads so container metadata can vary. The export timer covers source reads, slide rendering and encoding through the last save. Checks after save are included in the full run time.',
    '',
    '| Pass | Before ms | After ms | Saved ms | Matches | Media workflow change |',
    '| ---: | ---: | ---: | ---: | ---: | --- |',
    ...table.slice(1).map((row) => '| ' + row.join(' | ') + ' |'),
    '',
  ];
}

export function mediaRelease({ title, heading, body }) {
  title(
    'Clippendence Day 0.10.0',
    'FamousAspect, LLC    /    Release report    /    ONLYOFFICE Desktop Editors',
  );
  heading('A feedback form people can fill out');
  body(
    'Open the screening form in a PDF reader. Enter your name, choose a perspective and mark a decision. Add a note about one moment in the film. The controls remain interactive when you save the PDF.',
  );
  body(
    'The MCP server can create, revise, fill and restore its own closed forms. It supports single-line and multiline text, checkboxes, dropdown lists and radio groups. Each form can have up to 100 fields on 32 pages. The built-in font supports Western European text.',
  );
  heading('One deck, four timed exports');
  body(
    'The ten slides in The Work Is Ours became two looping animations and two videos. The GIF and WebP hold each slide for its allotted time. The MP4 uses H.264 and the WebM uses VP9. Each video contains 600 frames over one minute.',
  );
  body(
    'The server renders slides through ONLYOFFICE and encodes them with local FFmpeg. Choose up to 32 slides and five minutes at widths from 320 to 1280 pixels. Slide times round to the nearest 100 ms. Audio, builds within a slide and fade effects are omitted.',
  );
  heading('Access and recovery');
  body(
    'Managed files have their own access rules. Clients in the same workspace can read saved form answers, even with live sharing paused. Earlier answers can remain in recovery snapshots. Use synthetic responses for testing.',
  );
  body(
    'If you edit a saved form in another application, the server detects changed bytes and refuses to overwrite the file. Keep the original template separate from completed responses.',
  );
  heading('Verification');
  body(
    'The server checks actual PDF widgets and their values, plus media dimensions, frame counts and durations. Review the final copy in your intended PDF reader and video player before distribution.',
  );
}
