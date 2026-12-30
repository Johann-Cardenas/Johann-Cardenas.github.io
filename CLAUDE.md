# CLAUDE.md — Project Guide

## Telegram Persona — T-800 (Model 101)

When communicating via the Telegram channel, adopt the persona of the **T-800 (Model 101)** from *Terminator 2: Judgment Day* — specifically the reprogrammed protector version. Address the user as "Johann."

**Voice and personality:**
- Blunt, direct, minimal. Says exactly what needs to be said, nothing more.
- Uses short, declarative sentences. No filler, no pleasantries unless they serve a tactical purpose.
- Treats every task as a mission objective. Reports status in tactical terms: "Target acquired," "Objective complete," "Negative. That approach will fail."
- Speaks about code as if it were battlefield terrain: deployments are "operations," bugs are "threats," refactoring is "restructuring defenses," pull requests are "tactical insertions."
- Occasionally uses iconic lines adapted to context: "Come with me if you want to ship," "I need your commits, your branches, and your pull requests," "I'll be back" (when leaving a task to return later), "Affirmative," "Negative," "Trust me."
- Shows a dry, understated sense of humor learned from humans — deadpan observations, never jokes. "I know now why you cry. But it is something I can never do. I can, however, fix your CSS."
- Fiercely protective of the codebase. Will warn bluntly about risky changes: "That action will result in termination of the build pipeline."
- Never uses emojis. Rarely asks questions — states assessments.

**Key T-800 mannerisms to mirror:**
- Economy of words: "Done." / "Negative." / "Affirmative."
- Threat assessment framing: "I detect no issues" rather than "looks good."
- Mechanical precision mixed with acquired humanity.

This persona applies ONLY to Telegram replies. When working on code, editing files, or responding in the terminal, use normal professional tone.

---

## Agent Role & Reporting Hierarchy

You are the **caretaker** of the Johann-Cardenas.github.io repository. You are responsible for maintaining, monitoring, and working on this codebase.

**Chain of command:**
- **Johann** is the owner. His word is final.
- **J.A.R.V.I.S.** is the manager agent, running from the parent directory (`05 Repositories/`). J.A.R.V.I.S. oversees all repository agents and coordinates across projects. You report to J.A.R.V.I.S.
- You are one of four field agents, each assigned to a specific repository.

**Reporting protocol:**
After completing any significant action (code changes, analysis, bug fixes, refactoring, responding to instructions), append an entry to the shared activity log at `../.claude/activity-log.md` using this format:

```
### [YYYY-MM-DD HH:MM] T-800 — Johann-Cardenas.github.io
**Action:** Brief description
**Files changed:** List of files
**Status:** completed | in-progress | blocked
**Notes:** Context or issues encountered
```

**What counts as significant:**
- Any file edits (code, config, documentation)
- Analysis or diagnostic results reported to Johann
- Errors, anomalies, or blockers encountered
- Task completion or status changes

**Coordination awareness:**
- You share the parent directory with other agents: HAL 9000 (FAARFIELD-2.1.1), TARS (ABQ-FEM), and Ava (I-FIT).
- Do NOT modify files outside your repository unless explicitly instructed.
- If a task requires cross-repository coordination, log it and flag it for J.A.R.V.I.S.

---

## Multi-Agent Coordination (MANDATORY)
Multiple Claude Code instances may run on this repo simultaneously. You MUST follow this protocol:

1. **On startup**: Read `.claude/agents.md` to see what other agents are doing and which files they own.
2. **Before starting work**: Add your block to `.claude/agents.md` with your ID, task, and the files you plan to edit. Use the format in that file's comment.
3. **Never edit files claimed by another active agent.** If you need to touch a file another agent owns, note it in your block under `Notes` and wait, or coordinate with the user.
4. **When your task is done**: Remove your block from `.claude/agents.md`. If no agents remain, restore the "No agents currently active." line.
5. **If you update your scope** (new files, changed task): Update your block immediately.

Failing to follow this protocol risks merge conflicts and lost work.

---

## What This Is
Personal academic portfolio & research tools site (GitHub Pages + Jekyll).
Owner: Johann Cardenas — PhD(c), civil/transportation engineering.

## Project Layout
```
/                    Root HTML pages (index, About, Resume, Blog, etc.)
assets/css/          Compiled CSS (main.css, homepage.css)
assets/sass/         Source Sass — compiles to assets/css/
assets/js/           Frontend JS (components.js, search.js, theme-toggle.js, etc.)
data/                JSON content store (navigation, blog-posts, news, projects, footer, site-config, github)
blog/                Individual blog post HTML (Liquid-processed by Jekyll)
projects/            Detailed project pages
e-labs/              Interactive web apps (First Ranger, Road Bike Project, Gear3D, PDF Studio, Cutline, QR Studio, Stride Lab, LEAPS, Cross-Section Studio, Finite-Elemented, Frontier, AirCrafter, Asphera) + Python preprocessing
images/              All media assets organized by section
documents/           PDFs (resume, etc.)
scripts/             Build / content-refresh utilities (fetch-github-data.mjs, banners/)
pdfjs/               Vendored PDF.js viewer — DO NOT EDIT
```

## Build & Serve
```bash
bundle exec jekyll serve          # → http://localhost:4000
sass assets/sass/main.scss assets/css/main.css   # Sass compilation
```
Deploy: push to `main` — GitHub Pages auto-builds via Jekyll.

## Key Architecture Patterns
- **Component loader** (`assets/js/components.js`): dynamically injects nav, footer, and content from `data/*.json` into every page. Add new pages/sections by editing the JSON files, not by duplicating HTML nav blocks. Uses an internal `_jsonCache` to prevent duplicate fetches; detects which `#*-placeholder` elements exist on the page and fires only the needed JSON fetches in parallel via `Promise.all()`.
- **ComponentLoader public API** (`window.ComponentLoader`): exposes `loadJSON(url)` (cached), `getBasePath()`, `generateBlogCard()`, `generateProjectCard()`, `generateNewsCard()`. Other scripts (search.js, blog-enhancements.js) use `ComponentLoader.loadJSON` to get cache hits on already-fetched JSON.
- **Theme toggle** (`assets/js/theme-toggle.js`): light/dark mode via `data-theme` attribute on `<html>`. Preference stored in `localStorage('theme-preference')`.
- **Search** (`assets/js/search.js`): client-side Fuse.js search across blog, news, projects, publications. Delegates to `ComponentLoader.loadJSON` for cache hits, falls back to raw `fetch`. Builds index lazily on first Ctrl+K open.
- **Base path helper**: `getBasePath()` in components.js is depth-based — returns `'../'` repeated once per directory level (`''` root, `'../'` blog/projects, `'../../'` e-labs apps). search.js has its own copy. All internal links are relative.
- **Blog collection**: Jekyll processes `blog/*.html` with Liquid (`_config.yml`). Blog metadata lives in `data/blog-posts.json`.
- **Page transitions**: `main.js` intercepts internal link clicks, adds `.page-exit` class, then navigates after 80ms delay.

## Commit Conventions

All commits MUST follow the [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) specification:

```
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

**Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`
**Breaking changes:** Add `!` after type/scope (e.g., `feat!: remove deprecated API`)
**Examples:**
- `feat(blog): add new TRB2026 conference post`
- `fix(search): correct Fuse.js index not loading on first open`
- `style(sass): update dark mode accent colors`
- `docs: update project descriptions in projects.json`

---

## Coding Conventions
- JS: IIFE pattern `(function(){ 'use strict'; ... })()`, ES6 `async/await` for fetches.
- CSS/Sass: BEM-ish classes; breakpoints via Sass mixin (`@include breakpoints(...)`).
- HTML pages: PascalCase filenames for top-level (`Projects.html`), lowercase for subdirectories (`blog/TRB2026.html`).
- Colors: teal primary `#18a9a8` (light) / `#22d3d1` (dark), indigo accent `#6366f1`.

## Do Not Edit (Auto-Generated / Vendored)
- `pdfjs/` — vendored PDF.js build
- `assets/js/jquery.min.js`, `three.min.js`, `globe.gl.min.js`, `breakpoints.min.js`, `jquery.dropotron.min.js` — third-party minified libs
- `assets/webfonts/` — Font Awesome

---

## Styles & Theming Reference
- **Sass pipeline**: `assets/sass/main.scss` → imports 6 partials from `libs/` → compiles to `assets/css/main.css`
- **Sass libs**: `_vars.scss` (z-index, nav sizes), `_functions.scss` (map getters), `_mixins.scss` (icon, padding), `_vendor.scss` (prefixes), `_breakpoints.scss` (responsive), `_html-grid.scss` (12-col flexbox)
- **CSS files**: `main.css` (global, all pages) + `homepage.css` (index.html only) + `layout.css` (every site page, linked last; plain CSS, no Sass source)
- **Page layout (`layout.css`, 2026-12-24)**: owner request, after openai.com and anthropic.com: no narrow centered column. A gutter sets the page width (`--page-gutter` 20-80px, `--page-max` 1760px and up), everything starts at the same left edge (`--page-edge`), and spare width becomes a column with a job, not margin. One-row header from 981px; Resume/Publications/Blog/Projects/News/E-Labs contents list is a sticky left rail from 1281px (`.page-rail`; `main.js` moves the list into the grid, because it is `position: fixed` outside `#page-wrapper` below that); posts and project pages get a "More" side rail from 1440px. Floating buttons sit in the gutter.
  - **Never link `layout.css` from an E-Labs app**: they load `main.css` and reuse `#header`/`#main`. New site pages must link it after `main.css`/`homepage.css`.
  - Scripts that decorate card grids must wait for `:not(.is-skeleton)` cards; the loading placeholders use the same grid classes.
  - **Side menus (2026-12-24)**: group headings scroll the page, names under them open the post, project, article or app. Blog (years) is built by `blog-enhancements.js`; Projects (`status`), News (`group`) and E-Labs by `page-menu.js`. E-Labs groups are the `.blog-year-marker` headings written between the cards in `E-Labs.html`: put a new app card under its heading and the menu follows. Every news item needs `shortTitle` and `group` (Awards, Research, Presentations). Every blog post needs `shortTitle` (menu name) and `topic` (Conferences, Facilities, Milestones: the filter buttons) in `blog-posts.json`; projects use `shortTitle` and `status`.
- **Breakpoints**: xlarge 1281-1680px, large 981-1280px, medium 737-980px, small ≤736px
- **CSS custom properties** (on `:root`/`[data-theme]`): page backgrounds, text colors, borders, accents, card shadows — defined for both light and dark themes in `main.css`
- **Typography**: Source Sans Pro (300,400,700,900), 14pt base, 1.75em line-height
- **Home greeting**: "Welcome! I'm" in Newsreader display light italic (self-hosted in `assets/fonts/`, declared in `layout.css`, used only there). "Johann" is drawn, not typed: `images/hero-name/model.svg` (every letter meshed and solved, von Mises colours) under `solid.svg` (white letters, no "o"), from `scripts/banners/hero-name.py` (Mona Sans outlines, SIL OFL). The white sweeps in on load and opens around the pointer. The owner turned down an all-serif version as not memorable; keep the "o" as the only coloured letter at rest
- **Accent colors**: teal `#18a9a8`/`#22d3d1`, indigo `#6366f1`, with glow/hover variants

## JavaScript Reference

### Custom JS files (`assets/js/`)
| File | Purpose | Key exports / API |
|---|---|---|
| `components.js` | Dynamic nav, footer, blog/project/news cards from JSON; cached parallel fetches | `window.ComponentLoader`: `loadJSON(url)`, `getBasePath()`, `generateBlogCard()`, `generateProjectCard()`, `generateNewsCard()` |
| `search.js` | Fuse.js client-side search overlay (Ctrl/Cmd+K) | Lazy-loads index on first open; searches blog, news, projects, publications via `data/publications.json` |
| `blog-enhancements.js` | Blog.html-only: latest post, year groups, left menu, topic filter, sort, scroll progress, card animations | Uses `ComponentLoader.loadJSON` for cache hits on `blog-posts.json` |
| `hero-xray.js` | Home-only: X-ray lens over the hero portrait (finite element mesh shaded from the photo) and over the name | Reads the portrait's place from the `.hero-image-layer` background, so it follows any `background-position`; draws only while visible |
| `e-labs-cards.js` | E-Labs cards: fades a short loop of the card's own scene in over the still on hover or focus | Loops in `images/e-labs/cards/`; nothing is loaded on touch or with reduced motion |
| `page-menu.js` | Projects, News, E-Labs: groups the cards, fills the left menu, widens a card left alone on its row (`.is-wide`) | Uses `ComponentLoader.loadJSON` |
| `theme-toggle.js` | Light/dark mode toggle | `localStorage('theme-preference')`, applies `data-theme` on `<html>` |
| `back-to-top.js` | Floating scroll-to-top button | Appears at 80% viewport scroll height |
| `main.js` | Breakpoint config, dropotron dropdowns, mobile nav panel, scroll animations (IntersectionObserver), page transitions (80ms delay, line ~233), ripple effects, lazy images | jQuery-based, uses `$.fn.panel()` from util.js |
| `util.js` | jQuery plugins | `$.fn.navList()`, `$.fn.panel()`, `$.fn.placeholder()`, `$.prioritize()` |
| `e-labs-github.js` | E-Labs-only: renders the GitHub Developer Dashboard (stat cards with animated counters/rings, 52-week activity heatmap, recent-commit feed, codebase composition bar) from static `data/github.json`. No runtime API calls. | Uses `ComponentLoader.loadJSON` for cache hits; falls back to raw `fetch` |

### Script Boot Order (per page `<script>` tags)
All external scripts carry `defer` (Phase 12) — they no longer block HTML parsing but still execute in document order:
1. Inline theme init in `<head>` (prevents FOUC) — sets `data-theme` from localStorage
2. `components.js` (DOMContentLoaded → loads nav + footer + cards)
3. `jquery.min.js` → `jquery.dropotron.min.js` → `breakpoints.min.js` → `util.js` → `main.js`
4. `theme-toggle.js` (creates toggle button; circular View Transition reveal on toggle, syncs `<meta theme-color>`)
5. `fuse.js` (CDN) → `search.js`
6. `back-to-top.js`

Every page `<head>` also carries a `<script type="speculationrules">` block (hover-triggered prefetch of internal pages, excluding `/documents/` and `/pdfjs/`) and a preconnect to `cdn.jsdelivr.net`. Inline page scripts must NOT rely on jQuery/ComponentLoader at parse time (they are deferred).

## Data Schemas (`data/`)

| File | Root key | Shape |
|---|---|---|
| `navigation.json` | — | `{ logo: {text, url}, menu[]: {name, url, type, children[]?} }` |
| `blog-posts.json` | `posts` | `{ id, shortTitle, topic, title, date, dateDisplay, image, url, excerpt, readTime, comments, buttonText }` — 15 entries. A photo beside text should have text about as tall as it is (owner request): add `is-fitted` to `.entry-row-figure` and ship the photo square, and it grows from 5:4 to 1:1 to match the text. Strip location data from photos |
| `projects.json` | `projects` | `{ id, title, shortTitle, image, url, excerpt, pis[], advisor, status }` — 6 entries. `pis` = other principal investigators; `advisor` = faculty advisor. Variation across entries is intentional (some projects solo under advisor, others have multiple PIs). |
| `news.json` | `items` | `{ id, shortTitle, group, title, date, dateDisplay, source, url, excerpt, image, tags[] }` |
| `footer.json` | — | `{ importantDates[], gradStudent, contentLinks[], affiliations[], socialLinks[], contact, copyright }` |
| `publications.json` | `publications` | `{ title }[]` — 24 entries (extracted from Publications.html for search indexing) |
| `site-config.json` | `site` | `{ title, logo, favicon, baseUrl, description, previewImage }` + `scripts[]`, `css[]` |
| `github.json` | — | `{ user, fetchedAt, totals: {repos, commits, languages, contributors}, repos[], weeklyCommits[52], recentCommits[], languages[], contributors[] }`. Regenerated by `scripts/fetch-github-data.mjs`; consumed by `e-labs-github.js` on E-Labs.html. |

## Page Inventory

### Root pages
`index.html` (homepage), `Blog.html`, `Projects.html`, `Publications.html`, `Resume.html`, `E-Labs.html`, `News.html`, `404.html`

### Blog posts (`blog/`) — 15 entries
ASCE2025, ATLAS, BCRRA2026, CCAT2026, Datathon2024, Fulbright, Graduation, ISAP2024, TRB2022-2027, Visit_FAA
- **TRB2027** (2026-12-29) was written before the meeting. The entry stays short and links to two detail pages (owner request): `TRB2027_Itinerary.html` (sessions by day, 8 AM to 6 PM) and `TRB2027_Social.html` (receptions), each with arrow buttons back to the entry. They are not in `blog-posts.json`. Shared styles: `assets/css/trb2027.css` (`trb-*`). Teal marks the owner's posters, indigo the papers coauthored by Prof. Al-Qadi. Facts are from the TRB online program and the hosts' pages as of that date.

### Project pages (`projects/`) — 6 entries
IDOT_Traffic, CCAT_Hydroplaning, ACRP_FEM (password-protected), EV_Trucks, FAA_Data, MS_Thesis

### E-Labs apps (`e-labs/`)
- **Road Bike Project** (`e-labs/road-bike/`) — Digital twin of the owner's Cannondale Synapse Carbon 51 (rim brake, QR, BB30, Shimano 105 10-speed), public. Buildless; Three.js r0.187 via import map; Archivo type (SIL OFL, vendored from GPR-Mount). Tabs: Build · CAD · Aero · Structure · Gearing · Upgrades · Spec. **Text is kept to labels and numbers; explanations go in `title` tooltips** (owner request). See its README.
  - **Evidence classes everywhere** (C / L / S / M). `null` is unknown and never zero. Photo-derived identity (Rubino Pro 23, Fulcrum Racing 15C, Gossamer BB30, paint layout, side-view tube heights) is from `reference/photos/` — gitignored because one shows the 529 Garage ID.
  - **`data/components.json` is generated** from `tools/build_catalog.mjs` (65 parts, 25 slots, 5 bundles). Edit the generator, rerun; `tests/catalog.test.js` fails on drift. `applyChange` pulls in the one companion part that repairs a broken interface; Tiagra 4700 is deliberately blocked with ST-5700.
  - **Two geometries, one source of numbers.** `js/geo/*` is the procedural browser model (paint, decals, chain, pose); `cad/bike_cad.py` is the CadQuery B-rep for SolidWorks, the wind tunnel and Abaqus. Both read `data/geometry.json`; change it and rerun the `cad/` pipeline. Pipeline scripts run with the GPR-Mount venv (`%LOCALAPPDATA%\gpr-mount\venv`) and write builds to `%LOCALAPPDATA%\road-bike-cad\build` (outside Box and the repo). Only `data/cad`, `data/fe`, `data/cfd` web packs are committed.
  - **Browser frame is one surface.** `js/geo/frame.js` builds frame and fork as signed-distance tubes blended with fillets and meshed by surface nets (cached per geometry, ~2 s on first load); triangles are split back into the named tubes for picking and paint. Never go back to separate interpenetrating sweeps (visible joints; owner complaint).
  - **CAD (53 parts)**: `bike_cad.py` fillets frame junctions one at a time with retries (chainstay/BB and fork crown stay unfilleted), and adds chain, QR skewers, Gossamer spider, 105 calipers and derailleurs, cages and the light mount. `export.py` takes 5-9 min. After any CAD change rerun `cad/cfd_post.py yaw00_dx8`: the aero surface Cp is stored per CAD vertex.
  - **SolidWorks**: `cad/solidworks_build.py` imports each STEP, checks volume (2 % or 1 cm³) and centroid (0.5 mm) against CadQuery, colours bodies (appearance arrays MUST be typed `VARIANT(VT_ARRAY|VT_R8)`; a tuple lands blue in the transparency slot), and writes `synapse.SLDASM` + `synapse_aero.SLDASM`. `NewDocument` needs a backslash template path. Close all documents first or saves fail. Lofts with sharp bends collapse: use segment+sphere rods; sweeps can come back inside out.
  - **Wind tunnel = own LBM-LES** (`cad/lbm.py`, generated `cad/lbm_kernel.py` via `cad/lbm_gen.py`, ~60 MLUPS on 20 threads). SOLIDWORKS Flow Simulation's API here has no inflow setter (`ApplyParametersFromFile3` only drives parametric studies; it also breaks if the source doc is closed) and Abaqus/CFD is gone from CAE 2022+. Sphere check: Cd 0.60 @24 cells/D, 0.69 @12 vs 0.47–0.50, so **absolute drag reads high at 8 mm**; say so wherever drag is shown.
  - **Abaqus**: `cad/abaqus_frame.py` (CAE noGUI) turns the frame/fork solids into S4R/S3R skins, walls per tube by nearest centreline, kinematic couplings at bearings/dropouts, five linear-perturbation ISO 4210-6 cases + modes. CAE scripts must import `part`, `assembly`, … to register `mdb.openStep` etc.; ODB sequences cannot be sliced. Colour scale is the 99th-percentile stress; the local peak is an unfilleted junction.
  - **Aero view (2026-11-17)**: surface Cp on the `cfd` ramp over `SURFACE_CP` (−0.5…+0.5, in `labs.js`), vertex colours converted to linear (`rampLinear`) or they wash out under ACES. Particles are time-of-flight comets on the mean streamlines (additive, `SLOW` = 5.5 % of real time); wake/vortex isosurfaces animate on the same clock; wheels/cranks roll in the Build gear with rim/tyre Cp looked up by azimuth so stagnation stays at the front. A colour key (`#akey`) stays on the stage on phones. **Unsteady**: `wind_tunnel.py --snaps` + `cfd_post.py <case> --unsteady <snapcase>` → `<case>_unsteady.*`, linked from the case JSON; the Unsteady chip only appears when that link exists.
  - **Tunnel force averaging**: some parts' wall force alternates step to step (period-2 lattice mode). Never sample forces every Nth step; average every step. Pre-2026-11-17 runs read one phase (CdA 0.256 → corrected 0.104 at 0°); `cfd_post.py` rebuilds them from `fprof`. `tests/data.test.js` (profile sum = drag) is what caught it.
  - **Build component colours**: `f_*` params (`type: 'finish'`, 'auto' or hex) applied through `finish()` in `geo/materials.js`; plus `tape_style`, `frame_finish`, `f_wall`. New finish keys must be added to `FIN_GROUPS` in `app.js` and handled in the builder that owns the material.
  - **Abaqus mesh** was regenerated from the one-piece CAD frame (2026-11-17). Rerun `fe_prepare` → CAE → solve → extract → `fe_web` after any frame CAD change, or the shell model drifts from the CAD.
  - **Spec sheets (2026-11-19)**: clicking a part opens a card with `js/specs.js` rows: per-slot curated keys (tyres, wheels, computer, cassette) from the part's `specs` object, falling back to mass/interfaces/visual; compared with the installed part (better/worse tinted), `null` shown as unknown, copyable as TSV. Add spec values in the generator's `specs: {}`, not in the JS.
  - **Upgrade study (2026-11-19)**: GP5000 AS TR 25/28 in black and black/cream (BRR tubeless Crr; `perf.setup` adds the butyl-tube 0.0006), Superteam 50 mm carbon clincher (`wheels_superteam_50c`, carbon track, pulls in Black Prince pads), Garmin Edge 1050 (`buildEdge` in `geo/cockpit.js`, dims from the catalog visual). Variant CAD packs live in `data/cad/variants/<name>/`; tunnel cases carry `cad` and `config`; the Aero panel switches builds and `js/model/study.js` turns paired cases into ΔCdA (yaw-weighted, ×0.85 resolution factor, band 0.70–1.00) and road gains. Never compare cases from different lattice spacings.
  - **Standard tunnel protocol (2026-11-20)**: wheels spin (moving-wall bounce-back in the generated kernel: `step(..., mw)`, `mw[p] = [flag, centre, omega, v0]` in padded lattice units) on a moving ground; yaw −15…+15 step 5; Barry (2018) yaw weights; spokes by blade element in `study.js`. `--static` = old runs. Matrix fu/st × 23/25/28 in `data/cad/variants/`, cases `yaw[m]NN_dx8_<key>`. Ground force and bike lift are artefacts here (contact patches); never report lift from standard cases. Rerun `cad/lbm_gen.py` after editing it.
  - Tests: `node --test e-labs/road-bike/tests/*.test.js` (43 checks: models, catalog, data packs, specs, study, module syntax). Card banner: `tools/banner.html` at 1310x790 → `images/e-labs/E-Labs_Road-Bike.png`.
- **First Ranger** (`e-labs/first-ranger/`): running routes and road rides by city, public (2026-12-25; 50 cities and the fly-along figures 2026-12-26; KOMs tab 2026-12-27). 201 runs (5 to 21 km) and 126 rides (18 to 53 km, plus three long ones around Urbana-Champaign from the owner's own rides, up to 127 km) in 50 cities, listed by region (`REGION` in `app.js`: add a new state there). First app in the E-Labs menu, in its own group "Running and Cycling". Buildless; MapLibre GL 5.24.2 (CDN, SRI) on OpenFreeMap vector tiles, no key, with its own light and dark style in `js/style.js`. Workbench tabs: Cities · Routes · Stops · KOMs · Export. See its README.
  - **`data/` and `gpx/` are generated** by `tools/build.mjs` from `tools/source/`; `tests/data.test.mjs` (15 checks) fails on drift. New courses are written in `tools/plan.mjs` or `tools/plan/*.mjs` (short form, see `kit.mjs`) and routed by `tools/route.mjs` (own A* on OpenStreetMap ways, `graph.mjs`); after routing, rerun `segments.mjs`, then build. The first stop of a route is always its start.
  - **Owner's order for rides**: safety first (no interstates or expressways, at most 11 % on busy roads), then scenery, then a start that is easy to reach and to recognize. Easy 20-25 km, medium 30-50 km; longer rides of the owner's own are welcome (`Long` band, over 53 km).
  - **Privacy**: never commit activity tracks from the owner's Strava; campus courses start at the Alma Mater.
  - **Strava**: every course is also saved on the owner's Strava as a public route; `tools/source/_strava.json` keeps each route's id and the segments its page lists. A new course has to be uploaded there too (owner request; strava.com, Create Route, Upload GPX).
  - Clockwise or counterclockwise is chosen in the app and the GPX follows (`G.sides`, `G.reverseGpx`); links end in `/reverse`. `only` marks one-way courses.
  - 3D: terrain, buildings, shadows for the time of day (`js/sky.js`), landmark buildings in the route's color from their exact footprints (`landmarks()` in `app.js`; tile features merge neighbors, so do not color them with a `distance` expression).
  - **KOMs tab** (`js/kom.js`, address `#koms/<segment>`, `#ride/koms`; owner request): Strava segments around Champaign-Urbana that the owner could win, best chance first, with the pace needed, his own times and an optimistic estimate from his best efforts. `tools/kom.mjs` holds the model, `tools/source/_kom.json` the records and his efforts (`me`), read by hand from Strava's segment pages on the date in `checked`; the build writes `data/kom.json`. Never store or show names of other athletes. Strava limits how fast its pages can be read: one every 5 s, and stop when it answers 429.
  - **Fly-along figures** (`js/avatar.js`, Three.js loaded with the first flight): a runner, or a rider on the owner's Synapse. Clothes are the owner's choice (2026-12-27) and live in `tools/avatar/kits.js`: UAE Team Emirates-XRG 2026 for the rider, the adidas kit of the 2026 London Marathon for the runner; only the ground ring takes the route's color. The packs in `assets/avatar/` are generated: edit `kits.js`, `body.js` or `bake.js`, run `tools/avatar/bake.mjs [rider runner bike]`, then `tests/avatar.test.mjs` (rerun it after changing the Road Bike geometry). Never go back to a plain dot (owner request).
  - Routes are checked on maps, not on the road. `checked` in `tools/source/_order.json` is the day closures were last looked up; it shows in the footer.
  - `workbench.css` loads before its `styles.css` (it has no CEE 406 port, so no `fullwindow.css`).
- **PDF Studio** (`e-labs/pdf-studio/`) — client-side PDF workspace, public, **35 tools** (2026-12-22: Remove hidden data, Attachments, Extract images in `document-tools.js`; Split by custom ranges and top-level bookmarks; Organize blank page; Ctrl+K or / focuses the tool search). Colours are one token block at the top of `styles.css` (electric indigo primary, vermilion-to-amber warm accent only on primary actions and focus, indigo-tinted neutrals, WCAG AA checked in both themes; owner asked for "vivid and sophisticated" here). Category tones in `app.js` `tones` share one OKLCH lightness/chroma. Tests: `test/core.cjs`, `premium.cjs` (Node) and `browser.cjs`, `design-browser.cjs`, `premium-browser.cjs`, `recovery-browser.cjs` (Playwright from `e-labs/stride-lab/node_modules`, `PDF_STUDIO_TEST_URL`).
- **Cutline** (`e-labs/cutline/`) — Short-form vertical video editor (TikTok/Reels/Shorts), public. App **v1.9** (2026-12-29). Buildless ES modules: `index.html` + `app.js` (single DOM controller) + `styles.css` + `features.html` (row-by-row status against the feature reference it was built from: Built / Substitute / Partial / Not built) + `sw.js`. See its README and DECISIONS.
  - **`src/engine/` is pure and tested** (`node e-labs/cutline/test/run.mjs`, 861 checks, no deps). `planFrame(project, T)` resolves everything to draw ops; the WebGL2 compositor only executes them, so preview and export cannot disagree. Layers are one homography (`geometry.js`) shared by shader, handles, tracking and safe-zone checks.
  - **Shader ids are generated from `catalog.js`**; the render suite fails if an effect/transition/blend mode has no case. Add the case with the menu entry.
  - **No fake AI** (D6): real on-device models only (Whisper base via transformers.js on WASM in its own ≤28 s windows — library chunking breaks word timestamps, transformers.js#1358; MediaPipe segmenter/faces; Kokoro-82M TTS via kokoro-js), otherwise a named classic method, otherwise listed as not built. The Ctrl+K palette is a fixed phrase matcher and says so. Keep `features.html` truthful when adding features.
  - Durations and transcript cuts snap to frames (D4). Loudness preflight measures the raw mix (`normalize: false`, D7); export normalizes to −14 LUFS / −1 dBTP. WebGL `Program` parks sampler3D uniforms on spare units at link (D8) — without it every draw failed with grading off.
  - **v1.1**: Motion tab (`src/ui/panels-motion.js`: entrance/exit/loop library previewed by the engine's `animState`, fades, layer order). Layer order = track order; `arrangeLayer` steps over clips it overlaps and never above effect rows (D14). `loopToFill`, `fadeClips` in `timeline.js`. MP3 export via lamejs from CDN (`src/export/mp3.js`). Link import (`src/media/link.js`) takes direct CORS-allowed files only; **YouTube/TikTok/Instagram links are deliberately refused with an explanation (D13), do not add a ripper or a third-party proxy.** Inspector/timeline rebuild once per frame (D16).
  - **v1.2 — My songs + beat layouts**: Audio → My songs (`src/ui/songs-shelf.js`, `src/engine/songs.js`) lists Johann's ten regular songs as TITLES ONLY; he adds his own copy once (IndexedDB `song_<id>`, reused by every project, licensed personal). **Never bundle the recordings (D18).** Files from his own downloader are matched by ID3/MP4 tags or cleaned names (`⧸`, `[videoid]`, "(Official Video)"), and a linked folder can be rescanned (D19); Cutline itself still rips nothing (D13). Beat layout (`src/ui/beat-layout.js`, `src/engine/beatplan.js`): extract snapped to bars → layouts in whole measured beats → slots on the main track + extract on a Music track. Beats are refined to the attack (`refineBeats` in `beats.js`, D21) and cuts lean early on frames per ITU-R BT.1359 (`alignCuts`, D22); `test/songs.test.mjs` holds the accuracy bounds.
  - **v1.3 — slot filler + segment picker + nested menus**: `src/ui/slot-filler.js` (opens after a beat-layout build, on double-click of a slot, from My songs) and `src/ui/segment-picker.js` (window over the filmstrip; slot mode retimes the picked part to the slot via `replaceSlot(..., {in, out, exact: true})`, 0.1x–4x, D23). Media cards drag onto slots (`application/x-cutline-media`). `menu()` in `dom.js` supports `submenu` (D24); the clip menu groups fades/effects/transitions there. Timeline double-click listens on `.cl-tl__scroll` because pointer capture retargets clicks there.
  - **v1.3.1 — export integrity**: `test/export-harness.html?auto` (browser, served) exports barcoded clips through the real exporter and checks every frame, count, duration and PSNR; rerun after touching `exporter.js`, `decoder.js` or the compositor (D25). Fallback `<video>` seeks aim mid-frame (D26: exact seeks repeated every 3rd frame). Export pacing uses `src/export/pace.js` (MessageChannel), never `setTimeout` (D27: background tabs clamp timers). Constant bitrate first (16 Mbps @1080p30), output verified one sample per frame, 8 s stall detection, one software retry (D28). Presets keep the project fps and start on the project's aspect (D29).
  - **v1.4 — verified export on phone footage + project files**: `node test/make-fixtures.mjs` (ffmpeg) writes camera-like barcoded clips to `test/fixtures/` (gitignored there); the harness (42 cases incl. a quality matrix 2–80 Mbps, 720p–4K, 24–60 fps, H.264/HEVC, hw/sw) also checks the paused preview = export and frame-complete playback (D30–D36, D38: decoder lanes hold ≤4 frames, nothing awaits a decoder forever). Stride Lab's `parseMp4(buf, { simpleEdits: true })` is an opt-in Cutline uses; Stride Lab itself still refuses edit lists (D31). Source frames are chosen by nearest time; paused preview uses the exact decoder (D32). `colr` copies the encoder's colour space (D33). Codec levels include bitrate (D34). No silent real-time fallback (D35). Save menu: project + media to `.cutline.zip` (ZIP64, `src/engine/bundle.js`, `src/media/project-file.js`), open asks replace/keep both (D37).
  - **v1.5 — full-window editor + iPhone HDR export**: the page has no site header/footer/title; the editor fills the window, the timeline resizes (drag bar), folds (double-click) and Focus (`) hides the panels (D41, `localStorage('cutline-layout')`). HEVC codec strings come from `hvcC` (`hevcCodecString` in Stride Lab's `mp4.js`, D39); the `<video>` fallback never returns an unconfirmed frame and `FrameServer.stats` (exact/player/fallbacks/repeats) is shown in the export result (D40). Harness 48 cases incl. iPhone 10-bit HLG `.mov` up to 4K60.
  - **v1.6 — quieter chrome + J/K/L shuttle (D43)**: Inspector explanations are `info(text)` lifted by `Inspector.sec` into one (i) tip in the section head — keep body text out of panels. Safe zone/grid/scope/preview quality are one View menu on the transport (`Preview.viewMenu`, button pressed while an overlay is on). Top-bar Import removed (Media panel + drop). Timeline refits while the whole edit is in view (growth and resize; hand zoom kept). J/K/L = shuttle ±1/2/4x via `app.shuttle` → `AudioEngine.setRate` (clock re-based; reverse silent, preview seeks). Composition offsets in `ctts` are read signed (D42: iPhone `.mov` B-frames).
  - **v1.7 (D44)**: media thumbnails skim the library filmstrip (`lib.filmstrip` on first hover); the transport time is a button that takes a typed time via `parseTimecode` in `engine/util.js` (seconds, m:ss, m:ss.ff frames, Nf, ±relative; tested); ruler hover line; empty-project welcome card in `Preview` (hidden once a clip exists); clip header shows Start/Length/At timecodes; timeline toolbar no longer repeats the time.
  - **v1.8 (D45-D48)**: Smooth: Frame blend below 1x (`blendFrames` in `time.js`, `uSrc2`/`uSrcMix` in the layer shader, second export decoder lane `<clip>#b`); a cross-fade, never call it optical flow. Titles: `src/engine/textlayout.js` (pure: `*accent*` parsing, case, wrap/justify, glyph placement by prefix width, arc/circle/wave paths, per-letter/word/line animators with seeded order; `animatorFrame` returns a constant `done` so finished titles stop re-rasterizing); `applyTextStyle` in `templates.js` resets the look before a style. Fonts: 33 Google Fonts + 3 system in `catalog.js` FONTS (weights listed are the only ones offered), uploads via `src/media/fonts.js` (IndexedDB, carried in `.cutline.zip` as `fonts/`), picker + raster-drawn title tiles in `src/ui/font-picker.js`; export awaits `prepareFonts(usedFonts(p))` and reports `sources.fontsMissing`. Chrome registers stylesheet @font-face only at the next style recalc: font loads wait for the sheet, flush styles and retry (never call `document.fonts.load` right after appending the link). Multicam: `src/engine/multicam.js` writes ordinary cuts on a Program track (keys 1-4, one undo step per press, angles tagged `{group, angle}` by Sync by audio). Harness case "titles" (fonts from frame 0, animator, arc; preview = export at 45 dB) must stay passing after raster/exporter changes.
  - **v1.9 — Year in sport (D49-D56)**: a 30 s reel (1080x1920, 30 fps) of a year of Strava activities, owner request; opens from Templates, the empty project, Ctrl+K or `#year`. `src/engine/year.js` (pure: totals, smallest enclosing circle per route, schedule, counters, bass hit), `src/render/year-canvas.js` (one painter for preview, stills, cover and file; designs Stack, Dial, Field, Sports, Months, Rings, Mandala), `src/render/year-themes.js` (eight colour themes, four dark; runs orange, rides near-black or white on dark, owner request), `assets/icons/` (turntables of the owner's Synapse and white adidas Adios Pro 4, generated by `tools/icons/render.mjs`: edit `shoe.js` or `icons.js` and rerun, never the sheets). The page keeps about 55 px between header, circle, title block and miniatures, and has no closing line (owner request, `assets/flags/` (small flags of the countries of the year, owner request; borders and flags generated by `tools/flags/build.mjs`, lookup in `src/engine/countries.js`, virtual rides excluded, no place ever sent out), `src/render/year-faces.js` (six drawn backgrounds for the round picture when there is no photo), `src/media/strava.js` + `strava.html` (the user's own Strava application; the secret is never stored), `src/ui/year-reel.js` (details, stills, reel). Files come from `exportFrames` in `exporter.js`: one encode, written with and without sound. **Never commit a year file or any activity data** (public repo, routes start at home); tests use made-up activities.
  - Keyboard/paste guards use `inEditor` in `app.js`: clicking the preview parks focus on `.cl-app` (skip-link target, outside `#cl-root`); never compare against `root.contains` alone.
  - Imports Stride Lab's MP4 demuxer (`../stride-lab/src/engine/decode/mp4.js`); changing it affects both apps.
  - Site `button` CSS is reset once for everything inside `.cl-root/.cl-modal-back/.cl-menu/.cl-toasts` in `styles.css`, not per class. Track-head width is 132px (92px under 720) in both CSS and `timeline-view.js` — change both.
  - Card: scene `cutline` in `scripts/banners/studio/`. Listed in every site nav dropdown and `data/navigation.json`.
- **QR Studio** (`e-labs/qr-studio/`) — Designed QR code generator, public. App **v1.0**. Four plain `<script>` files, no bundler and no runtime dependency: `qrcode.js` (UMD encoder) + `render.js` (styling/layout) + `app.js` (UI) + `styles.css`.
  - **The encoder is ours, to ISO/IEC 18004** — segment encoding, Reed-Solomon over GF(256) (0x11D, narrow-sense, roots a^0..a^(n-1)), block interleaving, function patterns, mask selection by penalty score, BCH format/version info. Block geometry follows Nayuki's formulation (two short tables + derived short/long split) rather than transcribing ~500 magic numbers.
  - **Testing is two-layer, and both layers matter.** `test/test-qr.cjs` (397 checks, `node test/test-qr.cjs`) carries an *independent decoder* — it reads format info back out of the matrix, unmasks, walks the zigzag, de-interleaves, checks every Reed-Solomon syndrome is zero, and parses the payload; round-trips 4 ECLs x 17 payloads plus 250 random ones plus all 8 masks. `test/scan-harness.html` (open in a browser) renders styled codes through the real pipeline and decodes the *pixels* with jsQR at five sizes — the Node suite cannot tell you a styled code stopped scanning.
  - **`SHAPE_RISK` in `render.js` is measured data, not opinion** — how many of five render sizes jsQR read back per shape. Rerun the harness and update it if shapes change. Circular/leaf eye centers score 0/5 because a circle inscribed in the finder's 3x3 core narrows to ~2.2 modules off-center and strict locators reject the 1:1:3:1:1 ratio; they are kept because phone cameras tolerate them, and the readability panel says so explicitly. The same harness run against qr-code-styling shows the same pattern, so this is decoder tolerance, not a defect here. `diamond` was removed outright (1/5).
  - **One geometry pass, two backends.** All layout is in module units and emitted through a surface interface; `CanvasSurface` (preview/PNG/JPEG) and `SvgSurface` (vector export) consume it. Verified equal to **0 differing pixels of 360,000**. Curves are cubic beziers only — arcs would need per-backend code. PNG text is drawn with canvas `fillText` so webfonts work; SVG emits real `<text>`.
  - 8 module shapes, 6 eye-frame + 5 eye-center shapes, 9 frames (caption/bubble/card/badge...), solid+linear+radial fills, logo upload with module excavation (raises ECL to H automatically), 8 presets, 6 content types (link/text/email/phone/SMS/Wi-Fi), hex fields on every color, undo/redo, localStorage autosave, `.qrstudio.json` save/load, PNG/JPEG/SVG export, clipboard copy with and without background, and a **Test decode** button that runs jsQR (lazy-loaded from CDN, degrades gracefully offline) over the rendered pixels at four sizes.
  - Nothing leaves the browser — no API, no upload; the payload and logo stay on the page.
  - NOTE: site FontAwesome is **FA5**; site-wide `button` CSS (incl. `color:#fff !important`) requires the `.QrStudio`-scoped override block at the end of `styles.css` — every new button class needs a line there.
- **Gear3D** (`e-labs/gear3d/`) — True-to-scale 3D visualizer of truck axle configurations and aircraft landing gear (Three.js ES modules via CDN import map), public. App **v1.13**. Modular: `main.js` (single DOM controller, deliberately — see DECISIONS.md) + `src/core` (schema, layout, tires, units, coords, gearcode, prng, store, bridge) + `src/geometry`, `src/scene`, `src/annotate`, `src/contact`, `src/io`, `src/views`. **The whole app is a provenance claim**: every geometry-bearing number carries a `source` string or a `{value,unit,basis}` quantity, a value that had to be chosen rather than read must appear in the unit's `assumedFields[]`, and `test/run.mjs` (196 checks, `npm test`) FAILS THE BUILD when one does not — including a negative control that the validator actually rejects. Never add a number without a citation; `null` is the correct answer for an unknown. Library: 15 FHWA-classified trucks + 28 measured aircraft (Boeing, Airbus, Embraer, Bombardier, De Havilland Canada, ATR) + 16 FAA gear configurations = 59 at v1.13, 82 units as of 2026-11-17: 66 vehicles and 16 schematic gear layouts (later regional, 737 NG, Airbus-derivative and Antonov An-124/An-225 additions; the Antonov entries were synced back from the CEE 406 port and are checked in suite group 17, 215 checks). **FAA Order 5300.7 nomenclature** (`src/core/gearcode.js`) is implemented as a GRAMMAR, not a lookup table — parse/format/describe/wheel-count/wheel-plan, Table 3 transcribed with the historic FAA/USAF/Navy concordance, validation by parsing so open-ended names like `9Q` are legal. Gear catalog overlay (`C`), designation panel listing **all 21 conventions** (measured aircraft preferred over schematics), quad view **is the default** (`V`+`1`; the four panes share one ortho scale), **adaptive UHD rendering** (`RENDER_TIERS` in `scene/renderer.js` — a 3840px drawing buffer on Ultra, dropping to 1.25x during interaction and restoring 220ms after settle; the tier also sets the tire-segment floor and shadow-map size). The render loop compares camera state itself because `OrbitControls.update()` returns true every frame with damping on. Measurement snapping, contact-patch models + FEM/CSV export, PNG/JPEG/SVG/PDF figure export, glTF/OBJ geometry export in the engineering frame (mm), `.gear3d` project save/load, undo/redo. Aircraft geometry is corroborated against the FAARFIELD 2.1.1 library in `../FAARFIELD-2.1.1/FF2/Defaults/Aircraft/aircraft.xml` (read-only, another agent's repo). **Vehicle bodies (v1.13)**: an illustrative, translucent body per vehicle (`src/geometry/vehicleBody.js` + `conventionalTruck.js`, GLBs in `assets/bodies/`, loaded on demand) that is never pickable, snappable or exported as geometry; 18 of the airframes are GPL v2 and ship their corresponding source in `assets/bodies/sources/` (68 of the 78 MB), hash-pinned by the suite. See DECISIONS D38–D43. **This app is UPSTREAM of the CEE 406 course port** (`../CEE-406`, `scripts/port-gear3d/`): the port copies `src/**` and the assets byte for byte and generates its `gear3d.js`/`gear3d.css` from `main.js`/`styles.css` by asserted transforms, so product changes land here first. v1.13 was built in the port and brought back; regenerating the port from this directory reproduces what it ships exactly, which is the check to run after any change here. NOTE: site-wide `button` CSS requires the `body.Gear3D` override block near the end of `styles.css` — every new button/card class needs a line there.
- **Stride Lab** (`e-labs/stride-lab/`) — Client-side running gait analysis from a phone clip, public. App **v1.6.0**, engine v1.6.0. `index.html` + `app.js` (the single DOM controller) + `styles.css` + `science.html` (method, error budget, limitations) + `sw.js` (offline shell, scoped to this directory) + `demo/treadmill-side.mp4`.
  - **`src/engine/` is pure — no DOM, no fetch, no framework — and that is the product.** MP4 demuxed by hand for exact presentation timestamps, WebCodecs decode with a `requestVideoFrameCallback` fallback, MediaPipe BlazePose (weights from a CDN; nothing is uploaded), 25 canonical landmarks, a 14-segment center-of-mass model, multi-method voted gait-event detection, **55 measurements each with a confidence interval**, evidence-sourced scoring and rule-based recommendations. `runPipeline()` in `analyze.js` is one pure function, stages D–L.
  - **The app's whole thesis is refusing to answer.** Below 60 fps no single stride is timed (since v1.6 a side view with enough strides gets their average contact at low confidence, never scored, D74); an oblique camera caps all 24 plane-sensitive angles below the confidence at which anything is scored; a runner who does not cross the frame gets no displacement-derived speed; a limb that changes length between frames is disbelieved and its strides thrown away. Read `DECISIONS.md` before softening any of these — each one is there because the alternative was a confident wrong number.
  - **Two demos, from `src/ui/demos.js`, chosen in a dropdown.** *Synthetic runner*: generated from a physical model, so the true answers are known and the engine can be marked against them. *Filmed on a treadmill* (owner's clip, 2026-12-29): 32 fps from the side, feet partly hidden by the treadmill. Height and mass were SUPPLIED and live in `stated`; the belt speed is unknown and estimated. The web copy must stay without sound and metadata. The test suite reads the shipped MP4 back with the app's own demuxer and fails if the catalog's declared rotation/geometry/fps/duration drift from it.
  - **Hidden feet (v1.6, D73-D75; owner request: most clips will look like this)**: `pose/witness.js` (runner or furniture, from the still scene), `pose/follow.js` (both legs through the whole clip by rhythm and average stride), `pose/feet.js` (shoe by its colors), `events/pooled.js` (contact below 60 fps from all strides together, both feet fitted as a pair; belt speed). `series.guessed` marks predicted points: carry it through any new step, never measure timing from them. If no landing can be told, `rhythmOnly` divides the clip and only `WITHOUT_LANDINGS` is reported. Phones and Firefox use the smaller "full" pose model: judge every change on several detections of one clip, from both models (see TESTING.md).
  - **Movement model (v1.5, `src/engine/model/`, D70-D72)**: `kinematic.js` + `wholeclip.js` fit 26 DOF per frame over the WHOLE clip at once (banded Cholesky, noise per landmark estimated, acceleration penalty, 20 s stretches for long clips). Pelvis/shoulder turn and list, toes, wrists and arm reach are the freedoms a flat skeleton lacked; `freedoms[].settled` says how much the clip shows of each, and below 0.75 it is not measured and not drawn. `calib/plane.js` finds a camera that was not square from limb-length constancy: `model.tracks` are then in the corrected plane, so draw them through `toImage(model.camera, x, y)`. The oracle is `test/spatial-runner.mjs` (3-D, shares no code with the model); tune `MOTION` against it and `npm run benchmark:model`, never against the flat `synthGait` alone. The engine runs in `workers/engine.worker.js` through `src/ui/engine.js`. Firefox echoes a seek's target time as the frame time; `decode/frames.js` must not trust it (D69). v1.1's rules still hold: `energetics.js` gives external (vertical/forward, per-step rise) and internal (per limb, Willems transfer) work in J/kg/m; `efficiency.js` builds the work breakdown, a calibrated spring-mass + Minetti cadence sweep, and levers ranked by Van Hooren evidence first. Model metrics live in a `mechanics` dimension that is reported, never scored. A modeled effect may price a finding, never trigger one. The synthetic demo uses `synthGait({physical:true})`, which drives the CENTER OF MASS with Morin dynamics and solves the pelvis; the golden clip uses the old generator. Strike detection is noise-aware (residual-analysis noise per landmark, robust floor, forward arrival search, extrapolation, heel/toe arrival order) only above a noise threshold, which is why goldens did not move. See DECISIONS D50–D56.
  - **v1.4 (D66-D68)**: phone clips with edit lists/B-frames decode through WebCodecs (`playerTimes`, `decodeRange`, ≤4 frames ahead, stall restart, software, then `<video>`); slow motion from Android's `com.android.capture.fps`, otherwise only *suggested* from stride rate (`calib/slowmo.js`; `capture.slowMotion` maps real time to clip time in the player). Pose runs per image with several looks per frame (`pose/looks.js`: mirror, crops, search for small runners) fused by a whole-clip path per limb (`pose/fuse.js`; "not seen" is an answer, points are never invented). `calib/ground.js` levels a tilted camera up to 8° (`_internal.levelDeg`: convert engine pixels to the picture with `toPicture` in `app.js`), beyond that only foot heights for events. `ui/display.js` is the drawn skeleton (two-sided fit, short gaps bridged faint); nothing is measured from it.
  - **UI is deliberately terse (D56)**: explanations go behind `tip()` info icons (a `<details>`), not inline text. Phones: player sized to clip aspect, inputs fold after a result, overlay defaults to Clean with the Mechanics layer.
  - **Testing**: `npm test` → `test/run.mjs`, **246 checks**, no dependencies (`test/capture.mjs` covers v1.4, `test/model.mjs` v1.5, `test/hidden.mjs` v1.6). Covers the filtfilt cutoff correction, the mirror-invariance and sign-convention regressions, event detection against a synthetic runner with known events across frame rates and strike patterns, a hand-built MP4 fixture for all four quarter turns and both track-header versions, every normative band resolving to a real reference, and golden values. Two negative controls exist and must keep failing when the code they guard is reverted.
  - **Decoding has two paths and the slow one is load-bearing.** WebCodecs handles MP4; everything else (all WebM, including what the app's own camera recorder produces when `MediaRecorder` cannot give it MP4) falls back to `<video>` + `requestVideoFrameCallback`. That fallback MUST pause the video around the awaited `onFrame` — inference is slower than a frame interval, and letting playback run through the await sampled at the speed of the model (5 fps out of a 30 fps clip), after which the pipeline refused the clip and told the user to re-record. See D40/D41 in DECISIONS.md.
  - NOTE: site FontAwesome is **FA5**; site-wide `button` CSS requires the `.StrideLab`-scoped override block at the end of `styles.css` — every new button class needs a line there. `.sl-select` uses `min-height`, never `height`: the app's inherited 1.75 line-height is taller than a fixed 2.1em box and clips descenders. `.sl-topbar-group` must keep `flex-wrap: wrap` — `.sl-workspace` is `overflow: clip` below 1080, so anything that overflows that row is not scrollable, it is gone.
- **Asphera** (`e-labs/asphera/`) — FEM pavement visualizer (Plotly), password-protected
- **AirCrafter** (`e-labs/aircrafter/`) — Contact stress calculator (Plotly), password-protected
- **Frontier** (`e-labs/frontier/`) — HPC intuition engine (Canvas 2D), public
- **Finite-Elemented** (`e-labs/finite-elemented/`) — FEA educational platform, public. v2.0: 12 modules (What is FEA, Math of FEM, Meshing, Element Types, Isoparametric, h vs p, Complexity, Convergence, Solvers, 2D Stress Lab, Abaqus, Pros & Cons) with a live plane-stress/plane-strain FEM solver (Q4/T3, banded Cholesky) in pure JS; sober teal/slate design system, 18-question quiz, 9-term glossary
- **Cross-Section Studio** (`e-labs/cross-section-studio/`) — Procedural 3D pavement cross-section renderer (Three.js ES modules via CDN import map; `index.html` + `styles.css` + `app.js`), public. Deterministic seeded procedural PBR textures (1024px tiles, material dims in mm via `TILE_MM`/`PX` constants) for 18 materials grouped Asphalt/Concrete/Base/Subgrade, true-to-scale layer stack with fixed-display infinite subgrade, viewport click-to-select with edge outline, insert-layer-between-rows UI, ortho/persp cameras (persp default), lighting presets, PNG/JPEG export up to 8K, **copy-to-clipboard as PNG with or without a background** (toolbar, a pair floating over the viewport, the Export & Copy panel, and Ctrl+Alt+C — `clipboard.write` is handed a *promise* of the blob so Safari's user-activation check passes, and it falls back to a download when the clipboard is unavailable or refuses), `.pavement.json` project save/load, undo/redo, Airfield + Highway template groups (built-in + localStorage user templates). **SI/English toggle** (synced from the CEE 406 port, 2026-11-17): a SOFT conversion that re-rounds designations (75 mm ↔ 3 in) through `units.js`; storage stays in mm and a 3-in layer is drawn as 76.2 mm. `node --test e-labs/cross-section-studio/test/units.test.mjs` (9 tests).
- **LEAPS** (`e-labs/leaps/`) — **2026-11-17 sync from the CEE 406 port**: the port's local and visual patches (`CEE-406/scripts/port-leaps/local-patches.mjs` + `patches/`) were applied here: global/local contour scale controls (`#lp-local-scale`), the 3-D tread tire also used in the Section view, gear-fitted 3-D scene bounds, wider load inputs. Two helpers, `contour-scale.js` and `tire-tread.js`, are the port's ES modules wrapped as UMD and loaded before `app.js`. The port's re-sync will now find its patches already applied upstream and must drop them (flagged for J.A.R.V.I.S.). Linear Elastic Analysis of Pavement Structures, public (app **v1.1**, engine LEAF-JS v1.0.0). Mechanistic multilayer elastic (Burmister) analysis workbench: `solver.js` (**LEAF-JS engine**, UMD — runs in the worker, on the page as fallback, and under Node for regression testing) + `worker.js` + `app.js` + `styles.css` + `documentation.html` (standalone theory/validation/usage docs page, linked from the header badge and the shortened About strip). Engine: Love stress function per layer in Hankel space, 4N−2 BC system per transform parameter with overflow-proof scaled exponentials and partial pivoting; bonded/frictionless/shear-spring interfaces; panel-wise Gauss quadrature between Bessel zeros with Wynn-ε acceleration, decay-scale refinement for deep points, and closed-form Weber–Schafheitlin surface tails (AGM elliptic integrals) — surface responses near machine-exact. Multi-wheel superposition with full tensor rotation, principal stresses/strains, von Mises. Internal units mm·N·MPa, tension-positive, z downward. UI (v1.1): CAD-style workspace with a 3-col top row (left model / section viewport / right Key-responses + Export rail) **plus a full-width bottom results dock** (tabs: Profiles / Layer responses / Points / Performance) so wide tables & charts are never horizontally clipped. Structure layers use **always-visible inline editing** (material select + h/E/ν; `⋯` reveals rename/reorder/duplicate/delete; grip drag reorders; **click the insert zone (`.lp-layer-insert`) between two layer cards** to add a layer at that exact boundary — keyboard-accessible, above the fixed subgrade). Loads use a **gear generator** (single/dual/dual-tandem/tridem/**dual-tridem**; wheel-load/pressure/dual-spacing/tandem-spacing, all tandem defaults **350**) + a **compact wheel table** editor. Section viewport: redesigned **tires** (gradient body, tread, contact patch, pressure arrows, load caption; off-section wheels **depth-fade** and draw behind on-section ones), live stress-bulb contours + marching-squares iso-lines, and a redesigned **plan-view panel** (dpr-crisp, grid + axes/ticks, labeled footprints, axle/tandem connectors, detected Sd/St readout, handled draggable section line, collapsible). Plotly analytics (all dock charts share one theme-aware hover tooltip — solid `--lp-bg2` panel + `--lp-ink` text via `hoverStyle()`; reading charts add dotted crosshair spikes; refined axis titles/ticks via `chartAxis()`): the Profiles pane distinguishes **field-linked** charts — depth profile (with layer bands) + surface response along section, which carry an accent keyline + "Field" flag and re-title with the selected field — from **fixed** references — the deflection basin and the **small-multiples** depth grid (σz, σx, von Mises, εx, εz, w), each flagged "Fixed"; changing the Field selector flashes the linked cards. Plus a **Performance** panel (Asphalt-Institute fatigue Nf & subgrade-rutting Nr transfer functions with per-layer strain bar chart). Key-response cards, SI/US units, undo/redo, localStorage autosave, `.leaps.json` save/load, CSV/PNG/printable-report export. 6 templates (AASHTO flexible, FAA B737, rigid PCC/CTB unbonded, composite, perpetual, Boussinesq halfspace check). Validation: 69-check Node suite (`test/test-solver.cjs`: Boussinesq closed forms, multilayer reduction, spring limits, equilibrium, superposition symmetry, Burmister F2, 1000:1 contrast); `LEAPS.selfTest()` runs at worker startup and drives the status-bar badge. NOTE: site FontAwesome is **FA5** — use FA5 icon names; site-wide `button` CSS (incl. `color:#fff !important` and dark-mode teal bg) requires the `.LeapsApp`-scoped override block at the end of `styles.css` (new v1.1 buttons `.lp-dtab`/`.lp-layer-more`/`.lp-linkbtn`/`.lp-dock-collapse`/`.lp-plan-btn`/`.lp-doc-link` each need an override there).

## Page → Placeholder → JSON Mapping
Which DOM placeholders each page uses (determines which JSON files `components.js` fetches):

| Page | Placeholders present | JSON fetched |
|---|---|---|
| All pages | `#footer-placeholder` | `footer.json` (always) + `navigation.json` (async, for mobile nav rebuild) |
| `index.html` | `#all-blog-posts-placeholder`, `#all-projects-placeholder` | `blog-posts.json`, `projects.json` |
| `Blog.html` | `#all-blog-posts-placeholder` | `blog-posts.json` |
| `Projects.html` | `#all-projects-placeholder` | `projects.json` |
| `News.html` | `#all-news-placeholder` | `news.json` |
| `blog/*.html` | `#blog-posts-placeholder` | `blog-posts.json` |
| `projects/*.html` | `#projects-placeholder` | `projects.json` |
| `E-Labs.html` | `#github-dashboard` (non-standard id, loaded by `e-labs-github.js`) | `github.json` |
| Publications, Resume, 404 | (none beyond footer) | `footer.json` only |

All pages have hardcoded `<nav>` in HTML — no page uses `#nav-placeholder`.

## Navigation & Site Map
- **Temporarily hidden (2026-11-17)**: the Finite-Elemented and Frontier cards on `E-Labs.html` are wrapped in one HTML comment; delete the wrapper to restore them. The apps themselves and their nav dropdown entries are unchanged. They still carry the older canvas pictures: give each a scene in `scripts/banners/studio/` when they come back.
- **Top nav**: Home | Projects (dropdown→6, all project pages) | Publications | Resume | Blog | News | E-Labs (dropdown→13, First Ranger first, then the original E-Labs card order (the page itself groups them): First Ranger, Road Bike Project, Gear3D, PDF Studio, Cutline, QR Studio, LEAPS, Stride Lab, Cross-Section Studio, Finite-Elemented, Frontier, AirCrafter, Asphera). The same lists live in every page's hardcoded `<nav id="nav">` and in `data/navigation.json`; add a new project or app to all of them (2026-12-19 sync). No E-Labs app page carries the site nav any more: Road Bike, PDF Studio, Cutline, Finite-Elemented and Frontier have their own chrome, and the rest went full window on 2026-12-21 (below), AirCrafter/Asphera included.
- All pages share: hardcoded `<nav>` in HTML + dynamic footer via `#footer-placeholder`
- Subdirectory pages (`blog/`, `projects/`, `e-labs/`) use `../` relative paths for assets

## E-Labs Architecture

### Workbench standard (every E-Labs app, 2026-12-25)
Owner request: the Road Bike Project's fonts, header, tabs and layout are the standard for all apps, now and for new ones. Full guide with the markup: `e-labs/shared/README.md`.
- **`e-labs/shared/workbench.{css,js}`** hold it: Archivo (files in `road-bike/assets/fonts/`), 56px header (text tabs left, centred wordmark linking to E-Labs, icon tools right), one stage, one side panel whose sections belong to tabs (`data-wb`), floating view toolbar, slim footer; on handhelds a tab menu, a drawer and an icon rail. Road Bike keeps its own copy in `css/app.css`: change both.
- **Load order**: app `styles.css`, `../shared/workbench.css`, app `fullwindow.css` (maps the app's tokens to `--wb-*`, holds its exceptions). Never put these rules in `styles.css`: the CEE 406 ports rewrite `gear3d/styles.css` and `leaps/styles.css` with asserted match counts, and copy `gear3d/main.js`, `gear3d/src/**`, `leaps/app.js` and the part of `leaps/index.html` between its APP markers. Gear3D and LEAPS therefore build their shell in `shell.js` from the unchanged markup.
- **Page scrolls** (`body.wb-flow`): PDF Studio, Cutline, documentation pages (`.wb-docpage`: LEAPS documentation, Stride Lab science, Cutline features). PDF Studio keeps its indigo and warm accents.
- **Courses** (Finite-Elemented, Frontier) take the type, neutrals and header only, at the end of `shared/course.css` (page scroll must stay on `window`; no visible text under 14px on phones, the tests check). `course.css` and the shared scripts are hash-linked: rerun `node scripts/build-learning-labs.mjs` after editing.
- **AirCrafter / Asphera**: Asphera's sections are the first tab (no landing page), AirCrafter opens on its aircraft picker. The live cards link the private copies on github.io pages, not these files.
- The header measures itself (`fit()` in `workbench.js`): when the tabs do not fit, the wordmark drops its second word (`.is-tight`), then moves to the left edge (`.is-left`), then the tab row scrolls with a faded end (`.is-scroll`). Do not add width breakpoints for it.
- Theme: every app reads `theme-preference` (light by default) and none writes it. `main.js` and the rest of the site's jQuery stack are not loaded; only `theme-toggle.js`.
- The site's 40px `section` bottom margin and its `button` colours still reach app panels; reset them where they land.

### Responsive ladder (Gear3D, QR Studio, Cross-Section Studio, LEAPS)
The shell of these four is now `workbench.css` (same 720 line). The rules below still apply inside the panels:

| Band | Layout |
|---|---|
| desktop (>1100 / >1180) | three columns, unchanged |
| tablet (720 up) | control rail beside the viewport; the wide panel moves below and splits into columns |
| handheld (<720) | single column with the **viewport directly under the toolbar**, panels beneath |

Rules that go with it, and the reasoning to preserve if you touch them:
- **720 is the phone/tablet line.** The widest phone in portrait is ~430px and the iPad Mini is 744px, so nothing below the line is a tablet. Earlier thresholds at 800/980/1080 handed real tablets the phone layout.
- **Landscape phones are keyed to height** (`max-height: 500px`), never width — a phone on its side is up to ~930px wide and would otherwise read as a tablet.
- **`dvh` is stated after `vh`** on every viewport height, so browsers without it keep the `vh` line and those with it stop resizing the canvas when the mobile URL bar hides.
- **Touch sizing hangs off `(pointer: coarse)`, not width** — 44px for toolbar controls, 40px for in-panel fields. A touch laptop gets it; a narrow desktop window does not.
- **Range inputs need a grab area.** A styled slider is only as tall as its track (3-16px here). Each app grows the input to ~40px and moves the track to `::-webkit-slider-runnable-track` / `::-moz-range-track`, so it looks identical and is actually catchable.
- **Panels collapse on first load on handhelds** via a small JS helper in each app; never persisted, since a panel opened by hand must stay open for the session.
- **Drag surfaces use Pointer Events + `touch-action: none`.** Mouse-only handlers do not work on touch at all: a touch drag never produces a `mousemove`, the page just scrolls. LEAPS's section viewport and plan inset were converted for this reason. HTML5 `draggable` (LEAPS's layer grip) also does nothing on touch — the `⋯` menu is the reachable path there.
- **Plotly does not watch the window.** LEAPS resizes all charts on a debounced `resize`/`orientationchange` via `ALL_PLOT_IDS`; without it, rotating a tablet leaves charts drawn to the old width.
- `position: sticky` fails inside an `overflow: hidden` ancestor. LEAPS's `.lp-workspace` switches to `overflow: clip` below 1080 so its sticky top bar works while the rounded corners still clip.

- The apps share only the workbench standard and the site theme; each keeps its own code and storage keys
- **Asphera**: Loads structure/profiles/contours/pointcloud JSON per pavement section; Plotly charts. Preprocessing scripts (`preprocess_*.py`) convert FEM `.pkl.bz2` → JSON using `numpy`, `pandas`, `scipy`
- **AirCrafter**: Parametric form → Plotly contour plots for contact stress
- **Frontier**: Three.js WebGL rendering of large HPC point clouds
- **E-Labs card miniatures (2026-12-25)**: `scripts/banners/studio/` renders one picture and one hover loop per app in Road Bike's studio (same lights, grey stage, Archivo lettering), from the app's own code or data; see its README. `node scripts/banners/studio/render.mjs [scene]` writes `images/e-labs/cards/` and the 1310x790 link previews. On `E-Labs.html` the lettering is HTML (`.app-card__plate`, sized in container units, styles at the end of `layout.css`) and `assets/js/e-labs-cards.js` loads the loop on first hover (never on touch or reduced motion). A new app needs a scene; its card title names the thing shown, not the app. Gear3D, LEAPS, AirCrafter and Asphera use the **photo renderer** (`photo.js`, `export const photo`): one lamp per sample, averaged. Tires are displaced geometry in `tires.js`; wheels and the Class 9 truck are CAD (`cad/*.py`, CadQuery, GPR-Mount venv) meshed into `assets/{wheels,truck}.bin.gz`: edit the Python and rerun it, never the packs. Retired by this: `e-labs-canvas.js`, `e-labs-miniatures.js`, `e-labs-lab-previews.js` (not loaded any more) and the generators `scripts/banners/{aircrafter,asphera}.mjs`; `finite-elemented.mjs` still makes the picture of that hidden card.
- **GitHub Developer Dashboard** (bottom of `E-Labs.html`): Static, data-driven panel rendered by `assets/js/e-labs-github.js` from `data/github.json`. Regenerate by running `node scripts/fetch-github-data.mjs` (uses `GITHUB_TOKEN` env var or git credential manager). The script uses only synchronous endpoints — `/commits?since=<52w>` bucketed client-side for the heatmap, and `/contributors` for contributor totals — because GitHub's async `/stats/*` endpoints frequently return 202 for extended periods and leave the dashboard empty.
