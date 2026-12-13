// Do not start cleanup while sibling operations still own temporary files.
export async function drain(tasks) {
  const results = await Promise.allSettled(tasks);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
}

// Limit queued file reads or converter jobs. Stop assigning work on failure,
// and wait for the other workers before closing their shared resources.
export async function pooled(items, count, action) {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Expected a positive worker count.');
  const pending = items.values();
  let failed = false;
  async function worker() {
    while (!failed) {
      const next = pending.next();
      if (next.done) return;
      try {
        await action(next.value);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  await drain(Array.from({ length: count }, worker));
}
