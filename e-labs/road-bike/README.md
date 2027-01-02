# Road Bike Project: Synapse digital twin

A buildless E-Labs app for a Cannondale Synapse Carbon 51 (likely MY2012). Serve the repository
root (`python -m http.server 8000`) and open `/e-labs/road-bike/`.

| Tab | What it shows |
|---|---|
| Build | Procedural 3D model in the photographed paint; click a part for its spec sheet (beside the installed part, copyable as rows for a spreadsheet); pick parts, paint, tape colour and style, gloss/satin/matte frame, a colour for every component (22 finishes plus tyre sidewalls), fit and pose |
| CAD | The SolidWorks assembly: 53 parts, each volume- and centroid-checked |
| Aero | Wind tunnel at 40 km/h, head-on and in crosswind (yaw): drag by part, surface pressure, animated flow, a cut plane you slide or scan through the flow (speed, pressure, total-pressure loss, vorticity), wake and vortex-core isosurfaces, an unsteady playback of instantaneous snapshots, a bike that rolls and pedals in the selected gear, an on-stage colour key, yaw sweep, drag built up nose to tail, solver convergence, power vs speed |
| Structure | Abaqus shell model: five ISO 4210-6 load cases and the natural modes; a live beam model beside it |
| Gearing · Upgrades · Spec | Gear table, interface-checked upgrades, bill of materials |
| Fit | The owner on the Synapse and on the trainer bike: body angles, the saddle and bar changes to make step by step, what the film measured, and the mechanics of pedalling |

Typography is Archivo (SIL OFL, `assets/fonts/`), as on the GPR-Mount results site.

## Evidence

**C** confirmed · **L** listing or owner photo · **S** published reference · **M** must be measured.
`null` is unknown and never counted as zero.

From the owner's photos (`reference/photos/`, gitignored): Vittoria Rubino Pro 23-622 tyres,
Fulcrum Racing 622×15C wheels, FSA Gossamer BB30 50/34, Shimano 105 calipers and derailleur,
Serfas 155 saddle, the paint layout and the side-view tube heights (scaled from the rim).

## Bike fit

Two bikes, one rider, in the side view. Everything is pure functions in `js/model/`; `js/fit.js` is the panel and the stage.

- **Data**: `data/fit/bikefit.json` (rider, shoes, tape measurements of each bike, target ranges with their sources). What the
  visitor types is kept in their browser only (`roadbike-fit`). The trainer bike
  comes from the owner's tape and film (about 5 mm), with its own frame `geometry`; the Synapse is still read from a photo
  (±15 mm) and waits for a tape. Both are marked as such.
- **Never store the fitting video**, frames of it or the photos in the repository: only angles and lengths go into the data
  file (owner request; a test checks it).
- **Film** (`video` in the data file, 2027-01-01): six side clips of the trainer bike, 2,297 frames, 79 turns of the pedals.
  The camera was solved from the front wheel, the room's verticals and the tape lengths; a pose network marked the joints and
  one rigid leg was fitted to each whole clip. 95 % errors: knee ±9°, trunk ±4°, hip ±10°, elbow ±8°. The drawn rider follows the
  filmed knee curve at every crank angle (`knees` in `asFilmed`); tests hold drawing and film together. Side to side movement
  cannot be seen from the side: never claim it.
- **Steps** (`plan` of a bike): one change on top of the other. The first saddle step is smaller than the target because it has
  to be right for every knee angle the film's error allows; a test checks that. The last step names a stem that is sold
  (`stem`: spacers, length, angle), and `barAt` says where it puts the bar.
- **Position** (`bikefit.js`): saddle and bar are points from the bottom bracket, so a target is the same on both bikes. The
  saddle height follows the knee angle at the bottom (30 to 40°, filmed), the setback follows the knee over the pedal, and the
  trunk aims at 50° from horizontal on the hoods (45 to 55°) with soft elbows: ranges for recreational riders, not racers. The bar
  is only ever raised, and stays where it is when the trunk is upright enough.
  A change is shown with its 95 % range and only asked for when it stands out from that range.
- **Pedalling** (`pedal.js`): motion comes from the linkage at a steady cadence. The pedal force is not measured; it is the one
  that keeps the squared joint moments smallest while the cranks receive the power (Redfield and Hull 1986; Hull and Gonzalez
  1988), and the joint moments follow by inverse dynamics. The hips rise and fall, so a little power passes through them (`body`). The costs are tuned towards ten measured amateurs (Martín-Sosa et al.
  2025): the ankle comes out in full, the hip at about 70 %, the knee at only a third to a half. Use it to compare positions,
  not for absolute knee loads. Segment masses are Stride Lab's, and a test keeps them equal.
- **Muscles** are six groups per leg coloured by the joint moment they answer for, against their own peak. It is not EMG.
- **Trainer** (`js/geo/trainer.js`): a direct-drive trainer in place of the rear wheel, drawn for the filmed bike.
- **Rider** (`js/geo/rider.js`): the owner in the kit of the fit film (UAE Team Emirates-XRG 2026 long sleeves and tights, white
  MET helmet, dark shades), a little leaner (owner request). `tools/rider/sculpt.js` holds the shapes, one blended
  signed-distance part per garment, head, helmet, hand and shoe; `tools/rider/bake.js` meshes, thins and packs them into
  `assets/rider/rider.bin.gz` (run `node e-labs/road-bike/tools/rider/bake.mjs`, about 70 s, needs Chrome; also after First
  Ranger's rider pack changes, because its joints come from there). Lettering, seams and folds are not in the pack:
  `js/geo/livery.js` draws them on two sheets and the shader looks them up by the place on the unbent limb; edges of the black
  panels are cut per pixel from a signed distance stored in the points.
- **Trainer** (`js/geo/trainer.js`): the owner's CycleOps Hammer. Side outline read from the fit film (about 5 mm), widths from
  product photos and the maker's overall size.

## Pipeline

```
data/geometry.json + data/components.json
  └─ cad/bike_cad.py         CadQuery B-rep, one geometry source (mm, BB origin, +X fwd, +Y up, +Z drive side)
      ├─ cad/export.py        STEP per part → build; data/cad/parts.{json,bin} for the web
      ├─ cad/solidworks_build.py   SolidWorks 2026 parts + synapse.SLDASM / synapse_aero.SLDASM, volume-checked
      ├─ cad/wind_tunnel.py   LBM-LES wind tunnel (cad/lbm.py, generated cad/lbm_kernel.py) → cad/cfd_post.py → data/cfd/
      └─ cad/fe_prepare.py    → Abaqus: cad/abaqus_frame.py (CAE) → solve → cad/abaqus_extract.py → cad/fe_web.py → data/fe/
```

Run with the GPR-Mount Python (CadQuery, pywin32, numba); builds go to `%LOCALAPPDATA%\road-bike-cad\build`,
outside the repo:

```
python cad/export.py && python cad/solidworks_build.py
for y in 0 5 10 15: python cad/wind_tunnel.py --yaw $y --dx 8 --flows 2.2 --avg 0.8 && python cad/cfd_post.py yaw<yy>_dx8   (~70 min each)
python cad/wind_tunnel.py --yaw 0 --dx 8 --flows 2.2 --avg 0.5 --snaps 120 --snap-every 20 --tag snap && python cad/cfd_post.py yaw00_dx8 --unsteady yaw00_dx8_snap
python cad/fe_prepare.py
cd %LOCALAPPDATA%\road-bike-cad\build\fe && abaqus cae noGUI=abaqus_frame.py && abaqus job=frame_fe cpus=8 interactive && abaqus python abaqus_extract.py
python cad/fe_web.py
```

### Variant builds and the upgrade study

`cad/export.py --variant <name> --set slot=id ...` builds the CAD with other catalog parts and writes
`data/cad/variants/<name>/parts.*` (STEP into the build folder's `variants/<name>/`); it refuses `--set`
without `--variant`, so the installed pack is never overwritten. `wind_tunnel.py --cad <pack> --tag <name>
--label "<text>"` runs that pack, and `cfd_post.py` records the pack in the case, so the Aero tab loads the
right geometry for the surface Cp. The Aero panel offers one chip per build in the tunnel.

```
python cad/export.py --variant st28 --set wheels=wheels_superteam_50c --set tires=tires_gp5000_as_tr_28
for y in 0 10 5 15: python cad/wind_tunnel.py --yaw $y --dx 8 --flows 2.2 --avg 0.8 --cad data/cad/variants/st28/parts --tag st28 --label "Superteam 50 + GP5000 AS TR 28" && python cad/cfd_post.py yaw<yy>_dx8_st28
```

**Upgrade study** (`js/model/study.js`, shown at the top of the Aero panel): pairs installed and
variant cases at the same yaw and lattice, averages ΔCdA over an assumed time-at-yaw (35/35/20/10 % at
0/5/10/15°), scales it by 0.70–1.00 (centre 0.85) for the tunnel's resolution bias (sphere check), adds
it to the rider-plus-bike CdA of the chosen position and runs the road power model with each build's
Crr. GP5000 AS TR Crr are Bicycle Rolling Resistance tubeless drum figures; on a bike with butyl tubes
(the Superteam rims are tube-only) `perf.setup` adds 0.0006. Repeatability: two independent runs of
the installed build at 0° differ by 0.041 N (0.5 %). The Rubino Pro and Fulcrum are unweighed, so the
flat-road result holds mass equal and the panel gives the climbing cost per 100 g instead.

### Standard protocol (2026-11-20)

Bike-tunnel practice (e.g. Silverstone/Cyclingnews wheel tests): the bike with no rider, wheels spun at
road speed, a yaw sweep from −15° to +15° in 5° steps, CdA reported at 30/40/50 km/h and averaged with
yaw weights after Barry (2018). The tunnel now does the same by default:

- **Spinning wheels**: wheel cells are moving walls (Ladd bounce-back, `cad/lbm_gen.py`) turning about
  each axle at U cos(yaw) / R, so the contact patch matches the road.
- **Moving ground**: a floor under the tyres moving along the bike's heading at the same speed; the
  domain stops three cells into it (≈25 % fewer cells, ~52 min per case). Its force has its own row and
  never enters the bike's drag. Bike *lift* is not meaningful here: the contact patches have no air
  under them, so ambient pressure presses the bike down.
- **Spokes**: 1–2 mm spokes do not resolve at 8 mm, so `spokeModel` in `js/model/study.js` adds them by
  blade element (drag plus the power to keep them turning) for every build alike.
- **Yaw weights**: Barry's 30 mph figures (70 % of time below 10°, 90 % below 16°) fit a half-normal with
  σ 9.7°; σ is scaled to the test speed (11.7° at 40 km/h) and each angle takes its ±2.5° bin.
- `--static` reproduces the first runs (no ground, still wheels). Cases record `protocol`, and the
  Aero panel switches between them.

The matrix is two wheelsets (Fulcrum Racing 15C, Superteam 50) × three tyre widths (23, 25, 28) ×
seven yaws: CAD packs `data/cad/variants/{fu,st}{23,25,28}`, cases `yaw[m]NN_dx8_<key>` (`m` = negative
yaw). `matrixStudy` compares every build with Fulcrum + 23 (the installed bike) on the yaws both have.

**Matrix panel** (Aero, spinning · ground). It is built to fill in while the queue runs (~50 min a case):

- `matrixGrid` (`js/model/study.js`) lays the cases out build × yaw, marks queued cells, and finds the
  *shared* yaws: those every started build has in common with the installed one. The headline and the
  road table rank on those only, so a build is never helped or hurt by which angles happen to be done.
  A progress bar gives runs in, builds started and yaws ranked.
- The grid shows ΔCdA (cm²), watts at 40 km/h or CdA per cell. A difference below the run-to-run
  repeatability (0.041 N) is grey; below two batch-means standard errors of the pair (`deltaNoise`) it
  is pale, beyond them bold. Clicking a cell, a row label or a yaw heading puts that case on the stage.
- **Compare** flips the stage between the build shown and a second one at the same yaw (A ⇄ B) and
  shows the drag difference for the wheels, the rest of the bike and the total. The camera, the cut
  plane and the fields stay put; the other case's pack is prefetched so the flip is quick.
- Colour scales are shared: surface Cp, speed and pressure already had fixed ranges, and on the
  standard protocol vorticity and the vortex-surface level (Q) are re-expressed on one range
  (`VOL_REF` in `js/labs.js`), so the same colour or level means the same in every case.
- The case on the stage stays (and the panel keeps its scroll) until the next one has loaded; case
  packs are cached least-recently-used (six kept), and a missing case is retried on the next request.
- *Yaw sweep* plots every build against the installed one with the repeatability band; *Method &
  uncertainty* states the protocol, lattice, noise, resolution bias, spoke model and what is left out.

### Wind tunnel

Lattice Boltzmann D3Q19, regularized BGK with Smagorinsky LES, half-way bounce-back walls and
momentum-exchange forces per part, numba on the CPU. Standard bike-only assumptions: air at 20 °C,
40 km/h, free stream (no ground), static wheels; spokes, chain, cables and the rider omitted.
Yaw turns the bike about the vertical axis in the tunnel; side force is reported in the bike frame.

`cad/cfd_post.py` writes, per case: three full-resolution planes, streamlines through the mean
field, surface Cp at every CAD vertex, a 16 mm volume of speed, Cp, |ω| and the Q criterion round the
bike and its wake (the browser derives total-pressure loss from it, slices it anywhere and meshes
isosurfaces with surface nets), and the time-averaged force per 16 mm slab and drag group (drag
build-up, centre of pressure). `data/cfd/cases.json` indexes the cases for the yaw sweep.

**Unsteady wake.** `wind_tunnel.py --snaps N` saves N instantaneous snapshots at the end of a run: the
Q criterion on the 16 mm flow volume and the spanwise vorticity on the centre plane at full
resolution. `cfd_post.py <case> --unsteady <snap case>` packs them as `<case>_unsteady.*` (Q sparse:
varint index deltas + uint8 above 15 % of its 99.5th percentile; ω_z signed uint8, block-averaged to 16 mm) and links the pack
from the case. The browser meshes one vortex surface per frame in the background and plays them in
order with the centre plane.

**What the browser shows.** Surface Cp on a CFD rainbow over −0.5…+0.5 (the 5th–95th percentile of
the skin is −0.35…+0.30; stagnation saturates), smoothed over the mesh. Particles ride the mean-flow
streamlines at the local speed (time of flight ds/|u|), as comets whose tails are spaced in time, so
the wake shows as slow, short streaks. Playback runs at 5.5 % of real time; the wake and vortex
surfaces carry bands that move downstream on the same clock, and the wheels and cranks turn on it
too (40 km/h, selected gear) with the rim and tyre Cp held where it is in the tunnel. The tunnel ran
with the wheels still; the rolling is illustration.

SOLIDWORKS Flow Simulation is installed, but its automation interface on this machine exposes no
setter for the inflow condition (the parameter export/apply pair drives parametric studies only),
and Abaqus/CFD is unavailable in CAE 2022–2025. The LBM solver runs on the same CAD geometry.

**Force averaging.** The wall force on some parts (frame, bottles) alternates from one lattice step to
the next. Runs before 2026-11-17 recorded forces every 10th step, i.e. always the same phase, and
reported drag 2-3× too high (19.0 N / CdA 0.256 at 0°). Forces now come from the mean over every step
(`wind_tunnel.py` writes 10-step block means to the history); `cfd_post.py` rebuilds older runs from
their per-slab profile, which was always summed every step. Corrected: CdA 0.104 m² at 0°, 0.130 at
5°, 0.188 at 10°.

**Accuracy.** A sphere at Re 5×10⁴ reads Cd 0.60 at 24 cells per diameter and 0.69 at 12, against
0.47–0.50. The bike's tubes get about 6–8 cells, so absolute drag reads high; differences between
configurations, the breakdown and the flow structure are the use.

### Frame FE

Abaqus 2025 Standard. The frame and fork CAD solids become their outer skins (S4R/S3R, 5 mm),
with an equivalent quasi-isotropic CFRP laminate (E 50 GPa) and walls per tube from
`data/geometry.json`. The fork joins the head tube through kinematic couplings at the bearings;
loads enter through distributing couplings. Five linear-perturbation load cases (ISO 4210-6
magnitudes, for orientation) and the natural modes with the axles held. The mesh is built from the
current one-piece filleted frame (re-run 2026-11-17; the earlier mesh came from the 35-part CAD, whose
seat tube stopped short of the top tube and moved on its own). The colour scale tops out at
the 99th-percentile stress; the local peak sits at a sharp, unfilleted tube junction.

## Catalog

Edit `tools/build_catalog.mjs`, then `node tools/build_catalog.mjs`; a test fails on drift.

## Checks

```
node --test e-labs/road-bike/tests/*.test.js     # 43 checks: models, catalog, data packs, module syntax
python e-labs/road-bike/tools/validate_site.py
python e-labs/road-bike/cad/lbm_check.py 24 9000  # sphere validation of the wind tunnel
```
