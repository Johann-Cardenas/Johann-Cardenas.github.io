// The 26-freedom movement model against the same fit held flat (14 freedoms),
// on a runner built in three dimensions whose joint angles are known. Paired,
// deterministic, no downloads. Errors do not depend on the machine; times do.
import { spatialRunner } from '../test/spatial-runner.mjs';
import { condition } from '../src/engine/signal/condition.js';
import { fitKinematicModel } from '../src/engine/model/kinematic.js';

const ANGLES = { thigh: 'thigh', kneeFlex: 'knee', footPitch: 'foot', ankle: 'ankle', elbowFlex: 'elbow' };
const SEEDS = [3, 14, 41];
const CASES = [
    ...[60, 120, 240].flatMap(fps => [0, 0.01, 0.02].map(noise => ({ fps, noise }))),
    { fps: 120, noise: 0.01, yawDeg: 15 },
    { fps: 120, noise: 0.02, still: true }
];
const STILL = { pelvisTurn: 0, pelvisList: 0, thoraxTurn: 0, thoraxList: 0, toeBend: 0, armOut: 0, forearmIn: 0 };

function rms(a, b, edge) {
    let sum = 0, count = 0;
    for (let f = edge; f < a.length - edge; f++) if (Number.isFinite(a[f])) { sum += (((a[f] - b[f]) % 360 + 540) % 360 - 180) ** 2; count++; }
    if (count < 0.9 * (a.length - 2 * edge)) throw new Error('Benchmark has too few measured frames.');
    return Math.sqrt(sum / count);
}

const cells = [];
for (const { fps, noise, yawDeg = 0, still = false } of CASES) {
    const sum = { flat: { ms: 0 }, full: { ms: 0 } };
    for (const seed of SEEDS) {
        const g = spatialRunner({ fps, durationS: 3, seed, cadenceSpm: 155 + seed % 40, noiseFrac: noise, driftFrac: noise / 2, yawDeg, ...(still ? STILL : {}) });
        const cond = condition(g.series, { fps });
        for (const freedom of ['flat', 'full']) {
            const start = performance.now(), model = fitKinematicModel(cond, { freedom });
            sum[freedom].ms += performance.now() - start;
            if (!model.available) throw new Error(`Benchmark model unavailable: ${model.reason}`);
            for (const [field, name] of Object.entries(ANGLES)) for (const s of ['L', 'R'])
                sum[freedom][name] = (sum[freedom][name] || 0) + rms(model.angles[s][field], g.truth[name + s], fps >> 2) / 2;
        }
    }
    const cell = { fps, noise, ...(yawDeg ? { yawDeg } : {}), ...(still ? { still } : {}) };
    for (const [k, v] of Object.entries(sum)) cell[k] = Object.fromEntries(Object.entries(v).map(([q, x]) => [q, +(x / SEEDS.length).toFixed(q === 'ms' ? 0 : 2)]));
    /* Every body that turns must gain. One that never turns and keeps its arms
       exactly in the plane is the flat model's own assumption; it pays for a
       freedom it does not use, by less than a degree. */
    const cost = still ? 1 : 0.02;
    for (const name of ['thigh', 'knee', 'elbow']) if (cell.full[name] > cell.flat[name] + cost)
        throw new Error(`The full model is worse than the flat one on the ${name}: ${JSON.stringify(cell)}`);
    cells.push(cell);
}
console.log(JSON.stringify({ passed: true, unit: 'deg RMS, mean of both sides and three seeds', reference: 'joint angles of a three-dimensional synthetic runner, in the plane of travel; not clinical validation', cells }, null, 1)
    .replace(/\{\s+("(?:ms|thigh)[^}]+?)\s+\}/g, (_, x) => `{ ${x.replace(/\s+/g, ' ')} }`));
