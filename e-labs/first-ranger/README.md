# First Ranger

Recommended running routes, 5 to 21 km, in US cities: pick a city, compare its routes by color, see
what each one passes, and take the GPX to Strava or Garmin Connect. Buildless; serve the repository
root and open `/e-labs/first-ranger/`. A link can name a city and a route: `#washington-dc/monuments`.

| Tab | What it shows |
|---|---|
| Cities | The US map, and a search over cities, routes and landmarks |
| Routes | The city's routes by color; distance, climb, time at your pace, share off the road, paved share, mapped water and restrooms |
| Stops | Landmarks in running order, with the height profile |
| Export | GPX per route, the import steps, and a QR code to open the route on a phone |

`Fly` follows the route, `3D` tilts the map and raises the buildings, `Water` shows fountains and restrooms.

## Files

```
tools/source/<city>.json   routed line [lat, lon, height], stops, notes   ← edit here
tools/build.mjs            cleans heights, writes data/ and gpx/
data/cities.json           index: cities, routes, shapes, stop names
data/<city>.json           loaded when a city opens
gpx/*.gpx                  track, heights and stops as waypoints
js/geo.js                  distances, line format, heights (browser and Node)
js/style.js                light and dark base map
js/app.js                  the app
```

```bash
node e-labs/first-ranger/tools/build.mjs            # after editing a source file
node --test e-labs/first-ranger/tests/data.test.mjs
```

**Adding a city or a route.** Add `tools/source/<city>.json` (copy the shape of another one), list a new
city in `tools/source/_order.json`, set `checked` there to the day closures were checked, and build. The
tests want 5 to 21.2 km, a finish at the start, at least four stops within 260 m of the line, and at
least 30 % of the longer of any two routes of a city on its own ground.

## Sources and limits

- Routes were drawn on OpenStreetMap paths and sidewalks with BRouter, from one start per
  city that is easy to reach (a few have their own). They were checked on maps, not on foot. Closures were checked on the date in `_order.json`.
- `Off the road` is the share on paths, sidewalks and pedestrian streets. `Paved` counts only the length
  whose surface is mapped, and reads "Not mapped" below 30 %.
- Heights are terrain data that includes buildings and trees. The build takes a low percentile over 500 m
  and smooths it, so short hills are flattened and `Climb` is an estimate. `terrain` in a city's
  file sets the window: `flat` (Chicago, Miami) 1.2 km, `steep` (the West Coast cities) 300 m.
- Water and restrooms are those mapped within 70 m. Many are off or closed in winter.
- Map: MapLibre GL 5.24.2 (jsDelivr, pinned by hash) and OpenFreeMap vector tiles, OpenStreetMap data, no
  key. If the map fails to load, the lists and GPX files still work.
