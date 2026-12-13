import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {diagram} from '../authoring/diagram.mjs';
import {cut, frame, improvements} from '../examples/the-work-is-ours/anthem.mjs';

test('the twenty classroom storyboards stay distinct and span one minute each', () => {
  const boards = new Set();
  assert.equal(improvements.length, 20);
  for (let pass = 1; pass <= 20; pass++) {
    const scenes = cut(pass);
    assert.equal(scenes.length, 10);
    let elapsed = 0;
    for (const scene of scenes) {
      assert.equal(scene.start, elapsed);
      elapsed += scene.duration;
    }
    assert.equal(elapsed, 60);
    const board = diagram.schema.parse({pages: scenes.map(scene => frame(scene, pass))});
    boards.add(JSON.stringify(board));
  }
  assert.equal(boards.size, 20);
});

test('the published captions follow the final script and fit their scenes', async () => {
  const source = new URL('../examples/the-work-is-ours/film/anthem-voice.json', import.meta.url);
  const cues = JSON.parse(await readFile(source, 'utf8'));
  let end = 0;
  for (const cue of cues) {
    assert.ok(cue.start >= end && cue.end > cue.start && cue.end <= 60);
    end = cue.end;
  }
  for (const scene of cut(20)) {
    const lines = cues.filter(c => c.start >= scene.start && c.end <= scene.start + scene.duration);
    assert.equal(lines.map(c => c.text).join(' '), scene.vo);
  }
});
