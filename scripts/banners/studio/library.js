// Gear3D's vehicle library: axle layouts and the number of vehicles.
import { ROOT } from './studio.js';
import { resolveLayout } from '../../../e-labs/gear3d/src/core/layout.js';
import { setNominalTable } from '../../../e-labs/gear3d/src/core/tires.js';
const json = (p) => fetch(new URL('e-labs/gear3d/src/data/' + p, ROOT)).then((r) => r.json());
export async function library() {
  const load = async (dir) => { const idx = await json(`${dir}/index.json`), files = idx.files || idx; return (await Promise.all(files.map((f) => json(`${dir}/${typeof f === 'string' ? f : f.file || f.path}`)))).flatMap((d) => d.units || d); };
  setNominalTable((await json('tires.json')).nominal);
  const all = [...await load('trucks'), ...await load('aircraft')];
  return { vehicles: all.filter((u) => u.kind !== 'schematic').length, layout: (id) => { const u = all.find((v) => v.id === id); if (!u) throw new Error('no unit ' + id); return resolveLayout(u); } };
}
