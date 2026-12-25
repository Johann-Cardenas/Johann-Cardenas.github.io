// Real wheels for the scenes that need one: Gear3D's own tire, rim and hub, built from a vehicle in
// its library. Millimetres; the group's origin is the wheel centre, the axle runs along z.
import { T, ROOT } from './studio.js';
import { resolveLayout } from '../../../e-labs/gear3d/src/core/layout.js';
import { setNominalTable } from '../../../e-labs/gear3d/src/core/tires.js';
import { buildAssembly } from '../../../e-labs/gear3d/src/geometry/assembly.js';
import { ensureVehicleBody, styleVehicleBody } from '../../../e-labs/gear3d/src/geometry/vehicleBody.js';
import { MaterialLibrary } from '../../../e-labs/gear3d/src/scene/materials.js';

const json = (p) => fetch(new URL('e-labs/gear3d/src/data/' + p, ROOT)).then((r) => r.json());
let lib;
async function library() {
  if (lib) return lib;
  const load = async (dir) => {
    const idx = await json(`${dir}/index.json`), files = idx.files || idx;
    const all = await Promise.all(files.map((f) => json(`${dir}/${typeof f === 'string' ? f : f.file || f.path}`)));
    return all.flatMap((d) => d.units || d);
  };
  setNominalTable((await json('tires.json')).nominal);
  lib = [...await load('trucks'), ...await load('aircraft')];
  return lib;
}

export async function count() { const l = await library(); return { all: l.length, vehicles: l.filter((u) => u.kind !== 'schematic').length }; }

export async function vehicle(id, { body = false, chassis = false, filter = () => true } = {}) {
  const unit = (await library()).find((u) => u.id === id);
  if (!unit) throw new Error('no unit ' + id + ': ' + lib.map((u) => u.id).join(' '));
  if (body) await ensureVehicleBody(unit, new URL('e-labs/gear3d/assets/', ROOT).href);
  const layout = resolveLayout(unit), materials = new MaterialLibrary({ seed: 'gear3d-01' });
  const assembly = buildAssembly(layout, materials, { showAxles: true, quality: 'high', minQuality: 'high', seed: 'gear3d-01' });
  assembly.setWheelFilter(filter, { ghost: false, vehicleBody: body, chassis });
  await new Promise((r) => setTimeout(r, 1200));     // CC0 surface maps swap in when they arrive
  // the app keeps rubber light enough for white publication figures; on this stage it can be black
  const seen = new Set();
  assembly.root.traverse((o) => { for (const m of [].concat(o.material || [])) if (!seen.has(m) && [0x2a2f35, 0x24282e].includes(m.color?.getHex())) { seen.add(m); m.color.multiplyScalar(.5); m.envMapIntensity = .7; } });
  return { unit, layout, assembly, root: assembly.root, styleBody: (o) => assembly.root.traverse((g) => { if (g.releaseGeometry) styleVehicleBody(g, o); }) };
}

/** One wheel position (all its tires) of a vehicle, centred on its axle. Millimetres, rolling along x. */
export async function wheel(id, pick) {
  const v = await vehicle(id), ids = new Set(v.layout.wheels.filter(pick).map((w) => w.id));
  if (!ids.size) throw new Error('no wheel: ' + JSON.stringify(v.layout.wheels.slice(0, 3)));
  v.assembly.setWheelFilter((w) => ids.has(w.id), { ghost: false, vehicleBody: false, chassis: false });
  v.root.traverse((o) => { if (o.name === 'structure' || o.name === 'chassis') o.visible = false; });
  v.root.scale.setScalar(1);
  const ws = v.layout.wheels.filter((w) => ids.has(w.id)), mean = (k) => ws.reduce((s, w) => s + w[k], 0) / ws.length;
  v.root.updateMatrixWorld(true);
  const spin = new T.Group(), out = new T.Group();
  v.root.position.set(-mean('y'), -ws[0].geometry.staticLoadedRadius, -mean('x'));
  spin.add(v.root); out.add(spin); out.rotation.y = -Math.PI / 2;      // the wheel's outer face looks at the camera (+z)
  return { group: out, layout: v.layout, wheels: ws, geometry: ws[0].geometry, roll: (a) => { spin.rotation.x = -a; } };
}
