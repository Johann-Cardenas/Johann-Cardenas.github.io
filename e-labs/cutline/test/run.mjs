/* Cutline test suite — `node test/run.mjs` (or `npm test`). No dependencies. */
import { summary } from './harness.mjs';

const suites = [
    './timeline.test.mjs',
    './audio.test.mjs',
    './media.test.mjs',
    './mix.test.mjs',
    './render.test.mjs',
    './text.test.mjs',
    './multicam.test.mjs',
    './library.test.mjs',
    './songs.test.mjs',
    './bundle.test.mjs',
    './year.test.mjs'
];

for (const s of suites) {
    const mod = await import(s);
    await mod.default();
}
summary();
