import { mock } from 'node:test';

// Only this child process uses virtual time. IPC keeps clock controls off the MCP channel.
mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
process.on('message', milliseconds => {
  mock.timers.tick(milliseconds);
  process.send('advanced');
});
