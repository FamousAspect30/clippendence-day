import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { drain, pooled } from '../workers.mjs';

test('cleanup cannot race a still-running sibling after a write fails', async () => {
  let finished = false;
  const sibling = setImmediate().then(() => {
    finished = true;
  });
  await assert.rejects(drain([Promise.reject(Error('write failed')), sibling]), /write failed/);
  assert.equal(finished, true);
});

test('a bounded pool runs each item once and caps work in flight', async () => {
  const inputs = Array.from({ length: 30 }, (_, i) => i);
  let active = 0,
    peak = 0;
  const visited = [];
  await pooled(inputs, 4, async (item) => {
    peak = Math.max(peak, ++active);
    visited.push(item);
    await setImmediate();
    active--;
  });
  assert.deepEqual(visited, inputs);
  assert.equal(peak, 4);
  assert.equal(active, 0);
  await assert.rejects(
    pooled(inputs, 0, () => {}),
    RangeError,
  );
});

test('a failed worker stops dispatch and still waits for outstanding jobs', async () => {
  const visited = [];
  await assert.rejects(
    pooled([1, 2, 3], 2, async (item) => {
      if (item === 2) throw Error('offline');
      await setImmediate();
      visited.push(item);
    }),
    /offline/,
  );
  assert.deepEqual(visited, [1]);
});
