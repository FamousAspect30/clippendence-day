import { resolve } from 'node:path';
import { runProduction, scratch } from './production.mjs';

process.env.CLIPPENDENCE_TEST_SERVER ??= resolve('dist/clippendence-day.mjs');
const home = await scratch();
console.log('Spot profile', home);
await runProduction(home);
console.log('Keep the two printed test directories only as long as needed for visual inspection.');
