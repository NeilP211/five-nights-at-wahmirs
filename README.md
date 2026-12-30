# FIVE NIGHTS AT WAHMIRS

A first-person survival-horror game that runs entirely in the browser. No engine, no build step: Three.js over a CDN, a single `index.html`, and a few ES modules. Walls, floors, wood, metal and tile use photo-scanned CC0 PBR textures from Poly Haven (in `textures/`, with a night HDRI for lighting); creature flesh and stains are generated in canvas, and every sound is synthesized in the Web Audio API.

You stumble into the decaying mansion of the **Wahmirians** - a rare, secretive species. Five of them lived here. One night a batch of strange gummies drove every wahmirian who ate them irreversibly insane, warping mind and body into the things that now stalk these halls. Only one refused: **Cumbert**. He survived sane, could not save the others, and could not leave. Now he tries to help anyone who wanders in get out before the rest catch them. You have five nights.

> The dark is the monster. The phone is your second pair of eyes, and looking at it means you are not watching the room. That trade is the whole game.

![The phone on a night](docs/screen-phone.png)

## Run it

It is static. Use the bundled no-cache dev server so the browser always loads fresh code:

```bash
cd five-nights-at-wahmirs
python3 serve.py            # http://localhost:8137
# open in desktop Chrome, hard-refresh once (Cmd+Shift+R)
```

Headphones on, lights off. Click to enter (it goes fullscreen).

Developer panel and test keys: open `http://localhost:8137/?dev=1` (backtick hides the panel). Without `?dev=1` players never see it.

Run the rule tests with `npm test` (Node 18 or newer, nothing to install).

`npm run smoke` plays Nights 1 to 5 in headless, muted Chromium (through `?dev=1&smoke=1`) and fails on any console error, a stalled frame loop, a night that does not hand over or a missing escape screen. It needs Playwright once: `npm i --no-save playwright && npx playwright install chromium`.

## Controls

| | |
|---|---|
| Move | `W` `A` `S` `D` |
| Look | mouse (click to lock) |
| Sprint / crouch | `Shift` (loud) / `Ctrl` |
| Flashlight | `F` (draws Cumshas; drains a battery) |
| **Phone (raise/lower)** | **`TAB` or right-click** (slows you and blinds you to the room) |
| **Ward Peal** | **`LMB` while the phone is up** |
| **Reboot the phone** | **`R` while the phone is up** (clears Sickle's static) |
| Interact / read / hide | `E` |
| Fire / strike | `LMB` |  Reload `R`  ·  Weapons `1` `2` `3`  ·  Pills `Q`  ·  Pause `Esc` |

## The phone

The phone is to information what the flashlight is to vision. Raising it fills your view with a cracked, sickly-green CRT screen and **slows you to a crawl** - you cannot watch the room while you read it. It shows a **radar** of nearby threats (the only way to track some of them), a draining battery, a **ward** charge, and **Cumbert's messages**.

## The five (and the one)

Each has a distinct silhouette and a distinct audio signature, so you learn to identify them in the dark by ear alone.

- **Cumshas** - the unkillable hunter. Roams the whole house, drawn by noise and light. Bullets only stagger it. When it is near: your heartbeat, heavy chromatic aberration, the music cuts to dead air. Hide or run. Escalates every night.
- **Jeyan** - the brute. Huge, slow, telegraphed. It rears back, then commits to a straight charge - freeze and it crushes you; sidestep and it overshoots into the wall, stunned. Ground-shaking footsteps, smashes doors.
- **Sickle** - the saboteur, in the walls and the signal. It corrupts your phone: static, fake blips, a map that lies and hides the real threat. A rising electrical screech is its tell. Reboot the phone to clear it.
- **Peal** - the phone-watch threat. Near-invisible to the eye; you can only track it as a blip advancing on the radar and ward it off before it reaches you. A bell chime, louder as it nears, is your early warning.
- **Cumbert** - the ally. The wahmirian who refused the gummies. He guides you through phone messages and, rarely, as a faint **warm-light** apparition - the only warm color in the sickly palette, a deliberate cue that he is safe. His messages slowly reveal his guilt and the truth.

The tension triangle: **Peal** forces you onto the phone, **Sickle** makes the phone lie, **Cumshas and Jeyan** punish you for staring at it instead of the room, and **Cumbert** is the only thread of help through it.

| | |
|---|---|
| ![Phone corrupted by Sickle](docs/screen-sabotage.png) | ![Cumbert, the warm light](docs/screen-cumbert.png) |

## Five nights

The game is structured as five nights. Each night Cumbert gives an objective that advances the escape - find the study key, take the cellar key, carry it back, open the gate - and the cast escalates: Night 1 is almost a tutorial (Peal and the phone), by Night 5 all five are awake and Cumshas hunts hard. Survive a night and dawn carries you to the next; being caught costs one of three lives and restarts the night. Reach the way out on Night 5 and you escape. Fail, and you become the sixth thing that haunts this place.

## Tech

- **Three.js 0.160** via CDN import map, no bundler.
- **Real surfaces, procedural creatures**: Poly Haven CC0 PBR scans (diffuse, normal, packed AO/roughness/metalness) and image-based light from a night HDRI, canvas FBM noise for flesh and stains, stylized enemy silhouettes with glowing eyes and toothy grins, a synthesized **Web Audio** soundscape with a unique signature per character (Cumshas' breathing, Jeyan's heavy steps, Peal's bell, Sickle's screech, Cumbert's warm chime).
- **The phone** is a diegetic device rendered in 3D with a live canvas screen (radar, battery, ward, messages, glitch/datamosh shader when Sickle interferes).
- **Post stack** (`EffectComposer`): selective bloom, a natural color grade, vignette, subtle chromatic aberration near threats, blood-red damage.
- **Performance**: merged static geometry, distance-culled lights, one shadow-casting light (the flashlight), fog to hide draw distance. Targets 60fps on integrated graphics.

## Project structure

```
index.html        entry, import map, overlays, screens
serve.py          no-cache dev server
src/main.js       composition, the tick and draw loop, dev hooks
src/gfx.js        renderer, scene, fog, camera, image-based light
src/flow.js       start, pause, death, the descent, fullscreen, mouse and keys
src/state.js      health, batteries, ammo, phone, night, lives, flags
src/world/        the mansion: layout.js (the floor plan as plain data), index.js
                  (the World), shell, doors, lights, props, pickups, stairwell,
                  collide (collision and the nav graph)
src/player.js     controls, stamina, hiding, interaction, damage
src/flashlight.js the flashlight: beam, battery, flicker
src/phone.js      the phone: radar, battery, ward, reboot, sabotage glitch
src/night.js      the 5-night structure, objectives, escalation, lives, win/lose
src/core/         game rules with no three.js import (nights.js: the night table)
src/cumbert.js    the ally: warm apparition, messages, tutorial
src/materials.js  PBR scans + procedural flesh/stains   src/postfx.js  the grade
src/audio.js      Web Audio engine + every character's audio signature
src/story.js      the wahmirian lore (notes)   src/hud.js  HUD + screens
src/weapons.js    pistol, axe, shotgun, muzzle flash
src/dev.js        dev panel and test keys (?dev=1)   src/smoke.js  the scripted smoke run
src/dev/scenarios/ scripted fixed-timestep repros (?dev=1&scenario=<name>)
src/enemies/      base.js (behavior), body.js (looks), cumshas (entity.js), jeyan,
                  peal, sickle, stalker, shambler, screamer, index.js (the
                  night/spawn director)
tests/            node:test suites for src/core and the floor plan (npm test)
tools/smoke.mjs   headless, muted five-night smoke run (npm run smoke)
tools/scenarios.mjs  headless, muted scenario runner (npm run scenarios)
```

## Status

**v2: FIVE NIGHTS AT WAHMIRS.** Rebrand, the phone pillar, all five named characters, the 5-night escape structure with chained objectives and a 3-life system, and the wahmirian lore, built on top of the original one-floor horror sandbox (flashlight, fog, post-fx, spatial audio, hiding, weapons - all still in). Ready for a balance playtest.
