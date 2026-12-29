# First Ranger

Running routes (5 to 21 km) and road rides (18 to 127 km) in US cities: pick a city, compare its routes by
color, see each one in 3D with its climbs and Strava segments, and take the GPX to Strava or Garmin Connect.
Buildless; serve the repository root and open `/e-labs/first-ranger/`. A link can name a sport, a city, a route
and the turned direction: `#washington-dc/monuments`, `#ride/chicago/montrose`, `#ride/chicago/montrose/reverse`;
`#koms` and `#ride/koms` open the KOM targets.

| Tab | What it shows |
|---|---|
| Cities | The US map, the cities by region, and a search over cities, routes and landmarks |
| Routes | The city's routes by color; distance, climb, steepest part, time at your pace, traffic, paved share, direction, climbs, Strava segments, weather |
| Stops | Landmarks in order, with the height profile |
| KOMs | Strava segments around Champaign-Urbana that the owner could win, best chance first: time and pace to beat, his own times, estimate, streets, wind and a map |
| Export | GPX per route in the chosen direction, the import steps, and a QR code to open the route on a phone |

On the map: `Fly` follows a small runner, or a rider on the owner's Cannondale Synapse, along the route at 1×, 2× or 4×; `3D` raises the terrain and the buildings, with shadows for the time of day and
the route's landmark buildings in its color; `Water` shows fountains and restrooms; aerial photos; the line can be
colored by slope or by type of road.

## Files

```
tools/plan.mjs, plan/      the courses added since 2026-12-25: via points, stops, texts   ← edit here
tools/route.mjs            plan → routed lines with road types and heights, in tools/source/
tools/graph.mjs, net.mjs   the router (OpenStreetMap ways, three modes) and its cached downloads from three servers
tools/ground.mjs, reground.mjs   10 m ground heights, bridges drawn straight
tools/segments.mjs         places Strava segments on the courses → tools/source/_segments.json
tools/kom.mjs              estimate and chance per KOM target → data/kom.json (called by build.mjs)
tools/source/              run cities, ride/ cities, _order, _segments, _strava, _kom
tools/build.mjs            writes data/ and gpx/
data/cities.json           index: cities, routes, shapes, stop names; rides under `ride`
data/<city>.json, data/ride/<city>.json    loaded when a city opens
gpx/*.gpx                  track, heights and stops as waypoints
js/geo.js                  distances, line format, heights, climbs, directions, GPX (browser and Node)
js/sky.js                  sun position and building shadows
js/style.js                light and dark base map
js/app.js                  the app
js/kom.js                  the KOMs tab
js/avatar.js               the runner and the rider of the fly-along (Three.js, loaded with the first flight)
tools/avatar/              shapes both and bakes them with the bicycle into assets/avatar/*.bin.gz
```

```bash
node e-labs/first-ranger/tools/route.mjs ride chicago   # after editing plan.mjs; needs the internet
node e-labs/first-ranger/tools/build.mjs                # after editing or routing
node --test e-labs/first-ranger/tests/data.test.mjs e-labs/first-ranger/tests/avatar.test.mjs
node e-labs/first-ranger/tools/avatar/bake.mjs          # after editing tools/avatar/ or the Road Bike Project's geometry
```

**Adding a city or a route.** Add it to `plan.mjs` or to a file in `plan/` (`kit.mjs` there explains the short form), list a new city in `tools/source/_order.json`, run `route.mjs`,
read what it prints (busy roads, unpaved parts, turn-backs) and build. The router looks for ways 0.8 to 2.2 km around the
line between two waypoints, further when they lie far apart. A trail that bends away from it needs a waypoint on the
trail, and a short spur in the result means that a waypoint lies beside it. When a map-data server is down, `FR_MIRROR=1`
or `2` starts with another one. The first 81 runs were drawn before `plan.mjs`;
edit those in `tools/source/<city>.json`. The tests want 5 to 21.2 km for runs and 17.5 to 130 km for rides, a finish at
the start, stops within reach of the line, at least 30 % of the longer of any two routes of a city on its own ground,
and for rides no motorway or trunk road and at most 11 % on busy roads.

## Directions, climbs and segments

- A loop can be taken clockwise or counterclockwise; a route that is not a clear loop names its first leg (north first,
  south first). The app and the GPX follow the choice. Where one-way streets force another way back, the ride stores
  a second line (`back`). `only` marks a course that works one way (Red Rock Canyon is a one-way road).
- Climbs come from the ground heights: at least 12 m up over 250 m or more, averaging 3 % or more.
- Strava segments: `_strava.json` holds each route's page on the owner's Strava and the segments that page lists,
  with the kilometre where each starts and ends. `_segments.json` adds those that run the other way round.
  Left out: segments the course only partly follows, and on rides those down hills of 3 % and more (safety).
  Do not commit activity tracks.

## KOM targets

- `_kom.json` holds the owner's best efforts (`me`) and, for each segment, what its Strava page said on the `checked` date:
  record time and date, number of athletes, his times, line and heights. No names of other athletes.
- **Estimate.** `me.*.good` is an optimistic time per distance, set a little ahead of his recent bests. Runs: each segment
  counts as its flat equivalent (Minetti's energy cost, with about half the credit downhill). Rides: the power he can hold
  for that long, ridden over the segment's heights, with a helpful wind (`tail`, m/s at rider height) when it is mostly straight,
  plus about 3 s for each right-angle corner. Stop signs and signals are not known. A faster time of his own replaces the estimate.
- **Chance.** The estimate against the record on a bell curve, 5 % wide on runs and 9 % on rides, wider on short segments, where GPS
  decides a second or two. Targets under 3 % are left out, as are segments Strava flags as hazardous
  and, on rides, steep descents, gravel, cyclocross laps and private paths (surface and access from OpenStreetMap).
- `read` in `_kom.json` counts the segment pages read, out of some 1,350 in the area; the app says so.
- It is a guess to choose targets by, not a forecast. Records change: read the pages again before relying on one.

## The figures of the fly-along

- `body.js` shapes a runner and a rider (helmet, glasses, jersey, bibs, shoes) as one smooth skin over 13 bones; `bake.js` works out
  24 poses of a stride and 36 of a pedal turn, takes the bicycle from `road-bike/js/geo` and thins it out.
- `kits.js` holds their clothes, painted from photographs: the rider wears the 2026 kit of UAE Team Emirates-XRG, the runner the
  adidas kit of the 2026 London Marathon (first official marathon under two hours). The lettering is simplified and drawn by hand;
  names and marks belong to their owners, and nobody here is sponsored. For a new season, change `kits.js` and run
  `node tools/avatar/bake.mjs rider runner`. The back of the singlet was not in the photographs: it is left plain.
- The figure stands on a small transparent canvas in a map marker, is drawn from the side the map is seen from. It is larger
  than life: the ring under it marks the exact place and takes the route's color.
- With reduced motion the camera stays still and the figure moves along the line.

## Sources and limits

- Routes are drawn on OpenStreetMap from one start per city that is easy to reach (a few have their own). They were
  checked on maps, not on foot or by bike. Closures were checked on the date in `_order.json`.
- `Off the road` is the share on paths, sidewalks and pedestrian streets. `Paved` counts only the length
  whose surface is mapped, and reads "Not mapped" below 30 %.
- Heights are open terrain data at 10 m. `Climb` is an estimate.
- Water and restrooms are those mapped within 70 m. Many are off or closed in winter.
- Map: MapLibre GL 5.24.2 (jsDelivr, pinned by hash), OpenFreeMap vector tiles, OpenStreetMap data, open Terrain
  Tiles, USGS aerial photos and Open-Meteo weather; no keys. If the map fails to load, the lists and GPX files still work.
