// node --test e-labs/first-ranger/tests/avatar.test.mjs
// The figures of the fly-along: the baked packs must be whole, and small enough for a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), BONES = 13;
function pack(name) {
  const gz = readFileSync(path.join(HERE, `assets/avatar/${name}.bin.gz`)), raw = gunzipSync(gz), b = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const n = new DataView(b).getUint32(0, true); return { gz: gz.length, b, at: 4 + n, head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) };
}
const packs = Object.fromEntries(['runner', 'rider', 'bike'].map((n) => [n, pack(n)]));

test('the packs are small, and every triangle and weight points at something', () => {
  assert.ok(Object.values(packs).reduce((s, p) => s + p.gz, 0) < 450e3);
  for (const [name, p] of Object.entries(packs)) for (const [k, m] of Object.entries(p.head.mesh)) {
    const at = `${name}/${k}`; assert.ok(m.i % 3 === 0 && m.i > 300 && m.n < 65536, at);
    assert.ok(Math.max(...new Uint16Array(p.b, p.at + m.idx, m.i)) < m.n, at + ' index');
    if (m.bi == null) continue;
    const w = new Uint8Array(p.b, p.at + m.bw, m.n * 4), j = new Uint8Array(p.b, p.at + m.bi, m.n * 4);
    for (let i = 0; i < m.n; i++) assert.ok(Math.abs(w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3] - 255) <= 3, `${at} weights of ${i}`);
    assert.ok(Math.max(...j) < BONES, at + ' bone');
  }
});
test('runner and rider have a full cycle of poses, with no bone changing length', () => {
  for (const name of ['runner', 'rider']) {
    const { bind, poses } = packs[name].head, long = (v, j) => Math.hypot(v[j * 9 + 3] - v[j * 9], v[j * 9 + 4] - v[j * 9 + 1], v[j * 9 + 5] - v[j * 9 + 2]);
    assert.ok(poses.length >= 12, name); assert.equal(bind.length, BONES * 9);
    const unit = Math.max(...Array.from({ length: BONES }, (_, j) => long(bind, j)));
    for (const p of poses) for (let j = 0; j < BONES; j++) assert.ok(Math.abs(long(p, j) - long(bind, j)) < 0.06 * unit, `${name} bone ${j}: ${long(p, j)} for ${long(bind, j)}`);
  }
});
test('the bicycle has the wheelbase and wheels of the owner’s Synapse, and both wheels touch the ground', () => {
  const p = packs.bike, m = p.head.mesh; assert.ok(Math.abs(m.front.at[0] - m.rear.at[0] - 0.974) < 0.01, 'wheelbase');
  for (const w of [m.front, m.rear]) { // a wheel is stored round its own axle
    const q = new Int16Array(p.b, p.at + w.pos, w.n * 4); let r = 0; for (let i = 0; i < w.n; i++) r = Math.max(r, Math.hypot(q[i * 4], q[i * 4 + 1]) / 16000);
    assert.ok(Math.abs(r - 0.337) < 0.006 && Math.abs(w.at[1] - r) < 0.006, `radius ${r}, axle at ${w.at[1]}`);
  }
});
