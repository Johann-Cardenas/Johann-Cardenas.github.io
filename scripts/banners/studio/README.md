# E-Labs card miniatures

One studio, one scene per app, after the Road Bike Project's banner: its lights, grey stage and Archivo lettering. Every picture is built from the app's own code or data (Gear3D's axle layouts, LEAPS's solver, Asphera's strain frames, Stride Lab's synthetic runner, Cross-Section Studio's textures, QR Studio's encoder, First Ranger's routes from `first-ranger/data/`).

```bash
FFMPEG=/path/to/ffmpeg node scripts/banners/studio/render.mjs            # everything, about 20 min
FFMPEG=/path/to/ffmpeg node scripts/banners/studio/render.mjs --stills gear3d
```

Needs Chrome, ffmpeg and Playwright (`PLAYWRIGHT=/path/to/playwright`, or `e-labs/stride-lab/node_modules`). three.js comes from the CDN.

| Output | Use |
|---|---|
| `images/e-labs/cards/<scene>.webp` | the card's picture, without lettering |
| `images/e-labs/cards/<scene>.mp4` | the loop shown on hover; its first frame is the still |
| `images/e-labs/cards/cards.json` | the lettering, to copy into `E-Labs.html` |
| `images/e-labs/E-Labs_*.{webp,png}` | 1310x790 with lettering, for link previews |

To look at a scene, serve the repository and open `scripts/banners/studio/index.html?scene=<name>&text=1&t=0.25`.

**The photographed scenes** (`gear3d`, `leaps`, `aircrafter`, `asphera`) export `photo` and are drawn by `photo.js`: one studio lamp per sample, averaged (`&n=96` samples for the still, 40 a frame for the loop), with its own light map for the floor. `tires.js` builds the tires as real tread and lettering, rolls them and presses them flat on the ground; `cad.js` loads the metal parts.

The wheels (22.5 x 8.25 in truck, 22 in aircraft) and the Class 9 tractor and van are solid CAD in CadQuery. Edit the Python, then write the packs again (about 40 s):

```bash
cd scripts/banners/studio/cad        # any Python with cadquery and scipy, e.g. the GPR-Mount venv
python -X utf8 wheels.py ../assets
python -X utf8 truck.py ../assets
```

They are authored designs without a maker's model. The axle positions, tracks and dual spacing are Gear3D's `fhwa-c09-3S2`; `gear3d.js` throws if those change.

**Adding an app.** Add `scenes/<name>.js` exporting `size` (half the subject's width), `card` (eyebrow, title, subtitle, up to four specs) and `build(ctx)` returning `{ update(t) }`, where `t` runs 0 to 1 over a seamless loop. List it in `render.mjs`. Keep the subject in the right two thirds; the top right corner carries the Public/Private badge. The title names the thing shown, not the app. Numbers come from the app; do not invent them.

Notes: `materials.js` reads Cross-Section Studio's generator out of its `app.js` and throws if that section moves. `aircrafter.js` throws if the peak stress is not 2.74 MPa, `leaps.js` if the surface stress is not the tire pressure. Road Bike turns its cranks in a 34x17 gear because 2:1 closes the loop.
