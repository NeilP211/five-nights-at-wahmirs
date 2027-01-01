# Five Nights at Wahmirs

A first-person horror game that runs in the browser. You take shelter in a decaying Victorian house where five Wahmirs used to live; something they ate turned four of them into monsters, and the fifth, Cumbert, texts you on the phone you found and tries to get you through five nights and out.

![Jeyan walks down the long hall into the flashlight](docs/creature.jpg)

## Play it

You need Python 3 and a computer with a keyboard and a mouse. There is nothing to build or install, but the page fetches three.js and two fonts from the internet.

```bash
git clone https://github.com/NeilP211/five-nights-at-wahmirs.git
cd five-nights-at-wahmirs
python3 serve.py
```

Open <http://localhost:8137> and press NEW GAME. Headphones on, lights off. F11 is fullscreen.

Opening `index.html` as a file does not work: browsers only load the game's modules and models from a server.

**Browser:** a recent desktop browser with WebGL 2. The game is built and tested in Chromium on a Mac, so Chrome and Edge are the safe choice. Firefox 148 loads it and starts Night 1 correctly, but nobody has played it through there, and Safari has not been tried. It does not run on phones or tablets.

![The title screen, with the controls](docs/title.jpg)

## Controls

| | Key | What it does |
|---|---|---|
| **Move** | `W` `A` `S` `D` | walk |
| | `Shift` | run |
| | `C` | crouch |
| **See** | Mouse | look |
| | `F` | flashlight |
| | `Esc` | pause |
| **Phone** | `Tab` or right mouse | raise it |
| | Left mouse, phone up | ward |
| | `R`, phone up | reboot |
| **Act** | `E` | use, read and hide |
| | `Q` | take pills |
| | `1` `2` `3` | weapons |
| | Left mouse | fire |
| | `R` | reload |

The pause menu has mouse sensitivity, volume, brightness, the view angle, which way the mouse looks up, and fullscreen, and can add `Ctrl` as a second crouch key. That is off by default because `Ctrl` and `W` together close the browser tab on Windows and Linux.

## A night

A night runs from 12 AM to 6 AM on the clock in the corner, which takes a few minutes. It only runs while you can act: not on a card, in a note or in the pause menu.

- **The errand.** Cumbert needs one thing done each night: a note read, a key found, a lock tried. The line at the top of the screen says what, and an arrow says where. Finish it, then stay alive until six. If six comes first, the house keeps you and the night starts over.
- **Getting caught** puts you back at 12 AM of the same night, with what you were carrying then. There are no lives to run out of.
- **Saving** is automatic, in your browser. CONTINUE on the title screen takes you to the last night you reached.
- **Hiding.** Get into a wardrobe or under a bed with `E`, before anything sees you do it. Creatures hunt by sight and sound: a light, a run or a door gives you away, and a shut door blocks their view. With no time to hide, put the light out and crouch behind an armchair or the piano. Do not stay long in one hiding place: they come and look.
- **The phone** shows what is moving near you, Cumbert's messages and tonight's errand. While it is up you walk slowly and cannot see much of the room.
- **Weapons** are lying about for those who look. They buy time. Not everything in the house can be killed.

Cumbert teaches all of this as you need it on Night 1.

| | |
|---|---|
| ![The foyer, as Night 1 begins](docs/foyer.jpg) | ![The long hall by flashlight](docs/hall.jpg) |
| ![The dining room, lit by its own candles](docs/dining.jpg) | ![The phone raised, with Peal on the map](docs/phone.jpg) |

## Who is in the house

- **Peal** comes through the walls, and the eye finds it only when it is almost on you. When its bell is close, raise the phone and ward it off.
- **Sickle** lives in the signal. When the screen fills with static the map is lying to you: reboot it.
- **Jeyan** is big and charges in a straight line. When it stomps it has picked that line. Step to the side, not back. Up close it swings an arm instead.
- **Cumshas** cannot be killed. It follows light and sound. Turn the flashlight off and hide.
- **Shamblers** are slow and groan before they swing. **Screamers** are fast and frail, and like wardrobes. **The tall one** comes closer while you are not looking at it.
- **Cumbert** is on your side.

They do not all come at once: the first night has Peal and little else, and by the fifth everyone is awake.

| | |
|---|---|
| ![Inside the hall wardrobe, with a shambler outside the doors](docs/hiding.jpg) | ![Caught by Cumshas](docs/catch.jpg) |

## How the project is laid out

Plain ES modules and [three.js](https://threejs.org/) 0.160 from a CDN. No bundler, no framework, no build step.

```
index.html, styles.css   the page: title, HUD, cards, pause menu
serve.py                 small local server that never caches
src/main.js              puts everything together and runs the frame loop
src/flow.js              start, continue, pause, death, retry, and every key and mouse button
src/night.js             runs a night: the clock, the errand, dawn
src/player.js, hide.js   walking, using things, hiding
src/phone.js             the phone
src/catch.js             the scene that plays when something gets you
src/audio.js, audio/     recorded sounds and the mixer
src/postfx.js            bloom, tone mapping, color
src/core/                the rules, with no three.js in them: nights, clock, input, saves,
                         path finding, what creatures see and hear
src/enemies/             one file per creature, their models and animation, and the
                         director that decides who comes when
src/world/               the house: layout.js is the floor plan, rooms/ has one folder per
                         room with its finishes, lights and furniture
src/dev/scenarios/       scripted checks that play parts of the game
assets/, textures/       models, sounds and surfaces, with a record of where each came from
tests/                   unit tests for the rules, the floor plan and the asset records
tools/                   the check runners, and the scripts that prepared the assets
dev/                     pages that show the building kits on their own
```

Add `?dev=1` to the address for a developer panel (the backtick key shows it).

## Checks

| Command | What it does | Needs |
|---|---|---|
| `npm test` | unit tests of the rules, floor plan and assets | Node (tested with 22) |
| `npm run smoke` | plays all five nights in a headless browser and fails on any error | Node, Python 3, Playwright |
| `npm run scenarios` | runs every scripted scenario, which takes a long while; `npm run scenarios -- --only name1,name2` runs some, `-- --list` names them | the same |
| `npm run fresh-clone` | clones the last commit to a temporary folder, tests it, and starts a game in it | the same, and git |
| `npm run readme-shots` | takes the pictures on this page again | the same |

Playwright is only for the checks, not for the game. Install it once:

```bash
npm i --no-save playwright && npx playwright install chromium
```

## Credits

The furniture, surfaces, creature bodies, animations and recorded sounds come from people who share their work under CC0 and CC BY licenses. [CREDITS.md](CREDITS.md) names every one of them, and [assets/manifest.json](assets/manifest.json) has the source and license of every file.
