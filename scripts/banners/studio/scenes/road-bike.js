// The Road Bike Project in its own viewer, framed as its banner; the cranks turn once per loop in a
// 2:1 gear, so the wheels come back to where they started.
import { ROOT } from '../studio.js';
import { createViewer } from '../../../../e-labs/road-bike/js/viewer.js';
import { decodeParams } from '../../../../e-labs/road-bike/js/state.js';
const q = new URLSearchParams(location.search);
export const card = async () => {
  const [cfd, fe, g] = await Promise.all(['data/cfd/yaw00_dx8.json', 'data/fe/frame.json', 'data/geometry.json'].map((u) => fetch(new URL('e-labs/road-bike/' + u, ROOT)).then((r) => r.json())));
  return { app: 'Road Bike Project', eyebrow: 'Digital twin', title: 'Synapse Carbon', sub: 'SolidWorks · CFD · Abaqus', specs: [['CAD PARTS', '53'], ['CdA · BIKE', cfd.summary.CdA_m2.toFixed(2) + ' m²'], ['FIRST MODE', fe.modes[0].hz.toFixed(0) + ' Hz'], ['STACK / REACH', `${g.stack_mm} / ${g.reach_mm}`]] };
};
export async function own(canvas) {
  const lab = document.createElement('div'); document.body.append(lab);
  const [g, cat] = await Promise.all(['geometry', 'components'].map((n) => fetch(new URL(`e-labs/road-bike/data/${n}.json`, ROOT)).then((r) => r.json())));
  const v = createViewer(canvas, lab, g); v.setQuality('ultra');
  v.setConfig(cat.default_config, cat, { ...decodeParams('', g.fit_defaults), crank_deg: 32, steer_deg: 8, ring: 'small', cog: 5 });
  const L = v.info.layout; window.GEAR = [L.rings, L.cogs, L.ri, L.ci];
  const at = (q.get('at') || '-300,570,0').split(',').map(Number);
  v.camera(+(q.get('th') || 1.2), +(q.get('ph') || 1.43), +(q.get('r') || 3350), at);
  await new Promise((r) => setTimeout(r, 900));
  return (t) => { v.setCrank(32 + 360 * t); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))); };
}
