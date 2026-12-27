// Short form for the course lists in this folder; ../plan.mjs explains what the fields mean.
//   stops  one per line: name | lat,lon | note
//   way    left out: a loop through the stops and back to the first; 'ob': out through the stops and back the same way;
//          a list: stop numbers from 0 and [lat, lon] points, in riding order. A negative number turns back at that stop.
export function R(id, n, t, best, note, get, stops, way, more) {
  const list = stops.trim().split('\n').map((l) => { const [name, ll, b] = l.split('|').map((s) => s.trim()); return { n: name, ll: ll.split(',').map(Number), ...(b ? { b } : {}) }; });
  const at = (v) => (Array.isArray(v) ? v : v < 0 ? [...list[-v].ll, 1] : list[v].ll), up = list.map((_, i) => i), last = list.length - 1;
  const order = way === 'ob' ? [...up.slice(0, -1), -last, ...up.slice(0, -1).reverse()] : way || [...up, 0];
  return { id, n, t, best, note, get, stops: list, via: order.map(at), ...more };
}
