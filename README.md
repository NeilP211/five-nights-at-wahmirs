# ASHGROVE

A first-person survival-horror game that runs entirely in the browser. No engine, no build step, no downloaded assets. Three.js over a CDN, a single `index.html`, and a few ES modules. Every texture is generated procedurally in canvas and every sound is synthesized in the Web Audio API, so the whole thing is self-contained.

You explore the decaying ground floor of Ashgrove manor, piece together what the family did to itself, and try to find the way down while something hunts you.

> The quality bar here is "this actually made me tense," not "tech demo." The dark is the monster. Restraint, lighting, fog, and sound do the work.

![The long hall](docs/screen-hall.png)

## Run it

It is static. Use the bundled no-cache dev server so the browser always loads fresh code:

```bash
cd ashgrove
python3 serve.py            # http://localhost:8137 with no-cache headers
# open http://localhost:8137 in desktop Chrome (hard-refresh once: Cmd+Shift+R)
```

(`python3 -m http.server 8137` also works, but Chrome aggressively caches ES modules with it, so you may need a hard refresh to see edits.)

Headphones recommended. Play in the dark.

## Controls

| | |
|---|---|
| Move | `W` `A` `S` `D` |
| Look | mouse (click to lock, `Esc` to release / pause) |
| Sprint | `Shift` (loud: raises your breathing and draws the hunt) |
| Crouch | `Ctrl` or `C` (quieter, slower) |
| Flashlight | `F` (drains a battery; spares are pickups) |
| Interact / read / hide | `E` |
| Fire / strike | left mouse |
| Reload | `R` |
| Weapons | `1` sidearm, `2` melee, `3` shotgun |
| Pills (heal) | `Q` |

## The look

Darkness is the default. The flashlight cone is your only reliable light, and it lies to you: long hallways the beam cannot reach the end of, doorways that frame nothing. A cold desaturated base shot through with sickly fluorescent green and a diseased red glow. Heavy fog, animated film grain, a crushing vignette, chromatic aberration that worsens as the threat closes, and a cold color grade pushing everything toward rot.

| | |
|---|---|
| ![Failing fluorescent bathroom](docs/screen-bathroom.png) | ![Master bedroom](docs/screen-bedroom.png) |

## The threats

Introduced one at a time. The first stretch is almost combat-free: dread, sound, and a single scripted scare. Then it escalates.

- **Shamblers** - slow, groaning, telegraphed. Killing a roomful of them frees the fire axe.
- **Screamers** - still and twitching until they see you, then they shriek and sprint. One waits in a wardrobe.
- **Stalkers** - tall and slender, lurking at the edge of sight. They avoid the flashlight and vanish the instant you look straight at them, then they are closer. They are mostly in your head. Mostly.
- **The Entity** - one thing that cannot be killed, only evaded. It roams on its own, drawn by noise and light. Bullets stagger it for a moment, nothing more. When it is near: your heartbeat, heavy chromatic aberration, and the music drops out. Hide or run.

| | |
|---|---|
| ![A shambler in the hall](docs/screen-shambler.png) | ![The stalker](docs/screen-stalker.png) |

## The mystery

Scattered notes and the rooms themselves tell a fractured story: a wasting sickness, a physician father who would not let his daughter stay dead, and a cure that taught the rot to keep the bodies walking. Find the study key deep in the house, open the study, take the cellar key and the shotgun, and run the whole manor back to the sealed stairwell down. Everything began in the cellar. So does the way out.

![A note](docs/screen-note.png)

## Tech

- **Three.js 0.160** via CDN import map (no bundler).
- **Procedural everything**: wallpaper, peeling plaster, wet wood, rust, water stains, and blood smears are generated with canvas FBM noise into albedo / normal / roughness maps. Enemies are stylized low-poly silhouettes that the dark and fog finish for you.
- **Post stack** (`EffectComposer`): selective bloom, a single combined grade pass for cold color, animated grain (interleaved gradient noise, stable in screen space), strong dirty-lens vignette, radial chromatic aberration, and a blood-red damage response.
- **Procedural spatial audio** (Web Audio): a sub-bass drone that never fully stops, a heartbeat that races with fear, ragged breathing, positional enemy voices through HRTF panners, scare stingers, and silence cut in before the worst of them. A master limiter keeps stacked cues from clipping.
- **Performance**: static geometry merged per material, point lights distance-culled to a small active set, one shadow-casting light (the flashlight), and fog used to hide draw distance. Targets 60fps on integrated graphics.

## Project structure

```
index.html            entry, import map, overlays, loading
src/main.js            bootstrap, game loop, flow, post-fx driving
src/state.js           health, battery, ammo, inventory, progression flags
src/world.js           the floor: rooms, walls, collision, doors, lights, props, nav graph
src/player.js          controls, flashlight, stamina, breathing, crouch, interaction, hiding
src/materials.js       procedural textures and materials
src/postfx.js          EffectComposer stack
src/audio.js           Web Audio engine
src/story.js           notes and the reading overlay
src/hud.js             minimal HUD, start / death / pause screens
src/weapons.js         pistol, melee, shotgun, muzzle flash
src/enemies/           base.js, shambler.js, screamer.js, stalker.js, entity.js, index.js (director)
```

## Status

**v1: the ground floor is complete and playable end to end.** One floor (eleven connected spaces plus the long hall), all four threats, the pistol -> axe -> shotgun progression, the locked-key backtrack through a changed house, and the descent to floor two. The cellar is next.
