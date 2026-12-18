# Vrspacegame tactical

A stealth game in space for VR headsets, where you command a small unarmed ship and do not fly it. Squeeze, pull a marker out to where you want to be, and let go. The ship finds its own way through the asteroids. Something armed is looking for you.

This is a branch of [Vrspacegame](https://github.com/relu-ai/Vrspacegame), taken at version `0e66f94` when its "Go there" controls turned out to make a different game. The two are separate from here on.

**Start with [docs/go-there.md](docs/go-there.md)**, which explains the idea, how it works and where it could go.

**To play it:** turn on GitHub Pages for this repo (Settings, Pages, deploy from the `main` branch, root folder). It will then be at `https://relu-ai.github.io/Vrspacegame-tactical/`. Open that in the Quest browser and press **Enter VR**. Until then, follow [Getting started](#getting-started).

## Contents

- [How to play](#how-to-play)
- [The rules of the world](#the-rules-of-the-world)
- [Getting started](#getting-started)
- [Project layout](#project-layout)
- [How it works](#how-it-works)
- [Tuning](#tuning)
- [Simulated fights](#simulated-fights)
- [Headset tests](#headset-tests)
- [Publishing](#publishing)
- [Known limits](#known-limits)

## How to play

You win by not dying: break contact, go cold and drift away. Your ship has no weapons.

### Controls (Quest controllers)

| Control | Does |
|---|---|
| Right trigger | Squeeze and pull to place a marker, let go to send the ship. A light squeeze goes quietly, a full one goes fast. Squeeze without pulling to call it off |
| Left trigger | Brake. Silent, and it cancels the order |
| X | One scan pulse, with a 2.5 second cooldown |
| Both grips | Hold the view like a ball: turn it, roll it, zoom it |
| Right thumbstick | Turn the view. Click to recentre |
| A | Cycles through the other ways to fly, kept for comparison |
| Y | Show frame rate and detail level |

With bare hands, pinch right to fly, left to brake, and both to hold the view. Scanning needs a controller.

### Flat screen

Drag from the ship to fly, drag space to turn, scroll or pinch to zoom, `G` to scan, `Space` to brake. `T` fires a test torpedo at you and `F` changes the flight mode.

## The rules of the world

The hunter is a much bigger and heavier ship than yours, with weaker engines for its size.

**Flight.** Ships keep their momentum, with a little help turning while under thrust. G effects are switched off. Set `GEE.on` in `src/sim.js` to bring them back.

**Ships are heavy objects.** Each hull is a solid box with a size, a main engine and small thrusters at each end (`HULLS` in `src/sim.js`). The thrusters start a turn and have to fire the other way to stop it. Hitting a rock off-centre knocks a ship into a turn. The hunter is about 2 km long: it needs over 7 seconds to turn 90 degrees and nearly 14 to flip right round. Where it points and where it goes are separate, so it slides on its side thrusters while it searches and shoots, and only swings round to light its main engine when it has to chase. Yours is 200 m long and turns right round in under a second. It only turns toward your aim while you thrust. Off the trigger it keeps its heading and drifts, and you are free to look around.

**Being seen**

- *Your engine* gives you away by how hard you burn and which way. Side on, a quarter trigger carries about 27 km, half about 60, full about 350. Multiply by 1.5 if your exhaust points straight at the hunter, and by 0.6 if you are flying at it, because your hull hides the flame. Its pulse picks out a lit engine from half as far again. A rock in the way cuts the range by 40%. Drifting and braking are silent. The same rule for direction decides how easily you see the hunter's engine.
- *Hitting a rock* rings through the whole field. The harder the knock, the further it carries, from about 60 km for a bump to 275 for a crash, and rocks do not muffle it. Every hunter in range comes to look.
- *Active scanning.* A pulse maps the rocks out to about 117 km and can be heard for a long way, even round rocks. It gives the hunter a good idea of where you are.
- *Passive listening* is always on. When a pulse from the hunter reaches you, you hear it, quieter the further away it is, and a mark on your sphere shows where it came from.
- *Cold and quiet*, you are a small ship among thousands of rocks.

| Engine | Its glow can be seen from |
|---|---|
| Off, or braking | 16 km |
| Half trigger | 31 km |
| 85% trigger | 51 km |
| Full | 303 km |

**Seeing in the dark.** Your cameras make out rocks and ships as dark shapes against a dark sky, as far as a scan reaches. The hunter is drawn like any other object: as dark as the rocks, and hidden when one is in front of it. A pulse turns the lights on: everything it touches is lit for a few seconds, the hunter included. It also tells the hunter where you are.

**The hunter** does not hide. It has two moods:

- *Patrol.* Its light is off. It works from rock to rock around the last trace it had of you, ever wider as that trace ages, sending a pulse every 5 to 7 seconds. It is never told where you are. A pulse finds you only if your engine is lit as it passes. Drift, and you are one more rock.
- *Seek.* It has heard something, so the pulses stop, its searchlight comes on, and it works out where you are from the sound of your engine. If rock blocks its view or it finds nothing, it swings round the flank for another angle. After about 17 seconds without a sound or a glimpse it goes back to patrol and pulses at once.

And two senses:

- *Hearing.* Your pulse always gives you away. Your engine does too if it is loud enough for the distance, and the longer and harder you burn, the tighter it searches. Go quiet and its idea of where you are falls apart again.
- *Sight* is one tight laser cone, about 8 degrees wide with a 105 km reach. It sweeps the beam like a searchlight across the place it last heard something, and wider as that goes stale. You hear it buzz, rising as the beam swings your way. Rocks and nuclear haze stop it.

If the light touches you, you are seen, however cold and quiet you are. The cone is replaced by a single line to you, the buzz peaks, and a torpedo leaves about 0.6 seconds later. Put a rock between you for a second to break the lock, and it goes back to searching around that spot. It can have two torpedoes in the air, and it may shoot the rock you are behind. Within 10 km it notices you without the beam.

**Nukes** have momentum too. They swing round and burn like a ship, with a thruster about half as strong again as yours at full, and they lead your turns, so flying in circles is no defence. The hunter's laser on you is what guides them. Break the lock and they fly to the spot where they last had you and go off there, unless the laser finds you again first. If your engine is still loud, the hunter keeps moving that spot to where it hears you, so go quiet as well. One fired at the rock you are behind only flies to the rock. About a second from impact they commit, and you hear the countdown. After that, breaking the lock is too late. They also go off when they run out of fuel.

- Inside 4.5 km with nothing in between, you die.
- A shock front rolls outward, breaking rocks, throwing others and leaving them red hot.
- Splinters wear down your hull, which repairs slowly.
- The glowing haze blocks sensors, and its flash hides your engine for a few seconds. That is your way out.

## Getting started

You need Node 18 or later. The tests also need Python 3 with Playwright.

```sh
npm install
npm run build     # writes index.html
npm run serve     # http://localhost:8000
```

WebXR needs `https` or `localhost`. To try a local build on a headset, forward the port over USB with `adb reverse tcp:8000 tcp:8000` and open `http://localhost:8000` on the Quest.

## Project layout

```
index.html            Built page, served by GitHub Pages. Do not edit by hand
src/
  main.js             Rendering, input, sound, scanning and the frame loop
  sim.js              Physics: ships, rocks, torpedoes, blasts, heat, line of sight, G
  enemy.js            The hunter: what it senses, decides and does
  autopilot.js        Finds the ship's way to the marker
  page.html           Page shell that the build fills in
tools/
  build.mjs           Bundles src/ into index.html
  sim/                Simulated fights, run in Node with no graphics
docs/
  go-there.md         Design notes for the controls
tests/
  harness.py          Emulated Quest 3 in Chromium
  run.py              The headset tests
```

`sim.js` and `enemy.js` never touch the screen, so whole fights can run in Node. They are also the parts worth carrying over to another engine.

## How it works

**Units.** One unit is 250 m. The simulation runs 3.6 times faster than real time, so the constants in `sim.js` are in simulation seconds.

**Several hunters.** `w.foes` holds them all, each with its own senses, beliefs, searchlight, laser and torpedoes, and they tell each other nothing. `w.want` is how many there should be, and `arrive(w)` adds one. `w.foe` is only a shortcut to the one that matters most to you right now. Add `?hunters=3` to the address to try it (up to 6).

**The state** is one plain object, `w`: your ship `w.s`, the hunter `w.foe`, torpedoes `w.ts`, rocks `w.rocks`, moving rocks `w.loose`, splinters `w.shrap` and blast haze `w.clouds`. Each step queues events in `w.ev`, which `main.js` turns into sound, light and vibration.

**The asteroid field** is endless. Space is split into 6.5 km cells, and a hash decides whether each holds a rock, so the field is the same every time you pass. A rock always sits fully inside its own cell, which keeps line-of-sight checks cheap.

**Moving rocks.** A blast takes rocks out of the grid and into a capped list of moving bodies. They slow, come to rest, and freeze when far away.

**Drawing rocks.** Each shape is drawn in batches at several levels of detail. Inside visual range a rock shows the faces your ship has seen. Beyond it you get an outline. If the frame rate drops, detail goes first and then range.

**Torpedo guidance.** `meet()` in `sim.js` finds the one direction to burn in, held, that brings the torpedo to its target. The same sum covers closing in, overshooting and coming back.

`FOE.footsteps: true` in `src/enemy.js` switches on another rule: on patrol the hunter is deaf except as one of its pulses passes over you, so you can move between them.

**The hunter's** two moods are in `prowl()`. The older states in `decide()` only run when `FOE.bold` is off. `track()` is its hearing and its searchlight. `e.est` is where it believes you are, `e.fix` how good its hearing fix is, `e.spread` how widely it searches, `e.look` where the light points and `e.lock` whether it has you.

**Sound** is synthesised with Web Audio. There are no audio files.

## Tuning

| What | Where |
|---|---|
| Thrust, sensor ranges, torpedo speed and fuse | `K` in `src/sim.js` |
| How heat turns into range | `seenFrom` in `src/sim.js` |
| Fireball, shock reach and speed | `FIRE`, `BLAST`, `FRONT` in `src/sim.js` |
| Haze size and how long it hides you | `DUST` in `src/sim.js` |
| G tolerance | `GEE` in `src/sim.js` |
| Limits on moving rocks and splinters | `LOOSE`, `SHRAP` in `src/sim.js` |
| Hunter senses, patience and salvo | `FOE` in `src/enemy.js` |
| Scan range, visual range, scan speed | `RANGE`, `EYE`, `FAST` in `src/main.js` |

`FOE.bold: true` is the current hunter, which never hides. Set it to `false` to bring back an earlier one that goes cold, uses cover and has to build a firing solution.

## Simulated fights

Simple autopilots fly against the real rules, which is how the balance was set. Compare results before and after a change. They are not a guide to how a person will do.

| Command | Answers |
|---|---|
| `npm run sim` | How long does each style of flying survive? |
| `npm run sim:nukes` | What are the odds against one torpedo? |
| `npm run sim:escape` | Can you slip away after a blast? |
| `npm run sim:lock` | How quickly does the hunter fire? |
| `npm run sim:physics` | Do repeated blasts stay stable? |
| `npm run sim:gforce` | How often does G affect your vision? |

Some take several minutes. You can try a setting without editing the source:

```sh
node tools/sim/nuke-odds.mjs '{"tac":1.2}' '{"tac":2}'
```

## Headset tests

```sh
pip install playwright && playwright install chromium
npm run build && npm test
python3 tests/run.py scan     # only tests with "scan" in the name
```

They load the built page in an emulated Quest 3, work the controllers and check what happens. Screenshots go to `tests/out/`. Rendering is in software, so they are slow and say nothing about real frame rates.

Opening the page with `#test` exposes its internals as `G_` in the console.

## Publishing

GitHub Pages serves `index.html` from the `main` branch. Run `npm run build`, commit the result along with the source, and push. The site updates in a minute or two.

## Known limits

- Frame rate on a real Quest has not been measured. Press Y to see it.
- Enemy behaviour is tuned against autopilots, not people.
- There is no goal yet beyond getting away, and only one hunter at a time.

## Built with

[three.js](https://threejs.org) for rendering, [esbuild](https://esbuild.github.io) for bundling, [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) for headset emulation, and the [Share Tech Mono](https://fonts.google.com/specimen/Share+Tech+Mono) typeface.
