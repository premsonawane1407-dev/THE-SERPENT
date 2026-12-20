# THE SERPENT

*One body. Endless forms.* An immersive digital art installation: one enormous living serpent.

**Status: Stage 6 (the cinematic experience) is now a six-act story: five new creatures in five scenes, then the original coil as the finale. On top of Stage 5 (animation), Stage 4 (lighting), Gate 3 (scale material), Gate 2 (procedural head, neck, tail) and the organic Gate 1 composition. Waiting for review.**
Head and eyes are placeholders (see below).

## Run

```powershell
npm install
npm run dev        # http://localhost:5173
```

## Watch it

The page plays the film by itself (about 6.8 minutes, six acts, no pages). The visitor can only steer the playhead:

| Input | Effect |
|---|---|
| wheel / touch drag | move faster (down) or run backwards (up); the extra speed fades by itself |
| `Space` | pause / resume (it eases to a stop) |
| `Left` / `Right` (or PageUp/PageDown) | previous / next chapter: the camera FLIES there along its path, never cuts |
| the six marks on the timeline at the bottom (faint at rest, they wake with the pointer and stay awake while hovered; each sits where its stage starts, so the progress line reaches it when the stage begins) | **click = jump straight to that stage**, forwards or backwards: the picture dips to black (0.3 s), the playhead is placed on the stage's first frame, and it fades up (0.9 s). No flight through the acts in between. A pause set with `Space` is kept. `Tab` + `Enter` works too |
| `R` / `Home`, or the quiet "begin again" at the end | start over |
| pointer | a damped parallax; in the finale the coil's head follows it |

The free camera and every inspection key below exist only in `npm run dev` (or on a build opened with `?dev`). In dev, `1`-`9`/`0` hand the lens to the orbit controls, `P` gives it back to the film at the same time.

Dev keys: `1` hero (the reference PLATE: fixed frontal camera, 24 deg lens, COVER-fitted so the pile fills the whole window at any aspect - `src/serpent/plate.js`), `8` the whole
pile, `2`/`3` three-quarter left/right, `4` top, `5` low, `6` back, `7` head, `D` strand colours (proves it is one continuous
body), `L` lighting rig follows the camera on/off, `H` dev HUD. Mouse: orbit / zoom (dev tool only).

Dev-only reference tools (stripped from production builds; the photograph is served from `/references` by the dev server only):
`O` overlays the reference photo (registers with the plate crop; only meaningful on the photograph's own area, aspect about 1.3), `[` `]` change its opacity. In the browser console: `__plot()` draws the baked centreline over
the photo, `__compare()` prints a silhouette overlap map, `__stats()` prints tone/colour statistics of render vs photo.

For performance judgement on a hybrid-GPU laptop, set Chrome/Edge to "High performance" (Windows Settings > Display > Graphics).

## How the creature is built

```
authored layout -> relaxation -> frames + roll -> contact facets + AO -> spine texture -> GPU body
(tools/layouts/*.js)  (tools/lib/relax.js)  (tools/lib/spine.js)                          (src/serpent/*)
 via tools/lib/compose.js
```

* **The composition is authored, not random.** `tools/layouts/photo.js` lists ONE continuous route, in image pixels of the
  reference plate with a depth `z` per anchor, that tours the nine formations of the photograph: head and neck on top of the pile
  -> centre spiral -> middle-left coil -> lower-left fold -> bottom sweep and lower-right outer loop -> right-hand coil ->
  RIGHT CHAIN (two coils and a lane up the far right, beyond the photograph) -> upper-right loop -> dominant upper-centre coil ->
  upper-left loop -> LEFT CHAIN (top-left corner, a coil, an S-twist into an opposite-direction coil) -> a thin tail curled into
  the core behind the lower pile. The left/right chains exist so a WIDE window (16:9 and wider) is filled edge to edge by real
  coils, not by zooming in. `warp()` in the layout bends every anchor by a smooth low-frequency field, so the rings are lumpy and
  twisted instead of perfect circles. The strand dives behind one coil and re-emerges in front of another. Anchors are corrected for the plate
  camera's perspective so each formation projects back onto its position in the photo.
* `npm run bake` regenerates the spine (`public/models/serpent-spine.{bin,json}`, `serpent-ao.bin`) from that layout:
  compose -> relaxation (a spring keeps the layout, hard collision + bend limits clean it up) -> frames -> contact facets + AO.
  Deterministic, ~7 s. Shipped spine: 1694 rings (denser over the head), 84.9 body diameters, pile about 10 x 5 x 4 diameters, ~230 KB total.
* **Variable girth.** `girth(s)` in `src/serpent/profile.js` swells and narrows the body by up to about 12% along its length
  (faded out over the neck and tail). The bake packs the pile with the same widths the renderer draws.
* **Head, neck, tail (Gate 2).** Still ONE extrusion: over the first `HEAD.sEnd` (3.7) body diameters `SkinMaterial.js` swaps the
  body section for the head section (`profile.js` `headSectionTable`: lateral half-width, dorsal/ventral heights, squareness),
  displaces surface features (eye dome and orbital groove, brow ridge, nostril pits, lip groove, set-back lower jaw, chin groove)
  in (s, true arclength) surface coordinates (`arcOf()` integrates the super-ellipse section; angle is far too non-uniform on a
  flat roof), and takes exact normals by central differences of the full surface. The bake puts rings every 0.018 D over the
  head so these resolve. The fragment stage paints the same features from the same constants. Refined once against a sculpted
  head-turnaround reference (visual target only, never a texture): blunter shovel snout, deeper and squarer head section,
  larger bulging eye with a heavy brow, taller labial plates, a central head-shield seam pattern, a Voronoi mosaic on the throat.
  Dev keys `7` head, `9` head in profile, `0` tail.
* `node tools/gapmap.mjs [--aspect=1.94] [--map]` projects the baked spine through the plate camera and reports how much of the
  screen is still open black (any body, and front bodies only) with the largest gaps located in plate pixels. Current: about 2%
  at 1.94:1 and 1.3:1; the rest of the dark areas are shadowed crevices and the inner holes of rings.
* `npm run bake:random` is the earlier random arc-walk guide (`tools/lib/guide.js`, volute rolls in a slab). Kept for comparison;
  its seed-3 result is saved in `tools/_backup/seed3/`.
* `npm run validate` independently re-checks the baked file (continuity, bend radius, interpenetration, roll continuity,
  composition metrics). `--dir=<folder>` validates a candidate bake.
* `npm run preview:clay` renders software "clay" contact sheets of the baked spine (no WebGL needed).
* `src/serpent/profile.js` is the single anatomical profile shared by the bake tool and the renderer (body radius along the
  length, the head, and the scale lattice).

## Placeholders at this gate

| Part | State |
|---|---|
| Body path, coils, contact flattening, baked AO | **Real**, authored from reference R1 |
| Head | **GATE 2, PROCEDURAL** (not a sculpted model; a sourced head stays the upgrade path) - flat-roofed, wide-cheeked section, spectacle eye with vertical slit pupil, brow ridge, nostril pits, lip groove, plated labials with labial pits, plated chin, fine irregular skull scales. No tongue, no jaw or eye motion yet (animation stage). No eyelids on purpose: snakes have a fixed spectacle (blink = pupil pulse). |
| Neck, tail | **GATE 2** - neck narrows behind the head then blends into the body lattice; blunt rounded cream-tinted tail tip, cloacal vent, divided sub-caudal scutes |
| Scales and skin colour | **GATE 3, PROCEDURAL** - overlapping shingle lattice with a smooth faint keel, per-scale tilt, roughness and tone variation, fine keratin grain (derivative noise, fades by pixel footprint), a few glossy glinting scales, soft-edged mottled cream flecks, broad glossy ventral scutes with a lip highlight, a crisp wavy flank-to-belly boundary, faint teal sheen. All in the fragment shader: no textures, no extra geometry. Not done: scale-size gradients along the flank, tail-end scale detail review, thin-film iridescence (tried; it over-brightened the specular, left off at 0) |
| Lighting | **STAGE 4** (`src/core/Lighting.js`) - one warm shadow-casting key spot with a narrow cone and full penumbra, aimed a little toward the head: a pool of light that falls into black at the frame edges. Emerald rim = a faint directional light for real glints plus a shader rim (`uRimColor`, `uRimK`, `uRimDirV`) that only glows on grazing surfaces facing the rim and is damped by baked occlusion and by pale albedo, so it never leaks into pockets or turns the belly neon. Very low cool hemisphere fill. The whole rig is camera-linked (key follows 88% of the camera azimuth, rim 100%, damped) and `lights.setMood({key, rim, fill, spread})` is the hook for chapter lighting changes; `main.js` sets a `spread` per camera preset. Shadow map 2048 (the narrow cone keeps the texel density the old 4096 had). The old camera-attached review light is gone. |
| Animation | **STAGE 5** (`src/serpent/Animation.js`, `Tongue.js`; GLSL in `SkinMaterial.js`) - everything is driven by uniforms, so there is still one body mesh and no CPU vertex work. **Breathing:** an asymmetric ~5.6 s cycle (inhale, hold, exhale, rest) with a slowly drifting rate, rolling along the body with a small lag, strongest over the chest, about 1.6% peak-to-peak radius. **Muscle ripples:** up to three slow travelling bulges with a thinning behind them. **Coil drift:** a tiny, very slow shift (0.009 D) faded out over the head and neck. **Head and neck:** a gaze target every 6-14 s; the eyes move first, the head follows, the neck follows the head (cascaded exact exponential filters, so it eases in and out); a bend about the head/neck junction, yaw up to about 5 degrees, pitch only ever lifts. **Eyes:** blinks (pupil pulse + slight spectacle retraction, since there are no eyelids), a wandering pupil, an iris drift toward the coming gaze. **Jaw and tongue:** a lower jaw that drops a hair and a forked tongue that runs out, flutters and retracts (single or double flicks); the tongue is generated in its own vertex shader and uses the SAME head pose as the skin. All timing uses absolute event times and one seeded random stream per event type, so the motion is identical at 30, 60 and 144 fps (checked over 90 s). `serpent.anim.setLook(x, y)` is the hook for the cursor (Stage 7). Reduced-motion users get a quarter of the whole-body movement. Dev keys: `F` tongue flick (shift: double), `B` blink. Stage 6 adds `anim.attend(x, y, w)` (the head and eyes turn to the lens, or to the cursor in THE CONNECTION) and `anim.ripple(s, amp, speed)`. Not done: click to attract its attention, audio. |
| Camera and chapters | **STAGE 6** (`src/experience/`, `src/core/Post.js`, `src/ui/Film.js`) - see the next section. The old presets + orbit controls survive only as a dev tool. |

## The film (Stage 6): a story in six acts

One playhead `t` (film seconds, 408 in all) drives everything as a **pure function of t**: camera, lens, depth of field, light, text, the creatures' cues and which acts are on screen. Scrubbing either way is just the camera flying along its path. The acts sit far apart in the dark along +x; the camera flies from one to the next, so the whole film is one unbroken journey with no cuts.

| # | Act | t | Creature and scene |
|---|---|---|---|
| I | THE WATCHER | 0 | a green tree python coiled on a mossy limb at night, fireflies; from the dark to its eye. *SOMETHING HAS BEEN HERE. / IT SEES YOU.* |
| II | THE CROSSING | 56 | a red, black and cream banded snake crosses a moonlit dune in true lateral undulation (every point of the body follows the path the head laid down). *IT LEARNED THE GROUND. / ONE LINE, DRAWN IN SAND.* |
| III | THE RISING | 120 | a cobra lifts out of its coil, turns from its back (the pale spectacle mark) to face the lens, spreads its hood, sways and lunges; amber firelight and embers. *IT LEARNED TO BE FEARED. / IT ONLY RISES TO BE SEEN.* |
| IV | THE DEEP | 188 | a sea snake 128 body-widths long, with a paddle tail and a travelling swim wave, in blue fog with marine snow and light shafts. *IT WAS HERE BEFORE THE WATER KNEW ITS NAME.* |
| V | THE RING | 254 | an obsidian serpent with glowing gold chevrons closes a circle by biting its own tail, a corona behind it. *IT ENDS WHERE IT BEGINS.* |
| VI | THE WHOLE | 312 | the original coil, retimed: *YOU HAVE ONLY SEEN A FRAGMENT.* Round it, over it, alongside it; its skin becomes every skin in the story, head to tail (*ONE BODY. ENDLESS FORMS.*), the head follows the cursor, then it withdraws: *UNTIL WE MEET AGAIN.* |

**Honest note on "different snake models":** they are different *species skins and animations on the same procedural anatomy*, not downloaded meshes. One body, many skins; that is the title of the piece. What differs per act is the skin (palette and pattern), the body section (hood, paddle tail), the length, the motion (coil on a limb, slither, rear, swim, ring) and the scene.

Floating notes (the "story and traits" labels with a leader line) are tied to a part of the creature of the act on screen (eye, heat pits, hood, a stretch of body...). Anchors are looked up every frame, so they stay on a moving snake and fade when the part turns away, leaves the frame or is hidden.

* `Story.js` is the whole table of the six acts (act windows, camera keys as OFFSETS from the frame of the acts on screen, texts, cues, notes); the finale reuses the original film of the coil (`Timeline.js`), retimed and re-based. A flight between acts is the frame sliding from one act to the next while the offsets glide. `Spline.js`: non-uniform Catmull-Rom with the key times as knots for the camera (velocity is continuous), monotone cubic (PCHIP) for the lens, aperture and light levels (they can never overshoot). `Director.js` plays it; the playhead's speed is eased (rest to 1x in ~2 s, to rest again over the last 10 s). Only a few thousandths of sway and a damped pointer parallax are added to the camera: no shake, no random rotation, no free orbit.
* `Post.js`: the scene renders once into a 4x multisampled half-float target (skin and tongue write inverse depth into alpha); one full-screen pass does the **depth of field** (36-tap golden-angle disc, per-pixel circle of confusion, samples behind a pixel never bleed over it), ACES tone mapping, sRGB and a hair of dither. Focus follows the subject (distance to the look-at point), the aperture is keyed per shot (macro and head close-ups shallow, wide views almost off). Cost at 1500x800 on the laptop iGPU: about +3 ms over the plain canvas, almost all of it the multisampled target and its resolve.
* Lighting per shot: `lights.drive({key, rim, fill, spread})` and `lights.aimAt(point, w)`; per ACT the light palette, the air (`post.setAtmosphere`: fog colour, density, vignette), the motes and the shafts come from the act's `mood`, blended by the act weights (`World.update`).
* Portrait / narrow windows: wide shots dolly back by the same rule as the old presets (`fit` weight per key); the hero landing uses the plate fit.
* Dev console: `__sheet([t, t, ...], {cols, w, settle})` renders a contact sheet of the film, `__film(t)` jumps the playhead, `__shot(actId, {t, pos, tgt, fov, ap, spread, settle})` renders one still of one act (camera as offsets from the act's frame; the first shot after a page reload can come out black, run it twice), `__camcheck()` only knows the coil's body (finale).
* Reduced motion: no sway or parallax, half-strength head attention, quarter-strength body motion.

## The world: acts, species, props

```
src/world/World.js          the acts, the motes, the shafts and corona; blends moods by weight; World.frame = the point the camera follows
src/world/Act.js            Act / SnakeAct (anchors: eye, mouth, crown, body:<s>), MOOD_KEYS
src/world/acts/*.js         Watcher, Crossing, Rising, Deep, Ring (the coil is wrapped as PileAct in World.js)
src/world/{Ground,Branch,Motes,Light,Path}.js   sand terrain, bark limb + leaves, bokeh motes, light shafts + halo, arclength paths
src/serpent/species.js      the table of skins: python, tricolour, cobra, seasnake, mythic (palette + pattern parameters)
src/serpent/DynSnake.js     a snake whose spine texture is rebuilt on the CPU every frame from a path walked by ARCLENGTH (constant length)
src/experience/Story.js     the film table
```

* One anatomy, many skins: `uSpecies` selects a row of the species table; patterns (bands, gold chevrons, spectacle mark) are placed by the arclength of the scale row so they step from scale to scale; `uBody` widens and flattens a stretch of the body into a **hood**; `uBody2` makes a **paddle tail**; `uMorph` (the finale) runs a wave of every species' skin along the body.
* The finale's pile is baked (`npm run bake`, seed 12: an organic round mound of 97 body-widths); the other creatures are *dynamic*: their rings are laid out each frame along a path, so they bend, travel and swim, with the same shader, head, eyes, tongue and animator as the coil.
* The post pass fogs **surfaces** with the act's air colour; the void gets the air colour *added*, so motes, light shafts and the ring's corona (all additive, alpha-preserving) survive the fog.

## The hidden epilogue: THE EYE IN THE ABYSS

After the film's last line (*UNTIL WE MEET AGAIN.*) has completely faded, the screen holds **two seconds of black**, then a separate scene takes over: a cavern, a narrow stone bridge across a bottomless abyss, seven tiny torchbearers walking it, and then something much larger opening its eye behind them. The film is not touched: the epilogue starts from `Director` at the film's end (`epilogue.begin()`), and *BEGIN AGAIN* appears only when the epilogue is over. Scrubbing back or restarting stops it at once.

```
src/epilogue/Epilogue.js   the scene's own timeline (a pure function of u), camera, impact, the cornea's reflection render, the sound button
src/epilogue/Cave.js       one shared lighting function, the walls, the bridge, the torchbearers, flames, dust, falling grit
src/epilogue/Eye.js        the head patch (lids, brow, scales) and the eyeball (iris, slit pupil, wet cornea)
src/audio/AbyssAudio.js    all sound, synthesized in Web Audio; no sample files
```

* **No scene lights.** The seven torches (point lights, flicker) and the eye are the only sources. One GLSL function (`shadeCave`) lights every material, so there are no dynamic lights in the render at all. The eye lights only the margin of its own lids, a hand's width of skin; the walls, the stalactites and the head around it stay near-black.
* **Timeline** (seconds, u = 0 at the end of the 2 s hold): walkers enter 6-31 (varied speed, gait and spacing); tension 31-46 (grit falls from the ceiling, creaks, two torches stutter, all torches dim as if something absorbed the light, then a hush); lid twitch 47.0; the lid opens from 47.5; **the reveal at 47.82** (pupil visible, growl, bass impact, a short damped camera shake); the walkers freeze; then restraint: the gaze drifts away, finds the empty end of the bridge, then the lead torchbearer, scans along the line (pupil narrows, a half-blink), holds, and fades out at 71.5-76.5 (end 77).
* **The eye** is not an image and not a glow: a sphere with a procedural iris (fine radial fibres, a scalloped collarette with a bright rim, a limbal ring, a bright ring at the pupil edge), a vertical slit pupil, and a **wet cornea** layer in the same shader. The cornea mirrors the cave (a small 384 px render of the bridge, the walkers and the torches, made from the eye's own position each frame once it is open) and shows every torch as a tiny flame-shaped glint. Lids are real geometry (polar grid displaced in the vertex shader, the opening cut analytically with alpha-to-coverage), with a dark rolled margin and cellular scales.
* **Camera:** frontal and wide, at the level of the bridge, nearly still; the only motion is the impact at the reveal and a very slow push-in. Landscape uses 38 degrees vertical; a tall window keeps at least 38 degrees across (all seven torches and the whole iris, the outer head crops).
* **Sound:** wind, drips, a brown-noise rumble with sub-bass (36.8 / 39.1 / 55.4 Hz), torch crackle, stone creaks, falling grit, a near-inaudible 27 Hz organic tremor, then lid, growl, impact and a 5 s convolution reverb (generated), and after it faint deep breathing. Beds are pure functions of u; one-shot events are scheduled ~1.4 s ahead on the audio clock; while the audio is running, **u is read from the audio clock**, so sound and picture cannot drift. Browsers need a gesture first: any click or key, or the small *SOUND ON / OFF* button (bottom right), which is also the mute.
* **Dev only** (dev server or `?dev`; the same gate as the other dev tools, a production URL without `?dev` has none): `__epi(u, {cam:{pos,tgt,fov}, size})` draws a still at sequence time u (it holds the loop), `__epiRun()` jumps the film to its end and releases the hold. The first still after a reload can render black: run it twice. While audio is running, u follows the audio clock and cannot be stepped by hand.
* Reduced motion: the camera sway, the impact shake and the small FOV punch drop to 20%; the slow 70-second push-in stays. (Not tested by me with the OS setting on.) The epilogue downloads nothing.
* **Not verified:** no GPU timings (the head fragment shader is heavy: two Voronoi and several fbm per pixel, only while the eye is on screen), no phone or touch test, no listening test by me (the sound was checked only for scheduling and sync, not by ear).

## Assets downloaded for the acts (licences)

Six 1k JPEGs in `public/textures/env/`, all **CC0** (public domain), from Poly Haven, by Rob Tuytel: `bark_{diff,nor,rough}.jpg` (Bark Brown 01, https://polyhaven.com/a/bark_brown_01) and `sand_{diff,nor,rough}.jpg` (Sand 01, https://polyhaven.com/a/sand_01), about 3.7 MB. `LICENSE.txt` ships beside them. Everything else (all geometry, every snake skin, the moss, leaves, rocks, light shafts, corona) is procedural.

Ports: `npm run dev` asks for 5173. If another project already holds it, run `npx vite --port 5174 --strictPort` instead.

The visual references (third-party photographs) were used only as private visual targets: never textures, never shipped, and not part of this repository (`references/README.md` lists what each one was for).
